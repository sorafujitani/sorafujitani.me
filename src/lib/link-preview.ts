import ogs from 'open-graph-scraper';

// Some sites (e.g. platform.claude.com) serve og:image with
// Cross-Origin-Resource-Policy: same-origin, which blocks cross-origin <img>
// embeds in browsers. Verify at build time that the image is actually usable.
async function isEmbeddableImage(imageUrl: string): Promise<boolean> {
  try {
    let res = await fetch(imageUrl, {
      method: 'HEAD',
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 405 || res.status === 501) {
      res = await fetch(imageUrl, { signal: AbortSignal.timeout(5000) });
    }
    if (!res.ok) return false;
    const corp = res.headers
      .get('cross-origin-resource-policy')
      ?.toLowerCase();
    if (corp === 'same-origin' || corp === 'same-site') return false;
    return true;
  } catch {
    return false;
  }
}

export interface LinkPreview {
  title: string;
  description: string;
  image: string;
  siteName: string;
}

export async function linkPreview(url: string): Promise<LinkPreview> {
  const preview = { title: url, description: '', image: '', siteName: '' };
  try {
    preview.siteName = new URL(url).hostname;
    const { result } = await ogs({ url });
    if (result.success) {
      preview.title = result.ogTitle || result.twitterTitle || url;
      preview.description = result.ogDescription || result.twitterDescription || '';
      preview.siteName = result.ogSiteName || preview.siteName;
      const image = result.ogImage?.[0]?.url || result.twitterImage?.[0]?.url;
      if (image && await isEmbeddableImage(image)) preview.image = image;
    }
  } catch {
    // A failed preview must still link to the original page.
  }
  return preview;
}

async function fetchOgImage(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const html = await res.text();
    return getMetaContent(html, 'og:image');
  } catch {
    return null;
  }
}

export function getMetaContent(html: string, key: string): string | null {
  const metaTags = html.matchAll(/<meta\s+([^>]*?)>/gi);

  for (const tag of metaTags) {
    const attributes = Object.fromEntries(
      [...tag[1].matchAll(/([\w:-]+)\s*=\s*(['"])(.*?)\2/g)].map((match) => [
        match[1].toLowerCase(),
        match[3],
      ])
    );

    if ((attributes.property === key || attributes.name === key) && attributes.content) {
      return attributes.content;
    }
  }

  return null;
}

export async function resolveThumbnail(slide?: string, thumbnail?: string): Promise<string | undefined> {
  if (thumbnail) return thumbnail;
  if (slide) {
    return await fetchOgImage(slide) || undefined;
  }
  return undefined;
}
