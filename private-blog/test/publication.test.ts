import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { globSync } from 'tinyglobby';
import { postPatterns } from '../publication';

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
