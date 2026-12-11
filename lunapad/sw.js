// Cache first, so it opens at once with no network, or a bad one. Change VERSION with every deploy: that is what
// makes browsers fetch the whole new set, which is used from the next load.
const VERSION = 3, CACHE = 'lunapad-v' + VERSION;
const FILES = ['./', 'style.css', 'app.js', 'forms.js', 'lib.js', 'worker.js', 'lunula.js', 'manifest.json', 'icon.svg'];
self.addEventListener('install', e => e.waitUntil((async () => {
  await (await caches.open(CACHE)).addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('lunapad-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true });
    return hit || fetch(e.request);
  })());
});
