/**
 * Offline app shell and first-party browser engine; pack JSON is cached on demand.
 *
 * The cache name carries the build stamp (`scripts/build-pages.mjs` replaces
 * __BUILD__). Without it a deploy could never reach a returning visitor: the old
 * shell would answer forever while the page said a new version had shipped.
 */
const BUILD = '__BUILD__';
const CACHE_NAME = `netraindio-${BUILD}`;

/** Shell files must be revalidated on every load; a stale app.js next to a new
 *  index.html is a broken page. Packs and images can be served from the cache. */
const SHELL_PATHS = new Set(['/', '/index.html', '/styles.css', '/app.js', '/manifest.webmanifest']);
const SHELL = [
  '/', '/index.html', '/styles.css', '/app.js', '/manifest.webmanifest', '/sw.js',
  '/engine/nlp/script.js', '/engine/nlp/text.js', '/engine/nlp/translit.js', '/engine/nlp/identify.js', '/engine/nlp/names.js',
  '/engine/languages/packs.generated.js', '/engine/languages/names.generated.js', '/engine/languages/grammar.generated.js', '/engine/languages/registry.js',
  '/engine/translate/grammar.js', '/engine/translate/engine.js', '/engine/translate/understand.js', '/engine/agent/workbench.js',
  '/packs/manifest.json', '/favicon.ico', '/favicon-16.png', '/favicon-32.png', '/apple-touch-icon.png', '/logo-96.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // One missing file must not leave the site with no offline shell at all: try the
    // whole list, then take what exists one by one.
    await cache.addAll(SHELL).catch(async () => {
      await Promise.all(SHELL.map((path) => cache.add(path).catch(() => {})));
    });
    // Language JSON files are cached on first use by the fetch handler below.
    // Do not precache all 35: future packs may grow close to Cloudflare's per-file limit.
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith('netraindio-') && name !== CACHE_NAME).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    // A page load goes to the network first, so a deploy is seen on the next visit;
    // everything else is served from the cache and refreshed behind it.
    if (request.mode === 'navigate') {
      try {
        const fresh = await fetch(request);
        if (fresh.ok) await cache.put(request, fresh.clone());
        return fresh;
      } catch {
        const fallback = (await cache.match(request)) ?? (await cache.match('/index.html'));
        if (fallback) return fallback;
        throw new Error('offline');
      }
    }
    const isShell = SHELL_PATHS.has(url.pathname) || url.pathname.startsWith('/engine/');
    if (isShell) {
      // Network first, cache second: a deploy is visible on the next load, and the
      // site still opens with no connection.
      try {
        const fresh = await fetch(request);
        if (fresh.ok) await cache.put(request, fresh.clone());
        return fresh;
      } catch (error) {
        const cached = await cache.match(request, { ignoreSearch: true });
        if (cached) return cached;
        throw error;
      }
    }

    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      const fresh = await fetch(request);
      if (fresh.ok && fresh.type !== 'opaque') await cache.put(request, fresh.clone());
      return fresh;
    } catch (error) {
      if (request.mode === 'navigate') {
        const fallback = await cache.match('/index.html');
        if (fallback) return fallback;
      }
      throw error;
    }
  })());
});
