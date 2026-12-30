import { importPKCS8, SignJWT } from 'jose';
import type { Fetcher } from './http';

export interface RepositoryConfig {
  REQUEST_REPOSITORY: string;
  REQUEST_REPOSITORY_ID: string;
}

export class GitHubError extends Error {
  constructor(readonly status: number) {
    super('GitHub HTTP ' + status);
  }
}

export async function openRepository(env: RepositoryConfig, secret: string, access: 'read' | 'write', send: Fetcher) {
  const repo = '/repos/' + env.REQUEST_REPOSITORY;

  async function api<T>(token: string, path: string, method = 'GET', data?: unknown): Promise<T> {
    const response = await send('https://api.github.com' + path, {
      method, redirect: 'manual', signal: AbortSignal.timeout(10_000),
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

  const { clientId, privateKey } = JSON.parse(secret);
  const now = Math.floor(Date.now() / 1000);
  const jwt = await new SignJWT().setProtectedHeader({ alg: 'RS256' })
    .setIssuedAt(now - 60).setExpirationTime(now + 300).setIssuer(clientId)
    .sign(await importPKCS8(privateKey, 'RS256'));
  const installation = await api<{ id: number; repository_selection: string }>(jwt, repo + '/installation');
  if (installation.repository_selection !== 'selected') throw new Error('Limit the app to the private repository');
  const { token } = await api<{ token: string }>(jwt, '/app/installations/' + installation.id + '/access_tokens', 'POST', {
    repository_ids: [Number(env.REQUEST_REPOSITORY_ID)],
    permissions: { contents: access, pull_requests: access },
  });

  return {
    owner: env.REQUEST_REPOSITORY.split('/')[0],
    get<T>(path: string) {
      return api<T>(token, repo + path);
    },
    async lookup<T>(path: string) {
      try {
        return await api<T>(token, repo + path);
      } catch (error) {
        if (error instanceof GitHubError && error.status === 404) return null;
        throw error;
      }
    },
    write<T>(method: 'POST' | 'PUT', path: string, data: unknown) {
      return api<T>(token, repo + path, method, data);
    },
  };
}

export type Repository = Awaited<ReturnType<typeof openRepository>>;
