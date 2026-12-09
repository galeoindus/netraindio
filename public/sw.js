/**
 * public/sw.js — the offline shell.
 *
 * The page runs the engine in the tab, so what it needs to work with no network is
 * the shell (HTML, CSS, app.js) and the engine modules. Both are precached here on
 * install. The API is not required to start; it is only reached when the engine
 * could not load, and then this worker answers from the last good response.
 *
 * Two rules, and nothing else:
 *   navigations and API GETs  network first, cache as the fallback
 *   everything else           cache first, refreshed in the background
 *
 * Bump CACHE when the precache list changes: the old cache is deleted on activate.
 */

const VERSION = '4.2.0';
const CACHE = `netraindio-${VERSION}`;

const PRECACHE = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/manifest.webmanifest',
  '/logo-96.png',
  '/favicon.ico',
  '/favicon-32.png',
  '/apple-touch-icon.png',
  '/engine/nlp/script.js',
  '/engine/nlp/text.js',
  '/engine/nlp/translit.js',
  '/engine/nlp/identify.js',
  '/engine/nlp/names.js',
  '/engine/languages/packs.generated.js',
  '/engine/languages/names.generated.js',
  '/engine/languages/grammar.generated.js',
  '/engine/languages/registry.js',
  '/engine/translate/grammar.js',
  '/engine/translate/engine.js',
  '/engine/translate/understand.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // One missing file must not leave the worker uninstalled: add what is there.
      .then((cache) => Promise.all(PRECACHE.map((path) => cache.add(path).catch(() => {}))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

const isNetworkFirst = (url) => url.pathname.startsWith('/api/');

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate' || isNetworkFirst(url)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // Only a complete, same-origin 200 is worth keeping.
          if (response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          if (request.mode === 'navigate') {
            const shell = await caches.match('/index.html');
            if (shell) return shell;
          }
          return new Response(
            JSON.stringify({ error: 'You are offline and this response is not cached.' }),
            { status: 503, headers: { 'content-type': 'application/json; charset=utf-8' } },
          );
        }),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => cached);
      return cached ?? network;
    }),
  );
});
