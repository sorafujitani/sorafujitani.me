import type { Post, SearchEntry } from '../types';

interface Article {
  id: string;
  data: Omit<Post, 'slug'> & { draft: boolean };
}

export function newestFirst(a: { pubDate: Date }, b: { pubDate: Date }) {
  return b.pubDate.getTime() - a.pubDate.getTime();
}

// Public drafts retain their direct URLs. Listing, search and RSS are opt-out.
export function listed<T extends Article>(posts: T[]) {
  return posts.filter(post => !post.data.draft);
}

export function articleIndex(local: Article[], external: Post[]): Post[] {
  const posts = listed(local).map(({ id, data }) => ({ ...data, slug: id }));
  return [...posts, ...external].sort((a, b) =>
    Number(!!b.pinned) - Number(!!a.pinned) || newestFirst(a, b));
}

export function searchEntry({ slug, title, description, tags, externalUrl }: Post): SearchEntry {
  return { slug, title, description, tags, externalUrl };
}

export function matchesSearch(post: SearchEntry, query: string) {
  return [post.title, post.description, ...(post.tags ?? [])]
    .some(field => field.toLowerCase().includes(query));
}

export function postPath<T extends { id: string }>(post: T) {
  return { params: { slug: post.id }, props: { post } };
}
