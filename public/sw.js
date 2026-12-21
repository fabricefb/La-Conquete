const CACHE_NAME = 'la-conquete-v17';
const PRECACHE_URLS = [
  '/',
  '/manifest.json',
];

/* Le serveur renvoie index.html pour un fichier absent (repli SPA). Si ce
   repli est mis en cache sous l'URL d'un .js, le site reste blanc jusqu'à
   la purge du cache. On ne met donc en cache que les vraies ressources. */
function isHtml(response) {
  return (response.headers.get('content-type') || '').includes('text/html');
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Skip non-GET and cross-origin
  if (request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;

  // API et back-office local : réseau uniquement, le service worker ne
  // s'en mêle jamais (pas de cache de données sensibles ni de réponses API).
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/__local-admin/')) return;

  // Static assets: cache-first, sans jamais conserver un repli HTML
  if (url.pathname.match(/\.(js|css|png|jpg|jpeg|svg|ico|woff2?)$/)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached && !isHtml(cached)) return cached;
        return fetch(request).then((response) => {
          if (response.ok && !isHtml(response)) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return response;
        });
      })
    );
    return;
  }

  // HTML pages: network-first, fallback to cache
  event.respondWith(
    fetch(request).then((response) => {
      if (response.ok && isHtml(response)) {
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
      }
      return response;
    }).catch(() => caches.match(request))
  );
});
