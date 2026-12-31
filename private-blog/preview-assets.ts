import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { globSync } from 'tinyglobby';
import { articleImage } from '../src/lib/og';

// Only publish matching sets of preview, thumbnail and protected article.
// Never infer public access from a request prefix or a crawler's User-Agent.
export function previewPaths(dist: string) {
  const paths = ['/blog/open.js'];
  for (const file of globSync('read/**/index.html', { cwd: dist })) {
    const id = file.slice('read/'.length, -'/index.html'.length);
    const page = `/blog/${id}/`;
    const image = articleImage(id);
    const html = readFileSync(join(dist, page, 'index.html'), 'utf8');
    if (!html.includes('property="og:image"') || html.includes('<article') || !existsSync(join(dist, image))) {
      throw new Error('Incomplete or invalid article preview');
    }
    paths.push(encodeURI(page), encodeURI(image));
  }
  return paths;
}
