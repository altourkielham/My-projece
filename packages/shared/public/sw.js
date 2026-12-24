/* App shell cache: opens instantly and never shows a white page without internet. API calls are never cached here. */
const V = 'buraq-shell-v1'; const SCOPE = new URL(self.registration.scope).pathname;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('buraq-') && k !== V && !k.includes(':')).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.pathname.startsWith('/api') || u.pathname === '/ws') return;
  if (SCOPE === '/' && /^\/(admin|partner|driver)(\/|$)/.test(u.pathname)) return; // the other apps have their own shell
  if (e.request.mode === 'navigate') { e.respondWith(fetch(e.request).then((r) => { if (r.ok) caches.open(V).then((c) => c.put(SCOPE, r.clone())).catch(() => {}); return r.clone(); }).catch(() => caches.open(V).then((c) => c.match(SCOPE)).then((r) => r || new Response('<!doctype html><meta charset=utf-8><body dir=rtl style="font-family:sans-serif;padding:40px;text-align:center"><h2>لا يوجد اتصال</h2><p>افتح التطبيق مرة واحدة مع الإنترنت أولاً.</p>', { headers: { 'content-type': 'text/html' } })))); return; }
  if (u.origin === location.origin || u.host.endsWith('gstatic.com') || u.host.endsWith('googleapis.com')) e.respondWith(caches.open(V).then(async (c) => { const hit = await c.match(e.request); if (hit) return hit; const r = await fetch(e.request); if (r.ok) c.put(e.request, r.clone()); return r; }));
});
