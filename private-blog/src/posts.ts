import { newestFirst } from '@lib/articles';
import { getCollection } from 'astro:content';

export async function getPosts() {
  const posts = await getCollection('posts', ({ data }) => import.meta.env.DEV || !data.draft);
  return posts.sort((a, b) => newestFirst(a.data, b.data));
}

// Keep private descriptions, tags and content out of both public preview routes.
export async function previewPages() {
  return (await getPosts()).map(({ id, data }) => ({
    params: { slug: id },
    props: { title: data.title },
  }));
}
