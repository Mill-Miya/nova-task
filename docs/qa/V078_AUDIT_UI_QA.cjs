const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),http=require('http'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]),exe=path.resolve(process.argv[3]);
const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname,f=path.resolve(root,p.slice(1)||'index.html');if(!f.startsWith(root+'/')||!fs.existsSync(f)||!fs.statSync(f).isFile())return res.writeHead(404).end();res.writeHead(200,{'Content-Type':p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':p.endsWith('.svg')?'image/svg+xml':p.endsWith('.png')?'image/png':'text/html'});res.end(fs.readFileSync(f))});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port,b=await chromium.launch({executablePath:exe,headless:true,chromiumSandbox:true,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','--disable-background-networking']});
 try{
 for(const [w,h] of [[390,844],[1365,768]]){
 const mobile=w<761,c=await b.newContext({viewport:{width:w,height:h},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block',timezoneId:'Asia/Tokyo'});
 let external=0;await c.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():(external++,r.abort()));
 const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.clock.install({time:new Date('2026-12-25T12:00:05+09:00')});
 await p.goto(origin);await p.locator('#demo').click();await p.locator('#workspace').waitFor({state:'visible'});
 await p.locator(mobile?'#mobileAdd':'#newTask').click();await p.locator('#title').fill('QA 期限時刻確認');await p.locator('#dueMMDD').fill('1225');
 if(mobile&&!await p.locator('#dueTime').isVisible())await p.locator('#mobileEssentials > summary').click();
 await p.locator('#dueTime').fill('12:00');await p.locator('#saveTask').click();await p.locator('#taskDialog').waitFor({state:'hidden'});
 await p.locator('#dashboardLists .mini-title').filter({hasText:'QA 期限時刻確認'}).first().waitFor();
 assert.equal(await p.locator('#dashboardLists .dash-box').filter({has:p.locator('h3').filter({hasText:'期限超過'})}).locator('.mini-title').filter({hasText:'QA 期限時刻確認'}).count(),0);
 const before=external;await p.clock.fastForward(60000);
 await p.waitForFunction(()=>[...document.querySelectorAll('#dashboardLists .dash-box')].some(x=>x.querySelector('h3')?.textContent.includes('期限超過')&&x.textContent.includes('QA 期限時刻確認')));
 assert.equal(external,before);
 // Check rolling date without losing a dirty editor draft.
 await p.locator('#dashboardLists .mini-title').filter({hasText:'QA 期限時刻確認'}).first().click();await p.locator('#taskDialog').waitFor();await p.locator('#title').fill('QA 未保存編集');
 await p.clock.fastForward(12*60*60*1000);await p.waitForFunction(()=>document.querySelector('#dateText').textContent.includes('12月26日'));assert.equal(await p.locator('#title').inputValue(),'QA 未保存編集');assert.equal(external,before);
 // Cancel close then confirm; on both desktop/mobile.
 let dialog1; p.once('dialog',async d=>{dialog1=d.message();await d.dismiss()});await p.locator('#closeDialog').click();assert(await p.locator('#taskDialog').isVisible());assert.match(dialog1,/未保存/);assert.equal(await p.locator('#title').inputValue(),'QA 未保存編集');
 p.once('dialog',d=>d.accept());await p.keyboard.press('Escape');await p.locator('#taskDialog').waitFor({state:'hidden'});
 // Existing date/time still intact then explicitly remove.
 await p.locator('#dashboardLists .mini-title').filter({hasText:'QA 期限時刻確認'}).first().click();await p.locator('#taskDialog').waitFor();
 await p.locator('#dueMMDD').fill('');assert.equal(await p.locator('#dueTime').inputValue(),'12:00');
 let dialog2;p.once('dialog',async d=>{dialog2=d.message();await d.dismiss()});await p.locator('#saveTask').click();assert(await p.locator('#taskDialog').isVisible());assert.match(dialog2,/期限時刻/);assert(await p.locator('#dueTime').isVisible());assert.equal(await p.locator('#dueTime').inputValue(),'12:00');
 p.once('dialog',d=>d.accept());await p.locator('#saveTask').click();await p.locator('#taskDialog').waitFor({state:'hidden'});
 const saved=await p.evaluate(async()=>{const {Store}=await import('./js/storage.js');const st=new Store('demo-local');const s=await st.read();st.close();return Object.values(s.records).find(t=>t.title==='QA 期限時刻確認')});
 assert.equal(saved.due,'');assert.equal(saved.dueTime,'');assert.deepEqual(errors,[]);console.log('PASS deadline clear/cancel, unsaved close/Escape, deadline/day boundary, draft retention, no extra external requests',w);
 await c.close();
 }
 }finally{await b.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
