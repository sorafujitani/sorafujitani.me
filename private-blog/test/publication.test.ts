import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { globSync } from 'tinyglobby';
import { postPatterns } from '../publication';
import { previewPaths } from '../preview-assets';

test('only explicit draft: false files can contribute private pages or images', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'private-posts-'));
  try {
    mkdirSync(join(cwd, 'journal'));
    const post = (path: string, flag: string) =>
      writeFileSync(join(cwd, path), `---\ntitle: test\n${flag}\n---\n![photo](./photo.jpg)`);
    post('_template.md', 'draft: false');
    post('draft.md', 'draft: true');
    post('journal/missing.md', '');
    post('journal/quoted.md', 'draft: "false"');
    expect(postPatterns(cwd, false)).toBeEmpty();
    post('journal/day[1].mdx', 'draft: false');
    post('journal/day1.mdx', 'draft: true');
    expect(globSync(postPatterns(cwd, false), { cwd })).toEqual(['journal/day[1].mdx']);
    const dev = globSync(postPatterns(cwd, true), { cwd });
    expect(dev).toContain('draft.md');
    expect(dev).toContain('journal/missing.md');
    expect(dev).not.toContain('_template.md');
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('only matching preview pages and generated images enter the public allowlist', () => {
  const dist = mkdtempSync(join(tmpdir(), 'private-previews-'));
  try {
    const write = (file: string, contents: string) => {
      mkdirSync(join(dist, file, '..'), { recursive: true });
      writeFileSync(join(dist, file), contents);
    };
    write('read/journal/週末/index.html', '<article>Private body</article>');
    write('blog/draft/index.html', 'Draft');
    write('og/draft.png', 'Unused image');
    write('_astro/photo.jpg', 'Attachment');
    const page = 'blog/journal/週末/index.html';
    const tags = '<meta property="og:image" content="https://example.com/og/journal/image.png">';
    write(page, tags);
    expect(() => previewPaths(dist)).toThrow();
    write('og/journal/週末.png', 'Generated thumbnail');
    expect(previewPaths(dist)).toEqual([
      '/blog/open.js', '/blog/journal/%E9%80%B1%E6%9C%AB/', '/og/journal/%E9%80%B1%E6%9C%AB.png',
    ]);
    write(page, tags + '<article>Private body</article>');
    expect(() => previewPaths(dist)).toThrow();
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});
