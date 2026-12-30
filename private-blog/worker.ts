import { createRemoteJWKSet, jwtVerify } from 'jose';

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  ACCESS_ISSUER: string;
  ACCESS_AUD: string;
}

let keys: ReturnType<typeof createRemoteJWKSet> | undefined;

const headers = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
};

function forbidden() {
  return new Response('Forbidden', { status: 403, headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const token = request.headers.get('Cf-Access-Jwt-Assertion');
    if (!token || !env.ACCESS_ISSUER || !env.ACCESS_AUD) {
      return forbidden();
    }

    // Access owns the allowlist. Only accept a signed user session for this application.
    try {
      keys ??= createRemoteJWKSet(new URL('/cdn-cgi/access/certs', env.ACCESS_ISSUER));
      const { payload } = await jwtVerify(token, keys, {
        algorithms: ['RS256'],
        issuer: env.ACCESS_ISSUER,
        audience: env.ACCESS_AUD,
        requiredClaims: ['exp', 'email'],
      });
      if (typeof payload.email !== 'string' || !payload.email) {
        return forbidden();
      }
    } catch {
      return forbidden();
    }

    const asset = await env.ASSETS.fetch(request);
    const response = new Response(asset.body, asset);
    for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
    return response;
  },
};
