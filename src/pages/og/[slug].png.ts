import type { APIRoute, GetStaticPaths } from 'astro';
import { renderOgImage } from '@lib/og-image';
import { blogArticles, unlistedArticles } from '@lib/posts';

export const getStaticPaths: GetStaticPaths = async () => {
  const [blog, unlisted] = await Promise.all([blogArticles(), unlistedArticles()]);
  const ids = new Set(blog.map(post => post.id));
  return [...blog, ...unlisted.filter(post => !ids.has(post.id))].map(({ id, data }) => ({
    params: { slug: id },
    props: { title: data.title, tags: data.tags ?? [] },
  }));
};

export const GET: APIRoute = ({ props }) => renderOgImage({ title: props.title, tags: props.tags });
