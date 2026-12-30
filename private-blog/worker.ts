import type { D1Database } from '@cloudflare/workers-types';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { choices, decide, getStatus, listReaders, requestAccess, statuses } from './readers';
import { adminPage, notice, readerPage } from './views';

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  ACCESS_ISSUER: string;
  ACCESS_AUD: string;
  BLOG_ADMIN_EMAIL: string;
  READERS: D1Database;
}

let keys: ReturnType<typeof createRemoteJWKSet> | undefined;

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

async function identity(request: Request, env: Env) {
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token || !env.ACCESS_ISSUER || !env.ACCESS_AUD) return null;
  try {
    keys ??= createRemoteJWKSet(new URL('/cdn-cgi/access/certs', env.ACCESS_ISSUER));
    const { payload } = await jwtVerify(token, keys, {
      algorithms: ['RS256'],
      issuer: env.ACCESS_ISSUER,
      audience: env.ACCESS_AUD,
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

async function handle(request: Request, env: Env, email: string) {
  const url = new URL(request.url);
  const admin = email === env.BLOG_ADMIN_EMAIL;
  const isAdminPage = url.pathname === '/admin/' || url.pathname === '/admin';
  const isRequestPage = url.pathname === '/request/' || url.pathname === '/request';
  if (isAdminPage && !admin) return forbidden();

  if (request.method === 'POST') {
    if (request.headers.get('Origin') !== url.origin ||
        request.headers.get('Content-Type')?.split(';')[0] !== 'application/x-www-form-urlencoded') {
      return forbidden();
    }
    if (!isAdminPage && !isRequestPage) return forbidden();
    const form = await readForm(request);
    if (!form) return new Response('Payload too large', { status: 413 });
    if (isRequestPage) {
      if (admin) return redirect('/admin/');
      const message = form.get('message')?.trim() ?? '';
      if (message.length > 200) return html(notice('メッセージは200文字以内で入力してください。', '/request/'), 400);
      await requestAccess(env.READERS, email, message);
      return redirect('/request/');
    }
    const id = Number(form.get('id'));
    const revision = Number(form.get('revision') ?? NaN);
    const from = statuses.find(s => s === form.get('from'));
    const to = from && choices(from).find(s => s === form.get('to'));
    if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(revision) || revision < 0 || !from || !to) {
      return html(notice('申請の操作を確認できませんでした。', '/admin/'), 400);
    }
    if (!await decide(env.READERS, id, revision, from, to)) {
      return html(notice('この申請の状態は変更されています。最新の情報を確認してください。', '/admin/'), 409);
    }
    return redirect('/admin/?status=' + from + '&result=' + to);
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405 });
  }
  if (isAdminPage) {
    const status = statuses.find(s => s === url.searchParams.get('status')) ?? 'pending';
    const page = Number(url.searchParams.get('page')) || 1;
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000) return redirect('/admin/');
    const readers = await listReaders(env.READERS, status, page);
    return html(adminPage(status, readers, page, url.searchParams.get('result')));
  }

  if (!admin) {
    const status = await getStatus(env.READERS, email);
    if (isRequestPage) return html(readerPage(email, status));
    if (status !== 'approved') {
      return url.pathname === '/' || url.pathname.startsWith('/blog/') ? redirect('/request/') : forbidden();
    }
  } else if (isRequestPage) {
    return redirect('/admin/');
  }
  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const email = await identity(request, env);
    let response: Response;
    try {
      response = email ? await handle(request, env, email) : forbidden();
    } catch {
      response = html(notice('現在、ページを表示できません。時間をおいてもう一度お試しください。', '/'), 503);
    }
    const result = new Response(request.method === 'HEAD' ? null : response.body, response);
    if (!result.headers.has('Referrer-Policy')) result.headers.set('Referrer-Policy', 'no-referrer');
    for (const [name, value] of Object.entries(headers)) result.headers.set(name, value);
    return result;
  },
};
