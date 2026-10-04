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
| `vp run build`        | Build the site and prepare Cloudflare Build Output |
| `vp run preview`      | Preview the production site locally                |
| `vp run new-post`     | Create a blog post                                 |
| `vp run deploy:check` | Validate the prepared deployment without API calls |
| `vp run deploy`       | Deploy the prepared build to Workers               |

The build writes static files to `dist/`. `scripts/prepare-cloudflare.ts` uses Cloudflare's official Build Output utilities to copy those files and the configuration into `.cloudflare/output/v0/`. No SSR adapter, Worker entrypoint, or Wrangler installation is needed.

## Deployment

`cloudflare.config.ts` declares the Worker and the `sorafujitani.me` Custom Domain. Both GitHub Actions workflows build the site and run `cf deploy --prebuilt`. They use these existing repository secrets:

- `CLOUDFLARE_API_TOKEN`: must permit Workers deployments and Custom Domains, not just Pages.
- `CLOUDFLARE_ACCOUNT_ID`: the account that owns the site.

For a local deployment, authenticate with `vp exec cf auth login` or set those environment variables, then run:

```sh
vp run build
vp run deploy:check
vp run deploy
```

`deploy` does not rebuild. Always build first; `task deploy` does this automatically.

### First production cutover from Pages

Before the first production deployment, detach `sorafujitani.me` from the existing Pages project's Custom Domains. Remove its Pages CNAME record if it remains; Workers Custom Domains cannot use a hostname with an existing CNAME. The deployment can then attach the domain to the Worker.

This is a live DNS change and can briefly interrupt service. Keep the old Pages project until the Worker has been verified. Editing this repository and running `deploy:check` do not perform the cutover.

Cloudflare CLI is currently in beta. Configuration and Build Output versions are locked by `bun.lock`.
