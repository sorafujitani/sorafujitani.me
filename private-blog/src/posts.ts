import { newestFirst } from '@lib/articles';
import { getCollection } from 'astro:content';

export async function getPosts() {
  const posts = await getCollection('posts', ({ data }) => import.meta.env.DEV || !data.draft);
  return posts.sort((a, b) => newestFirst(a.data, b.data));
}
