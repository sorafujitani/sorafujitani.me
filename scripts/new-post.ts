#!/usr/bin/env bun

/**
 * 新しいブログ記事のテンプレートを生成するスクリプト
 *
 * 使い方:
 *   bun run new-post "記事タイトル"
 *   bun run new-post "記事タイトル" --slug custom-slug
 */

import { readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { postsDir, siteRoot } from '../private-blog/paths';

const args = process.argv.slice(2);
const privatePost = args[0] === '--private';
if (privatePost) args.shift();

if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
  console.log(`
使い方:
  bun run new-post "記事タイトル"
  bun run new-post "記事タイトル" --slug custom-slug

例:
  bun run new-post "TypeScriptの型システムについて"
  bun run new-post "新機能リリース" --slug new-feature-release

オプション:
  --slug    カスタムスラッグを指定（省略時は自動生成）
  --help    このヘルプを表示
  `);
  process.exit(0);
}

const title = args[0];
const dateStr = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
const generated = title.toLowerCase()
  .replace(/[^\w\s-]/g, '')
  .replace(/[\s-]+/g, '-')
  .replace(/^-|-$/g, '');
const slugIndex = args.indexOf('--slug');
const slug = slugIndex === -1
  ? (/[a-z]/.test(generated) ? generated : `post-${dateStr}`)
  : args[slugIndex + 1];
if (!title.trim() || !slug || !/^[\p{L}\p{N}][\p{L}\p{N}\p{M}_-]*$/u.test(slug)) {
  console.error('タイトルと有効なスラッグを指定してください（例: --slug first-post）');
  process.exit(1);
}

const directory = privatePost ? postsDir : join(siteRoot, 'src/content/blog');
const template = privatePost
  ? (await readFile(join(directory, '_template.md'), 'utf8'))
      .replace(/^title:.*$/m, () => `title: ${JSON.stringify(title)}`)
      .replace(/^pubDate:.*$/m, `pubDate: ${dateStr}`)
  : `---
title: ${JSON.stringify(title)}
description: ""
pubDate: ${dateStr}
tags: []
draft: false
---

# ${title}

ここに記事の内容を書きます。
`;

const filePath = relative(process.cwd(), join(directory, `${slug}.md`));

try {
  await writeFile(filePath, template, { flag: 'wx' });
} catch (error) {
  if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
  console.error(`❌ エラー: ${filePath} は既に存在します`);
  process.exit(1);
}

console.log(`✅ 新しい記事を作成しました: ${filePath}`);
console.log(`📝 タイトル: ${title}`);
console.log(`🔗 スラッグ: ${slug}`);
console.log(`\n次のコマンドで編集できます:`);
console.log(`  code ${filePath}`);
