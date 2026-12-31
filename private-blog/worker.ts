import { accessVerifier } from './access';
import { handleApplication, type RequestEnv } from './application';
import { forbidden, html, privateResponse, redirect, type Context, type Fetcher } from './http';
import { notice, readerPage } from './views';

interface Env extends RequestEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
  ACCESS_ISSUER: string;
  ACCESS_AUD: string;
  REQUEST_AUD: string;
  READER_IDS: string;
}

export function createWorker(send: Fetcher, previews: ReadonlySet<string>) {
  const verify = accessVerifier(send);

  async function handle(request: Request, env: Env, ctx: Context) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path.startsWith('/blog/') || path.startsWith('/og/')) {
      if (request.method !== 'GET' && request.method !== 'HEAD') return forbidden();
      if (previews.has(path)) return env.ASSETS.fetch(request);
      if (previews.has(path + '/')) return redirect(path + '/');
      return new Response('Not found', { status: 404 });
    }

    const applying = path === '/request/' || path === '/request';
    const reader = await verify(request, env.ACCESS_ISSUER, applying ? env.REQUEST_AUD : env.ACCESS_AUD);
    if (!reader) return forbidden();

    if (request.method === 'POST') {
      if (!applying || request.headers.get('Origin') !== url.origin ||
          request.headers.get('Content-Type')?.split(';')[0] !== 'application/x-www-form-urlencoded') {
        return forbidden();
      }
    } else if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405 });
    }

    const admin = reader.email === env.BLOG_ADMIN_EMAIL;
    const approved = admin || env.READER_IDS.split(',').includes(reader.id);
    if (applying) {
      if (!approved) return handleApplication(request, reader, env, ctx, send);
      // Avoid a redirect loop while the Access group is still synchronizing.
      if (url.searchParams.get('kid') === env.ACCESS_AUD) return html(readerPage(reader.email, 'approved'));
      return redirect('/');
    }
    if (path === '/admin/' || path === '/admin') {
      return admin ? redirect('https://github.com/' + env.REQUEST_REPOSITORY + '/pulls') : forbidden();
    }
    if (!approved) return path === '/' || path.startsWith('/read/') ? redirect('/request/') : forbidden();
    if (path === '/account/' || path === '/account') {
      return admin ? redirect('/admin/') : html(readerPage(reader.email, 'approved'));
    }
    return env.ASSETS.fetch(request);
  }

  return {
    async fetch(request: Request, env: Env, ctx: Context): Promise<Response> {
      try {
        return privateResponse(request, await handle(request, env, ctx));
      } catch {
        return privateResponse(request, html(notice('現在、ページを表示できません。時間をおいてもう一度お試しください。', '/'), 503));
      }
    },
  };
}

declare const __PREVIEW_PATHS__: string[];
const previews = new Set<string>(typeof __PREVIEW_PATHS__ === 'undefined' ? [] : __PREVIEW_PATHS__);
export default createWorker((url, init) => fetch(url, init), previews);
