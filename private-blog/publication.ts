import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseFrontmatter } from '@astrojs/markdown-remark';
import { escapePath, globSync } from 'tinyglobby';

export function postPatterns(base: string, previewDrafts: boolean) {
  if (!statSync(base).isDirectory()) throw new Error('Expected a private blog posts directory.');
  const pattern = ['**/*.{md,mdx}', '!_template.md'];
  if (previewDrafts) return pattern;

  // Filter before Astro imports any images belonging to drafts.
  return globSync(pattern, { cwd: base })
    .filter(file => parseFrontmatter(readFileSync(join(base, file), 'utf8')).frontmatter.draft === false)
    .map(escapePath);
}
