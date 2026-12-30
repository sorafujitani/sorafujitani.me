export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export interface Context {
  waitUntil(promise: Promise<unknown>): void;
}

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

export function redirect(location: string) {
  return new Response(null, { status: 303, headers: { Location: location } });
}

export function html(body: string, status = 200) {
  // With no-referrer, browsers can send Origin: null on same-site form posts.
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Referrer-Policy': 'same-origin' },
  });
}

export function forbidden() {
  return new Response('Forbidden', { status: 403 });
}

export function privateResponse(request: Request, response: Response) {
  const result = new Response(request.method === 'HEAD' ? null : response.body, response);
  if (!result.headers.has('Referrer-Policy')) result.headers.set('Referrer-Policy', 'no-referrer');
  for (const [name, value] of Object.entries(headers)) result.headers.set(name, value);
  return result;
}
