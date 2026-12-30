import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { glob } from 'astro/loaders';
import { SITE_NAME } from './lib/constants';

const aboutCollection = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/about' }),
  schema: z.object({
    title: z.string(),
  }),
});

const article = z.object({
  title: z.string(),
  description: z.string(),
  pubDate: z.coerce.date(),
  updatedDate: z.coerce.date().optional(),
  author: z.string().default(SITE_NAME),
  tags: z.array(z.string()).optional(),
  draft: z.boolean().default(false),
});

const blogCollection = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/blog' }),
  schema: article.extend({
    pinned: z.boolean().default(false),
    externalUrl: z.url().optional(),
  }),
});

const talksCollection = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/talks' }),
  schema: z.object({
    title: z.string(),
    event: z.string().optional(),
    date: z.coerce.date(),
    slide: z.string().optional(),
    video: z.string().optional(),
    thumbnail: z.string().optional(),
  }),
});

const privateCollection = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/private' }),
  schema: article,
});

export const collections = {
  about: aboutCollection,
  blog: blogCollection,
  talks: talksCollection,
  private: privateCollection,
};
