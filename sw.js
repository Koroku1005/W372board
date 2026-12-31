// 有網路就抓最新版，沒網路才用上次的快取
const CACHE = 'shift-v21';
const FILES = ['./', 'index.html', 'core.js', 'solarlunar.min.js', 'data.json', 'names.js', 'names.json', 'manifest.webmanifest', 'icon-192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k.startsWith('shift-')).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), key = u.origin + u.pathname;
    try {
      const r = await fetch(e.request, { cache: 'no-cache', signal: AbortSignal.timeout(6000) });
      if (r.ok) cache.put(key, r.clone());
      return r;
    } catch (err) {
      return (await cache.match(key)) || Response.error();
    }
  })());
});
