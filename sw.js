const PREFIX='nova-task:scope:'+encodeURIComponent(self.registration.scope)+':';
const CACHE=PREFIX+'v0.4.0-candidate';
const FILES=['./','./index.html','./style.css','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png','./js/app.js','./js/model.js','./js/storage.js','./js/firebase-config.js','./js/firebase.js','./js/category.js','./js/transfer-ui.js','./js/pass.js','./js/adapter.js','./js/pass-ledger.js','./js/pass-transport.js','./js/backup.js'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES))));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith(PREFIX)&&k!==CACHE)await caches.delete(k);await self.clients.claim();})()));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET')return;
 const url=new URL(e.request.url),scope=new URL(self.registration.scope);
 // Only static version-pinned SDK script URLs and whitelisted own app-shell files.
 // No API/auth/database traffic, tokens, user records, or arbitrary same-origin routes are cached.
 const sdk=url.origin==='https://www.gstatic.com'&&url.pathname.startsWith('/firebasejs/13.5.1/')&&e.request.destination==='script'&&!url.search;
 const staticFile=url.origin===scope.origin&&FILES.some(f=>new URL(f,scope).href===url.href);
 if(sdk)e.respondWith((async()=>{const c=await caches.open(CACHE);const hit=await c.match(e.request);if(hit)return hit;const r=await fetch(e.request);if(r.ok&&r.type!=='opaque')await c.put(e.request,r.clone());return r;})());
 else if(staticFile)e.respondWith((async()=>{const c=await caches.open(CACHE);try{const r=await fetch(e.request,{cache:'no-cache'});if(r.ok)await c.put(e.request,r.clone());return r;}catch(e2){return await c.match(e.request)??Response.error();}})());
});
