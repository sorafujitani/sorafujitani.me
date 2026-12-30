import { getCollection } from 'astro:content';
import { articleIndex, listed } from './articles';
import { externalPosts } from './feeds';

// Share remote requests across pages while still picking up local edits in dev.
let feeds: ReturnType<typeof externalPosts> | undefined;

export async function getPublishedPosts() {
  const [local, remote] = await Promise.all([getCollection('blog'), feeds ??= externalPosts()]);
  return articleIndex(local, remote);
}

export async function blogArticles() {
  return getCollection('blog', ({ data }) => !data.externalUrl);
}

// The unlisted collection belongs to the public site, separate from the Access-protected site.
export async function unlistedArticles() {
  return listed(await getCollection('private'));
}
