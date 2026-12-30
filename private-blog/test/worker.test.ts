import { Database } from 'bun:sqlite';
import { afterAll, beforeEach, expect, test } from 'bun:test';
import type { D1Database } from '@cloudflare/workers-types';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import worker from '../worker';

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

let assetReads = 0;
beforeEach(() => {
  db.run('DELETE FROM readers');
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

const reader = await session();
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
    READERS: readers,
    ASSETS: { fetch: async () => {
      assetReads++;
      return new Response('private article', { headers: { 'Cache-Control': 'public' } });
    } },
  });
}

const approve = { id: '1', revision: '0', from: 'pending', to: 'approved' };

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
  ]) expect((await visit('/request/', token)).status).toBe(403);
  expect(assetReads).toBe(0);
});

test('request, approve and revoke apply to both articles and images in an existing session', async () => {
  expect((await visit('/', reader)).headers.get('Location')).toBe('/request/');
  const form = await visit('/request/', reader);
  expect(form.headers.get('Referrer-Policy')).toBe('same-origin');
  expect(await form.text()).toContain('閲覧を申請する');
  expect((await visit('/_astro/photo.webp', reader)).status).toBe(403);
  const request = { email: owner, status: 'approved', message: '<b>hello</b>' };
  expect((await visit('/request/', reader, request)).status).toBe(303);
  expect(await (await visit('/request/', reader)).text()).toContain('承認を待っています');
  expect((await visit('/blog/diary/', reader)).status).toBe(303);
  expect((await visit('/_astro/private.css', reader)).status).toBe(403);
  const management = await visit('/admin/', admin);
  expect(management.headers.get('Referrer-Policy')).toBe('same-origin');
  const list = await management.text();
  expect(list).toContain(email);
  expect(list).toContain('&lt;b&gt;hello&lt;/b&gt;');
  expect(list).not.toContain('<b>hello</b>');
  expect(assetReads).toBe(0);
  expect((await visit('/admin/', admin, approve)).status).toBe(303);
  for (const path of ['/blog/diary/', '/_astro/photo.webp']) {
    const response = await visit(path, reader);
    expect(await response.text()).toBe('private article');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
  }
  expect((await visit('/admin/', reader)).status).toBe(403);
  expect((await visit('/_astro/photo.webp', other)).status).toBe(403);
  expect((await visit('/admin/', admin, { ...approve, from: 'approved', to: 'revoked', revision: '1' })).status).toBe(303);
  expect((await visit('/blog/diary/', reader)).status).toBe(303);
  expect((await visit('/_astro/photo.webp', reader)).status).toBe(403);
  expect(await (await visit('/request/', reader)).text()).toContain('取り消されました');
  expect(assetReads).toBe(2);
  expect((await visit('/', admin)).status).toBe(200);
});

test('denial survives duplicates and stale decisions until the owner grants access', async () => {
  await visit('/request/', reader, {});
  expect((await visit('/admin/', admin, { ...approve, to: 'denied' })).status).toBe(303);
  await visit('/request/', reader, {});
  expect((await visit('/admin/', admin, approve)).status).toBe(409);
  expect(await (await visit('/request/', reader)).text()).toContain('承認されませんでした');
  expect((await visit('/_astro/photo.webp', reader)).status).toBe(403);
  expect((await visit('/admin/', admin, { ...approve, from: 'denied', revision: '1' })).status).toBe(303);
  expect((await visit('/', reader)).status).toBe(200);
});

test('only the owner can decide, with a same-origin POST and valid transition', async () => {
  expect((await visit('/request/', reader, { message: 'x'.repeat(201) })).status).toBe(400);
  expect((await visit('/request/', reader, { message: 'x'.repeat(5000) })).status).toBe(413);
  expect((await visit('/request/', reader, {}, 'https://other.example.com')).status).toBe(403);
  await visit('/request/', reader, {});
  expect((await visit('/admin/', reader, approve)).status).toBe(403);
  expect((await visit('/admin/', admin, approve, 'https://other.example.com')).status).toBe(403);
  expect((await visit('/admin/', admin, approve, 'null')).status).toBe(403);
  expect((await visit('/admin/', admin, { ...approve, to: 'revoked' })).status).toBe(400);
  expect((await visit('/admin/?to=approved&id=1', admin)).status).toBe(200);
  expect((await visit('/_astro/photo.webp', reader)).status).toBe(403);
  expect(assetReads).toBe(0);
});
