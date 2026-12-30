import type { Paragraph, PhrasingContent, Root, RootContent } from 'mdast';
import { visit } from 'unist-util-visit';

export const githubPermalink = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([a-f0-9]+)\/(.+?)#L(\d+)(?:-L(\d+))?$/;
export const tweetUrl = /^https:\/\/(?:x\.com|twitter\.com)\/[^/]+\/status\/\d+/;

export function standaloneUrl(children: PhrasingContent[]) {
  if (children.length !== 1) return;
  const child = children[0];
  const url = child.type === 'link' ? child.url : child.type === 'text' ? child.value.trim() : '';
  if (/^https?:\/\/\S+$/.test(url)) return url;
}

export function escapeHtml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

type Replacement = RootContent[] | undefined;

export async function replaceParagraphs(tree: Root, replace: (node: Paragraph) => Replacement | Promise<Replacement>) {
  const edits: { children: RootContent[]; index: number; nodes: Replacement | Promise<Replacement> }[] = [];
  visit(tree, 'paragraph', (node, index, parent) => {
    if (!parent || index === undefined) return;
    const nodes = replace(node);
    if (nodes) edits.push({ children: parent.children, index, nodes });
  });
  // Resolve in parallel and edit from the end so sibling indices stay valid.
  const results = await Promise.all(edits.map(edit => edit.nodes));
  for (let i = edits.length - 1; i >= 0; i--) {
    const { children, index } = edits[i];
    const nodes = results[i];
    if (nodes?.length) children.splice(index, 1, ...nodes);
  }
}
