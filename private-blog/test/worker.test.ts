import { expect, spyOn, test } from 'bun:test';
import { exportJWK, exportPKCS8, generateKeyPair, SignJWT } from 'jose';
import { githubFixture } from './github-fixture';
import { createWorker } from '../worker';
import { readerIdentity } from '../reader-identity';

const { publicKey, privateKey } = await generateKeyPair('RS256');
const key = { ...await exportJWK(publicKey), kid: 'test', alg: 'RS256', use: 'sig' };
const issuer = 'https://access.example.com';

const app = await generateKeyPair('RS256', { extractable: true });
const appSecret = JSON.stringify({ clientId: 'test-app', privateKey: await exportPKCS8(app.privateKey) });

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
const { id } = await readerIdentity(email);
const branch = 'readers/' + id;
const readerEnv = { REQUEST_REPOSITORY: 'test/private-blog', REQUEST_REPOSITORY_ID: '42' };
const admin = await session({ email: owner });
const other = await session({ email: 'someone@example.com' });

function fixture() {
  const { state: github, send } = githubFixture(branch, app.publicKey);
  const previews = new Set(['/blog/diary/', '/og/diary.png', '/blog/open.js']);
  const worker = createWorker((url, init) =>
    url === issuer + '/cdn-cgi/access/certs' ? Promise.resolve(Response.json({ keys: [key] })) : send(url, init),
    previews,
  );
  const state = {
    approvedIds: '', assetReads: 0, rejectEmail: false, throttled: false,
    sent: [] as { from: string; to: string; subject: string; text: string }[],
    background: [] as Promise<unknown>[],
    limitedKeys: [] as string[],
  };

  function visit(
    path: string, token?: string, form?: Record<string, string>,
    { source = origin, secret = appSecret, method = form ? 'POST' : 'GET' } = {},
  ) {
    const request = new Request(new URL(path, origin), {
      headers: { ...(token && { 'Cf-Access-Jwt-Assertion': token }), ...(form && { Origin: source }) },
      method,
      body: form && new URLSearchParams(form),
    });
    return worker.fetch(request, {
      ACCESS_ISSUER: issuer,
      ACCESS_AUD: audience,
      BLOG_ADMIN_EMAIL: owner,
      ...readerEnv,
      READER_APP: secret,
      REQUEST_AUD: requestAud,
      READER_IDS: state.approvedIds,
      REQUEST_LIMIT: { limit: async ({ key }) => {
        state.limitedKeys.push(key);
        return { success: !state.throttled };
      } },
      NOTIFICATIONS: { send: async message => {
        if (state.rejectEmail) throw new Error('Delivery failure');
        state.sent.push(message);
      } },
      ASSETS: { fetch: async (request: Request) => {
        state.assetReads++;
        if (previews.has(new URL(request.url).pathname)) return new Response('title preview');
        return new Response('private article', { headers: { 'Cache-Control': 'public' } });
      } },
    }, { waitUntil: task => state.background.push(task) });
  }

  return { visit, github, state, calls: send.mock.calls };
}

test('only generated share pages and images are available before login', async () => {
  const { visit, state, calls } = fixture();
  for (const path of ['/blog/diary/', '/og/diary.png', '/blog/open.js']) {
    const response = await visit(path);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('title preview');
    expect(response.headers.get('X-Robots-Tag')).toContain('noindex');
    expect(await (await visit(path, undefined, undefined, { method: 'HEAD' })).text()).toBe('');
  }
  expect((await visit('/blog/diary')).headers.get('Location')).toBe('/blog/diary/');
  expect((await visit('/blog/diary/', undefined, {})).status).toBe(403);
  for (const path of ['/blog/', '/blog/draft/', '/blog/diary/index.html', '/og/photo.png']) {
    expect((await visit(path)).status).toBe(404);
  }
  expect(state.assetReads).toBe(6);
  expect(calls).toHaveLength(0);
});

test('an Access user session for this application is required for articles and other assets', async () => {
  const { visit, state } = fixture();
  for (const path of ['/', '/request/', '/account/', '/admin/', '/read/diary/', '/_astro/photo.webp', '/_astro/site.css']) {
    const response = await visit(path);
    expect(response.status).toBe(403);
    expect(response.headers.get('Cache-Control')).toContain('no-store');
  }
  for (const token of [
    await session({ aud: ['other'] }), await session({ iss: 'https://other.example.com' }),
    await session({ exp: 1 }), await session({ email: undefined }), await session({ sub: '' }),
    await session({ type: 'org' }), await session({ email: 'not-an-email' }), 'invalid',
  ]) expect((await visit('/', token)).status).toBe(403);
  expect(state.assetReads).toBe(0);
});

test('the request application cannot read private assets or pose as the blog owner', async () => {
  const { visit, github, state, calls } = fixture();
  const form = await visit('/request/', applicant);
  expect(form.headers.get('Referrer-Policy')).toBe('same-origin');
  expect(await form.text()).toContain('閲覧を申請する');
  expect(github.attempts).toBe(0);
  expect(calls.some(([, init]) => new Headers(init.headers).get('Authorization') === 'Bearer read')).toBe(true);
  expect((await visit('/request/', reader)).status).toBe(403);
  expect((await visit('/admin/', reader)).status).toBe(403);
  expect((await visit('/admin/', admin)).headers.get('Location')).toBe('https://github.com/test/private-blog/pulls');
  expect((await visit('/admin/', admin, {})).status).toBe(403);
  const ownerForm = await session({ aud: requestAud, email: owner });
  for (const auth of [applicant, ownerForm]) {
    expect((await visit('/', auth)).status).toBe(403);
    expect((await visit('/read/diary/', auth)).status).toBe(403);
    expect((await visit('/_astro/photo.jpg', auth)).status).toBe(403);
  }
  expect(state.assetReads).toBe(0);
  expect((await visit('/', admin)).status).toBe(200);
});

test('key rotation can pause requests without affecting approved readers', async () => {
  const { visit, github, state } = fixture();
  for (const form of [undefined, {}]) {
    const response = await visit('/request/', applicant, form, { secret: '' });
    expect(response.status).toBe(503);
    expect(await response.text()).toContain('受付を停止');
  }
  expect(github.attempts).toBe(0);
  state.approvedIds = id;
  expect((await visit('/', reader, undefined, { secret: '' })).status).toBe(200);
});

test('requests are bound to verified email, idempotent, and cannot override a denial', async () => {
  const { visit, github, state, calls } = fixture();
  expect((await visit('/request/', applicant, { message: 'x'.repeat(201) })).status).toBe(400);
  expect((await visit('/request/', applicant, { message: 'x'.repeat(5000) })).status).toBe(413);
  expect((await visit('/request/', applicant, {}, { source: 'https://other.example.com' })).status).toBe(403);
  expect((await visit('/request/', applicant, {}, { source: 'null' })).status).toBe(403);
  const form = { email: owner, status: 'approved', message: 'Hello' };
  expect(calls).toHaveLength(0);
  const submitted = await visit('/request/', applicant, form);
  expect(submitted.status).toBe(200);
  expect(await submitted.text()).toContain('承認を待っています');
  expect(JSON.parse(atob(github.content))).toEqual({ email });
  expect(github.note).toContain('    Hello');
  await visit('/request/', applicant, {});
  expect(github.attempts).toBe(1);
  github.pull!.state = 'closed';
  await visit('/request/', applicant, {});
  expect(github.attempts).toBe(1);
  expect(await (await visit('/request/', applicant)).text()).toContain('承認されませんでした');
  await Promise.all(state.background);
  expect(state.sent).toHaveLength(1);
  expect(state.sent[0].from).toBe('readers@private.sorafujitani.me');
  expect(state.sent[0].to).toBe(owner);
  expect(state.sent[0].text).toContain('https://github.com/test/private-blog/pull/73');
  expect(state.sent[0].text).not.toContain(email);
  expect(state.sent[0].text).not.toContain('Hello');
  expect((await visit('/_astro/image.png', reader)).status).toBe(403);
  expect(state.assetReads).toBe(0);
});

test('a failed submission can resume safely, with an escaped message and no leaked errors', async () => {
  const { visit, github, state } = fixture();
  github.failure = 503;
  const message = '</textarea><script>Hi</script>';
  const failed = await visit('/request/', applicant, { message });
  expect(failed.status).toBe(503);
  const html = await failed.text();
  expect(html).toContain('再試行する');
  expect(html).not.toContain(message);
  expect(html).not.toContain('Internal GitHub details');
  expect(state.background).toHaveLength(0);
  expect(github.content).not.toBe('');
  github.failure = 0;
  expect(await (await visit('/request/', applicant, { message })).text()).toContain('承認を待っています');
  expect(github.attempts).toBe(2);
  expect(state.sent).toHaveLength(1);
});

test('concurrent PR creation is reconciled without opening another PR', async () => {
  const { visit, github, state } = fixture();
  github.failure = 422;
  expect(await (await visit('/request/', applicant, {})).text()).toContain('承認を待っています');
  expect(github.attempts).toBe(1);
  expect(state.background).toHaveLength(0);
});

test('throttled submissions stop before GitHub and still allow a status check', async () => {
  const { visit, state, calls } = fixture();
  state.throttled = true;
  const response = await visit('/request/', applicant, { email: owner });
  expect(response.status).toBe(429);
  expect(response.headers.get('Retry-After')).toBe('60');
  expect(state.limitedKeys).toEqual([id]);
  expect(calls).toHaveLength(0);
  expect(state.background).toHaveLength(0);
  expect((await visit('/request/', applicant)).status).toBe(200);
  expect(state.limitedKeys).toHaveLength(1);
});

test('delivery problems do not undo the application or leak the reader identity to logs', async () => {
  const { visit, github, state } = fixture();
  const errors = spyOn(console, 'error').mockImplementation(() => {});
  try {
    state.rejectEmail = true;
    const result = await visit('/request/', applicant, { message: 'secret nickname' });
    expect(await result.text()).toContain('承認を待っています');
    await Promise.all(state.background);
    expect(errors.mock.calls).toEqual([['Reader notification failed', { number: 73, code: 'unknown' }]]);
    expect((await visit('/request/', applicant, {})).status).toBe(200);
    expect(state.background).toHaveLength(1);
    expect(github.attempts).toBe(1);
  } finally {
    errors.mockRestore();
  }
});

test('refuse unexpected repository scope, branch changes, or another reader file', async () => {
  const { visit, github } = fixture();
  github.extraPermissions = true;
  expect((await visit('/request/', applicant, {})).status).toBe(503);
  expect(github.branchCreated).toBe(false);
  github.extraPermissions = false;
  github.unexpectedChange = true;
  expect((await visit('/request/', applicant, {})).status).toBe(503);
  github.unexpectedChange = false;
  github.content = btoa('another reader');
  expect((await visit('/request/', applicant, {})).status).toBe(503);
  expect(github.attempts).toBe(0);
});

test('returning readers and the owner skip requests and keep the original article URL', async () => {
  const { visit, state, calls } = fixture();
  state.approvedIds = id;
  const ownerForm = await session({ aud: requestAud, email: owner });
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
    const article = await visit('/read/diary/', token);
    expect(await article.text()).toBe('private article');
    expect(article.headers.get('Location')).toBeNull();
  }
  expect((await visit('/account/', admin)).headers.get('Location')).toBe('/admin/');
  expect(await (await visit('/account/', reader)).text()).toContain('承認されています');
  expect((await visit('/account/', other)).status).toBe(403);
  const denied = await visit('/request/?kid=' + audience, applicant);
  expect(denied.headers.get('Location')).toBeNull();
  expect(await denied.text()).not.toContain('<form');
  expect(calls).toHaveLength(0);
  expect(state.assetReads).toBe(2);
});

test('only the deployed reader list grants access, and revocation works with an existing session', async () => {
  const { visit, github, state } = fixture();
  await visit('/request/', applicant, {});
  github.pull = { state: 'closed', merged_at: new Date().toISOString() };
  github.mergedFile = true;
  expect(await (await visit('/request/', applicant)).text()).toContain('承認を反映しています');
  expect((await visit('/read/diary/', reader)).status).toBe(303);
  expect((await visit('/_astro/style.css', reader)).status).toBe(403);
  state.approvedIds = id;
  expect((await visit('/request/', applicant)).headers.get('Location')).toBe('/');
  for (const path of ['/read/diary/', '/_astro/photo.webp']) {
    const response = await visit(path, reader);
    expect(await response.text()).toBe('private article');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
  }
  expect((await visit('/_astro/photo.webp', other)).status).toBe(403);
  state.approvedIds = '';
  github.mergedFile = false;
  expect((await visit('/read/diary/', reader)).status).toBe(303);
  expect((await visit('/_astro/photo.webp', reader)).status).toBe(403);
  expect(await (await visit('/request/', applicant)).text()).toContain('取り消されました');
  expect(state.assetReads).toBe(2);
});

test('the former sync route requires the normal article session and provides no queue', async () => {
  const { visit, state } = fixture();
  for (const token of [undefined, applicant, reader]) {
    expect((await visit('/api/reader-requests', token)).status).toBe(403);
  }
  expect(state.assetReads).toBe(0);
});

test('HEAD preserves access decisions and headers without returning the body', async () => {
  const { visit, state, calls } = fixture();
  const head = (token: string) => visit('/read/post/', token, undefined, { method: 'HEAD' });
  expect((await head(reader)).headers.get('Location')).toBe('/request/');
  expect(state.assetReads).toBe(0);
  state.approvedIds = id;
  const result = await head(await session({ email: '  READER@example.COM ' }));
  expect(result.status).toBe(200);
  expect(result.headers.get('Cache-Control')).toBe('private, no-store');
  expect(await result.text()).toBe('');
  expect((await visit('/', reader, undefined, { method: 'PUT' })).status).toBe(405);
  expect(calls).toHaveLength(0);
});

test('a transient failure for one reader does not affect a separate Worker instance', async () => {
  const failing = fixture();
  const other = fixture();
  failing.github.failure = 503;
  const [a, b] = await Promise.all([failing.visit('/request/', applicant, {}), other.visit('/request/', applicant, {})]);
  expect([a.status, b.status]).toEqual([503, 200]);
  expect(failing.state.sent).toBeEmpty();
  expect(other.state.sent).toHaveLength(1);
});
