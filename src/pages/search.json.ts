import { searchEntry } from '@lib/articles';
import { getPublishedPosts } from '@lib/posts';

export async function GET() {
  return Response.json((await getPublishedPosts()).map(searchEntry));
}
