# Deploy

One Worker serves both the API and the page, from one bundle. That is deliberate: the most common failure in a project like this is a deployed page whose API is not there.

## Cloudflare Pages (the live site)

**https://netraindio.pages.dev** — project `netraindio`, built from this repository.

The project was created with an **empty build command and no output directory**, so
Pages was publishing the repository root: `README.md`, `src/` and `public/` as loose
files, with no `_worker.js` and therefore no API. Every request to `/api/*` was a 404.

It is now configured as:

| Setting | Value |
|---|---|
| Build command | `npm run build:pages` |
| Build output directory | `dist` |
| Root directory | *(repository root)* |

Security headers are sent twice over, because two layers answer requests:
`public/_headers` covers static assets served by the asset layer, and
`src/security.js` sets the same table on every response the Worker builds — a
`_headers` file never reaches a response a Worker generates.

`npm run build:pages` regenerates the packs, publishes the engine to `public/engine/`
for the browser, bundles the engine into `dist/_worker.js` (Pages advanced mode) and
copies the static tree beside it, plus a `404.html`. Pages then routes every request
through that worker: `/api/*` is answered by the engine, and static files fall through
to the asset handler.

To publish by hand instead of by push:

```bash
npm run build:pages
npx wrangler pages deploy dist --project-name netraindio
```

## Where else it is published

**https://netraindio.bholaero1980.workers.dev** — Worker `netraindio`, account `b416a8a9dfc940e61b28938c132052f5`, deployed at 100% traffic with the `workers.dev` route enabled.

Two things were wrong before that and are worth knowing:

1. The repository has **no `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` secrets**, so `.github/workflows/deploy.yml` skipped on every push — the job reports success because it deliberately does not fail without credentials, which makes a skipped deploy look like a successful one.
2. The account had **no Worker at all**, and `workers.dev` was **disabled** for the script, so even a correct upload would have answered nothing.

To make a push publish automatically, pick one:

- **Add the two repository secrets** (Settings → Secrets and variables → Actions): `CLOUDFLARE_API_TOKEN` (Workers Scripts: Edit) and `CLOUDFLARE_ACCOUNT_ID`. The existing workflow then deploys on every push to `main`.
- **Connect Workers Builds** to the GitHub repository once in the Cloudflare dashboard, with build command `npm run languages && npm run build` and deploy command `npx wrangler deploy`.

Until one of those exists, publish by hand with the two commands below.

## Cloudflare Workers (a second home, published by hand)

The Worker is the same bundle Pages serves. `.github/workflows/deploy.yml` will
publish it on a push to `main`, but only when the repository holds
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`; without them the job prints a
notice and skips rather than failing, so a push updates the Pages site and leaves
this one alone. `npm run deploy` publishes it from a machine that is logged in.

```bash
npm run deploy
```

That runs, in order:

1. `npm run languages` — regenerate every pack from the concept table;
2. `npm run build` — flatten `src/` + `worker/` into `dist/worker.js` with the packs and the static files embedded;
3. `npx wrangler deploy` — publish.

First time only:

```bash
npx wrangler login
```

`wrangler.toml` needs no AI binding, no KV, no R2 and no secrets. The whole system is the bundle.

### What the bundle contains

`scripts/build-worker.mjs` concatenates the modules in dependency order (they have unique top-level names, so stripping `import`/`export` is exact) and appends the contents of `public/` as an asset table. `worker/index.js` serves `/api/*` through `src/server.js` and everything else from that table, falling back to the `ASSETS` binding when the platform provides one.

### Verify after deploying

```bash
curl -s https://<your-worker>.workers.dev/api/health | head -20
curl -s https://<your-worker>.workers.dev/api/translate \
  -H 'content-type: application/json' -d '{"text":"good morning","to":"ta"}'
```

`/api/health` should report `"kind": "translator"` and a catalogue of 35 packs.

## Anywhere else

The API is a single exported handler and the page is static, so the system also runs as:

- **A local server** — `npm start` (port 8787, no dependencies).
- **Any Node host** — import `createApp` and `handleApi` from `src/server.js`.
- **Any static host + a function** — publish `public/` as static files and route `/api/*` to the same handler. Nothing in the engine touches the filesystem or the network at request time.

## Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request:

1. rebuild the packs and **fail if the committed files drifted** from `_concepts.json`;
2. validate every pack (schema, script ranges, duplicate surface forms);
3. run the test suite on Node 22 and 24;
4. build the Worker bundle, so a bundling break is caught before deploy;
5. build the Pages directory, so the publish path is exercised on every push.

## Rolling back

The packs are data and the engine is code, so the two roll back independently. Revert a pack commit to restore vocabulary without touching the pipeline; revert an engine commit to restore behaviour with the data intact.
