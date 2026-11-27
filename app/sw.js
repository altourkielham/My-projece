const C='maestro-v3';
const PRE=["./", "index.html", "app.js", "styles.css", "manifest.json", "icon.svg", "../data/ingredients.json", "../data/products.json", "../data/settings.json", "../images/PZ01.jpg", "../images/PZ02.jpg", "../images/PZ03.jpg", "../images/PZ04.jpg", "../images/PZ05.jpg", "../images/PZ06.jpg", "../images/PZ07.jpg", "../images/PZ08.jpg", "../images/PZ09.jpg", "../images/PZ10.jpg", "../images/PZ11.jpg", "../images/PZ12.jpg", "../images/PZ13.jpg", "../images/PZ14.jpg", "../images/PZ15.jpg", "../images/PZ16.jpg", "../images/PZ17.jpg", "../images/PZ18.jpg"];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>Promise.all(PRE.map(u=>c.add(u).catch(()=>{})))));});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>clients.claim())));
// الكاش أولاً (يعمل بدون إنترنت)، ويُحدَّث من الشبكة في الخلفية
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const u=new URL(e.request.url);if(u.origin!==location.origin&&u.hostname!=='www.gstatic.com')return;
  e.respondWith(caches.open(C).then(async c=>{
    const hit=await c.match(e.request,{ignoreSearch:true});
    const net=fetch(e.request).then(r=>{if(r.ok)c.put(e.request,r.clone());return r}).catch(()=>null);
    return hit||(await net)||new Response('offline',{status:503});
  }));
});
