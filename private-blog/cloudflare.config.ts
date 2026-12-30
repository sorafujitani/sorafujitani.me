import { bindings, defineConfig } from 'cf/config';

const { ACCESS_ISSUER, ACCESS_AUD } = process.env;
if (!ACCESS_ISSUER || !ACCESS_AUD) throw new Error('Set ACCESS_ISSUER and ACCESS_AUD for the private blog.');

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
    },
  },
});
