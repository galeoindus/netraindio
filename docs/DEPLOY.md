# Deploy

Netraindio ships the same first-party translation engine and local agent to Cloudflare Workers and Cloudflare Pages. The language packs are **35 separate static JSON files** under `/packs/`; the app does not call an external translation API, model service or vendor SDK.

## Build locally

```bash
npm run check
```

This regenerates the language data, validates it, checks every pack's size and checksum, runs the test suite, builds the Worker bundle and builds the Pages directory. Outputs are written to `dist/`.

## Cloudflare Pages

Create or open the Pages project `netraindio` and configure:

| Setting | Value |
|---|---|
| Framework preset | None |
| Build command | `npm run build:pages` |
| Build output directory | `dist` |
| Root directory | repository root |

`npm run build:pages` regenerates the browser-native ESM engine under `public/engine/`, recursively copies `public/` (including all engine modules and `public/packs/*.json`) into `dist/`, then writes the advanced-mode `_worker.js`. The first-party browser engine performs translation locally; `/api/*` remains available as a same-code interface for other clients. The Worker handles `/api/*`; static files (including `/engine/*` and `/packs/*`) fall through to the Pages asset handler.

To publish manually:

```bash
npm run build:pages
npx wrangler pages deploy dist --project-name netraindio
```

## Cloudflare Workers

`wrangler.toml` declares the `public/` directory as the Worker's `ASSETS` binding. That serves the same HTML, CSS, JavaScript and separate `/packs/*.json` assets alongside the Worker API. The data tables used for synchronous local translation are compiled into the first-party engine; the separately published pack files are independently downloadable and cacheable.

To publish manually:

```bash
npm run deploy
```

First time only, authenticate Wrangler with `npx wrangler login`. `npm run deploy` regenerates the language packs, rebuilds the single-file Worker and calls `wrangler deploy`.

## GitHub automatic deployment

`.github/workflows/ci.yml` runs the validation and build checks on pushes and pull requests. `.github/workflows/deploy.yml` runs the same full check on pushes to `main`, then publishes both Cloudflare surfaces **only when the two repository secrets are present**:

- `CLOUDFLARE_API_TOKEN` — token with permission to edit Workers Scripts and Cloudflare Pages.
- `CLOUDFLARE_ACCOUNT_ID` — the Cloudflare account identifier.

Add them under GitHub repository **Settings → Secrets and variables → Actions**. The Pages project name in the workflow is `netraindio`. If the secrets are absent, tests and builds still run, but the deployment steps are explicitly skipped; a GitHub push by itself cannot authenticate to Cloudflare.

The workflow deploys the Worker first and then Pages from the exact same checked-out revision. Use `workflow_dispatch` to run it manually after configuring the secrets.

Without the two secrets the job still runs the full check and then reports a skip: Pages still publishes, because its own Git integration builds `main`; the Worker does not, and no `*.workers.dev` URL exists until it is deployed once.

## Verify a deployment

```bash
curl -s https://<your-host>/api/health
curl -s https://<your-host>/packs/manifest.json
curl -s https://<your-host>/packs/hi.json
curl -s https://<your-host>/api/agent/capabilities
```

The health response identifies the engine as `netraindio/4.2.0` and reports the 35 independent language assets. The manifest records every pack's URL, byte size, SHA-256 checksum, language status and per-file size validation.

## Rollback

Revert the Git commit and redeploy. Language content is generated from `languages/`; do not hand-edit `languages/<code>.json` or `public/packs/*.json`, because the next build overwrites them.
