import { bindings, defineConfig } from 'cf/config';

const { ACCESS_ISSUER, ACCESS_AUD, BLOG_ADMIN_EMAIL, READERS_DATABASE_ID } = process.env;
if (!ACCESS_ISSUER || !ACCESS_AUD) throw new Error('Set ACCESS_ISSUER and ACCESS_AUD for the private blog.');
if (!BLOG_ADMIN_EMAIL?.trim() || !READERS_DATABASE_ID) throw new Error('Set BLOG_ADMIN_EMAIL and READERS_DATABASE_ID.');

export default defineConfig({
  worker: {
    name: 'private-sorafujitani-me',
    compatibilityDate: '2026-12-01',
    domains: ['private.sorafujitani.me'],
    workersDev: false,
    previewUrls: false,
    entrypoint: './worker.ts',
    assets: {
      runWorkerFirst: true,
      htmlHandling: 'auto-trailing-slash',
      notFoundHandling: '404-page',
    },
    env: {
      ASSETS: bindings.assets(),
      ACCESS_ISSUER: bindings.text(ACCESS_ISSUER),
      ACCESS_AUD: bindings.text(ACCESS_AUD),
      BLOG_ADMIN_EMAIL: bindings.text(BLOG_ADMIN_EMAIL.trim().toLowerCase()),
      READERS: bindings.d1({ id: READERS_DATABASE_ID }),
    },
  },
});
