/* App shell cache: opens instantly and never shows a white page without internet. API calls are never cached here. */
const V = 'buraq-shell-v2', PICS = 'buraq-pics-v2', MAX_PICS = 200; const SCOPE = new URL(self.registration.scope).pathname;
const OFFLINE = '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><body dir=rtl style="font-family:sans-serif;display:grid;place-items:center;min-height:90vh;text-align:center"><div><h2>لا يوجد اتصال</h2><p>افتح التطبيق مرة واحدة مع الإنترنت ليعمل بعدها دونه.</p><button onclick="location.reload()" style="padding:10px 24px;font-size:16px">إعادة المحاولة</button></div>';
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(fetch(SCOPE).then((r) => r.ok && keepShell(r)).catch(() => {})); }); // one visit is enough to open without internet later
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('buraq-') && k !== V && k !== PICS).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
const SAME = { ignoreVary: true }; // our files are the same whoever asks; the server's Vary header would hide saved copies
/** Files a page needs before it can be shown. */
const needs = (html) => [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map((m) => new URL(m[1], self.registration.scope)).filter((u) => u.origin === location.origin);
/** Saves the newest page, but only once all its files are here: until then the previous release stays complete and keeps opening without internet. */
async function keepShell(r) {
  const c = await caches.open(V); const old = await c.match(SCOPE, SAME); const html = await r.clone().text(); const files = needs(html);
  for (const u of files) if (!(await c.match(u.href, SAME))) { const f = await fetch(u.href); if (f.status !== 200) throw new Error('incomplete release'); await c.put(u.href, f); }
  const changed = old && (await old.text()) !== html; await c.put(SCOPE, r);
  if (changed) { const keep = new Set(files.map((u) => u.pathname)); for (const k of await c.keys()) { const p = new URL(k.url).pathname; if (p.startsWith(`${SCOPE}assets/`) && /\.(js|css)$/.test(p) && !keep.has(p)) await c.delete(k, SAME); } }
}
async function page(e) {
  const net = fetch(e.request).then((r) => { if (r.ok) e.waitUntil(keepShell(r.clone()).catch(() => {})); return r; }); const hit = await (await caches.open(V)).match(SCOPE, SAME);
  if (!hit) return net.catch(() => new Response(OFFLINE, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
  e.waitUntil(net.catch(() => {})); // weak link: after a moment show the saved page, the fresh one is stored for next time
  return Promise.race([net.then((r) => (r.ok ? r : hit)), new Promise((ok) => setTimeout(ok, 1200, hit))]).catch(() => hit);
}
async function file(e, name) {
  const c = await caches.open(name); const hit = await c.match(e.request, SAME); if (hit) return hit; const r = await fetch(e.request);
  if (r.status === 200) { const copy = r.clone(); e.waitUntil((async () => { await c.put(e.request, copy); if (name === PICS) { const ks = await c.keys(); for (const k of ks.slice(0, Math.max(0, ks.length - MAX_PICS))) await c.delete(k, SAME); } })().catch(() => {})); }
  return r;
}
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || /^\/(api|apk)/.test(u.pathname) || u.pathname === '/ws' || e.request.headers.has('range')) return;
  if (SCOPE === '/' && /^\/(admin|partner|driver)(\/|$)/.test(u.pathname)) return; // the other apps have their own shell
  if (e.request.mode === 'navigate') return e.respondWith(page(e));
  e.respondWith(file(e, u.pathname.startsWith('/uploads/') || /\.(jpe?g|webp|png)$/.test(u.pathname) ? PICS : V));
});
/* Alerts from the server, also while the app is closed. Something is always shown: browsers cancel the permission of apps that stay silent. */
const mine = (href) => { const p = new URL(href).pathname; return p.startsWith(SCOPE) && !(SCOPE === '/' && /^\/(admin|partner|driver)(\/|$)/.test(p)); };
const pages = async () => (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter((c) => mine(c.url));
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch { /* shown without details */ }
  e.waitUntil(pages().then((ps) => {
    const seen = d.tag !== 'test' && ps.some((c) => c.visibilityState === 'visible'); // the open page rings by itself
    return self.registration.showNotification(d.title || 'لديك تحديث جديد', { body: d.body || '', tag: d.tag || 'buraq', renotify: !seen, requireInteraction: !!d.urgent && !seen, silent: seen, ...(seen ? {} : { vibrate: d.urgent ? [400, 150, 400, 150, 800] : [200, 100, 200] }), icon: `${SCOPE}icon-192.png`, badge: `${SCOPE}badge-96.png`, dir: 'rtl', lang: 'ar', data: { url: d.url || '/' } });
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close(); const url = String(e.notification.data?.url || '/'); const path = url.startsWith('/') && !url.startsWith('//') ? url : '/';
  e.waitUntil(pages().then((ps) => { const c = ps.find((x) => x.focused) || ps[0]; if (!c) return self.clients.openWindow(new URL(path.slice(1), self.registration.scope).href); c.postMessage({ kind: 'open', url: path }); return c.focus(); }));
});
