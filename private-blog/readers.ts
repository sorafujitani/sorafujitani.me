import type { D1Database } from '@cloudflare/workers-types';

export const statuses = ['pending', 'approved', 'denied', 'revoked'] as const;
export type Status = typeof statuses[number];

export interface Reader {
  id: number;
  email: string;
  message: string;
  status: Status;
  requested_at: number;
  updated_at: number;
  revision: number;
}

export const pageSize = 25;

export function getStatus(db: D1Database, email: string) {
  return db.prepare('SELECT status FROM readers WHERE email = ?').bind(email).first<Status>('status');
}

export function requestAccess(db: D1Database, email: string, message: string) {
  return db.prepare('INSERT INTO readers (email, message) VALUES (?, ?) ON CONFLICT(email) DO NOTHING')
    .bind(email, message).run();
}

export async function listReaders(db: D1Database, status: Status, page: number) {
  const { results } = await db.prepare(
    'SELECT * FROM readers WHERE status = ? ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?'
  ).bind(status, pageSize + 1, (page - 1) * pageSize).all<Reader>();
  return { items: results.slice(0, pageSize), hasMore: results.length > pageSize };
}

export function choices(status: Status) {
  switch (status) {
    case 'pending': return ['approved', 'denied'] as const;
    case 'approved': return ['revoked'] as const;
    case 'denied':
    case 'revoked': return ['approved'] as const;
  }
}

export async function decide(db: D1Database, id: number, revision: number, from: Status, to: Status) {
  // Another tab may have changed this reader since the form was rendered.
  const result = await db.prepare(
    `UPDATE readers SET status = ?, updated_at = unixepoch(), revision = revision + 1
     WHERE id = ? AND status = ? AND revision = ?`
  ).bind(to, id, from, revision).run();
  return result.meta.changes === 1;
}
