const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),http=require('http'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]),exe=path.resolve(process.argv[3]);
const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname,f=path.resolve(root,p.slice(1)||'index.html');if(!f.startsWith(root+'/')||!fs.existsSync(f)||!fs.statSync(f).isFile())return res.writeHead(404).end();res.writeHead(200,{'Content-Type':p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':'text/html'});res.end(fs.readFileSync(f))});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port,b=await chromium.launch({executablePath:exe,headless:true,chromiumSandbox:true,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','--disable-background-networking']});
 let checks=0;function pass(msg){console.log('PASS',msg);checks++;}
 const get=(s,t)=>Object.values(s.records).find(x=>x.title===t);
 const row=(p,i)=>p.locator('#textIntakeRows .intake-row').nth(i);
 const title=(p,i)=>row(p,i).locator('input[type=text]').first();
 const due=(p,i)=>row(p,i).locator('input[type=date]');
 const time=(p,i)=>row(p,i).locator('input[type=time]');
 const urls=(p,i)=>row(p,i).getByLabel((i+1)+'件目の関連URL');
 const pick=(p,i)=>row(p,i).locator('input[type=checkbox]');
 const parse=async(p,memo,count)=>{await p.locator('#textIntakeInput').fill(memo);await p.locator('#textIntakeParse').click();await p.waitForFunction(n=>document.querySelectorAll('#textIntakeRows .intake-row').length===n&&!document.querySelector('#textIntakeParse').disabled,count);};
 const open=async p=>{await p.locator('#openTextIntake').click();await p.locator('#textIntakeDialog').waitFor({state:'visible'});};
 const apply=async p=>{await p.locator('#textIntakeApply').click();await p.locator('#textIntakeDialog').waitFor({state:'hidden'});};
 const cancel=async p=>{p.once('dialog',d=>d.accept());await p.locator('#textIntakeClose').click();await p.locator('#textIntakeDialog').waitFor({state:'hidden'});};
 const state=async p=>p.evaluate(async()=>{const {Store}=await import('./js/storage.js');const st=new Store('demo-local'),s=await st.read();st.close();return s;});
 async function make(width,height,mobile){const c=await b.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,timezoneId:'Asia/Tokyo',serviceWorkers:'block'}),outbound=[],errors=[];await c.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===origin)return r.continue();outbound.push(u.href);return r.abort();});const p=await c.newPage();p.on('pageerror',e=>errors.push(String(e)));await p.goto(origin);await p.locator('#demo').click();await p.locator('#workspace').waitFor({state:'visible'});return {c,p,errors,outbound};}
 async function editorLinks(p,task,expected,multi){
  await p.locator('#board .task-card[data-id="'+task.id+'"] .card').click();await p.locator('#taskDialog').waitFor({state:'visible'});if(!await p.locator('#editorDetails').evaluate(x=>x.open))await p.locator('#editorDetails summary').click();
  const field=p.locator(multi?'#relatedURLs':'#relatedURL');assert.equal(await field.inputValue(),expected.join('\n'));
  const links=await p.locator('#safeLink a').evaluateAll(xs=>xs.map(x=>({href:x.getAttribute('href'),target:x.target,rel:x.rel})));
  assert.deepEqual(links,expected.map(href=>({href,target:'_blank',rel:'noopener noreferrer'})));await p.locator('#closeDialog').click();await p.locator('#taskDialog').waitFor({state:'hidden'});
 }
 try{
  {const {c,p,errors,outbound}=await make(1365,768,false),n=await p.evaluate(()=>new Date().getFullYear()),y=String(n+1),a='https://example.com/a?x=1&y=2',reviewed='https://example.com/reviewed#part',b1='https://example.org/b',b2='https://example.net/c';
   await open(p);const count0=Object.keys((await state(p)).records).length;
   await parse(p,y+'/1/6 13:00 合成資料提出 '+a+' '+y+'/1/9 18:30 合成試験準備\n'+y+'/1/12 9:00 合成会議',3);
   assert.deepEqual(await Promise.all([0,1,2].map(i=>title(p,i).inputValue())),['合成資料提出','合成試験準備','合成会議']);
   assert.deepEqual(await Promise.all([0,1,2].map(i=>due(p,i).inputValue())),[y+'-01-06',y+'-01-09',y+'-01-12']);
   assert.deepEqual(await Promise.all([0,1,2].map(i=>time(p,i).inputValue())),['13:00','18:30','09:00']);
   assert.equal(await urls(p,0).inputValue(),a);assert(await urls(p,0).isVisible());assert.equal(await urls(p,1).inputValue(),'');assert.equal(await urls(p,2).inputValue(),'');
   assert(!await row(p,0).locator('a').count());assert.equal(Object.keys((await state(p)).records).length,count0);
   await urls(p,0).fill(reviewed);for(const i of [0,1,2])if(!await pick(p,i).isChecked())await pick(p,i).check();await apply(p);
   const saved=await state(p),single=get(saved,'合成資料提出'),t=get(saved,'合成試験準備');assert.equal(Object.keys(saved.records).length,count0+3);assert.equal(single.url,reviewed);assert.equal(single.dueTime,'13:00');assert.equal(single.schemaVersion,2);assert(!Object.hasOwn(single,'relatedUrls'));assert(!Object.hasOwn(single,'source'));assert.equal(t.dueTime,'18:30');assert(!JSON.stringify(saved).includes(a));assert.equal(get(saved,'合成会議').dueTime,'09:00');await editorLinks(p,single,[reviewed],false);
   pass('spaces and newline -> 3 tasks, exact times, editable URL not in title, single v2 saved and linked in editor');
   await open(p);await parse(p,y+'/2/1 10:15 合成連絡 '+b1+' '+b2,1);assert.equal(await urls(p,0).inputValue(),b1+'\n'+b2);assert.equal(await title(p,0).inputValue(),'合成連絡');if(!await pick(p,0).isChecked())await pick(p,0).check();await apply(p);const multi=get(await state(p),'合成連絡');assert.equal(multi.schemaVersion,3);assert.equal(multi.url,b1);assert.deepEqual(JSON.parse(multi.relatedUrls),[b1,b2]);await editorLinks(p,multi,[b1,b2],true);pass('multiple reviewed URLs follow existing v3 path and appear as safe clickable related links');
   await open(p);await parse(p,'https://example.com/only',1);assert.equal(await title(p,0).inputValue(),'');assert.equal(await urls(p,0).inputValue(),'https://example.com/only');assert.equal(await pick(p,0).isDisabled(),true);assert.equal(await p.locator('#textIntakeApply').isDisabled(),true);await title(p,0).fill('合成手動URL');assert.equal(await pick(p,0).isChecked(),false);
   await urls(p,0).fill('javascript:alert(1)');assert.equal(await pick(p,0).isDisabled(),true);await urls(p,0).fill(b1+'\n'+b1);assert.equal(await pick(p,0).isDisabled(),true);await urls(p,0).fill('https://user:pass@example.com/private');assert.equal(await pick(p,0).isDisabled(),true);
   await urls(p,0).fill(b2);assert.equal(await pick(p,0).isDisabled(),false);await pick(p,0).check();await apply(p);assert.equal(get(await state(p),'合成手動URL').url,b2);assert(outbound.every(x=>!/^https?:\/\/(?:example\.|user:pass)/.test(x)));pass('URL-only requires title/selection; edited unsafe/duplicate/credential links blocked; no automatic URL request');
   const gate=await p.evaluate(async()=>{const {prepareTextIntakeBatch}=await import('./js/text-intake-ui.js'),{Store}=await import('./js/storage.js'),{editorCategorySnapshot}=await import('./js/model.js');const st=new Store('demo-local'),s=await st.read();st.close();const row={draft:{title:'合成ゲート試験',category:'その他',urls:['https://example.com/a','https://example.com/b']},categorySnapshot:editorCategorySnapshot(s,null,'その他')};let error='';try{prepareTextIntakeBatch(s,[row],{allowRelatedUrls:false})}catch(e){error=e.message;}const multi=prepareTextIntakeBatch(s,[row],{allowRelatedUrls:true})[0];row.draft.urls=['https://example.com/a'];const single=prepareTextIntakeBatch(s,[row],{allowRelatedUrls:false})[0];return {error,multi,single};});assert.match(gate.error,/PASS対応データ規則/);assert.equal(gate.multi.relatedUrls,'["https://example.com/a","https://example.com/b"]');assert(!Object.hasOwn(gate.single,'relatedUrls'));pass('transaction draft preparation enforces v3 capability; one-link path remains v2');
   assert.deepEqual(errors,[]);await c.close();
  }
  {const {c,p,errors,outbound}=await make(390,844,true);await p.locator('#mobileAdd').tap();await p.locator('#taskDialog').waitFor({state:'visible'});await p.locator('#openTextIntakeFromEditor').tap();await p.locator('#textIntakeDialog').waitFor({state:'visible'});const link='https://example.com/a?long='+'x'.repeat(150);
   await parse(p,'明日 17:30 合成レポート提出 '+link,1);assert.equal(await urls(p,0).inputValue(),link);assert.equal(await time(p,0).inputValue(),'17:30');assert(await urls(p,0).isVisible());assert(await p.locator('#textIntakeDialog').evaluate(n=>n.scrollWidth<=n.clientWidth+2));if(!await pick(p,0).isChecked())await pick(p,0).check();await apply(p);const task=get(await state(p),'合成レポート提出');assert.equal(task.url,link);assert.equal(task.dueTime,'17:30');assert(outbound.every(x=>!x.includes('example.com')));assert.deepEqual(errors,[]);await c.close();pass('390px mobile intake URL/time preview and save, no horizontal overflow or URL requests');
  }
  console.log('Total:',checks,'checks passed');
 }finally{await b.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exitCode=1})
