#!/usr/bin/env bun
import { readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { postsDir, siteRoot } from '../private-blog/paths';

const directories = { public: join(siteRoot, 'src/content/blog'), private: postsDir };

function defaultSlug(title: string, date: string) {
  const slug = title.toLowerCase().replace(/[^\w\s-]/g, '').replace(/[\s-]+/g, '-').replace(/^-|-$/g, '');
  return /[a-z]/.test(slug) ? slug : `post-${date}`;
}

export async function createPost(args: string[], paths = directories, now = new Date()) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { private: { type: 'boolean' }, slug: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
  });
  if (values.help || (!positionals.length && values.slug === undefined)) return;
  const [title] = positionals;
  if (positionals.length !== 1 || !title.trim()) throw new Error('記事タイトルを1つ指定してください。');

  const date = now.toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
  const slug = values.slug ?? defaultSlug(title, date);
  if (!/^[\p{L}\p{N}][\p{L}\p{N}\p{M}_-]*$/u.test(slug)) throw new Error('有効なスラッグを指定してください（例: --slug first-post）');

  const directory = values.private ? paths.private : paths.public;
  const content = values.private
    ? (await readFile(join(directory, '_template.md'), 'utf8'))
        .replace(/^title:.*$/m, () => `title: ${JSON.stringify(title)}`)
        .replace(/^pubDate:.*$/m, `pubDate: ${date}`)
    : `---
title: ${JSON.stringify(title)}
description: ""
pubDate: ${date}
tags: []
draft: false
---

# ${title}

ここに記事の内容を書きます。
`;

  const file = join(directory, `${slug}.md`);
  await writeFile(file, content, { flag: 'wx' });
  return { title, slug, file };
}

if (import.meta.main) {
  try {
    const post = await createPost(process.argv.slice(2));
    if (post) {
      const path = relative(process.cwd(), post.file);
      console.log(`新しい記事を作成しました: ${path}\nタイトル: ${post.title}\nスラッグ: ${post.slug}\n\n  code ${path}`);
    } else {
      console.log('使い方: bun run new-post "記事タイトル" [--slug first-post]');
    }
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
      console.error('同じスラッグの記事が既に存在します。--slug で別の名前を指定してください。');
    } else {
      console.error(error instanceof Error ? error.message : error);
    }
    process.exitCode = 1;
  }
}
