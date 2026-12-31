import type { Root } from 'mdast';
import type {} from 'mdast-util-to-hast';
import type { Plugin } from 'unified';
import { visit } from 'unist-util-visit';

// Markdown marks the entire list as loose even when just one pair of items has a blank line.
export const remarkListSpacing: Plugin<[], Root> = () => tree => {
  visit(tree, (node, index, parent) => {
    if (!index || (parent?.type !== 'list' && parent?.type !== 'listItem')) return;
    const previous = parent.children[index - 1].position;
    if (!previous || !node.position || node.position.start.line <= previous.end.line + 1) return;

    node.data ??= {};
    node.data.hProperties = { ...node.data.hProperties, 'data-list-gap': '' };
  });
};
