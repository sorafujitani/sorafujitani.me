import type { Plugin } from 'unified';
import type { Root } from 'mdast';
import { linkPreview, type LinkPreview } from '../link-preview';
import { escapeHtml, githubPermalink, replaceParagraphs, standaloneUrl, tweetUrl } from './paragraphs';

export function linkCard(url: string, { title, description, image, siteName }: LinkPreview) {
  // onerror fallback: hide the image container if the image still
  // fails to load in the browser (e.g. removed after build time)
  const imageHtml = image
    ? `<div class="link-card-image"><img src="${escapeHtml(image)}" alt="" loading="lazy" onerror="this.parentElement.style.display='none'" /></div>`
    : '';

  const descriptionHtml = description
    ? `<p class="link-card-description">${escapeHtml(description)}</p>`
    : '';

  return [
    `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="link-card">`,
    '<div class="link-card-content">',
    '<div class="link-card-text">',
    `<p class="link-card-title">${escapeHtml(title)}</p>`,
    descriptionHtml,
    `<p class="link-card-url">${escapeHtml(siteName)}</p>`,
    '</div>',
    imageHtml,
    '</div>',
    '</a>',
  ].join('');
}

export const remarkLinkCard: Plugin<[], Root> = () => tree => replaceParagraphs(tree, ({ children }) => {
  const url = standaloneUrl(children);
  if (!url || githubPermalink.test(url) || tweetUrl.test(url)) return;
  return linkPreview(url).then(preview => [{ type: 'html' as const, value: linkCard(url, preview) }]);
});
