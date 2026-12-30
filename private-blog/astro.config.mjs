import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import { blogMarkdown } from '../src/lib/markdown.mjs';
import { postsDir, siteRoot } from './paths.ts';

export default defineConfig({
  server: { host: '127.0.0.1', port: 4322 },
  vite: {
    server: { fs: { allow: [siteRoot, postsDir] } },
    // Keep the table of contents script external under the private site's CSP.
    build: { assetsInlineLimit: 0 },
  },
  integrations: [mdx()],
  // External embeds in the public site fetch links at build time.
  markdown: blogMarkdown(),
});
