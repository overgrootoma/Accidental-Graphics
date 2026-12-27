/* Maakt de app offline bruikbaar. Met internet krijg je altijd de nieuwste versie,
   zonder internet de laatst bewaarde. */
const CACHE = 'onderleggertoren-1';
const FILES = ['./', 'index.html', 'style.css', 'manifest.webmanifest', 'js/shape.js', 'js/mesh.js', 'js/import.js', 'js/app.js',
  'vendor/three.bundle.js', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('onderleggertoren-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url), font = /^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (e.request.method !== 'GET' || (url.origin !== location.origin && !font)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), kept = await cache.match(e.request, { ignoreSearch: !font });
    if (font && kept) return kept;
    try {
      const fresh = await fetch(e.request);
      if (fresh.ok || fresh.type === 'opaque') cache.put(e.request, fresh.clone());
      return fresh;
    } catch (err) { if (kept) return kept; throw err; }
  })());
});
