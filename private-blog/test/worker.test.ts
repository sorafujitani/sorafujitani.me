import { afterAll, beforeEach, expect, spyOn, test } from 'bun:test';
import { exportJWK, exportPKCS8, generateKeyPair, jwtVerify, SignJWT } from 'jose';
import worker from '../worker';
import { readerId } from '../readers';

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

const app = await generateKeyPair('RS256', { extractable: true });
const appSecret = JSON.stringify({ clientId: 'test-app', privateKey: await exportPKCS8(app.privateKey) });
let approvedIds = '';
let assetReads = 0;
let branchCreated = false;
let content = '';
let pull: { state: string; merged_at: string | null } | undefined;
let mergedFile = false;
let attempts = 0;
let failure = 0;
let unexpectedChange = false;
let extraPermissions = false;
let note = '';
const sent: { from: string; to: string; subject: string; text: string }[] = [];
const background: Promise<unknown>[] = [];
const limitedKeys: string[] = [];
let rejectEmail = false;
let throttled = false;
const nativeFetch = globalThis.fetch;
const mock = spyOn(globalThis, 'fetch').mockImplementation((async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (url.origin === server.url.origin) return nativeFetch(request);
  expect(url.origin).toBe('https://api.github.com');
  expect(request.redirect).toBe('manual');
  const path = url.pathname;
  const authorization = request.headers.get('Authorization')!;
  if (path.endsWith('/installation') || path.endsWith('/access_tokens')) {
    const { payload } = await jwtVerify(authorization.slice(7), app.publicKey, { issuer: 'test-app', algorithms: ['RS256'] });
    expect(payload.exp! - payload.iat!).toBeLessThanOrEqual(600);
    if (path === '/repos/test/private-blog/installation') {
      return Response.json({ id: 17, repository_selection: extraPermissions ? 'all' : 'selected' });
    }
    expect(path).toBe('/app/installations/17/access_tokens');
    const grant = await request.json();
    const access = grant.permissions.contents;
    expect(grant).toEqual({ repository_ids: [42], permissions: { contents: access, pull_requests: access } });
    return Response.json({ token: access });
  }
  expect(path.startsWith('/repos/test/private-blog/')).toBe(true);
  const route = path.slice('/repos/test/private-blog'.length);
  if (request.method !== 'GET') expect(authorization).toBe('Bearer write');
  const missing = () => new Response(null, { status: 404 });
  if (route === '/pulls' && request.method === 'GET') {
    expect(url.searchParams.get('head')).toBe('test:' + branch);
    expect(url.searchParams.get('base')).toBe('main');
    expect(url.searchParams.get('state')).toBe('all');
    return Response.json(pull ? [pull] : []);
  }
  if (route === '/git/ref/heads/main') return Response.json({ object: { sha: 'main-commit' } });
  if (route === '/git/ref/heads/' + branch) return branchCreated ? Response.json({}) : missing();
  if (route === '/git/refs') {
    expect(await request.json()).toEqual({ ref: 'refs/heads/' + branch, sha: 'main-commit' });
    expect(branchCreated).toBe(false);
    branchCreated = true;
    return Response.json({});
  }
  if (route === '/contents/' + file) {
    if (request.method === 'GET') {
      if (url.searchParams.get('ref') === 'main') return mergedFile ? Response.json({ content }) : missing();
      expect(url.searchParams.get('ref')).toBe(branch);
      return content ? Response.json({ content }) : missing();
    }
    expect(request.method).toBe('PUT');
    expect(content).toBe('');
    const data = await request.json();
    expect(data.branch).toBe(branch);
    content = data.content;
    return Response.json({});
  }
  if (route === '/compare/main...' + branch) {
    return Response.json({ files: [{ filename: unexpectedChange ? 'posts/example.md' : file, status: 'added' }] });
  }
  expect(route).toBe('/pulls');
  expect(request.method).toBe('POST');
  const data = await request.json();
  expect(data.head).toBe(branch);
  expect(data.base).toBe('main');
  note = data.body;
  attempts++;
  if (failure !== 503) pull = { state: 'open', merged_at: null };
  return failure ? new Response('Internal GitHub details', { status: failure }) : Response.json({ ...pull, number: 73 }, { status: 201 });
}) as typeof fetch);

beforeEach(() => {
  approvedIds = content = note = '';
  assetReads = attempts = failure = 0;
  branchCreated = mergedFile = unexpectedChange = extraPermissions = false;
  sent.length = background.length = limitedKeys.length = 0;
  rejectEmail = throttled = false;
  pull = undefined;
  mock.mockClear();
});
afterAll(() => { mock.mockRestore(); server.stop(true); });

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
const branch = 'readers/' + await readerId(email);
const file = branch + '.json';
const readerEnv = { REQUEST_REPOSITORY: 'test/private-blog', REQUEST_REPOSITORY_ID: '42' };
const admin = await session({ email: owner });
const other = await session({ email: 'someone@example.com' });

function visit(path: string, token?: string, form?: Record<string, string>, source = origin, secret = appSecret) {
  const request = new Request(new URL(path, origin), {
    headers: { ...(token && { 'Cf-Access-Jwt-Assertion': token }), ...(form && { Origin: source }) },
    method: form ? 'POST' : 'GET',
    body: form && new URLSearchParams(form),
  });
  return worker.fetch(request, {
    ACCESS_ISSUER: issuer,
    ACCESS_AUD: audience,
    BLOG_ADMIN_EMAIL: owner,
    ...readerEnv,
    READER_APP: secret,
    REQUEST_AUD: requestAud,
    READER_IDS: approvedIds,
    REQUEST_LIMIT: { limit: async ({ key }) => {
      limitedKeys.push(key);
      return { success: !throttled };
    } },
    NOTIFICATIONS: { send: async message => {
      if (rejectEmail) throw new Error('Delivery failure');
      sent.push(message);
    } },
    ASSETS: { fetch: async () => {
      assetReads++;
      return new Response('private article', { headers: { 'Cache-Control': 'public' } });
    } },
  }, { waitUntil: task => background.push(task) });
}

test('an Access user session for this application is required on every route', async () => {
  for (const path of ['/', '/request/', '/account/', '/admin/', '/blog/diary/', '/_astro/photo.webp', '/_astro/site.css']) {
    const response = await visit(path);
    expect(response.status).toBe(403);
    expect(response.headers.get('Cache-Control')).toContain('no-store');
  }
  for (const token of [
    await session({ aud: ['other'] }), await session({ iss: 'https://other.example.com' }),
    await session({ exp: 1 }), await session({ email: undefined }), await session({ sub: '' }),
    await session({ type: 'org' }), await session({ email: 'not-an-email' }), 'invalid',
  ]) expect((await visit('/', token)).status).toBe(403);
  expect(assetReads).toBe(0);
});

test('the request application cannot read private assets or pose as the blog owner', async () => {
  const form = await visit('/request/', applicant);
  expect(form.headers.get('Referrer-Policy')).toBe('same-origin');
  expect(await form.text()).toContain('閲覧を申請する');
  expect(attempts).toBe(0);
  expect(mock.mock.calls.some(([, options]) => (options?.headers as Record<string, string>)?.Authorization === 'Bearer read')).toBe(true);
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

test('key rotation can pause requests without affecting approved readers', async () => {
  for (const form of [undefined, {}]) {
    const response = await visit('/request/', applicant, form, origin, '');
    expect(response.status).toBe(503);
    expect(await response.text()).toContain('受付を停止');
  }
  expect(attempts).toBe(0);
  approvedIds = await readerId(email);
  expect((await visit('/', reader, undefined, origin, '')).status).toBe(200);
});

test('requests are bound to verified email, idempotent, and cannot override a denial', async () => {
  expect((await visit('/request/', applicant, { message: 'x'.repeat(201) })).status).toBe(400);
  expect((await visit('/request/', applicant, { message: 'x'.repeat(5000) })).status).toBe(413);
  expect((await visit('/request/', applicant, {}, 'https://other.example.com')).status).toBe(403);
  expect((await visit('/request/', applicant, {}, 'null')).status).toBe(403);
  const form = { email: owner, status: 'approved', message: 'Hello' };
  expect(mock.mock.calls).toHaveLength(0);
  const submitted = await visit('/request/', applicant, form);
  expect(submitted.status).toBe(200);
  expect(await submitted.text()).toContain('承認を待っています');
  expect(JSON.parse(atob(content))).toEqual({ email });
  expect(note).toContain('    Hello');
  await visit('/request/', applicant, {});
  expect(attempts).toBe(1);
  pull!.state = 'closed';
  await visit('/request/', applicant, {});
  expect(attempts).toBe(1);
  expect(await (await visit('/request/', applicant)).text()).toContain('承認されませんでした');
  await Promise.all(background);
  expect(sent).toHaveLength(1);
  expect(sent[0].from).toBe('readers@private.sorafujitani.me');
  expect(sent[0].to).toBe(owner);
  expect(sent[0].text).toContain('https://github.com/test/private-blog/pull/73');
  expect(sent[0].text).not.toContain(email);
  expect(sent[0].text).not.toContain('Hello');
  expect((await visit('/_astro/image.png', reader)).status).toBe(403);
  expect(assetReads).toBe(0);
});

test('a failed submission can resume safely, with an escaped message and no leaked errors', async () => {
  failure = 503;
  const message = '</textarea><script>Hi</script>';
  const failed = await visit('/request/', applicant, { message });
  expect(failed.status).toBe(503);
  const html = await failed.text();
  expect(html).toContain('再試行する');
  expect(html).not.toContain(message);
  expect(html).not.toContain('Internal GitHub details');
  expect(background).toHaveLength(0);
  expect(content).not.toBe('');
  failure = 0;
  expect(await (await visit('/request/', applicant, { message })).text()).toContain('承認を待っています');
  expect(attempts).toBe(2);
  expect(sent).toHaveLength(1);
});

test('concurrent PR creation is reconciled without opening another PR', async () => {
  failure = 422;
  expect(await (await visit('/request/', applicant, {})).text()).toContain('承認を待っています');
  expect(attempts).toBe(1);
  expect(background).toHaveLength(0);
});

test('throttled submissions stop before GitHub and still allow a status check', async () => {
  throttled = true;
  const response = await visit('/request/', applicant, { email: owner });
  expect(response.status).toBe(429);
  expect(response.headers.get('Retry-After')).toBe('60');
  expect(limitedKeys).toEqual([await readerId(email)]);
  expect(mock.mock.calls.some(([url]) => String(url).includes('api.github.com'))).toBe(false);
  expect(background).toHaveLength(0);
  expect((await visit('/request/', applicant)).status).toBe(200);
  expect(limitedKeys).toHaveLength(1);
});

test('delivery problems do not undo the application or leak the reader identity to logs', async () => {
  const errors = spyOn(console, 'error').mockImplementation(() => {});
  try {
    rejectEmail = true;
    const result = await visit('/request/', applicant, { message: 'secret nickname' });
    expect(await result.text()).toContain('承認を待っています');
    await Promise.all(background);
    expect(errors.mock.calls).toEqual([['Reader notification failed', { number: 73, code: 'unknown' }]]);
    expect((await visit('/request/', applicant, {})).status).toBe(200);
    expect(background).toHaveLength(1);
    expect(attempts).toBe(1);
  } finally {
    errors.mockRestore();
  }
});

test('refuse unexpected repository scope, branch changes, or another reader file', async () => {
  extraPermissions = true;
  expect((await visit('/request/', applicant, {})).status).toBe(503);
  expect(branchCreated).toBe(false);
  extraPermissions = false;
  unexpectedChange = true;
  expect((await visit('/request/', applicant, {})).status).toBe(503);
  unexpectedChange = false;
  content = btoa('another reader');
  expect((await visit('/request/', applicant, {})).status).toBe(503);
  expect(attempts).toBe(0);
});

test('returning readers and the owner skip requests and keep the original article URL', async () => {
  approvedIds = await readerId(email);
  const ownerForm = await session({ aud: requestAud, email: owner });
  mock.mockClear();
  for (const token of [applicant, ownerForm]) {
    for (const path of ['/request', '/request/']) {
      const result = await visit(path, token);
      expect(result.status).toBe(303);
      expect(result.headers.get('Location')).toBe('/');
    }
    expect((await visit('/request/', token, {})).headers.get('Location')).toBe('/');
    expect((await visit('/account/', token)).status).toBe(403);
  }
  for (const token of [reader, admin]) {
    const article = await visit('/blog/diary/', token);
    expect(await article.text()).toBe('private article');
    expect(article.headers.get('Location')).toBeNull();
  }
  expect((await visit('/account/', admin)).headers.get('Location')).toBe('/admin/');
  expect(await (await visit('/account/', reader)).text()).toContain('承認されています');
  expect((await visit('/account/', other)).status).toBe(403);
  const denied = await visit('/request/?kid=' + audience, applicant);
  expect(denied.headers.get('Location')).toBeNull();
  expect(await denied.text()).not.toContain('<form');
  expect(mock.mock.calls.some(([url]) => String(url).includes('api.github.com'))).toBe(false);
  expect(assetReads).toBe(2);
});

test('only the deployed reader list grants access, and revocation works with an existing session', async () => {
  await visit('/request/', applicant, {});
  pull = { state: 'closed', merged_at: new Date().toISOString() };
  mergedFile = true;
  expect(await (await visit('/request/', applicant)).text()).toContain('承認を反映しています');
  expect((await visit('/blog/diary/', reader)).status).toBe(303);
  expect((await visit('/_astro/style.css', reader)).status).toBe(403);
  approvedIds = await readerId(email);
  expect((await visit('/request/', applicant)).headers.get('Location')).toBe('/');
  for (const path of ['/blog/diary/', '/_astro/photo.webp']) {
    const response = await visit(path, reader);
    expect(await response.text()).toBe('private article');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
  }
  expect((await visit('/_astro/photo.webp', other)).status).toBe(403);
  approvedIds = '';
  mergedFile = false;
  expect((await visit('/blog/diary/', reader)).status).toBe(303);
  expect((await visit('/_astro/photo.webp', reader)).status).toBe(403);
  expect(await (await visit('/request/', applicant)).text()).toContain('取り消されました');
  expect(assetReads).toBe(2);
});

test('the former sync route requires the normal article session and provides no queue', async () => {
  for (const token of [undefined, applicant, reader]) {
    expect((await visit('/api/reader-requests', token)).status).toBe(403);
  }
  expect(assetReads).toBe(0);
});
