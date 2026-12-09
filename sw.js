/**
 * Service worker: cache-first app shell. API requests are never touched.
 * Bump VERSION on every frontend change so phones pick up the update.
 */
const VERSION = 'northstar-v2';
const ASSETS = [
  './', './index.html', './style.css', './manifest.json',
  './icon-192.png', './icon-512.png',
  './js/main.js', './js/time.js', './js/store.js', './js/api.js', './js/dom.js',
  './js/ui-hero.js', './js/ui-plan.js', './js/ui-audit.js', './js/ui-progress.js', './js/ui-settings.js'
];

self.addEventListener('install', (event) => {
  // cache: 'reload' skips the HTTP cache, so a new version never stores old files.
  event.waitUntil(caches.open(VERSION).then((cache) =>
    cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('northstar-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.hostname === 'script.google.com' || url.hostname.endsWith('googleusercontent.com')) return;
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  event.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const cached = await cache.match(request, { ignoreSearch: request.mode === 'navigate' });
      if (cached) return cached;
      try {
        return await fetch(request);
      } catch (error) {
        if (request.mode === 'navigate') return cache.match('./index.html');
        throw error;
      }
    })
  );
});
