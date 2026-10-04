import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "sorafujitanime-pages",
    compatibilityDate: "2026-09-30",
    domains: ["sorafujitani.me"],
    workersDev: true,
    assets: {
      htmlHandling: "auto-trailing-slash",
      notFoundHandling: "404-page",
    },
  },
});
