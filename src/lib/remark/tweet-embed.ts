import type { Plugin } from 'unified';
import type { Paragraph, PhrasingContent, Root, RootContent } from 'mdast';
import { escapeHtml, replaceParagraphs, standaloneUrl, tweetUrl } from './paragraphs';

export function tweetLines({ children }: Paragraph): RootContent[] | undefined {
  const lines: PhrasingContent[][] = [[]];
  for (const child of children) {
    if (child.type === 'break') lines.push([]);
    else lines[lines.length - 1].push(child);
  }

  const nodes: RootContent[] = [];
  let embedded = false;
  for (const line of lines) {
    const url = standaloneUrl(line);
    if (url && tweetUrl.test(url)) {
      embedded = true;
      nodes.push({
        type: 'html',
        value: [
          '<div class="tweet-embed">',
          '  <blockquote class="twitter-tweet" data-dnt="true">',
          `    <a href="${escapeHtml(url)}">Loading tweet...</a>`,
          '  </blockquote>',
          '</div>',
        ].join('\n'),
      });
    } else if (line.length) {
      nodes.push({ type: 'paragraph', children: line });
    }
  }
  return embedded ? nodes : undefined;
}

export const remarkTweetEmbed: Plugin<[], Root> = () => tree => replaceParagraphs(tree, tweetLines);
