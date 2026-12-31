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
| `vp run test`         | Run the site and private Worker tests offline      |
| `vp run build`        | Build the site and prepare Cloudflare Build Output |
| `vp run preview`      | Preview the production site locally                |
| `vp run new-post`     | Create a blog post                                 |
| `vp run deploy:check` | Validate the prepared deployment without API calls |
| `vp run deploy`       | Deploy the prepared build to Workers               |

The build writes static files to `dist/`. `scripts/prepare-cloudflare.ts` uses Cloudflare's official Build Output utilities to copy those files and the configuration into `.cloudflare/output/v1/`. No SSR adapter, Worker entrypoint, or Wrangler installation is needed.

## Testing and content boundaries

Run `task check`, `task test`, and `task build` in this checkout. The tests use
temporary posts, local signing keys and simulated HTTP responses. They require
no credentials, private repository, live email service or GitHub installation.

- `src/lib/feeds.ts` loads Zenn and note. `src/lib/articles.ts` handles listing,
  sorting and search. RSS uses only local entries. The public site's `draft: true`
  hides an entry from lists, search and RSS. Its direct URL and OG image still exist.
- `PublicArticle.astro` renders public and unlisted articles. The unlisted
  `/private/` pages keep their copy-only footer and noindex metadata.
- The separate private site shares `PostContent.astro` and the Markdown settings.
  `private-blog/publication.ts` filters out drafts before Astro processes images.
  Its production build requires an explicit `draft: false`.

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
directory named `private.sorafujitani.me`. In that directory, run `task setup`,
then `task post -- "Title" --slug first-post` to create a draft in `posts/`.
Run `task dev` there or `bun run private:dev` here to preview drafts on the
loopback interface. Only articles with an explicit `draft: false` enter the
production build. Keep all private articles and images in the content repository.
The private site omits external embeds, feeds and sitemaps.

### Sharing a private article

Share the usual `/blog/<slug>/` URL. Anyone with the link can see the title
and the generated 1200 × 630 preview image. The preview uses the same Open
Graph and Twitter tags and PNG renderer as the public blog. It omits the
description, tags, body and attachments. Messaging apps can cache previews.

Browsers open the protected `/read/<slug>/` page and restore the shareable
URL in the address bar. Without JavaScript, follow the link on the preview.
The Worker only serves exact preview paths from the production build before
authentication. It never grants access based on a crawler's User-Agent.

Deploy the Worker and its assets together before configuring the root Access
application's public path overrides for `/blog/*` and `/og/*`. Keep `/read/*`,
the index and `/_astro/*` protected. Remove both overrides before reverting
to a deployment that stores article bodies under `/blog/`.

Run `bun run private:check` and `bun run private:test` to check the private
site and its Worker. Run `task test` in the content repository to also verify
reader synchronization. Both use `private-blog/reader-identity.ts` to normalize
email addresses and calculate the reader IDs. The private content repository builds this site's
`main` on each push to its own `main` and daily. Its workflow supplies the
Access issuer, separate application audiences, owner email, repository
identity and approved reader IDs. Keep those values in the private deployment.

## Reader access

- The Access app for `/request` accepts Google sign-in. Its token is valid
  only for the application form. The Worker uses the verified email to
  open one pull request in the private repository when the form is submitted.
  The same branch is reused on retry. An unmerged closed PR records a denial.
- Cloudflare limits submissions to about five per minute per verified email
  at each Cloudflare location. Readers can still check the status of a request.
- Enable Cloudflare Email Sending for the private subdomain and verify
  `BLOG_ADMIN_EMAIL` as a recipient. When a new PR opens, the Worker emails
  its link to the owner. Delivery failures leave the PR open for review.
  Check the private repository for pending requests if a notification is missing.
- The Worker authenticates as a private GitHub App installed only on the
  private repository. It requests short-lived installation tokens with
  read permissions for status checks and write permissions for submissions.
  Set `READER_APP` directly as a Worker secret containing JSON with
  `clientId` and a PKCS#8 PEM `privateKey`. Keep it out of build output and Git.
- Merging a reader PR adds an email to the private repository's allowlist.
  Deployment updates the Worker's approved IDs and the Access reader group.
  To revoke access, remove the reader's file from the main branch.
- The root Access app requires Google and membership of the reader group.
  The Worker verifies the application token and the deployed list before
  serving articles or assets. Keep Worker-first asset routing enabled.
  Never deploy the generated assets separately.
