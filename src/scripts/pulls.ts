import { loadContributions, repoFilters, type Contribution } from '../lib/pulls';

const perPage = 16;
const cacheTTL = 5 * 60 * 1000;
const loading = document.getElementById('pulls-loading')!;
const error = document.getElementById('pulls-error')!;
const list = document.getElementById('pulls-list')!;
const pagination = document.getElementById('pulls-pagination')!;
const filters = document.getElementById('repos-filter')!;
const template = document.querySelector<HTMLTemplateElement>('#pull-card')!;

async function cachedSearch(url: string) {
  try {
    const raw = sessionStorage.getItem(url);
    if (raw) {
      const entry = JSON.parse(raw);
      if (Date.now() - entry.ts < cacheTTL && Array.isArray(entry.data?.items)) return entry.data;
    }
  } catch { /* Storage may be disabled. */ }

  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (response.status === 403 || response.status === 429) throw new Error('rate_limit');
  if (!response.ok) throw new Error(response.statusText);
  const data = await response.json();
  try {
    sessionStorage.setItem(url, JSON.stringify({ data, ts: Date.now() }));
  } catch { /* Storage is optional. */ }
  return data;
}

function avatar(repo: string) {
  return `https://github.com/${repo.split('/')[0]}.png?size=40`;
}

function renderCard({ repo, title, url, number, status }: Contribution) {
  const card = template.content.cloneNode(true) as DocumentFragment;
  const image = card.querySelector('img')!;
  image.src = avatar(repo);
  image.alt = repo.split('/')[0];
  const source = card.querySelector<HTMLAnchorElement>('.pr-repo')!;
  source.href = 'https://github.com/' + repo;
  source.textContent = repo;
  const badge = card.querySelector('.pr-badge')!;
  badge.classList.add('pr-badge--' + status);
  badge.textContent = status[0].toUpperCase() + status.slice(1);
  const link = card.querySelector<HTMLAnchorElement>('.pr-title')!;
  link.href = url;
  link.prepend(title + ' ');
  link.querySelector('.pr-number')!.textContent = '#' + number;
  return card;
}

function render(items: Contribution[]) {
  function showPage(filtered: Contribution[], page: number) {
    const start = (page - 1) * perPage;
    list.replaceChildren(...filtered.slice(start, start + perPage).map(renderCard));
    const count = Math.ceil(filtered.length / perPage);
    pagination.replaceChildren();
    pagination.style.display = count > 1 ? '' : 'none';
    for (let i = 1; i <= count; i++) {
      const button = document.createElement('button');
      button.className = 'pagination-btn';
      button.classList.toggle('active', page === i);
      button.textContent = String(i);
      button.addEventListener('click', () => showPage(filtered, i));
      pagination.append(button);
    }
    if (page > 1) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  filters.replaceChildren();
  for (const repo of ['', ...repoFilters(items)]) {
    const button = document.createElement('button');
    button.className = 'repo-filter-btn';
    button.classList.toggle('active', !repo);
    button.dataset.repo = repo;
    if (repo) {
      const icon = new Image(16, 16);
      icon.className = 'repo-filter-icon';
      icon.loading = 'lazy';
      icon.alt = '';
      icon.src = avatar(repo);
      button.append(icon);
    }
    button.append(repo || 'All');
    button.addEventListener('click', () => {
      filters.querySelector('.active')?.classList.remove('active');
      button.classList.add('active');
      showPage(repo ? items.filter(item => item.repo === repo) : items, 1);
    });
    filters.append(button);
  }
  showPage(items, 1);
  filters.style.display = list.style.display = '';
}

async function load() {
  loading.style.display = '';
  error.style.display = 'none';
  try {
    render(await loadContributions(cachedSearch));
  } catch (cause) {
    error.querySelector('p')!.textContent = cause instanceof Error && cause.message === 'rate_limit'
      ? 'API rate limit exceeded. Please wait a moment.'
      : 'Failed to load pull requests.';
    error.style.display = '';
  } finally {
    loading.style.display = 'none';
  }
}

document.getElementById('retry-btn')!.addEventListener('click', load);
void load();
