const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]),exe=path.resolve(process.argv[3]);
const asset=(pathname)=>path.resolve(root,decodeURIComponent(pathname.slice(1))||'index.html');
const mime=(f)=>f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':f.endsWith('.png')?'image/png':'text/html';
const server=http.createServer((req,res)=>{const f=asset(new URL(req.url,'http://127.0.0.1').pathname);if(!f.startsWith(root+'/')||!fs.existsSync(f)||!fs.statSync(f).isFile())return res.writeHead(404).end();res.writeHead(200,{'Content-Type':mime(f)});res.end(fs.readFileSync(f));});
// The public-facing URL and auth module are simulated for layout and handler tests only.
// Every request is intercepted or blocked; no real credentials or Firebase access.
const simulatedOrigin='https://nova-task-login-qa.example';
const mockAuth=`export const isGoogleUser=u=>u?.provider==='google';export const isAllowedOwner=()=>false;
export async function connectFirebase(){window.mockConnect=(window.mockConnect||0)+1;if(window.failInit)throw Error('TEST_INITIALIZATION_FAILED');
 let observer;const auth={currentUser:null};return {auth,clearOwner(){},capabilities:{},observe(fn){observer=fn;queueMicrotask(()=>observer(null));},async login(){window.mockLogin=(window.mockLogin||0)+1;if(!window.denyOwner)throw Object.assign(Error('TEST_POPUP_FAILED'),{code:'test/popup-failed'});auth.currentUser={uid:'synthetic-test-only',provider:'google'};await observer(auth.currentUser);},async verifyOwner(){window.ownerChecks=(window.ownerChecks||0)+1;return false;},async logout(){auth.currentUser=null;await observer(null);}};}`;
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const loopback='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:exe,headless:true,chromiumSandbox:true,args:['--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1,EXCLUDE localhost','--disable-background-networking']});
 let count=0;const pass=m=>{count++;console.log('PASS',m);};
 async function make(w,h,origin=simulatedOrigin,failInit=false){const c=await browser.newContext({viewport:{width:w,height:h},hasTouch:w<761,isMobile:w<761,serviceWorkers:'block'});await c.addInitScript(f=>{window.failInit=f;},failInit);
  const errors=[],outbound=[];await c.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==origin){outbound.push(u.href);return r.abort();}if(u.pathname==='/js/firebase.js')return r.fulfill({body:mockAuth,contentType:'application/javascript'});if(origin===loopback)return r.continue();const f=asset(u.pathname);if(!f.startsWith(root+'/')||!fs.existsSync(f)||!fs.statSync(f).isFile())return r.fulfill({status:404,body:'Not found'});return r.fulfill({path:f,contentType:mime(f)});});
  const p=await c.newPage();p.on('pageerror',e=>errors.push(String(e)));await p.goto(origin);await p.waitForFunction(()=>window.mockConnect===1);return {p,c,errors,outbound};
 }
 try{
  for(const [w,h] of [[320,720],[390,844],[1365,768]]){
   const {p,c,errors,outbound}=await make(w,h);
   await p.locator('#login').waitFor({state:'visible'});await p.waitForFunction(()=>!document.getElementById('login').disabled);
   for(const id of ['demo','gateMessage','theme','appInfo','syncStatus','logout','workspace'])assert.equal(await p.locator('#'+id).isVisible(),false,id);
   assert.equal(await p.locator('footer').isVisible(),false);assert.equal(await p.locator('.top .version').isVisible(),false);assert.equal(await p.locator('.top .brand').isVisible(),true);
   assert.equal(await p.locator('#gate').innerText(),'Googleでログイン');assert.equal(await p.locator('#demo').isDisabled(),true);
   const visible=await p.evaluate(()=>Array.from(document.querySelectorAll('button')).filter(b=>!!b.getClientRects().length).map(b=>b.id));assert.deepEqual(visible,['login']);
   const geometry=await p.evaluate(()=>({sw:document.documentElement.scrollWidth,cw:innerWidth,b:document.querySelector('#login').getBoundingClientRect().toJSON(),h:innerHeight}));
   assert(geometry.sw<=geometry.cw+1&&geometry.b.height>=44&&geometry.b.left>=0&&geometry.b.right<=geometry.cw+1&&geometry.b.top>=0&&geometry.b.bottom<=geometry.h);
   // Clicking hidden demo cannot enter the workspace on a non-loopback origin.
   assert.equal(await p.evaluate(()=>{const d=document.querySelector('#demo');d.click();return d.onclick===null;}),true);assert.equal(await p.locator('#workspace').isVisible(),false);
   await p.locator('#login').click();await p.locator('#gateMessage').waitFor({state:'visible'});assert.match(await p.locator('#gateMessage').innerText(),/ログインできません: test\/popup-failed/);assert.equal(await p.evaluate(()=>window.mockLogin),1);assert.equal(await p.locator('#login').isEnabled(),true);assert.equal(await p.locator('#workspace').isVisible(),false);
   await p.evaluate(()=>window.denyOwner=true);await p.locator('#login').click();await p.waitForFunction(()=>document.querySelector('#gateMessage').textContent.includes('許可された本人'));assert.equal(await p.locator('#gateMessage').isVisible(),true);assert.equal(await p.evaluate(()=>window.ownerChecks),1);assert.equal(await p.locator('#workspace').isVisible(),false);
   assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);pass(w+'px public: logo/login only, valid layout, popup error and denied owner feedback, no demo');await c.close();
  }
  const failure=await make(390,844,simulatedOrigin,true);await failure.p.locator('#gateMessage').waitFor({state:'visible'});await failure.p.waitForFunction(()=>document.querySelector('#gateMessage').textContent.includes('TEST_INITIALIZATION_FAILED'));assert.equal(await failure.p.locator('#login').isDisabled(),true);assert.deepEqual(failure.errors,[]);assert.deepEqual(failure.outbound,[]);pass('initialization error retained');await failure.c.close();
  for(const [w,h] of [[390,844],[1365,768]]){
   const {p,c,errors,outbound}=await make(w,h,loopback);
   await p.locator('#demo').waitFor({state:'visible'});await p.locator('#demo').click();await p.locator('#workspace').waitFor({state:'visible'});assert.equal(await p.locator('#gate').isVisible(),false);assert.match(await p.locator('#syncStatus').innerText(),/端末内デモ/);assert.equal(await p.locator('#appInfo').isVisible(),true);await p.locator('#appInfo').click();assert.equal(await p.locator('#checkUpdate').isVisible(),true);assert.equal(await p.locator('#infoDialog').isVisible(),true);await p.locator('#closeInfo').click();if(w<761){await p.locator('#mobileMore').click();await p.locator('#mobileLogoutNav').click();}else await p.locator('#logout').click();await p.locator('#gate').waitFor({state:'visible'});assert.equal(await p.locator('#demo').isVisible(),true);assert.equal(await p.locator('#workspace').isVisible(),false);assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);pass(w+'px loopback demo and app info remain available, logout returns to gate');await c.close();
  }
  console.log(count+'/'+count+' browser checks passed');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
