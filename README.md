# sorafujitani.me

Personal blog and portfolio, built as a static Astro site and deployed to Cloudflare Workers with the `cf` CLI.

## Development

Node.js is pinned in `.node-version`. Bun and Vite+ are pinned in `package.json`.

```sh
vp install --frozen-lockfile
vp run dev
```

| Command               | Purpose                                            |
| --------------------- | -------------------------------------------------- |
| `vp run dev:bundled`  | Start Astro's bundled development server           |
| `vp run check`        | Check Astro and TypeScript files                   |
| `vp run build`        | Build the site and prepare Cloudflare Build Output |
| `vp run preview`      | Preview the production site locally                |
| `vp run new-post`     | Create a blog post                                 |
| `vp run deploy:check` | Validate the prepared deployment without API calls |
| `vp run deploy`       | Deploy the prepared build to Workers               |

The build writes static files to `dist/`. `scripts/prepare-cloudflare.ts` uses Cloudflare's official Build Output utilities to copy those files and the configuration into `.cloudflare/output/v1/`. No SSR adapter, Worker entrypoint, or Wrangler installation is needed.

## Static assets

- The home page, blog list and `/search.json` share the same published posts, including Zenn and note. The browser loads the index when search opens.
- Astro bundles Fredoka for the site title. Satori reads Inter and Noto Sans JP from Fontsource packages at build time. When updating Fredoka, keep `public/fredoka-license.txt` in sync with the package license.
- `public/_headers` gives content-hashed files under `/_astro/` a one-year browser cache lifetime. HTML, search data and OG images retain Cloudflare's default revalidation.
- The `css-what` override keeps the SVG optimizer and link card scraper on the patched parser. Remove it when both dependency trees select 8.1.0 or newer on their own. TypeScript stays on 6.x while `@astrojs/check` requires it.

## Deployment

`cloudflare.config.ts` declares the Worker and the `sorafujitani.me` Custom Domain. The [deployment workflow](.github/workflows/deploy.yml) runs on pushes to `main`, daily at 00:00 UTC to refresh external posts, or manually on `main`. It checks types, builds, validates the output and runs `cf deploy --prebuilt`. Production deployments run one at a time.

The publish step uses these repository secrets:

- `CLOUDFLARE_API_TOKEN`: must permit Workers deployments and Custom Domains, not just Pages.
- `CLOUDFLARE_ACCOUNT_ID`: the account that owns the site.

For a local deployment, authenticate with `vp exec cf auth login` or set those environment variables, then run:

```sh
vp run check
vp run build
vp run deploy:check
vp run deploy
```

`deploy` does not rebuild. Always build first; `task deploy` does this automatically.

## Private blog

The second Astro entry point in `private-blog/` shares the post card, article layout,
table of contents, Markdown formatting, fonts and styles with the public site.
It has a separate build directory and an Access-protected Worker. The public build
requires only this repository and never loads the private collection. Existing
unlisted pages under `/private/` remain part of the public site.

For local development, check out the private content repository as a sibling
directory named `private.sorafujitani.me`. Run `bun run private:dev` here to
preview its `posts/` directory on the loopback interface. Only articles with
an explicit `draft: false` appear. Keep all private articles and images in the
content repository. The private site omits external embeds, feeds and sitemaps.

Run `bun run private:check` and `bun run private:test` to check the private
site and its Worker. The content repository's workflow checks out this site's
`main` on each push to its own `main` and daily. It supplies `ACCESS_ISSUER`,
`ACCESS_AUD`, `BLOG_ADMIN_EMAIL` and `READERS_DATABASE_ID` for
`bun run private:build`, validates the bundle with
`bun run private:deploy:check`, then deploys only the private Worker.

Access verifies Google sign-in. The Worker verifies the signed session and checks
the reader's approval in D1 before serving any static file. Readers apply at
`/request/`. The owner reviews requests and revokes access at `/admin/`.
Initialize D1 with [the schema](private-blog/schema.sql) before deploying.
Only enable the Google sign-in policy after the approval-aware Worker is serving
all traffic. Remove that policy before rolling back to an older Worker that
relies entirely on Access for authorization.
