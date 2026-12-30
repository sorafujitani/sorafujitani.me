import { rejects } from 'node:assert/strict';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseFrontmatter } from '@astrojs/markdown-remark';
import { createPost } from '../scripts/new-post';

let root: string;
let paths: { public: string; private: string };
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'blog-post-'));
  paths = { public: join(root, 'blog'), private: join(root, 'posts') };
  await mkdir(paths.public);
});
afterEach(() => rm(root, { recursive: true, force: true }));

test('public posts do not require a private checkout and never overwrite an existing file', async () => {
  const created = await createPost(['Hello Astro'], paths);
  const file = join(paths.public, 'hello-astro.md');
  expect(created?.file).toBe(file);
  await rejects(createPost(['different', '--slug', 'hello-astro'], paths), { code: 'EEXIST' });
  expect(parseFrontmatter(await readFile(file, 'utf8')).frontmatter).toMatchObject({ title: 'Hello Astro', draft: false });
});

test('private posts use the private template, escaped YAML and Japanese calendar date', async () => {
  await mkdir(paths.private);
  await writeFile(join(paths.private, '_template.md'), '---\ntitle: ""\npubDate: 2026-01-01\ndraft: true\n---\n\n本文');
  const title = '日記 "大晦日" $&';
  const post = await createPost(['--private', title], paths, new Date('2026-12-30T16:00Z'));
  expect(post?.file).toBe(join(paths.private, 'post-2026-12-31.md'));
  const text = await readFile(post!.file, 'utf8');
  expect(text).toContain('本文');
  expect(parseFrontmatter(text).frontmatter).toMatchObject({ title, draft: true });
  expect(await readdir(paths.public)).toBeEmpty();
});

test('invalid arguments cannot create an article elsewhere', async () => {
  for (const args of [['a', '--slug', '../escape'], ['a', '--slug'], ['--slug', 'bad'], ['a', 'b'], ['  ']]) {
    await rejects(createPost(args, paths));
  }
  expect(await readdir(root)).toEqual(['blog']);
  expect(await readdir(paths.public)).toBeEmpty();
});
