import { openRepository, type RepositoryConfig } from './github';
import { html, type Context, type Fetcher } from './http';
import type { Reader } from './reader-identity';
import { readerRequest } from './readers';
import { notificationSender, siteDomain } from './site';
import { notice, readerPage } from './views';

export interface RequestEnv extends RepositoryConfig {
  READER_APP?: string;
  BLOG_ADMIN_EMAIL: string;
  REQUEST_LIMIT: { limit(options: { key: string }): Promise<{ success: boolean }> };
  NOTIFICATIONS: { send(message: { from: string; to: string; subject: string; text: string }): Promise<unknown> };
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

async function notifyOwner(env: RequestEnv, number: number) {
  const url = `https://github.com/${env.REQUEST_REPOSITORY}/pull/${number}`;
  try {
    await env.NOTIFICATIONS.send({
      from: notificationSender,
      to: env.BLOG_ADMIN_EMAIL,
      subject: `[${siteDomain}] 閲覧申請 #${number}`,
      text: [
        `${siteDomain} に新しい閲覧申請が届きました。`,
        `申請者とメッセージを非公開 PR で確認してください。\n${url}`,
        '承認する場合は Merge、拒否する場合はマージせず Close してください。',
      ].join('\n\n'),
    });
  } catch (error) {
    // The PR already exists. Never turn a delivery error into a failed application.
    const code = error instanceof Error && 'code' in error ? error.code : 'unknown';
    console.error('Reader notification failed', { number, code });
  }
}

export async function handleApplication(request: Request, reader: Reader, env: RequestEnv, ctx: Context, send: Fetcher) {
  if (!env.READER_APP) return html(notice('現在、閲覧申請の受付を停止しています。', '/request/'), 503);
  let message: string | undefined;
  if (request.method === 'POST') {
    const form = await readForm(request);
    if (!form) return new Response('Payload too large', { status: 413 });
    message = form.get('message')?.trim() ?? '';
    if (message.length > 200) return html(notice('メッセージは200文字以内で入力してください。', '/request/'), 400);
    if (!(await env.REQUEST_LIMIT.limit({ key: reader.id })).success) {
      const response = html(notice('送信が続いています。1分ほど待ってから申請状況をご確認ください。', '/request/'), 429);
      response.headers.set('Retry-After', '60');
      return response;
    }
  }

  try {
    const repo = await openRepository(env, env.READER_APP, message === undefined ? 'read' : 'write', send);
    const { status, createdPull } = await readerRequest(repo, reader, message);
    if (createdPull !== undefined) ctx.waitUntil(notifyOwner(env, createdPull));
    return html(readerPage(reader.email, status));
  } catch {
    if (message !== undefined) return html(readerPage(reader.email, null, message), 503);
    return html(notice('申請状況を確認できませんでした。時間をおいてもう一度お試しください。', '/request/'), 503);
  }
}
