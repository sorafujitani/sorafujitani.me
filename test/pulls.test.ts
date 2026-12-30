import { expect, test } from 'bun:test';
import { contributions, loadContributions, repoFilters, type GitHubItem } from '../src/lib/pulls';

function item(id: number, repo: string, state = 'open'): GitHubItem {
  return {
    id, state, number: id, title: 'Example', html_url: `https://github.com/${repo}/issues/${id}`,
    created_at: `2026-01-0${id}`,
  };
}

test('filter and order contributions, preserving closed issues and merged PRs', () => {
  const open = item(1, 'other/project');
  const merged = { ...item(2, 'nikic/PHP-Parser', 'closed'), pull_request: { merged_at: '2026-01-03' } };
  const items = contributions([
    open, merged, open, item(3, 'other/project', 'closed'),
    item(4, 'nikic/php-parser'), item(5, 'sorafujitani/rfmt'),
    { ...item(6, 'sorafujitani/sorafujitani.me'), pull_request: {} },
    { ...item(7, 'other/project', 'closed'), pull_request: {} },
    { ...item(8, 'other/project'), html_url: 'https://example.org/other/project' },
  ]);
  expect(items.map(item => item.status)).toEqual(['closed', 'merged', 'issue']);
  expect(repoFilters(items).filter(repo => repo === 'other/project')).toHaveLength(1);
});

test('requests all PR and issue pages independently and caps each search at ten pages', async () => {
  const queries: string[] = [];
  const result = await loadContributions(async url => {
    const query = new URL(url).searchParams;
    const pr = query.get('q')!.startsWith('type:pr');
    queries.push(query.get('q')!);
    return {
      total_count: pr ? 1200 : 101,
      items: !pr && query.get('page') === '2' ? [item(1, 'other/second')] : [],
    };
  });
  expect(queries.filter(q => q.includes('-user:'))).toHaveLength(2);
  expect(queries).toHaveLength(12);
  expect(result[0].repo).toBe('other/second');
});
