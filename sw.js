// Service Worker for Workout Planner PWA
// Bump this version whenever you want to force a refresh of cached files
const CACHE_NAME = 'workout-planner-v117';
// Movement demos live in their own cache so an app update never throws away the ones already viewed.
// Named after the pinned motion-data commit by analysis/demo-vendor.js. Never add demos/ to urlsToCache.
const DEMO_CACHE = 'workout-demos-80680b7';
const urlsToCache = [
  './',
  './index.html',
  './manifest.json'
];

// Install event - cache resources and activate immediately
self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(urlsToCache))
  );
});

// Activate event - clean up old caches and take control immediately
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(cacheNames => Promise.all(
      cacheNames.map(cacheName => {
        if (cacheName !== CACHE_NAME && cacheName !== DEMO_CACHE) return caches.delete(cacheName);
      })
    )).then(() => self.clients.claim())
  );
});

// Keep one version of each demo file.
async function storeDemo(cache, url, response) {
  await cache.put(url.href, response);
  const old = (await cache.keys()).filter(k => new URL(k.url).pathname === url.pathname && k.url !== url.href);
  await Promise.all(old.map(k => cache.delete(k)));
}

// Fetch event - NETWORK FIRST so updates show immediately when online,
// fall back to cache only when offline.
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  // Demo files never change under one URL (code carries ?v=<content hash>, motion files are pinned by the
  // cache name), so a demo already viewed never waits on the gym's signal. ?r= only marks a retry.
  const url = new URL(event.request.url);
  if (url.pathname.includes('/demos/')) {
    url.searchParams.delete('r');
    event.respondWith(caches.open(DEMO_CACHE).then(cache => cache.match(url.href).then(hit => hit ||
      fetch(event.request).then(response => {
        if (response.ok) event.waitUntil(storeDemo(cache, url, response.clone()).catch(() => {}));
        return response;
      }))));
    return;
  }
  event.respondWith(
    fetch(event.request)
      .then(response => {
        // Update the cache with the fresh copy
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy)).catch(() => {});
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
