import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseFrontmatter } from '@astrojs/markdown-remark';
import { defineCollection } from 'astro:content';
import { glob, type Loader } from 'astro/loaders';
import { z } from 'astro/zod';
import { escapePath, globSync } from 'tinyglobby';
import { postsDir as base } from '../paths';

const loader: Loader = {
  name: 'private-posts',
  async load(context) {
    if (!statSync(base).isDirectory()) throw new Error('Expected a private blog posts directory.');
    const pattern = ['**/*.{md,mdx}', '!_template.md'];
    if (context.watcher) {
      return glob({ base, pattern }).load(context);
    }

    // Astro imports images during content sync, before getStaticPaths filters pages.
    const published = globSync(pattern, { cwd: base })
      .filter(file => parseFrontmatter(readFileSync(join(base, file), 'utf8')).frontmatter.draft === false)
      .map(escapePath);
    if (!published.length) {
      context.store.clear();
      return;
    }
    await glob({ base, pattern: published }).load(context);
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
