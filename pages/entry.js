/**
 * pages/entry.js — the Cloudflare Pages entry point.
 *
 * Cloudflare Pages loads this file, bundled, as `dist/_worker.js`. It is the site's
 * own request handler: the API here, the published files for everything else.
 *
 * The API is served by our own handler. Static files come from the assets binding
 * when the platform provides one; otherwise they are served from the map that
 * scripts/build-bundle.mjs embeds, so the app cannot end up with a working page and
 * a dead API because of a routing setting.
 *
 * Every response leaves through withSecurityHeaders, because a `_headers` file
 * never reaches a response this handler generates.
 */

import { createApp, handleApi } from '../src/server.js';
import { withSecurityHeaders } from '../src/security.js';

let app = null;

function base64Bytes(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function embedded(request) {
  const table = typeof __ASSETS === 'undefined' ? null : __ASSETS;
  if (!table) return null;
  const pathname = new URL(request.url).pathname;
  const path = pathname === '/' ? '/index.html' : pathname;
  const hit = table[path];
  if (!hit) return null;
  const body = hit.encoding === 'base64' ? base64Bytes(hit.body) : hit.body;
  return new Response(body, {
    headers: { 'content-type': hit.type, 'cache-control': 'public, max-age=300' },
  });
}

export default {
  async fetch(request, env) {
    if (!app) app = createApp();

    const apiResponse = await handleApi(request, app);
    if (apiResponse) return withSecurityHeaders(apiResponse);

    const fromTable = embedded(request);
    if (fromTable) return withSecurityHeaders(fromTable);

    // Per-language packs live as independent /packs/*.json static assets.
    // Never inline them into the function: the platform measures each asset
    // separately against its 25 MiB limit.
    if (env.ASSETS) return withSecurityHeaders(await env.ASSETS.fetch(request));
    return withSecurityHeaders(new Response('Not found', { status: 404 }));
  },
};
