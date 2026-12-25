const PREFIX='nova-task:scope:'+encodeURIComponent(self.registration.scope)+':';
const FILES=['./','./index.html','./style.css','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png','./js/app.js','./js/model.js','./js/storage.js','./js/firebase-config.js','./js/firebase.js','./js/category.js','./js/transfer-ui.js','./js/text-intake.js','./js/text-intake-ui.js','./js/pass.js','./js/adapter.js','./js/pass-ledger.js','./js/pass-transport.js','./js/backup.js','./js/ui-helpers.js','./js/kanban-drag.js','./js/widget-snapshot.js','./js/widget-publisher.js','./js/widget-projection.js'];
const SHELL_HASHES={"./":"08788884f4f0826ec189063e1ce914c0cf573ed9b43a616a22ada9b942f83da5","./index.html":"08788884f4f0826ec189063e1ce914c0cf573ed9b43a616a22ada9b942f83da5","./style.css":"da447be543e2ac43b00253702de178dfa5be62ca49db991b426256d311b416dd","./manifest.webmanifest":"54a41177d2f4cf39015865691bbe8eb19f8be15be3fc6f1621cdcc86d48cc5eb","./icon.svg":"48cff32c43811ff80f14afe48ad4e5ea72481856ab0c697585a4dc1f64839b82","./icon-192.png":"3ffc797049f99043f79765b849b7003bbcc0f31373b560e2c515471d5d553708","./icon-512.png":"d92a088b8470cfa30a26ea4abc08d6b5cc217afbdf674a5360cc49fb606934f5","./js/app.js":"d313cdc489420eb41ece9d46f177ffdb1c847686dd2191634574e289e37c36ea","./js/model.js":"e833ab0bc65555f36aef39576b778105f58f4abefbb7f8042a7b58258fefeca0","./js/storage.js":"9dca07213351044a781c39ab5e1804518a84f8d741a80b307e00c23c4fe521bc","./js/firebase-config.js":"c4ab44f5a1c228457b22fbcf3d8590bec483c6c0276cc6882499963e29e73666","./js/firebase.js":"0fc9d72ea725337e9c1e3aa1f72c6bc535ac78374f69125ca0c6564a45e305d4","./js/category.js":"b3529efb7193c01de638aa46d63a898ffcc6d0f8dd1ea533dcd465f18b120df8","./js/transfer-ui.js":"1b812b81adc16ae605158d58b705c71eefd53ecb7a74b36e0f66b01ac1c66037","./js/pass.js":"3e343ab957b378b4817e76874619e689e494ac93f8dbcb6c4fe0e29ab7a9dd53","./js/adapter.js":"7b3d93666cfb171e0bdcfd3ee982eb777381b450c1eb0e344a79b6f88f9633fb","./js/pass-ledger.js":"0c0a64ff322e0f18bd50a1ab082a1e40ea1cdaf5ae87880aac6598ed0fbdac74","./js/pass-transport.js":"6c8a40f0bb4a7bba5c9249122721708659e5a39fa097677a51b51f2bbac0dd6a","./js/backup.js":"3e891ba5958247e09e50661a5ea19fde8c51c9a4b7121c6fc845aeb7def1a113","./js/ui-helpers.js":"f2bc751d79b2d96fd930bdb4bab4c1b5e19e0352b47d2cb4f1b1a82498f72d96","./js/kanban-drag.js":"7da5b808d976da83a46dcf2e32c791b2bc9d325b0a197f3408a7dcc96d85bb8a","./js/widget-snapshot.js":"4e86339d8a90d4fa952c80158b2a52265a92670409044e0cf6e1b07a78f1a7e4","./js/widget-publisher.js":"1282e6fc1dd60b2dfe6a95cd04f393c607c6f7bf872d05197d9c7848e4b7157d","./js/widget-projection.js":"d36b0125c634c819f9a4a23d4d7e1043a68fe76ce613274719869d0b2821ae89","./js/text-intake.js":"507235cbd33cc6767c0959f1cd2c46ccadde0b15651f2f19f02003bd722e1f37","./js/text-intake-ui.js":"4e55fda401363e22b23f168459ca377952acfe5bdeecfa7fb09170cf1fa6aeb7"};
// Content-address every cache from the complete manifest, so a same-version
// hotfix cannot overwrite the active worker's shell.
const SDK_HASHES={"https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js":"5e91c45ba27eba8764731a071d7892413bd3aede7d5ea3ad718bbb82c61b9115","https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js":"ff4b1670d5e7b94fb34f9cb5e74268bba34cbc7c3820898ff5c50dd7afeac2a7","https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js":"cd25470df680289c51b29bd79a6106499db03607fd24e1a9e17d1bb908cecdc9"};
const sdkRequest=url=>new Request(url,{mode:'cors',credentials:'omit',redirect:'error',cache:'force-cache'});
const CACHE_NAME=crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([SHELL_HASHES,SDK_HASHES]))).then(bytes=>PREFIX+'shell:'+Array.from(new Uint8Array(bytes)).map(x=>x.toString(16).padStart(2,'0')).join(''));
// One complete, SHA-256-verified shell per worker revision. A CDN propagation
// mismatch or missing asset fails installation without activating a mixed shell.
async function checkedResponse(response,expected){
 if(!response.ok||response.type==='opaque'||response.redirected)throw Error('NOVA Task asset unavailable');
 const bytes=await response.clone().arrayBuffer();const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');
 if(digest!==expected)throw Error('NOVA Task asset version mismatch');return response;
}
async function checkedShellResponse(request,expected){return checkedResponse(await fetch(request),expected);}
async function checkedSDKResponse(request,expected){
 for(const name of await caches.keys()){if(!name.startsWith(PREFIX))continue;const hit=await (await caches.open(name)).match(request);if(!hit)continue;try{return await checkedResponse(hit,expected);}catch{/* fetch only pinned static asset */}}
 return checkedResponse(await fetch(request),expected);
}
async function installShell(){
 const entries=await Promise.all(FILES.map(async f=>{const request=new Request(new URL(f,self.registration.scope),{cache:'reload'});return [request,await checkedShellResponse(request,SHELL_HASHES[f])];}));
 const sdkEntries=await Promise.all(Object.entries(SDK_HASHES).map(async ([url,expected])=>{const request=sdkRequest(url);return [request,await checkedSDKResponse(request,expected)];}));
 const name=await CACHE_NAME,cache=await caches.open(name);
 // Sequential writes prevent a background partial put from running after failure.
 for(const [request,response] of [...entries,...sdkEntries])await cache.put(request,response);
}
self.addEventListener('install',e=>e.waitUntil(installShell()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{const name=await CACHE_NAME;for(const k of await caches.keys())if(k.startsWith(PREFIX)&&k!==name)await caches.delete(k);/* Do not claim an initially uncontrolled page halfway through its network load. */})()));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET')return;
 const url=new URL(e.request.url),scope=new URL(self.registration.scope);
 // Only static version-pinned SDK script URLs and whitelisted own app-shell files.
 // No API/auth/database traffic, tokens, user records, or arbitrary same-origin routes are cached.
 const sdk=e.request.destination==='script'&&Object.hasOwn(SDK_HASHES,url.href);
 const exactKey=url.origin===scope.origin?FILES.find(f=>new URL(f,scope).href===url.href):undefined;
 // This app has no query-driven navigation. A root/index navigation with a
 // query still uses its canonical versioned HTML; arbitrary asset queries and
 // sibling paths do not gain access to this shell cache.
 const navigationKey=e.request.mode==='navigate'&&url.origin===scope.origin?(url.pathname===scope.pathname?'./':url.pathname===new URL('./index.html',scope).pathname?'./index.html':undefined):undefined;
 const shellKey=exactKey??navigationKey;
 if(sdk)e.respondWith((async()=>{const c=await caches.open(await CACHE_NAME),request=sdkRequest(url.href),hit=await c.match(request);if(hit)return hit;try{const r=await checkedSDKResponse(request,SDK_HASHES[url.href]);await c.put(request,r.clone());return r;}catch{return Response.error();}})());
 else if(shellKey)e.respondWith((async()=>{const c=await caches.open(await CACHE_NAME),request=new Request(new URL(shellKey,scope),{cache:'reload'}),hit=await c.match(request);if(hit)return hit;try{const r=await checkedShellResponse(request,SHELL_HASHES[shellKey]);await c.put(request,r.clone());return r;}catch(e2){return Response.error();}})());
});
