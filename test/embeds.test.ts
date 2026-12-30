import { expect, test } from 'bun:test';
import type { Paragraph, Root } from 'mdast';
import { githubSnippet } from '../src/lib/remark/github-embed';
import { tweetLines } from '../src/lib/remark/tweet-embed';
import { linkCard } from '../src/lib/remark/link-card';
import { githubPermalink, replaceParagraphs, standaloneUrl } from '../src/lib/remark/paragraphs';
import { getMetaContent, resolveThumbnail } from '../src/lib/link-preview';

function paragraph(value: string): Paragraph {
  return { type: 'paragraph', children: [{ type: 'text', value }] };
}

test('multiline tweets preserve surrounding text and unrelated paragraphs', async () => {
  const tweet = 'https://x.com/example/status/123';
  const untouched = paragraph('An inline reference to ' + tweet);
  const tree: Root = { type: 'root', children: [
    untouched,
    { type: 'paragraph', children: [
      { type: 'text', value: 'before' }, { type: 'break' },
      { type: 'link', url: tweet, children: [] }, { type: 'break' },
      { type: 'text', value: 'after' },
    ] },
    paragraph(tweet),
  ] };
  await replaceParagraphs(tree, tweetLines);
  expect(tree.children.map(child => child.type)).toEqual(['paragraph', 'paragraph', 'html', 'paragraph', 'html']);
  expect(tree.children[0]).toBe(untouched);
  expect(tree.children[3]).toEqual(paragraph('after'));
});

test('a failed GitHub snippet keeps its link while other code ranges are dedented in order', async () => {
  const link = 'https://github.com/user/repo/blob/abcdef123/file.ts#L2-L3';
  const missing = paragraph(link.replace('file.ts', 'missing.ts'));
  const tree: Root = { type: 'root', children: [paragraph(link), missing] };
  await replaceParagraphs(tree, ({ children }) => {
    const match = standaloneUrl(children)?.match(githubPermalink);
    if (match) return githubSnippet(match, async url => url.endsWith('file.ts')
      ? new Response('first\n  second\n    third\nlast') : new Response(null, { status: 404 }));
  });
  expect(tree.children[1]).toMatchObject({ type: 'code', lang: 'typescript', value: 'second\n  third' });
  expect(tree.children[3]).toBe(missing);
});

test('link cards quote preview metadata and slides prefer an explicit thumbnail', async () => {
  const card = linkCard('https://example.com', {
    title: 'Type<T>', description: 'one & two', image: 'https://example.com/a"b', siteName: 'Example',
  });
  expect(card).toContain('Type&lt;T&gt;');
  expect(card).toContain('one &amp; two');
  expect(card).toContain('a&quot;b');
  expect(await resolveThumbnail('https://example.com', '/cover.png')).toBe('/cover.png');
  expect(getMetaContent('<meta content="slide.jpg" property="og:image">', 'og:image')).toBe('slide.jpg');
});
