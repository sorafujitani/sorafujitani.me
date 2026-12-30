import { defineCollection } from 'astro:content';
import { glob, type Loader } from 'astro/loaders';
import { z } from 'astro/zod';
import { postPatterns } from '../publication';
import { postsDir as base } from '../paths';

const loader: Loader = {
  name: 'private-posts',
  async load(context) {
    const pattern = postPatterns(base, Boolean(context.watcher));
    if (!pattern.length) {
      context.store.clear();
      return;
    }
    await glob({ base, pattern }).load(context);
  },
};

export const collections = {
  posts: defineCollection({
    loader,
    schema: z.object({
      title: z.string().min(1),
      description: z.string().default(''),
      pubDate: z.coerce.date(),
      updatedDate: z.coerce.date().optional(),
      tags: z.array(z.string()).default([]),
      draft: z.boolean().default(true),
    }),
  }),
};
