import { bindings, defineConfig } from 'cf/config';
import { emailAddress } from './reader-identity';
import { notificationSender, siteDomain } from './site';

const { ACCESS_ISSUER, ACCESS_AUD, REQUEST_AUD, BLOG_ADMIN_EMAIL, REQUEST_REPOSITORY, REQUEST_REPOSITORY_ID, READER_IDS } = process.env;
if (!ACCESS_ISSUER || !ACCESS_AUD) throw new Error('Set ACCESS_ISSUER and ACCESS_AUD for the private blog.');
if (!BLOG_ADMIN_EMAIL?.trim()) throw new Error('Set BLOG_ADMIN_EMAIL.');
const owner = emailAddress(BLOG_ADMIN_EMAIL);

if (!REQUEST_AUD || REQUEST_AUD === ACCESS_AUD || !REQUEST_REPOSITORY ||
    !REQUEST_REPOSITORY_ID || !/^[1-9]\d*$/.test(REQUEST_REPOSITORY_ID) || READER_IDS === undefined) {
  throw new Error('Set separate request authentication and reader list bindings.');
}

export default defineConfig({
  worker: {
    name: 'private-sorafujitani-me',
    compatibilityDate: '2026-12-01',
    domains: [siteDomain],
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
      REQUEST_AUD: bindings.text(REQUEST_AUD),
      REQUEST_REPOSITORY: bindings.text(REQUEST_REPOSITORY),
      REQUEST_REPOSITORY_ID: bindings.text(REQUEST_REPOSITORY_ID),
      READER_IDS: bindings.text(READER_IDS),
      BLOG_ADMIN_EMAIL: bindings.text(owner),
      REQUEST_LIMIT: bindings.rateLimit({ namespace: REQUEST_REPOSITORY_ID, simple: { limit: 5, period: 60 } }),
      NOTIFICATIONS: bindings.sendEmail({ destinationAddress: owner, allowedSenderAddresses: [notificationSender] }),
      // READER_APP is managed directly on the Worker. Key rotation must not block article deployments.
    },
  },
});
