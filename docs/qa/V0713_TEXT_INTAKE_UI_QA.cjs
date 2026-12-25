const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),http=require('http'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]),exe=path.resolve(process.argv[3]);
const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname,f=path.resolve(root,p.slice(1)||'index.html');if(!f.startsWith(root+'/')||!fs.existsSync(f)||!fs.statSync(f).isFile())return res.writeHead(404).end();res.writeHead(200,{'Content-Type':p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':p.endsWith('.svg')?'image/svg+xml':p.endsWith('.png')?'image/png':'text/html'});res.end(fs.readFileSync(f))});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port,b=await chromium.launch({executablePath:exe,headless:true,chromiumSandbox:true,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','--disable-background-networking']});
 let checks=0;function pass(msg){console.log('PASS',msg);checks++;}
 async function make(width,height,mobile){const c=await b.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block',timezoneId:'Asia/Tokyo'});await c.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(String(e)));await p.goto(origin);await p.locator('#demo').click();await p.locator('#workspace').waitFor({state:'visible'});return {c,p,errors};}
 const rows=p=>p.locator('#textIntakeRows .intake-row');
 const row=(p,i)=>rows(p).nth(i);
 const pick=(p,i)=>row(p,i).locator('input[type=checkbox]');
 const title=(p,i)=>row(p,i).locator('input[type=text]').first();
 const due=(p,i)=>row(p,i).locator('input[type=date]');
 const time=(p,i)=>row(p,i).locator('input[type=time]');
 const cat=(p,i)=>row(p,i).locator('select');
 const parse=async(p,memo,count)=>{await p.locator('#textIntakeInput').fill(memo);await p.locator('#textIntakeParse').click();await p.waitForFunction(n=>document.querySelectorAll('#textIntakeRows .intake-row').length===n&&!document.querySelector('#textIntakeParse').disabled,count);};
 const open=async p=>{await p.locator('#openTextIntake').click();await p.locator('#textIntakeDialog').waitFor({state:'visible'});};
 const apply=async p=>{await p.locator('#textIntakeApply').click();await p.locator('#textIntakeDialog').waitFor({state:'hidden'});};
 const state=async p=>p.evaluate(async()=>{const {Store}=await import('./js/storage.js');const st=new Store('demo-local'),s=await st.read();st.close();return s;});
 const cancel=async p=>{p.once('dialog',d=>d.accept());await p.locator('#textIntakeClose').click();await p.locator('#textIntakeDialog').waitFor({state:'hidden'});};
 const recs=s=>Object.values(s.records);
 const get=(s,name)=>recs(s).find(x=>x.title===name);
 const future=await (async()=>{const d=new Date();return String(d.getFullYear()+1)+'-01-06';})();
 try{
  {const {c,p,errors}=await make(1365,768,false);
   const initial=await state(p);assert.equal(recs(initial).length,5);
   assert.equal(await p.locator('#board .lane:visible').count(),5);await open(p);
   const n=await p.evaluate(()=>new Date().getFullYear());
   await parse(p,'31日までに資料提出、1月6日 TOEIC受験',2);
   assert.equal(await title(p,0).inputValue(),'資料提出');assert.equal(await title(p,1).inputValue(),'TOEIC受験');
   assert.match(await due(p,0).inputValue(),/-31$/);assert.match(await due(p,1).inputValue(),/^\d{4}-01-06$/);assert.equal(await cat(p,1).inputValue(),'資格');
   assert.equal(await pick(p,0).isChecked(),true);assert.equal(await pick(p,1).isChecked(),true);
   assert(await row(p,0).locator('.intake-warnings').isVisible());assert.equal(recs(await state(p)).length,5);
   pass('PC initial Kanban + two-task paste, inferred dates visible and selected; no save on parse');
   await title(p,0).fill('合成資料A');await cat(p,0).selectOption('大学');await time(p,0).fill('18:30');
   if(!await row(p,0).locator('details').evaluate(x=>x.open))await row(p,0).locator('summary').click();
   await row(p,0).getByLabel('1件目のタグ').fill('試験用, 提出');await row(p,0).getByLabel('1件目の詳細説明').fill('承認した説明だけ');
   // Two synchronous activations exercise the modal operation gate, not just a slow double-click.
   await p.evaluate(()=>{const b=document.querySelector('#textIntakeApply');b.click();b.click();});
   await p.locator('#textIntakeDialog').waitFor({state:'hidden'});
   const saved=await state(p),a=get(saved,'合成資料A'),t=get(saved,'TOEIC受験');assert.equal(recs(saved).length,7);assert(a);assert(t);assert.equal(a.category,'大学');assert.equal(a.categoryId,'base-0');assert.equal(a.dueTime,'18:30');assert.equal(a.notes,'承認した説明だけ');assert.equal(a.tags,'試験用, 提出');assert.equal(a.status,'Backlog');assert.equal(t.status,'Backlog');assert(!JSON.stringify(saved).includes('31日までに資料提出'));assert(!Object.hasOwn(a,'source'));assert.equal(Object.keys(saved.pending).length,0);pass('review fields, atomic save two tasks, double activation safe, raw memo not saved');
   await open(p);await parse(p,'1月6日 TOEIC受験\n明日 合成資料Bを提出\n明日 合成資料Bを提出',3);
   assert.equal(await pick(p,0).isDisabled(),true);assert.equal(await pick(p,2).isDisabled(),true);assert.equal(await pick(p,1).isChecked(),true);assert.match(await p.locator('#textIntakeSummary').innerText(),/重複 2件/);await apply(p);
   assert.equal(recs(await state(p)).length,8);pass('existing and in-batch duplicate blocked; unique candidate committed');
   await open(p);await parse(p,'2月30日 申請',1);assert.equal(await pick(p,0).isChecked(),false);assert.equal(await due(p,0).inputValue(),'');assert.equal(await p.locator('#textIntakeApply').isDisabled(),true);assert(await row(p,0).locator('.intake-warnings').isVisible());await title(p,0).fill('合成申請');await due(p,0).fill((n+1)+'-02-28');await pick(p,0).check();await apply(p);assert.equal(get(await state(p),'合成申請').due,(n+1)+'-02-28');pass('invalid date never guessed; explicit edit/selection can register');
   await open(p);await parse(p,'<img src=x onerror="window.__INTAKE_XSS=1"> 明日 資料',1);assert.equal(await p.locator('#textIntakeRows img').count(),0);assert.equal(await p.evaluate(()=>window.__INTAKE_XSS),undefined);assert.equal(await pick(p,0).isChecked(),false);await cancel(p);assert.equal(recs(await state(p)).length,9);pass('injected markup is text and cancel adds nothing');
   await open(p);await parse(p,'明日 合成キャンセル',1);p.once('dialog',d=>d.dismiss());await p.locator('#textIntakeClose').click();assert(await p.locator('#textIntakeDialog').isVisible());assert.equal(await title(p,0).inputValue(),'合成キャンセル');
   await p.locator('#textIntakeInput').fill('変更した文章');assert.equal(await rows(p).count(),0);assert.equal(await p.locator('#textIntakeApply').isDisabled(),true);await cancel(p);pass('cancel refusal preserves input; changed source invalidates preview');
   // A distinct tab writes an identical future task while the preview is open.
   await open(p);await parse(p,'明日 合成アトミック1\n明日 合成アトミック2',2);await pick(p,0).check();await pick(p,1).check();const d=await due(p,1).inputValue();
   const other=await c.newPage();await other.goto(origin);await other.locator('#demo').click();await other.locator('#workspace').waitFor({state:'visible'});
   await other.evaluate(async d=>{const {Store}=await import('./js/storage.js');const {uid,stageV2,mergeRecord,compareAndSet}=await import('./js/model.js');const st=new Store('demo-local');await st.mutate(s=>{const id=uid(),op=stageV2(s,id,{title:'合成アトミック2',due:d,category:'その他'},false,0);mergeRecord(s,compareAndSet(null,op,Date.now()));});st.close();},d);
   const before=await state(p);await p.locator('#textIntakeApply').click();await p.waitForFunction(()=>document.querySelector('#textIntakeError').textContent.includes('既にあります')&&!document.querySelector('#textIntakeParse').disabled);const after=await state(p);
   assert.equal(recs(after).length,recs(before).length);assert(!get(after,'合成アトミック1'));assert(get(after,'合成アトミック2'));assert.equal(await title(p,0).inputValue(),'合成アトミック1');await cancel(p);await other.close();pass('concurrent duplicate checked inside real IndexedDB transaction; entire batch unchanged and preview retained');
   // Pending-conflict state is blocked too, although it is not present in records.
   await p.evaluate(async()=>{const {Store}=await import('./js/storage.js');const {uid,stageV2}=await import('./js/model.js');const st=new Store('demo-local');await st.mutate(s=>{const id=uid(),op=stageV2(s,id,{title:'合成保留重複',due:'',category:'その他'},false,0);s.pending[id]={...op,state:'conflict',attempted:true};});st.close();});
   await open(p);await parse(p,'合成保留重複',1);assert.equal(await pick(p,0).isDisabled(),true);assert.equal(await p.locator('#textIntakeApply').isDisabled(),true);await cancel(p);pass('pending/conflict draft duplicates excluded');
   await open(p);await p.locator('#textIntakeInput').fill('文'.repeat(12001));await p.locator('#textIntakeParse').click();await p.waitForFunction(()=>!!document.querySelector('#textIntakeError').textContent&&!document.querySelector('#textIntakeParse').disabled);assert.equal(await rows(p).count(),0);assert.equal((await p.locator('#textIntakeInput').inputValue()).length,12001);await cancel(p);pass('over-cap input rejected without silent truncation');
   assert.deepEqual(errors,[]);await c.close();
  }
  {const {c,p,errors}=await make(390,844,true);
   assert.equal(await p.locator('#workspace').getAttribute('data-scope'),'dashboard');assert.equal(await p.locator('#openTextIntake').isVisible(),false);
   await p.locator('#mobileAdd').tap();await p.locator('#taskDialog').waitFor({state:'visible'});assert(await p.locator('#openTextIntakeFromEditor').isVisible());
   await p.locator('#title').fill('未保存の合成案');p.once('dialog',d=>d.dismiss());await p.locator('#openTextIntakeFromEditor').tap();assert(await p.locator('#taskDialog').isVisible());assert.equal(await p.locator('#title').inputValue(),'未保存の合成案');
   p.once('dialog',d=>d.accept());await p.locator('#openTextIntakeFromEditor').tap();await p.locator('#textIntakeDialog').waitFor({state:'visible'});assert.equal(await p.locator('#taskDialog').isVisible(),false);
   await parse(p,'明日 合成レポート提出',1);assert.equal(await title(p,0).inputValue(),'合成レポート提出');
   const noOverflow=await p.locator('#textIntakeDialog').evaluate(n=>n.scrollWidth<=n.clientWidth+2);assert.equal(noOverflow,true);
   await cat(p,0).selectOption('大学');await time(p,0).fill('17:15');await apply(p);const t=get(await state(p),'合成レポート提出');assert(t);assert.equal(t.dueTime,'17:15');assert.equal(t.categoryId,'base-0');assert.equal(t.status,'Backlog');assert(!get(await state(p),'未保存の合成案'));assert.deepEqual(errors,[]);await c.close();pass('mobile Add route, dirty editor cancel/confirm, compact preview, real IndexedDB save');
  }
  console.log('Total:',checks,'checks passed');
 }finally{await b.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exitCode=1})
