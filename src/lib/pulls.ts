import {
  GITHUB_USERNAME, PULLS_FEATURED_REPOS, PULLS_HIDDEN_ISSUE_REPOS, PULLS_HIDDEN_REPOS,
  PULLS_OWN_REPOS, PULLS_SINCE,
} from './constants';

export interface GitHubItem {
  id: number;
  html_url: string;
  title: string;
  number: number;
  created_at: string;
  state: string;
  pull_request?: { merged_at?: string | null };
}

export interface Contribution {
  repo: string;
  url: string;
  title: string;
  number: number;
  status: 'merged' | 'open' | 'issue' | 'closed';
}

const hidden = new Set(PULLS_HIDDEN_REPOS.map(repo => repo.toLowerCase()));
const hiddenIssues = new Set(PULLS_HIDDEN_ISSUE_REPOS.map(repo => repo.toLowerCase()));

export function contributions(items: GitHubItem[]): Contribution[] {
  const seen = new Set<number>();
  const result: Contribution[] = [];
  for (const item of items.toSorted((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))) {
    const repo = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(?:pull|issues)\/\d+\/?$/.exec(item.html_url)?.[1];
    if (!repo || seen.has(item.id) || hidden.has(repo.toLowerCase())) continue;
    seen.add(item.id);
    const pull = item.pull_request;
    if (!pull && (repo.toLowerCase().startsWith(GITHUB_USERNAME + '/') || hiddenIssues.has(repo.toLowerCase()))) continue;
    if (pull && !pull.merged_at && item.state !== 'open') continue;
    const status = pull ? (pull.merged_at ? 'merged' : 'open') : (item.state === 'open' ? 'issue' : 'closed');
    result.push({ repo, status, url: item.html_url, title: item.title, number: item.number });
  }
  return result;
}

export function repoFilters(items: Contribution[]) {
  const external = new Set(PULLS_FEATURED_REPOS);
  for (const { repo } of items) {
    if (!repo.startsWith(GITHUB_USERNAME + '/')) external.add(repo);
  }
  return [...PULLS_OWN_REPOS, ...[...external].sort((a, b) => a.localeCompare(b))];
}

interface Results {
  total_count: number;
  items: GitHubItem[];
}

type Search = (url: string) => Promise<Results>;

export async function loadContributions(search: Search) {
  async function pages(type: 'pr' | 'issue') {
    const query = `type:${type}+author:${GITHUB_USERNAME}+is:public+created:>=${PULLS_SINCE}`
      + (type === 'issue' ? `+-user:${GITHUB_USERNAME}` : '');
    const items: GitHubItem[] = [];
    let last = 1;
    for (let page = 1; page <= last; page++) {
      const data = await search(`https://api.github.com/search/issues?q=${query}&sort=created&order=desc&per_page=100&page=${page}`);
      if (page === 1) last = Math.min(10, Math.ceil(data.total_count / 100));
      items.push(...data.items);
    }
    return items;
  }
  const [prs, issues] = await Promise.all([pages('pr'), pages('issue')]);
  return contributions([...prs, ...issues]);
}
