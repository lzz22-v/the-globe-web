const CACHE_NAME = 'theglobe-pwa-v6';

const APP_SHELL = [
  '/',
  '/index.html',
  '/rooms.html',
  '/personagens.html',
  '/profile.html',
  '/chat.html',
  '/manifest.json',
  '/src/css/global.css',
  '/src/css/auth.css',
  '/src/css/brand.css',
  '/src/css/scrollbars.css',
  '/src/css/responsive.css',
  '/src/css/rooms.css',
  '/src/css/personagens.css',
  '/src/css/profile.css',
  '/src/css/chat.css'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(
        APP_SHELL.map((url) =>
          fetch(url, { cache: 'no-store' }).then((response) => {
            if (response && response.status === 200) {
              return cache.put(url, response);
            }
          })
        )
      )
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    // Ignore the browser's HTTP cache for app files so a deployment is picked
    // up immediately; Cache Storage remains the offline fallback.
    fetch(request, { cache: 'no-store' })
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, responseClone));
        }
        return networkResponse;
      })
      .catch(() => caches.match(request))
  );
});