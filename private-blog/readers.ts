import type { D1Database } from '@cloudflare/workers-types';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export type Status = 'pending' | 'approved' | 'denied' | 'revoked';
export const queuePath = '/api/reader-requests';
const githubIssuer = 'https://token.actions.githubusercontent.com';
const githubKeys = createRemoteJWKSet(new URL('/.well-known/jwks', githubIssuer));

interface SyncEnv {
  READERS: D1Database;
  REQUEST_REPOSITORY: string;
  REQUEST_REPOSITORY_ID: string;
}

export async function isSyncJob(request: Request, env: SyncEnv, keys: JWTVerifyGetKey = githubKeys) {
  const authorization = request.headers.get('Authorization');
  if (!authorization?.startsWith('Bearer ') || !env.REQUEST_REPOSITORY_ID) return false;
  try {
    const { payload } = await jwtVerify(authorization.slice(7), keys, {
      algorithms: ['RS256'],
      issuer: githubIssuer,
      audience: new URL(request.url).origin + queuePath,
      requiredClaims: ['exp', 'sub', 'iat'],
      maxTokenAge: '10m',
    });
    return payload.repository_id === env.REQUEST_REPOSITORY_ID &&
      payload.repository === env.REQUEST_REPOSITORY &&
      payload.repository_visibility === 'private' &&
      payload.ref === 'refs/heads/main' &&
      payload.workflow_ref === env.REQUEST_REPOSITORY + '/.github/workflows/requests.yml@refs/heads/main' &&
      (payload.event_name === 'schedule' || payload.event_name === 'workflow_dispatch');
  } catch {
    return false;
  }
}

export function getStatus(db: D1Database, email: string) {
  return db.prepare('SELECT status FROM readers WHERE email = ?').bind(email).first<Status>('status');
}

export function requestAccess(db: D1Database, email: string, message: string) {
  return db.prepare('INSERT INTO readers (email, message) VALUES (?, ?) ON CONFLICT(email) DO NOTHING')
    .bind(email, message).run();
}

export async function pending(db: D1Database, after: number) {
  return db.prepare(
    "SELECT id, email, message FROM readers WHERE status = 'pending' AND id > ? ORDER BY id LIMIT 25"
  ).bind(after).all();
}

export async function recordDecision(db: D1Database, id: number, status: 'approved' | 'denied') {
  // This only updates the application receipt. The deployed list controls actual access.
  await db.prepare(
    "UPDATE readers SET status = ?, message = '', updated_at = unixepoch() WHERE id = ? AND status = 'pending'"
  ).bind(status, id).run();
}

export async function readerId(email: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
