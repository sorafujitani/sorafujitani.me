// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import { blogMarkdown } from './src/lib/markdown.mjs';
import { remarkGithubEmbed } from './src/lib/remark/github-embed.ts';
import { remarkTweetEmbed } from './src/lib/remark/tweet-embed.ts';
import { remarkLinkCard } from './src/lib/remark/link-card.ts';

const useBundledDev = process.env.ASTRO_VITE_BUNDLED_DEV === '1';

// https://astro.build/config
export default defineConfig({
  site: 'https://sorafujitani.me',
  integrations: [
    mdx(),
    sitemap({
      filter: (page) => !page.includes('/private/'),
    }),
  ],
  vite: {
    css: {
      transformer: 'lightningcss',
    },
    ...(useBundledDev ? { experimental: { bundledDev: true } } : {}),
  },
  markdown: blogMarkdown([remarkGithubEmbed, remarkTweetEmbed, remarkLinkCard]),
});
