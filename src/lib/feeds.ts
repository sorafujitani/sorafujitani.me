import { z } from 'astro/zod';
import type { Post } from '../types';

const migrated = new Set(['3e56c0f072170e']);
const date = z.string().pipe(z.coerce.date());
const zenn = z.object({
  articles: z.array(z.object({
    slug: z.string(), title: z.string(), published_at: date, path: z.string().startsWith('/'),
  }).nullable().catch(null)),
  next_page: z.number().int().positive().nullish(),
});
const note = z.object({
  data: z.object({
    contents: z.array(z.object({
      key: z.string(), name: z.string(), publishAt: date, status: z.literal('published'),
      description: z.string().nullish(), noteUrl: z.httpUrl(),
    }).nullable().catch(null)),
    isLastPage: z.boolean(),
  }),
});

interface Feed {
  url(page: number): string;
  parse(json: unknown, page: number): { posts: Post[]; next?: number | null };
}

const feeds: Feed[] = [
  {
    url: page => `https://zenn.dev/api/articles?username=soramarjr&order=latest&page=${page}`,
    parse(json) {
      const { articles, next_page } = zenn.parse(json);
      const posts = articles.flatMap(article => !article || migrated.has(article.slug) ? [] : [{
        slug: 'zenn-' + article.slug, title: article.title, pubDate: article.published_at,
        description: '', externalUrl: 'https://zenn.dev' + article.path,
      }]);
      return { posts, next: next_page };
    },
  },
  {
    url: page => `https://note.com/api/v2/creators/sorafujitani/contents?kind=note&page=${page}`,
    parse(json, page) {
      const { data } = note.parse(json);
      const posts = data.contents.flatMap(article => !article ? [] : [{
        slug: 'note-' + article.key, title: article.name, pubDate: article.publishAt,
        description: article.description ?? '', externalUrl: article.noteUrl,
      }]);
      return { posts, next: data.isLastPage ? null : page + 1 };
    },
  },
];

type FetchPage = (url: string, init: RequestInit) => Promise<Response>;

async function readFeed(feed: Feed, fetchPage: FetchPage) {
  const posts = new Map<string, Post>();
  const visited = new Set<number>();
  let page: number | null | undefined = 1;
  while (page && !visited.has(page) && visited.size < 50) {
    visited.add(page);
    const url = feed.url(page);
    try {
      const response = await fetchPage(url, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error(response.statusText);
      const result = feed.parse(await response.json(), page);
      for (const post of result.posts) if (!posts.has(post.slug)) posts.set(post.slug, post);
      page = result.next;
    } catch {
      // A partial outage must not discard earlier pages or the other source.
      console.warn(`Could not load ${new URL(url).hostname} page ${page}`);
      break;
    }
  }
  return [...posts.values()];
}

export async function externalPosts(fetchPage: FetchPage = fetch) {
  return (await Promise.all(feeds.map(feed => readFeed(feed, fetchPage)))).flat();
}
