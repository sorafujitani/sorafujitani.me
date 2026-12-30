import { expect, mock } from 'bun:test';
import { jwtVerify } from 'jose';

export function githubFixture(branch: string, publicKey: CryptoKey) {
  const file = branch + '.json';
  const state = {
    branchCreated: false, content: '', mergedFile: false, attempts: 0, note: '',
    pull: undefined as { state: string; merged_at: string | null } | undefined,
    failure: 0, extraPermissions: false, unexpectedChange: false,
  };
  const send = mock(async (input: string, init: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    expect(url.origin).toBe('https://api.github.com');
    expect(request.redirect).toBe('manual');
    const path = url.pathname;
    const authorization = request.headers.get('Authorization')!;
    if (path.endsWith('/installation') || path.endsWith('/access_tokens')) {
      const { payload } = await jwtVerify(authorization.slice(7), publicKey, { issuer: 'test-app', algorithms: ['RS256'] });
      expect(payload.exp! - payload.iat!).toBeLessThanOrEqual(600);
      if (path === '/repos/test/private-blog/installation') {
        return Response.json({ id: 17, repository_selection: state.extraPermissions ? 'all' : 'selected' });
      }
      expect(path).toBe('/app/installations/17/access_tokens');
      const grant = await request.json();
      const access = grant.permissions.contents;
      expect(grant).toEqual({ repository_ids: [42], permissions: { contents: access, pull_requests: access } });
      return Response.json({ token: access });
    }
    expect(path.startsWith('/repos/test/private-blog/')).toBe(true);
    const route = path.slice('/repos/test/private-blog'.length);
    if (request.method !== 'GET') expect(authorization).toBe('Bearer write');
    const missing = () => new Response(null, { status: 404 });
    if (route === '/pulls' && request.method === 'GET') {
      expect(url.searchParams.get('head')).toBe('test:' + branch);
      expect(url.searchParams.get('base')).toBe('main');
      expect(url.searchParams.get('state')).toBe('all');
      return Response.json(state.pull ? [state.pull] : []);
    }
    if (route === '/git/ref/heads/main') return Response.json({ object: { sha: 'main-commit' } });
    if (route === '/git/ref/heads/' + branch) return state.branchCreated ? Response.json({}) : missing();
    if (route === '/git/refs') {
      expect(await request.json()).toEqual({ ref: 'refs/heads/' + branch, sha: 'main-commit' });
      expect(state.branchCreated).toBe(false);
      state.branchCreated = true;
      return Response.json({});
    }
    if (route === '/contents/' + file) {
      if (request.method === 'GET') {
        if (url.searchParams.get('ref') === 'main') return state.mergedFile ? Response.json({ content: state.content }) : missing();
        expect(url.searchParams.get('ref')).toBe(branch);
        return state.content ? Response.json({ content: state.content }) : missing();
      }
      expect(request.method).toBe('PUT');
      expect(state.content).toBe('');
      const data = await request.json();
      expect(data.branch).toBe(branch);
      state.content = data.content;
      return Response.json({});
    }
    if (route === '/compare/main...' + branch) {
      return Response.json({ files: [{ filename: state.unexpectedChange ? 'posts/example.md' : file, status: 'added' }] });
    }
    expect(route).toBe('/pulls');
    expect(request.method).toBe('POST');
    const data = await request.json();
    expect(data.head).toBe(branch);
    expect(data.base).toBe('main');
    state.note = data.body;
    state.attempts++;
    if (state.failure !== 503) state.pull = { state: 'open', merged_at: null };
    return state.failure ? new Response('Internal GitHub details', { status: state.failure }) : Response.json({ ...state.pull, number: 73 }, { status: 201 });
  });
  return { state, send };
}
