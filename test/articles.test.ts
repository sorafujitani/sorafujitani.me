import { expect, test } from 'bun:test';
import { articleIndex, listed, matchesSearch, postPath, searchEntry } from '../src/lib/articles';
import { externalPosts } from '../src/lib/feeds';

const first = new Date('2026-01-01');
const base = { title: 'Title', description: 'About', tags: ['Astro'], pubDate: first, draft: false };

test('home, blog and search prioritize pins and exclude drafts without changing direct URLs', () => {
  const draft = { id: 'draft', data: { ...base, draft: true } };
  const local = [
    { id: 'new', data: { ...base, pubDate: new Date('2026-03-01') } },
    draft,
    { id: 'old', data: { ...base, pinned: true } },
  ];
  const remote = { ...base, pubDate: new Date('2026-02-01'), slug: 'remote', externalUrl: 'https://note.com/x' };
  const index = articleIndex(local, [remote]);
  expect(index.map(post => post.slug)).toEqual(['old', 'new', 'remote']);
  expect(listed(local).map(post => post.id)).toEqual(['new', 'old']);
  expect(postPath(draft).params.slug).toBe('draft');
  expect(index.map(searchEntry)[2]).toEqual({
    title: 'Title', description: 'About', tags: ['Astro'], slug: 'remote', externalUrl: remote.externalUrl,
  });
  for (const query of ['title', 'about', 'astro']) expect(matchesSearch(searchEntry(remote), query)).toBe(true);
  expect(matchesSearch(searchEntry(remote), 'remote')).toBe(false);
});

test('external sources paginate independently without duplicating migrated, repeated or private articles', async () => {
  const zenn = { title: 'Zenn', published_at: first.toISOString(), slug: 'one', path: '/a/articles/one' };
  const note = { name: 'note', publishAt: first.toISOString(), status: 'published', key: 'n', noteUrl: 'https://note.com/x/n/n' };
  const pages: string[] = [];
  const posts = await externalPosts(async url => {
    const { hostname, searchParams } = new URL(url);
    const page = searchParams.get('page');
    pages.push(hostname + page);
    if (hostname === 'zenn.dev') {
      const articles = page === '1' ? [zenn, { ...zenn, slug: '3e56c0f072170e' }] : [zenn, { ...zenn, slug: 'bad', published_at: 'invalid' }];
      return Response.json({ articles, next_page: 3 });
    }
    const contents = page === '1'
      ? [{ ...note, key: 'hidden', status: 'draft' }]
      : [note, { ...note, key: 'invalid', noteUrl: 'bad' }];
    return Response.json({ data: { contents, isLastPage: page === '2' } });
  });
  expect(pages.sort()).toEqual(['note.com1', 'note.com2', 'zenn.dev1', 'zenn.dev3']);
  expect(posts).toEqual([
    { slug: 'zenn-one', title: 'Zenn', description: '', externalUrl: 'https://zenn.dev/a/articles/one', pubDate: first },
    { slug: 'note-n', title: 'note', description: '', externalUrl: note.noteUrl, pubDate: first },
  ]);
});

test('a network error or bad response preserves earlier pages', async () => {
  const posts = await externalPosts(async url => {
    if (url.startsWith('https://note.com')) throw new Error('offline');
    if (url.endsWith('page=2')) return new Response(null, { status: 503 });
    return Response.json({ articles: [{ title: 'Z', slug: 'z', path: '/z', published_at: first }], next_page: 2 });
  });
  expect(posts.map(post => post.slug)).toEqual(['zenn-z']);
});
