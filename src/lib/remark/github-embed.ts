import type { Plugin } from 'unified';
import type { Root, RootContent } from 'mdast';
import { escapeHtml, githubPermalink, replaceParagraphs, standaloneUrl } from './paragraphs';

const EXT_TO_LANG: Record<string, string> = {
  '.rs': 'rust',
  '.ts': 'typescript',
  '.tsx': 'tsx',
  '.js': 'javascript',
  '.jsx': 'jsx',
  '.py': 'python',
  '.go': 'go',
  '.java': 'java',
  '.c': 'c',
  '.cpp': 'cpp',
  '.rb': 'ruby',
  '.sh': 'bash',
  '.json': 'json',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.toml': 'toml',
  '.css': 'css',
  '.html': 'html',
  '.sql': 'sql',
  '.swift': 'swift',
  '.kt': 'kotlin',
};

function getLang(filePath: string): string {
  const ext = filePath.match(/\.[^.]+$/)?.[0] || '';
  return EXT_TO_LANG[ext] || '';
}

function dedent(lines: string[]): string[] {
  const nonEmptyLines = lines.filter((l) => l.trim().length > 0);
  if (nonEmptyLines.length === 0) return lines;
  const minIndent = Math.min(
    ...nonEmptyLines.map((l) => l.match(/^(\s*)/)?.[1].length ?? 0),
  );
  if (minIndent === 0) return lines;
  return lines.map((l) => l.slice(minIndent));
}

export async function githubSnippet(
  match: RegExpMatchArray,
  send: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<RootContent[] | undefined> {
  const [url, owner, repo, commit, filePath, startStr, endStr] = match;
  const startLine = Number(startStr);
  const endLine = endStr ? Number(endStr) : startLine;
  const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${commit}/${filePath}`;
  try {
    const res = await send(rawUrl, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return;
    const content = await res.text();
    const lines = content.split('\n');
    const codeLines = dedent(lines.slice(startLine - 1, endLine));
    const lang = getLang(filePath);
    const shortCommit = commit.slice(0, 7);

    const lineInfo =
      startLine === endLine
        ? `Line ${startLine} in ${shortCommit}`
        : `Lines ${startLine} to ${endLine} in ${shortCommit}`;

    const repoPath = `${owner}/${repo}/${filePath}`;

    const headerHtml = [
      '<div class="github-embed">',
      '<div class="github-embed-header">',
      '<svg class="github-embed-icon" viewBox="0 0 16 16" width="20" height="20" fill="currentColor">',
      '<path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"></path>',
      '</svg>',
      '<div class="github-embed-meta">',
      `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="github-embed-link">${escapeHtml(repoPath)}</a>`,
      `<span class="github-embed-line-info">${lineInfo}</span>`,
      '</div>',
      '</div>',
    ].join('');

    return [
      { type: 'html', value: headerHtml },
      { type: 'code', lang, meta: null, value: codeLines.join('\n') },
      { type: 'html', value: '</div>' },
    ];
  } catch {
    // Keep the original Markdown link on fetch failure.
    return;
  }
}

export const remarkGithubEmbed: Plugin<[], Root> = () => tree => replaceParagraphs(tree, ({ children }) => {
  const url = standaloneUrl(children);
  const match = url?.match(githubPermalink);
  if (match) return githubSnippet(match);
});
