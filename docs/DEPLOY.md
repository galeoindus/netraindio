# Deploy

Netraindio publishes to **one place: Cloudflare Pages**. There is no second deployment target, no `wrangler.toml` and no `*.workers.dev` address to keep in sync. The language packs are **35 separate static JSON files** under `/packs/`; the app does not call an external translation API, model service or vendor SDK.

## Build locally

```bash
npm run check
```

This regenerates the language data, validates it, checks every pack's size and checksum, runs the test suite, builds the function bundle and builds the Pages directory. Outputs are written to `dist/`.

## Cloudflare Pages

Create or open the Pages project `netraindio` and configure:

| Setting | Value |
|---|---|
| Framework preset | None |
| Build command | `npm run build:pages` |
| Build output directory | `dist` |
| Root directory | repository root |

`npm run build:pages` regenerates the browser-native ESM engine under `public/engine/`, recursively copies `public/` (including all engine modules and `public/packs/*.json`) into `dist/`, then writes the advanced-mode `_worker.js`. That filename is Pages' own convention: it is this repository's request handler (`pages/entry.js`, bundled by `scripts/build-bundle.mjs`), not a separate Worker service. It answers `/api/*`; static files (including `/engine/*` and `/packs/*`) fall through to the Pages asset handler.

To publish manually:

```bash
npm run build:pages
npx wrangler pages deploy dist --project-name netraindio
```

## Publishing

The Pages project is connected to this repository's `main` branch, so a push is a deploy: Pages runs `npm run build:pages` and publishes `dist/`. Nothing else needs to run, and no secret is required for that path.

To publish by hand instead:

```bash
npm run build:pages
npx wrangler pages deploy dist --project-name netraindio   # npm run deploy:pages
```

`npx wrangler login` once, or set `CLOUDFLARE_API_TOKEN`, if you use the manual path.

## Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request: it rebuilds the packs, fails if a committed pack drifted, validates every pack, checks all 35 assets against their checksums and the 25 MiB limit, runs the test suite, then builds the bundle and the Pages directory. CI only reads the repository — it never publishes.

## Verify a deployment

```bash
curl -s https://<your-host>/api/health
curl -s https://<your-host>/packs/manifest.json
curl -s https://<your-host>/packs/hi.json
curl -s https://<your-host>/api/agent/capabilities
```

The health response identifies the engine as `netraindio/4.4.0` and reports the 35 independent language assets. The manifest records every pack's URL, byte size, SHA-256 checksum, language status and per-file size validation.

## Rollback

Revert the Git commit and redeploy. Language content is generated from `languages/`; do not hand-edit `languages/<code>.json` or `public/packs/*.json`, because the next build overwrites them.
