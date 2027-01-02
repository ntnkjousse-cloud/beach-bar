// Garde l'appli sur le téléphone : elle s'ouvre sans réseau. Le stock, lui, est géré par fire.js.
const V = 'bb-__VERSION__', FILES = __FILES__;
self.addEventListener('install', e => e.waitUntil((async () => {
  await (await caches.open(V)).addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
  // Le lien de l'équipe vient d'être touché (rien n'est encore saisi) : passer tout de suite à cette version.
  if ((await self.clients.matchAll({ includeUncontrolled: true, type: 'window' })).some(c => c.url.includes('#e='))) await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('bb-') && k !== V) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', e => { if (e.data === 'go') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(V);
    return (await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })) || fetch(e.request);
  })());
});
