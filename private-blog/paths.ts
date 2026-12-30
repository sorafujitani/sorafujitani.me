import { fileURLToPath } from 'node:url';

export const siteRoot = fileURLToPath(new URL('../', import.meta.url));
export const postsDir = fileURLToPath(new URL('../../private.sorafujitani.me/posts/', import.meta.url));
