import { listed, newestFirst } from '@lib/articles';
import { SITE_URL } from '@lib/constants';
import rss from '@astrojs/rss';
import { getCollection } from 'astro:content';
import type { APIContext } from 'astro';

export async function GET(context: APIContext) {
  const sortedPosts = listed(await getCollection('blog')).sort((a, b) => newestFirst(a.data, b.data));

  return rss({
    title: 'Sora Fujitani Blog',
    description: 'sora fujitani portfolio site',
    site: context.site || SITE_URL,
    items: sortedPosts.map(post => ({
      title: post.data.title,
      pubDate: post.data.pubDate,
      description: post.data.description,
      link: post.data.externalUrl || `/blog/${post.id}/`,
    })),
    customData: `<language>ja</language>`,
  });
}
