const CACHE = 'room-board-app-v25';
const FILES = ['./', 'index.html', 'style.css', 'core.js', 'ocr.js', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // 共有メニューからの画像受け取り
  if (e.request.method === 'POST' && url.pathname.endsWith('/share')) {
    e.respondWith((async () => {
      const form = await e.request.formData();
      const c = await caches.open('room-board-shared');
      let i = 0;
      for (const f of form.getAll('images')) await c.put('shared-' + Date.now() + '-' + i++, new Response(f, { headers: { 'Content-Type': f.type } }));
      return Response.redirect('./', 303);
    })());
    return;
  }
  if (e.request.method !== 'GET') return;
  const own = url.origin === location.origin;
  // 自分のファイルは最新を優先、外部の文字認識部品は保存分を優先
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(e.request, { ignoreSearch: own });
    if (!own && hit) return hit;
    try {
      const res = await fetch(e.request, own ? { cache: 'no-cache' } : undefined);
      if (res.ok || res.type === 'opaque') c.put(e.request, res.clone());
      return res;
    } catch (err) {
      if (hit) return hit;
      throw err;
    }
  })());
});
