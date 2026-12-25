const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),http=require('http'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]),exe=path.resolve(process.argv[3]);
const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname,f=path.resolve(root,p.slice(1)||'index.html');if(!f.startsWith(root+'/')||!fs.existsSync(f)||!fs.statSync(f).isFile())return res.writeHead(404).end();res.writeHead(200,{'Content-Type':p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':'text/html'});res.end(fs.readFileSync(f))});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port,b=await chromium.launch({executablePath:exe,headless:true,chromiumSandbox:true,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','--disable-background-networking']});
 let checks=0;function pass(msg){console.log('PASS',msg);checks++;}
 const get=(s,t)=>Object.values(s.records).find(x=>x.title===t),count=s=>Object.keys(s.records).length;
 const rows=p=>p.locator('#textIntakeRows .intake-row'),row=(p,i)=>rows(p).nth(i),title=(p,i)=>row(p,i).locator('input[type=text]').first(),pick=(p,i)=>row(p,i).locator('input[type=checkbox]');
 const open=async p=>{await p.locator('#openTextIntake').click();await p.locator('#textIntakeDialog').waitFor({state:'visible'});};
 const close=async p=>{p.once('dialog',d=>d.accept());await p.locator('#textIntakeClose').click();await p.locator('#textIntakeDialog').waitFor({state:'hidden'});};
 const fill=async(p,memo)=>p.locator('#textIntakeInput').fill(memo);
 const click=async p=>p.locator('#textIntakeQuick').click();
 const done=async p=>p.locator('#textIntakeDialog').waitFor({state:'hidden'});
 const outcome=async p=>{await p.locator('#textIntakeOutcome').waitFor({state:'visible'});await p.waitForFunction(()=>!document.querySelector('#textIntakeParse').disabled);return p.locator('#textIntakeOutcome').innerText();};
 const state=async p=>p.evaluate(async()=>{const {Store}=await import('./js/storage.js');const st=new Store('demo-local'),s=await st.read();st.close();return s;});
 async function make(width,height,mobile){const c=await b.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,timezoneId:'Asia/Tokyo',serviceWorkers:'block'}),outbound=[],errors=[];await c.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===origin)return r.continue();outbound.push(u.href);return r.abort();});const p=await c.newPage();p.on('pageerror',e=>errors.push(String(e)));await p.goto(origin);await p.locator('#demo').click();await p.locator('#workspace').waitFor({state:'visible'});return {c,p,errors,outbound};}
 try{
  for(const width of [320,375,390,430]){
   const {c,p,errors,outbound}=await make(width,844,true);
   await p.clock.setFixedTime(new Date('2026-12-25T03:00:00Z'));
   const mobileOpen=async()=>{await p.locator('#mobileAdd').tap();await p.locator('#taskDialog').waitFor({state:'visible'});await p.locator('#openTextIntakeFromEditor').tap();await p.locator('#textIntakeDialog').waitFor({state:'visible'});};
   const before=count(await state(p));await mobileOpen();
   await fill(p,'28日 見学');assert.equal(count(await state(p)),before);
   let confirms=0;const listener=d=>{confirms++;d.dismiss()};p.on('dialog',listener);
   await p.locator('#textIntakeQuick').tap();await done(p);p.off('dialog',listener);
   const item=get(await state(p),'見学');assert.equal(item.due,'2026-12-28');assert.equal(item.status,'Backlog');assert.equal(count(await state(p)),before+1);assert.equal(confirms,0);
   await mobileOpen();await fill(p,'28日 見学');await p.locator('#textIntakeQuick').tap();await done(p);assert.equal(count(await state(p)),before+1);
   await mobileOpen();await fill(p,'1日 15時半 散策');await p.locator('#textIntakeQuick').tap();await done(p);assert.equal(get(await state(p),'散策').due,'2027-01-01');assert.equal(get(await state(p),'散策').dueTime,'15:30');
   await mobileOpen();await fill(p,'28日 25:61 見学会\n28日 見学中止\n28日\n28日 来月\n28日 散策 https://u:p@example.test/x\n28日〜29日 見学\n28日 <b>案内</b>');
   await p.locator('#textIntakeQuick').tap();assert.match(await outcome(p),/登録 0件.*要確認 7件/);assert.equal(await rows(p).count(),7);assert.equal(await pick(p,0).isChecked(),false);
   for(let i=0;i<7;i++){assert.equal(await pick(p,i).isChecked(),false);const boxes=await row(p,i).evaluate(n=>{const a=n.querySelector('input[type=date]').getBoundingClientRect(),b=n.querySelector('input[type=time]').getBoundingClientRect(),r=n.getBoundingClientRect();return {a:{l:a.left,r:a.right,b:a.bottom},b:{l:b.left,r:b.right,t:b.top},r:{l:r.left,r:r.right}};});assert(boxes.a.b<=boxes.b.t+1);assert(boxes.a.l>=boxes.r.l-1&&boxes.a.r<=boxes.r.r+1);assert(boxes.b.l>=boxes.r.l-1&&boxes.b.r<=boxes.r.r+1);}
   assert(await p.locator('#textIntakeDialog').evaluate(n=>n.scrollWidth<=n.clientWidth+2));assert.deepEqual(errors,[]);assert(outbound.every(x=>!x.startsWith('https://example.test')&&!x.startsWith('https://u:p@')));await c.close();pass(width+'px mobile: one-tap dated noun and rollover/time; duplicate skipped; safety warnings retained; date/time fields do not overlap');
  }
  console.log('Total:',checks,'checks passed');
 }finally{await b.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exitCode=1})
