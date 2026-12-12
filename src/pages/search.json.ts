import { getPublishedPosts, type Post } from '@lib/posts';

export type SearchEntry = Pick<Post['data'], 'title' | 'description' | 'tags' | 'externalUrl'> & {
  slug: string;
};

export async function GET() {
  const posts = await getPublishedPosts();
  const entries: SearchEntry[] = posts.map(({ slug, data }) => ({
    slug,
    title: data.title,
    description: data.description,
    tags: data.tags,
    externalUrl: data.externalUrl,
  }));
  return Response.json(entries);
}
