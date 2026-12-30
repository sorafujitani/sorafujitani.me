import { importPKCS8, SignJWT } from 'jose';

export type Status = 'pending' | 'approved' | 'denied' | 'deploying' | 'revoked';
export interface ReaderEnv {
  READER_APP: string;
  REQUEST_REPOSITORY: string;
  REQUEST_REPOSITORY_ID: string;
}

export async function readerId(email: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

class GitHubError extends Error {
  constructor(readonly status: number) {
    super('GitHub HTTP ' + status);
  }
}

async function github<T>(token: string, path: string, method = 'GET', data?: unknown): Promise<T> {
  const response = await fetch('https://api.github.com' + path, {
    method,
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'private-blog-readers',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new GitHubError(response.status);
  }
  return response.json() as Promise<T>;
}

async function installationToken(env: ReaderEnv, write: boolean) {
  const { clientId, privateKey } = JSON.parse(env.READER_APP);
  const now = Math.floor(Date.now() / 1000);
  const jwt = await new SignJWT().setProtectedHeader({ alg: 'RS256' })
    .setIssuedAt(now - 60).setExpirationTime(now + 300).setIssuer(clientId)
    .sign(await importPKCS8(privateKey, 'RS256'));
  const installation = await github<{ id: number; repository_selection: string }>(
    jwt, '/repos/' + env.REQUEST_REPOSITORY + '/installation',
  );
  if (installation.repository_selection !== 'selected') throw new Error('Limit the app to the private repository');
  const access = write ? 'write' : 'read';
  const ticket = await github<{ token: string }>(jwt, '/app/installations/' + installation.id + '/access_tokens', 'POST', {
    repository_ids: [Number(env.REQUEST_REPOSITORY_ID)],
    permissions: { contents: access, pull_requests: access },
  });
  return ticket.token;
}

interface Pull {
  number: number;
  state: 'open' | 'closed';
  merged_at: string | null;
}

interface ReaderResult {
  status: Status | null;
  createdPull?: number;
}

export async function readerRequest(env: ReaderEnv, email: string, message?: string): Promise<ReaderResult> {
  const token = await installationToken(env, message !== undefined);
  const repo = '/repos/' + env.REQUEST_REPOSITORY;
  const id = await readerId(email);
  const file = 'readers/' + id + '.json';
  const branch = 'readers/' + id;
  const head = env.REQUEST_REPOSITORY.split('/')[0] + ':' + branch;
  const query = new URLSearchParams({ base: 'main', head, state: 'all', per_page: '1' });
  const pull = async () => (await github<Pull[]>(token, repo + '/pulls?' + query))[0];

  async function lookup<T>(path: string) {
    try {
      return await github<T>(token, repo + path);
    } catch (error) {
      if (error instanceof GitHubError && error.status === 404) return null;
      throw error;
    }
  }

  async function status(pr: Pull): Promise<Status> {
    if (pr.state === 'open') return 'pending';
    if (!pr.merged_at) return 'denied';
    // The deployed allowlist is checked first. A merged PR alone never grants access.
    return await lookup('/contents/' + file + '?ref=main') ? 'deploying' : 'revoked';
  }

  const existing = await pull();
  if (existing) return { status: await status(existing) };
  if (message === undefined) return { status: null };
  if (await lookup('/contents/' + file + '?ref=main')) return { status: 'deploying' };

  try {
    // Reuse a partially created branch when the previous submission was interrupted.
    if (!await lookup('/git/ref/heads/' + branch)) {
      const base = await github<{ object: { sha: string } }>(token, repo + '/git/ref/heads/main');
      await github(token, repo + '/git/refs', 'POST', { ref: 'refs/heads/' + branch, sha: base.object.sha });
    }
    const bytes = new TextEncoder().encode(JSON.stringify({ email }, null, 2) + '\n');
    const content = btoa(String.fromCharCode(...bytes));
    const previous = await lookup<{ content: string }>('/contents/' + file + '?ref=' + branch);
    if (!previous) {
      await github(token, repo + '/contents/' + file, 'PUT', { message: 'Add private blog reader', content, branch });
    } else if (previous.content.replace(/\s/g, '') !== content) {
      throw new Error('Unexpected reader file');
    }
    const diff = await github<{ files: { filename: string; status: string }[] }>(token, repo + '/compare/main...' + branch);
    if (diff.files.length !== 1 || diff.files[0].status !== 'added' || diff.files[0].filename !== file) {
      throw new Error('Unexpected changes on the request branch');
    }
    const note = message.replace(/\r\n?/g, '\n').split('\n').map(line => '    ' + line).join('\n');
    const body = [
      'Google で本人確認済みの読者から閲覧申請が届きました。メールアドレスは Files changed で確認できます。',
      message && '申請者からのメッセージ\n\n' + note,
      '承認する場合は Merge、拒否する場合はマージせず Close してください。',
    ].filter(Boolean).join('\n\n');
    const pr = await github<Pull>(token, repo + '/pulls', 'POST', {
      title: '閲覧申請 ' + id.slice(0, 8), head: branch, base: 'main', body,
    });
    return { status: 'pending', createdPull: pr.number };
  } catch (error) {
    // Another submission may have won a race to create the same branch or PR.
    if (error instanceof GitHubError && [409, 422].includes(error.status)) {
      const concurrent = await pull();
      if (concurrent) return { status: await status(concurrent) };
    }
    throw error;
  }
}
