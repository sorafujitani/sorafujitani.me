import { createRemoteJWKSet, jwtVerify } from 'jose';
import { readerId, readerRequest, type ReaderEnv } from './readers';
import { notice, readerPage } from './views';

interface Env extends Omit<ReaderEnv, 'READER_APP'> {
  READER_APP?: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
  ACCESS_ISSUER: string;
  ACCESS_AUD: string;
  BLOG_ADMIN_EMAIL: string;
  REQUEST_AUD: string;
  READER_IDS: string;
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
    const email = payload.email.trim().toLowerCase();
    return email.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) ? email : null;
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

async function handle(request: Request, env: Env) {
  const url = new URL(request.url);
  const applying = url.pathname === '/request/' || url.pathname === '/request';
  const email = await identity(request, env, applying ? env.REQUEST_AUD : env.ACCESS_AUD);
  if (!email) return forbidden();

  const admin = email === env.BLOG_ADMIN_EMAIL;
  const approved = admin || env.READER_IDS.split(',').includes(await readerId(email));
  if (request.method === 'POST' && (!applying || request.headers.get('Origin') !== url.origin ||
      request.headers.get('Content-Type')?.split(';')[0] !== 'application/x-www-form-urlencoded')) {
    return forbidden();
  }
  if (!['GET', 'HEAD', 'POST'].includes(request.method)) {
    return new Response(null, { status: 405 });
  }
  if (applying) {
    if (approved) {
      // Avoid a redirect loop if Access still denies the reader during group synchronization.
      if (url.searchParams.get('kid') === env.ACCESS_AUD) return html(readerPage(email, 'approved'));
      return redirect('/');
    }
    const { READER_APP, REQUEST_REPOSITORY, REQUEST_REPOSITORY_ID } = env;
    if (!READER_APP) return html(notice('現在、閲覧申請の受付を停止しています。', '/request/'), 503);
    let message: string | undefined;
    if (request.method === 'POST') {
      const form = await readForm(request);
      if (!form) return new Response('Payload too large', { status: 413 });
      message = form.get('message')?.trim() ?? '';
      if (message.length > 200) return html(notice('メッセージは200文字以内で入力してください。', '/request/'), 400);
    }
    try {
      const status = await readerRequest({ READER_APP, REQUEST_REPOSITORY, REQUEST_REPOSITORY_ID }, email, message);
      return html(readerPage(email, status));
    } catch {
      if (message !== undefined) return html(readerPage(email, null, message), 503);
      return html(notice('申請状況を確認できませんでした。時間をおいてもう一度お試しください。', '/request/'), 503);
    }
  }
  if (url.pathname === '/admin/' || url.pathname === '/admin') {
    return admin ? redirect('https://github.com/' + env.REQUEST_REPOSITORY + '/pulls') : forbidden();
  }
  if (!approved) return url.pathname === '/' || url.pathname.startsWith('/blog/') ? redirect('/request/') : forbidden();
  if (url.pathname === '/account/' || url.pathname === '/account') {
    return admin ? redirect('/admin/') : html(readerPage(email, 'approved'));
  }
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
