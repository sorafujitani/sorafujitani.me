import { createRemoteJWKSet, customFetch, jwtVerify } from 'jose';
import { readerIdentity } from './reader-identity';
import type { Fetcher } from './http';

export function accessVerifier(send: Fetcher) {
  let cached: { issuer: string; keys: ReturnType<typeof createRemoteJWKSet> } | undefined;
  return async (request: Request, issuer: string, audience: string) => {
    const token = request.headers.get('Cf-Access-Jwt-Assertion');
    if (!token || !issuer || !audience) return null;
    try {
      if (cached?.issuer !== issuer) {
        const certs = new URL('/cdn-cgi/access/certs', issuer);
        cached = { issuer, keys: createRemoteJWKSet(certs, { [customFetch]: send }) };
      }
      const { payload } = await jwtVerify(token, cached.keys, {
        algorithms: ['RS256'], issuer, audience, requiredClaims: ['exp', 'email', 'sub'],
      });
      if (payload.type !== 'app' || !payload.sub) return null;
      return await readerIdentity(payload.email);
    } catch {
      return null;
    }
  };
}
