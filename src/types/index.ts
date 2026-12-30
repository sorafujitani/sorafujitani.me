export interface Heading {
  depth: number;
  slug: string;
  text: string;
}

export interface BlogCardProps {
  title: string;
  description: string;
  pubDate: Date;
  slug: string;
  pinned?: boolean;
  externalUrl?: string;
}

export interface Post extends BlogCardProps {
  tags?: string[];
}

export type SearchEntry = Pick<Post, 'slug' | 'title' | 'description' | 'tags' | 'externalUrl'>;
