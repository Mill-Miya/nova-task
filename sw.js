const PREFIX='nova-task:scope:'+encodeURIComponent(self.registration.scope)+':';
const CACHE=PREFIX+'v0.5.0-candidate';
const FILES=['./','./index.html','./style.css','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png','./js/app.js','./js/model.js','./js/storage.js','./js/firebase-config.js','./js/firebase.js','./js/category.js','./js/transfer-ui.js','./js/pass.js','./js/adapter.js','./js/pass-ledger.js','./js/pass-transport.js','./js/backup.js','./js/ui-helpers.js','./js/kanban-drag.js'];
const SHELL_HASHES={"./":"101ec57af00e79b6c08f273e6386ccd5e0a6c59f9f3da864accfccacc4f785c4","./index.html":"101ec57af00e79b6c08f273e6386ccd5e0a6c59f9f3da864accfccacc4f785c4","./style.css":"438807019bbc554f676f672df147f8a907a1e536561c147f20f4a23bea984a8e","./manifest.webmanifest":"54a41177d2f4cf39015865691bbe8eb19f8be15be3fc6f1621cdcc86d48cc5eb","./icon.svg":"48cff32c43811ff80f14afe48ad4e5ea72481856ab0c697585a4dc1f64839b82","./icon-192.png":"3ffc797049f99043f79765b849b7003bbcc0f31373b560e2c515471d5d553708","./icon-512.png":"d92a088b8470cfa30a26ea4abc08d6b5cc217afbdf674a5360cc49fb606934f5","./js/app.js":"c3b98f4867addfa0102109a944ac419ce81e34ed5b151152be812ec67c6f7f92","./js/model.js":"d5db6e3e3372a3e27c553f841dc2cb1185e655014694750adb65d92110419f6e","./js/storage.js":"9dca07213351044a781c39ab5e1804518a84f8d741a80b307e00c23c4fe521bc","./js/firebase-config.js":"c4ab44f5a1c228457b22fbcf3d8590bec483c6c0276cc6882499963e29e73666","./js/firebase.js":"f5354a6681238f4447944211c6c7b2dce505533ab199480e1d6d936858b52726","./js/category.js":"e0590160b821be44c5896899b08e2029c69505847c088b758dcbf480152e6d5a","./js/transfer-ui.js":"12f4b446f67644b8adaffbef0bbbdff2c4cbc13181ab7aa93352656a3c988716","./js/pass.js":"74ca9987a09f0899e56352792a220bc76f54de8707cf79acb18c018ee2586c15","./js/adapter.js":"7b3d93666cfb171e0bdcfd3ee982eb777381b450c1eb0e344a79b6f88f9633fb","./js/pass-ledger.js":"a3d0010b212875914a21a14c55540780c8334eb19315d068e18d7a5b9d6bd422","./js/pass-transport.js":"e18d756a6efa723f0664d5183994c42867b9bfd9240646256996b4b87ddfa347","./js/backup.js":"051717dfd4fc51bfed9478723c4ea44321521652dac54605379645fdf517f585","./js/ui-helpers.js":"24077afe7801f526dde1be9cc21833323f37b0ea5af1aa3c6cdcc67a67f02771","./js/kanban-drag.js":"7da5b808d976da83a46dcf2e32c791b2bc9d325b0a197f3408a7dcc96d85bb8a"};
// One complete, SHA-256-verified shell per worker revision. A CDN propagation
// mismatch or missing asset fails installation without activating a mixed shell.
async function checkedShellResponse(request,expected){
 const response=await fetch(request);if(!response.ok)throw Error('NOVA Task shell unavailable');
 const bytes=await response.clone().arrayBuffer();const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');
 if(digest!==expected)throw Error('NOVA Task shell version mismatch');return response;
}
async function installShell(){
 const entries=await Promise.all(FILES.map(async f=>{const request=new Request(new URL(f,self.registration.scope),{cache:'reload'});return [request,await checkedShellResponse(request,SHELL_HASHES[f])];}));
 const cache=await caches.open(CACHE);await Promise.all(entries.map(([request,response])=>cache.put(request,response)));
}
self.addEventListener('install',e=>e.waitUntil(installShell()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith(PREFIX)&&k!==CACHE)await caches.delete(k);await self.clients.claim();})()));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET')return;
 const url=new URL(e.request.url),scope=new URL(self.registration.scope);
 // Only static version-pinned SDK script URLs and whitelisted own app-shell files.
 // No API/auth/database traffic, tokens, user records, or arbitrary same-origin routes are cached.
 const sdk=url.origin==='https://www.gstatic.com'&&url.pathname.startsWith('/firebasejs/13.5.1/')&&e.request.destination==='script'&&!url.search;
 const exactKey=url.origin===scope.origin?FILES.find(f=>new URL(f,scope).href===url.href):undefined;
 // This app has no query-driven navigation. A root/index navigation with a
 // query still uses its canonical versioned HTML; arbitrary asset queries and
 // sibling paths do not gain access to this shell cache.
 const navigationKey=e.request.mode==='navigate'&&url.origin===scope.origin?(url.pathname===scope.pathname?'./':url.pathname===new URL('./index.html',scope).pathname?'./index.html':undefined):undefined;
 const shellKey=exactKey??navigationKey;
 if(sdk)e.respondWith((async()=>{const c=await caches.open(CACHE);const hit=await c.match(e.request);if(hit)return hit;const r=await fetch(e.request);if(r.ok&&r.type!=='opaque')await c.put(e.request,r.clone());return r;})());
 else if(shellKey)e.respondWith((async()=>{const c=await caches.open(CACHE),request=new Request(new URL(shellKey,scope),{cache:'reload'}),hit=await c.match(request);if(hit)return hit;try{const r=await checkedShellResponse(request,SHELL_HASHES[shellKey]);await c.put(request,r.clone());return r;}catch(e2){return Response.error();}})());
});
