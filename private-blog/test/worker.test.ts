import { Database } from 'bun:sqlite';
import { afterAll, beforeEach, expect, test } from 'bun:test';
import type { D1Database } from '@cloudflare/workers-types';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import worker from '../worker';
import { isSyncJob, pending, queuePath, readerId, recordDecision } from '../readers';

const { publicKey, privateKey } = await generateKeyPair('RS256');
const key = { ...await exportJWK(publicKey), kid: 'test', alg: 'RS256', use: 'sig' };
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch(request) {
    return new URL(request.url).pathname === '/cdn-cgi/access/certs'
      ? Response.json({ keys: [key] })
      : new Response(null, { status: 404 });
  },
});

const db = new Database(':memory:');
db.run(await Bun.file(new URL('../schema.sql', import.meta.url)).text());
// Exercise the production schema and SQL using D1's SQLite dialect.
const readers = {
  prepare(sql: string) {
    const query = db.prepare(sql);
    return {
      bind: (...args: (string | number)[]) => ({
        first: (column: string) => (query.get(...args) as Record<string, unknown> | null)?.[column] ?? null,
        all: () => ({ results: query.all(...args) }),
        run: () => ({ meta: query.run(...args) }),
      }),
    };
  },
} as unknown as D1Database;

let approvedIds = '';
let assetReads = 0;
beforeEach(() => {
  db.run('DELETE FROM readers');
  approvedIds = '';
  assetReads = 0;
});
afterAll(() => { server.stop(true); db.close(); });

const issuer = server.url.origin;
const audience = 'private-blog';
const email = 'reader@example.com';
const owner = 'admin@example.com';
const origin = 'https://private.example.com';

function session(claims = {}) {
  return new SignJWT({
    iss: issuer, aud: [audience], email, sub: 'test-user', type: 'app',
    exp: Math.floor(Date.now() / 1000) + 60, ...claims,
  }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).sign(privateKey);
}

const requestAud = 'request-app';
const reader = await session();
const applicant = await session({ aud: requestAud });
const jobEnv = { READERS: readers, REQUEST_REPOSITORY: 'test/private-blog', REQUEST_REPOSITORY_ID: '42' };
const admin = await session({ email: owner });
const other = await session({ email: 'someone@example.com' });

function visit(path: string, token?: string, form?: Record<string, string>, source = origin) {
  const request = new Request(new URL(path, origin), {
    headers: { ...(token && { 'Cf-Access-Jwt-Assertion': token }), ...(form && { Origin: source }) },
    method: form ? 'POST' : 'GET',
    body: form && new URLSearchParams(form),
  });
  return worker.fetch(request, {
    ACCESS_ISSUER: issuer,
    ACCESS_AUD: audience,
    BLOG_ADMIN_EMAIL: owner,
    ...jobEnv,
    REQUEST_AUD: requestAud,
    READER_IDS: approvedIds,
    ASSETS: { fetch: async () => {
      assetReads++;
      return new Response('private article', { headers: { 'Cache-Control': 'public' } });
    } },
  });
}



test('an Access user session for this application is required on every route', async () => {
  for (const path of ['/', '/request/', '/admin/', '/blog/diary/', '/_astro/photo.webp', '/_astro/site.css']) {
    const response = await visit(path);
    expect(response.status).toBe(403);
    expect(response.headers.get('Cache-Control')).toContain('no-store');
  }
  for (const token of [
    await session({ aud: ['other'] }), await session({ iss: 'https://other.example.com' }),
    await session({ exp: 1 }), await session({ email: undefined }), await session({ sub: '' }),
    await session({ type: 'org' }), 'invalid',
  ]) expect((await visit('/', token)).status).toBe(403);
  expect(assetReads).toBe(0);
});

test('the request application cannot read private assets or pose as the blog owner', async () => {
  const form = await visit('/request/', applicant);
  expect(form.headers.get('Referrer-Policy')).toBe('same-origin');
  expect(await form.text()).toContain('閲覧を申請する');
  expect((await visit('/request/', reader)).status).toBe(403);
  expect((await visit('/admin/', reader)).status).toBe(403);
  expect((await visit('/admin/', admin)).headers.get('Location')).toBe('https://github.com/test/private-blog/pulls');
  expect((await visit('/admin/', admin, {})).status).toBe(403);
  const ownerForm = await session({ aud: requestAud, email: owner });
  for (const auth of [applicant, ownerForm]) {
    expect((await visit('/', auth)).status).toBe(403);
    expect((await visit('/blog/diary/', auth)).status).toBe(403);
    expect((await visit('/_astro/photo.jpg', auth)).status).toBe(403);
  }
  expect(assetReads).toBe(0);
  expect((await visit('/', admin)).status).toBe(200);
});

test('requests are bound to verified email, idempotent, and cannot override a denial', async () => {
  expect((await visit('/request/', applicant, { message: 'x'.repeat(201) })).status).toBe(400);
  expect((await visit('/request/', applicant, { message: 'x'.repeat(5000) })).status).toBe(413);
  expect((await visit('/request/', applicant, {}, 'https://other.example.com')).status).toBe(403);
  expect((await visit('/request/', applicant, {}, 'null')).status).toBe(403);
  const form = { email: owner, status: 'approved', message: 'Hello' };
  expect((await visit('/request/', applicant, form)).status).toBe(303);
  await visit('/request/', applicant, {});
  expect((await pending(readers, 0)).results).toEqual([{ id: 1, email, message: 'Hello' }]);
  expect(await (await visit('/request/', applicant)).text()).toContain('承認を待っています');
  await recordDecision(readers, 1, 'denied');
  await visit('/request/', applicant, {});
  expect((await pending(readers, 0)).results).toHaveLength(0);
  expect(await (await visit('/request/', applicant)).text()).toContain('承認されませんでした');
  expect((await visit('/_astro/image.png', reader)).status).toBe(403);
  expect(assetReads).toBe(0);
});

test('only the deployed reader list grants access, and revocation works with an existing session', async () => {
  await visit('/request/', applicant, {});
  await recordDecision(readers, 1, 'approved');
  expect((await visit('/blog/diary/', reader)).status).toBe(303);
  expect((await visit('/_astro/style.css', reader)).status).toBe(403);
  approvedIds = await readerId(email);
  expect(await (await visit('/request/', applicant)).text()).toContain('承認されています');
  for (const path of ['/blog/diary/', '/_astro/photo.webp']) {
    const response = await visit(path, reader);
    expect(await response.text()).toBe('private article');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
  }
  expect((await visit('/_astro/photo.webp', other)).status).toBe(403);
  approvedIds = '';
  expect((await visit('/blog/diary/', reader)).status).toBe(303);
  expect((await visit('/_astro/photo.webp', reader)).status).toBe(403);
  expect(await (await visit('/request/', applicant)).text()).toContain('取り消されました');
  expect(assetReads).toBe(2);
});

test('the queue accepts only the private main workflow identity', async () => {
  for (const token of [undefined, admin, reader, applicant]) {
    expect((await visit(queuePath, token)).status).toBe(403);
  }
  const claims = {
    iss: 'https://token.actions.githubusercontent.com', aud: origin + queuePath,
    iat: Math.floor(Date.now() / 1000), repository_id: '42', repository: 'test/private-blog',
    repository_visibility: 'private', ref: 'refs/heads/main', event_name: 'schedule',
    workflow_ref: 'test/private-blog/.github/workflows/requests.yml@refs/heads/main',
  };
  const keys = createLocalJWKSet({ keys: [key] });
  async function check(overrides: Record<string, unknown>) {
    const token = await session({ ...claims, ...overrides });
    const req = new Request(origin + queuePath, { headers: { Authorization: 'Bearer ' + token } });
    return isSyncJob(req, jobEnv, keys);
  }
  expect(await check({})).toBe(true);
  expect(await check({ event_name: 'workflow_dispatch' })).toBe(true);
  for (const invalid of [
    { repository_id: '21' }, { ref: 'refs/heads/other' }, { workflow_ref: 'deploy' },
    { event_name: 'pull_request' }, { repository_visibility: 'public' },
    { iss: issuer }, { aud: 'different-service' }, { exp: 1 },
  ]) expect(await check(invalid)).toBe(false);
});
