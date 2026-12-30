import { GitHubError, type Repository } from './github';
import type { Reader } from './reader-identity';

export type Status = 'pending' | 'approved' | 'denied' | 'deploying' | 'revoked';

interface Pull {
  number: number;
  state: 'open' | 'closed';
  merged_at: string | null;
}

interface ReaderResult {
  status: Status | null;
  createdPull?: number;
}

async function ensureBranch(repo: Repository, branch: string, email: string) {
  // A previous submission may have stopped after creating the branch or file.
  if (!await repo.lookup('/git/ref/heads/' + branch)) {
    const base = await repo.get<{ object: { sha: string } }>('/git/ref/heads/main');
    await repo.write('POST', '/git/refs', { ref: 'refs/heads/' + branch, sha: base.object.sha });
  }
  const file = branch + '.json';
  const bytes = new TextEncoder().encode(JSON.stringify({ email }, null, 2) + '\n');
  const content = btoa(String.fromCharCode(...bytes));
  const previous = await repo.lookup<{ content: string }>('/contents/' + file + '?ref=' + branch);
  if (!previous) {
    await repo.write('PUT', '/contents/' + file, { message: 'Add private blog reader', content, branch });
  } else if (previous.content.replace(/\s/g, '') !== content) {
    throw new Error('Unexpected reader file');
  }
  const { files } = await repo.get<{ files: { filename: string; status: string }[] }>('/compare/main...' + branch);
  if (files.length !== 1 || files[0].status !== 'added' || files[0].filename !== file) {
    throw new Error('Unexpected changes on the request branch');
  }
}

function pullBody(message: string) {
  const note = message.replace(/\r\n?/g, '\n').split('\n').map(line => '    ' + line).join('\n');
  return [
    'Google で本人確認済みの読者から閲覧申請が届きました。メールアドレスは Files changed で確認できます。',
    message && '申請者からのメッセージ\n\n' + note,
    '承認する場合は Merge、拒否する場合はマージせず Close してください。',
  ].filter(Boolean).join('\n\n');
}

export async function readerRequest(repo: Repository, reader: Reader, message?: string): Promise<ReaderResult> {
  const branch = 'readers/' + reader.id;
  const query = new URLSearchParams({ base: 'main', head: repo.owner + ':' + branch, state: 'all', per_page: '1' });
  const pull = async () => (await repo.get<Pull[]>('/pulls?' + query))[0];
  const onMain = () => repo.lookup('/contents/' + branch + '.json?ref=main');

  async function status(pr: Pull): Promise<Status> {
    if (pr.state === 'open') return 'pending';
    if (!pr.merged_at) return 'denied';
    // A merge alone never grants access. Only the deployed allowlist does.
    return await onMain() ? 'deploying' : 'revoked';
  }

  const existing = await pull();
  if (existing) return { status: await status(existing) };
  if (message === undefined) return { status: null };
  if (await onMain()) return { status: 'deploying' };

  try {
    await ensureBranch(repo, branch, reader.email);
    const pr = await repo.write<Pull>('POST', '/pulls', {
      title: '閲覧申請 ' + reader.id.slice(0, 8), head: branch, base: 'main', body: pullBody(message),
    });
    return { status: 'pending', createdPull: pr.number };
  } catch (error) {
    if (error instanceof GitHubError && [409, 422].includes(error.status)) {
      const concurrent = await pull();
      if (concurrent) return { status: await status(concurrent) };
    }
    throw error;
  }
}
