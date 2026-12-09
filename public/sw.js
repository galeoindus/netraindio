/* Offline app shell and first-party browser engine; pack JSON is cached on demand. */
const CACHE_NAME = 'netraindio-v4.2.0';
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
    await cache.addAll(SHELL);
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
