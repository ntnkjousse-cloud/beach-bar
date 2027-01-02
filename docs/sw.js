// Garde l'appli sur le téléphone : elle s'ouvre sans réseau. Le stock, lui, est géré par fire.js.
const V = 'bb-9851e99893', FILES = ["./","./app.js","./config.js","./face.js","./fire.js","./fonts/m300.woff2","./fonts/m300i.woff2","./fonts/m400.woff2","./fonts/m500.woff2","./fonts/m600.woff2","./fonts/m700.woff2","./icons/192.png","./icons/512.png","./icons/apple.png","./icons/logo.svg","./icons/mask.png","./logic.js","./manifest.webmanifest","./style.css","./vendor/xlsx.js"];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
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
