import type { D1Database } from '@cloudflare/workers-types';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { getStatus, isSyncJob, pending, queuePath, readerId, recordDecision, requestAccess } from './readers';
import { notice, readerPage } from './views';

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  ACCESS_ISSUER: string;
  ACCESS_AUD: string;
  BLOG_ADMIN_EMAIL: string;
  REQUEST_AUD: string;
  REQUEST_REPOSITORY: string;
  REQUEST_REPOSITORY_ID: string;
  READER_IDS: string;
  READERS: D1Database;
}

let keys: ReturnType<typeof createRemoteJWKSet> | undefined;

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

async function identity(request: Request, env: Env, audience: string) {
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token || !env.ACCESS_ISSUER || !audience) return null;
  try {
    keys ??= createRemoteJWKSet(new URL('/cdn-cgi/access/certs', env.ACCESS_ISSUER));
    const { payload } = await jwtVerify(token, keys, {
      algorithms: ['RS256'],
      issuer: env.ACCESS_ISSUER,
      audience,
      requiredClaims: ['exp', 'email', 'sub'],
    });
    if (payload.type !== 'app' || !payload.sub || typeof payload.email !== 'string') return null;
    return payload.email.trim().toLowerCase();
  } catch {
    return null;
  }
}

function redirect(location: string) {
  return new Response(null, { status: 303, headers: { Location: location } });
}

function html(body: string, status = 200) {
  // With no-referrer, browsers can send Origin: null on same-site form posts.
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Referrer-Policy': 'same-origin' },
  });
}

function forbidden() {
  return new Response('Forbidden', { status: 403 });
}

async function readForm(request: Request) {
  let body = '';
  const decoder = new TextDecoder();
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > 4096) return null;
    body += decoder.decode(chunk, { stream: true });
  }
  return new URLSearchParams(body + decoder.decode());
}

async function sync(request: Request, env: Env) {
  if (!await isSyncJob(request, env)) return forbidden();
  if (request.method === 'GET') {
    const after = Number(new URL(request.url).searchParams.get('after'));
    if (!Number.isSafeInteger(after) || after < 0) return new Response(null, { status: 400 });
    const { results } = await pending(env.READERS, after);
    return Response.json(results);
  }
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  const form = await readForm(request);
  const status = form?.get('status');
  const id = Number(form?.get('id'));
  if (!Number.isSafeInteger(id) || id < 1 || (status !== 'approved' && status !== 'denied')) {
    return new Response(null, { status: 400 });
  }
  await recordDecision(env.READERS, id, status);
  return new Response(null, { status: 204 });
}

async function handle(request: Request, env: Env) {
  const url = new URL(request.url);
  if (url.pathname === queuePath) return sync(request, env);
  const applying = url.pathname === '/request/' || url.pathname === '/request';
  const email = await identity(request, env, applying ? env.REQUEST_AUD : env.ACCESS_AUD);
  if (!email) return forbidden();

  const admin = email === env.BLOG_ADMIN_EMAIL;
  const approved = admin || env.READER_IDS.split(',').includes(await readerId(email));
  if (request.method === 'POST') {
    if (!applying || request.headers.get('Origin') !== url.origin ||
        request.headers.get('Content-Type')?.split(';')[0] !== 'application/x-www-form-urlencoded') {
      return forbidden();
    }
    if (approved) return redirect('/');
    const form = await readForm(request);
    if (!form) return new Response('Payload too large', { status: 413 });
    const message = form.get('message')?.trim() ?? '';
    if (message.length > 200) return html(notice('メッセージは200文字以内で入力してください。', '/request/'), 400);
    await requestAccess(env.READERS, email, message);
    return redirect('/request/');
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405 });
  }
  if (applying) {
    if (admin) return redirect('/admin/');
    const status = approved ? 'approved' : await getStatus(env.READERS, email);
    return html(readerPage(email, !approved && status === 'approved' ? 'revoked' : status));
  }
  if (url.pathname === '/admin/' || url.pathname === '/admin') {
    return admin ? redirect('https://github.com/' + env.REQUEST_REPOSITORY + '/pulls') : forbidden();
  }
  if (!approved) return url.pathname === '/' || url.pathname.startsWith('/blog/') ? redirect('/request/') : forbidden();
  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    let response: Response;
    try {
      response = await handle(request, env);
    } catch {
      response = html(notice('現在、ページを表示できません。時間をおいてもう一度お試しください。', '/'), 503);
    }
    const result = new Response(request.method === 'HEAD' ? null : response.body, response);
    if (!result.headers.has('Referrer-Policy')) result.headers.set('Referrer-Policy', 'no-referrer');
    for (const [name, value] of Object.entries(headers)) result.headers.set(name, value);
    return result;
  },
};
