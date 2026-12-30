import { afterAll, expect, test } from 'bun:test';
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
afterAll(() => { server.stop(true); });

const issuer = server.url.origin;
const audience = 'private-blog';
const email = 'reader@example.com';

function session(claims = {}) {
  return new SignJWT({ iss: issuer, aud: [audience], email, exp: Math.floor(Date.now() / 1000) + 60, ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'test' })
    .sign(privateKey);
}

function read(path: string, token?: string) {
  const request = new Request(new URL(path, 'https://private.example.com'), {
    headers: token ? { 'Cf-Access-Jwt-Assertion': token } : {},
  });
  return worker.fetch(request, {
    ACCESS_ISSUER: issuer,
    ACCESS_AUD: audience,
    ASSETS: { fetch: async () => new Response('article', { headers: { 'Cache-Control': 'public' } }) },
  });
}

test('anonymous requests cannot read pages, images or styles', async () => {
  for (const path of ['/', '/blog/diary/', '/_astro/photo.webp', '/_astro/site.css']) {
    const response = await read(path);
    expect(response.status).toBe(403);
    expect(response.headers.get('Cache-Control')).toContain('no-store');
  }
});

test('only a current user session issued for this application can read assets', async () => {
  for (const token of [
    await session({ aud: ['other'] }),
    await session({ iss: 'https://other.example.com' }),
    await session({ exp: 1 }),
    await session({ email: undefined }),
    'invalid',
  ]) {
    expect((await read('/blog/diary/', token)).status).toBe(403);
  }

  const response = await read('/blog/diary/', await session());
  expect(response.status).toBe(200);
  expect(await response.text()).toBe('article');
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
});
