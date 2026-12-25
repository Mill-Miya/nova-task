const PREFIX='nova-task:scope:'+encodeURIComponent(self.registration.scope)+':';
const FILES=['./','./index.html','./style.css','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png','./js/app.js','./js/model.js','./js/storage.js','./js/firebase-config.js','./js/firebase.js','./js/category.js','./js/transfer-ui.js','./js/pass.js','./js/adapter.js','./js/pass-ledger.js','./js/pass-transport.js','./js/backup.js','./js/ui-helpers.js','./js/kanban-drag.js','./js/widget-snapshot.js','./js/widget-publisher.js','./js/widget-projection.js'];
const SHELL_HASHES={"./":"584f917c9c6baf52f27e55275b21e660038260f301748b673d34a1cd2c67d65b","./index.html":"584f917c9c6baf52f27e55275b21e660038260f301748b673d34a1cd2c67d65b","./style.css":"5adb34780f88778ec060e86e6ea9fa244ef284b06810feb535e9eb2467ab8fdf","./manifest.webmanifest":"54a41177d2f4cf39015865691bbe8eb19f8be15be3fc6f1621cdcc86d48cc5eb","./icon.svg":"48cff32c43811ff80f14afe48ad4e5ea72481856ab0c697585a4dc1f64839b82","./icon-192.png":"3ffc797049f99043f79765b849b7003bbcc0f31373b560e2c515471d5d553708","./icon-512.png":"d92a088b8470cfa30a26ea4abc08d6b5cc217afbdf674a5360cc49fb606934f5","./js/app.js":"070f04351737670942f380b396c215c5e0b3b5966a2ddd2026d8a10a481daf27","./js/model.js":"fd9df220b693586ee627bbc341e9d06f8d46ce0f5f7b5756a24742e417556806","./js/storage.js":"9dca07213351044a781c39ab5e1804518a84f8d741a80b307e00c23c4fe521bc","./js/firebase-config.js":"c4ab44f5a1c228457b22fbcf3d8590bec483c6c0276cc6882499963e29e73666","./js/firebase.js":"504da8171b59a23fb26d0147df5704f17250fca36f1b8765a249ce99cebdf10b","./js/category.js":"e0590160b821be44c5896899b08e2029c69505847c088b758dcbf480152e6d5a","./js/transfer-ui.js":"1cf96b6fe4f72d3a073096d67baed809788dd4320120261797061fecb584304a","./js/pass.js":"7ae2823d114abb3fc3bc9348f35d63d2f8f1ffeae203420c707440101fd49c2d","./js/adapter.js":"7b3d93666cfb171e0bdcfd3ee982eb777381b450c1eb0e344a79b6f88f9633fb","./js/pass-ledger.js":"702e637b4360f51dad3225423912943b46c72cd43d93f118a7466e8772758385","./js/pass-transport.js":"e18d756a6efa723f0664d5183994c42867b9bfd9240646256996b4b87ddfa347","./js/backup.js":"cab3405744c26668f84667a9b068ac4e15c3d04275fe696e249594626bcad6b7","./js/ui-helpers.js":"f2bc751d79b2d96fd930bdb4bab4c1b5e19e0352b47d2cb4f1b1a82498f72d96","./js/kanban-drag.js":"7da5b808d976da83a46dcf2e32c791b2bc9d325b0a197f3408a7dcc96d85bb8a","./js/widget-snapshot.js":"4e86339d8a90d4fa952c80158b2a52265a92670409044e0cf6e1b07a78f1a7e4","./js/widget-publisher.js":"2ec2191998f1af5c23df19d2ae49b3dd69ab8f8277a830d0efae28162fdfd937","./js/widget-projection.js":"d36b0125c634c819f9a4a23d4d7e1043a68fe76ce613274719869d0b2821ae89"};
// Content-address every cache from the complete manifest, so a same-version
// hotfix cannot overwrite the active worker's shell.
const CACHE_NAME=crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(SHELL_HASHES))).then(bytes=>PREFIX+'shell:'+Array.from(new Uint8Array(bytes)).map(x=>x.toString(16).padStart(2,'0')).join(''));
// One complete, SHA-256-verified shell per worker revision. A CDN propagation
// mismatch or missing asset fails installation without activating a mixed shell.
async function checkedShellResponse(request,expected){
 const response=await fetch(request);if(!response.ok)throw Error('NOVA Task shell unavailable');
 const bytes=await response.clone().arrayBuffer();const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');
 if(digest!==expected)throw Error('NOVA Task shell version mismatch');return response;
}
async function installShell(){
 const entries=await Promise.all(FILES.map(async f=>{const request=new Request(new URL(f,self.registration.scope),{cache:'reload'});return [request,await checkedShellResponse(request,SHELL_HASHES[f])];}));
 const name=await CACHE_NAME,cache=await caches.open(name);
 // Sequential writes prevent a background partial put from running after failure.
 for(const [request,response] of entries)await cache.put(request,response);
}
self.addEventListener('install',e=>e.waitUntil(installShell()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{const name=await CACHE_NAME;for(const k of await caches.keys())if(k.startsWith(PREFIX)&&k!==name)await caches.delete(k);/* Do not claim an initially uncontrolled page halfway through its network load. */})()));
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
 if(sdk)e.respondWith((async()=>{const c=await caches.open(await CACHE_NAME);const hit=await c.match(e.request);if(hit)return hit;const r=await fetch(e.request);if(r.ok&&r.type!=='opaque')await c.put(e.request,r.clone());return r;})());
 else if(shellKey)e.respondWith((async()=>{const c=await caches.open(await CACHE_NAME),request=new Request(new URL(shellKey,scope),{cache:'reload'}),hit=await c.match(request);if(hit)return hit;try{const r=await checkedShellResponse(request,SHELL_HASHES[shellKey]);await c.put(request,r.clone());return r;}catch(e2){return Response.error();}})());
});
