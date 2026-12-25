const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),http=require('http'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]),exe=path.resolve(process.argv[3]);
const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname,f=path.resolve(root,p.slice(1)||'index.html');if(!f.startsWith(root+'/')||!fs.existsSync(f)||!fs.statSync(f).isFile())return res.writeHead(404).end();res.writeHead(200,{'Content-Type':p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':p.endsWith('.svg')?'image/svg+xml':p.endsWith('.png')?'image/png':'text/html'});res.end(fs.readFileSync(f))});
const day=24*60*60*1000,base=new Date(2026,11,25,12,0,0).getTime();
const old='fixture-aged-done',recent='fixture-recent-done',boundary='fixture-boundary-done',missing='fixture-missing-timestamp',archived='fixture-archive-done',trashed='fixture-trash-done',unresolved='fixture-unresolved-pass',pending='fixture-pending-done',conflict='fixture-conflict-done',open='fixture-open-task';
const card=(p,id)=>p.locator('#board .task-card[data-id="'+id+'"]'),lane=(p,s)=>p.locator('#board .lane[data-status="'+s+'"]'),text=(p,str)=>p.locator('#board').getByText(str,{exact:true});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port,b=await chromium.launch({executablePath:exe,headless:true,chromiumSandbox:true,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','--disable-background-networking']});
 let checks=0;function pass(msg){console.log('PASS',msg);checks++;}
 async function make(width,height,mobile,{protections=false}={}){
  const c=await b.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});await c.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(String(e)));
  await p.clock.install({time:base});await p.goto(origin);await p.locator('#demo').click();await p.locator('#workspace').waitFor({state:'visible'});
  await p.evaluate(async({day,old,recent,boundary,missing,archived,trashed,unresolved,pending,conflict,open,protections})=>{
   const {Store}=await import('./js/storage.js'),{stageV2,mergeRecord,compareAndSet}=await import('./js/model.js');const st=new Store('demo-local');
   await st.mutate(s=>{
    s.records={};s.pending={};const now=Date.now(),d=new Date(now),due=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
    const add=(id,title,delta,extra={})=>{const op=stageV2(s,id,{title,status:'Done',category:'大学',due,tags:'試験',...extra},false,0);mergeRecord(s,compareAndSet(null,op,now-delta));};
    add(old,'旧完了',day+10000,{order:9001});add(recent,'最近の完了',day-3600000,{order:1024});add(boundary,'境界予定',day-20000,{order:2048});add(missing,'時刻不明',day+10000,{order:3072});delete s.records[missing].updatedAt;add(archived,'保管済み完了',day+10000,{archived:true});add(trashed,'ゴミ箱完了',day+10000,{trashed:true});add(open,'未完了',0,{status:'To Do',order:1024});
    if(protections){add(unresolved,'PASS確認中',day+10000);s.passLedger={registry:{},items:{synthetic:{taskId:unresolved,state:'unknown'}},history:[]};add(pending,'送信待ち',day+10000);stageV2(s,pending,{notes:'未送信のメモ'},false,1);add(conflict,'競合中',day+10000);const op=stageV2(s,conflict,{notes:'未解決の案'},false,1);s.pending[conflict]={...op,state:'conflict',reason:'テスト競合'};}
   });st.close();
  },{day,old,recent,boundary,missing,archived,trashed,unresolved,pending,conflict,open,protections});
  await p.waitForFunction(()=>document.querySelector('#metrics').textContent.includes('完了')&&document.querySelector('#dashboardLists').textContent.includes('境界予定'));
  return {c,p,errors};
 }
 async function records(p){return p.evaluate(async()=>{const {Store}=await import('./js/storage.js');const st=new Store('demo-local'),s=await st.read();st.close();return s;});}
 try{
  {const {c,p,errors}=await make(1365,768,false);
   const before=await records(p);assert.equal(await card(p,old).count(),0);assert.equal(await card(p,recent).count(),1);assert.equal(await card(p,boundary).count(),1);assert.equal(await card(p,missing).count(),1);assert.equal(await card(p,archived).count(),0);
   assert.equal(await lane(p,'Done').locator('.count').innerText(),'3');assert.match(await p.locator('#doneLaneHistory').innerText(),/1件を非表示/);assert.match(await p.locator('#metrics').innerText(),/完了\s*4/);pass('desktop normal Kanban hides old Done, retains missing timestamp and total count');
   // Keep a drag alive across the locally scheduled expiry; expiry must be deferred until dragend.
   await card(p,open).dispatchEvent('dragstart');await p.clock.runFor(21000);assert.equal(await card(p,boundary).count(),1);await card(p,open).dispatchEvent('dragend');await p.clock.runFor(40);await card(p,boundary).waitFor({state:'detached'});assert.deepEqual(await records(p),before);pass('24-hour boundary defers during drag and hides without changing IndexedDB');
   await p.locator('#search').fill('旧完了');assert.equal(await card(p,old).count(),0);await p.locator('#doneLaneHistory').click();assert.equal(await p.locator('#workspace').getAttribute('data-scope'),'history');assert.equal(await p.locator('#mainHeading').innerText(),'完了履歴');assert.equal(await p.locator('#search').inputValue(),'');assert.equal(await card(p,old).count(),1);assert.equal(await card(p,archived).count(),1);assert.equal(await card(p,trashed).count(),0);assert.equal(await card(p,open).count(),0);assert.equal(await p.locator('#viewDetails').isVisible(),false);pass('one-click history lists recent/aged/archived Done only and has independent filters');
   await p.locator('#search').fill('旧完了');assert.equal(await card(p,old).count(),1);assert.equal(await p.locator('#board .task-card').count(),1);await p.locator('#search').fill('');await p.locator('#categoryFilter').selectOption('大学');assert.equal(await card(p,old).count(),1);await p.locator('#tagFilter').selectOption('試験');assert.equal(await card(p,boundary).count(),1);pass('history searchable and category/tag filters work');
   await card(p,archived).locator('[data-action=restore]').click();await p.waitForFunction(id=>document.querySelector('#board .task-card[data-id="'+id+'"] [data-action=complete]'),archived);assert.equal((await records(p)).records[archived].archived,false);
   await card(p,boundary).locator('[data-action=complete]').click();await card(p,boundary).waitFor({state:'detached'});assert.equal((await records(p)).records[boundary].status,'To Do');
   await p.locator('#tasksNav').click();assert.equal(await p.locator('#search').inputValue(),'旧完了');await p.locator('#resetFilters').click();assert.equal(await lane(p,'To Do').locator('.task-card[data-id="'+boundary+'"]').count(),1);pass('restore archived Done, reopen hidden completion, return to unchanged normal filters');
   const oldBefore=(await records(p)).records[old];await card(p,open).dragTo(lane(p,'Done'),{targetPosition:{x:8,y:260}});await lane(p,'Done').locator('.task-card[data-id="'+open+'"]').waitFor({state:'visible'});assert.deepEqual((await records(p)).records[old],oldBefore);pass('moving a task into Done never rewrites hidden historical records');
   await p.locator('[data-view=list]').click();assert.equal(await card(p,old).count(),0);await p.locator('[data-view=calendar]').click();assert.equal(await text(p,'旧完了').count(),0);await p.locator('#dashboardNav').click();assert.equal(await p.locator('#dashboardLists').getByText('旧完了',{exact:true}).count(),0);assert.deepEqual(errors,[]);pass('normal list, calendar, dashboard hide old completion');await c.close();
  }
  {const {c,p,errors}=await make(390,844,true,{protections:true});
   assert.equal(await p.locator('#workspace').getAttribute('data-scope'),'dashboard');await p.locator('#mobileStatsToggle').tap();assert.equal(await p.locator('#dashboardLists').getByText('旧完了',{exact:true}).count(),0);
   await p.locator('#mobileTasks').tap();assert.equal(await card(p,old).count(),0);for(const id of [missing,unresolved,pending,conflict])assert.equal(await card(p,id).count(),1);
   assert.equal(await card(p,pending).locator('.meta').getByText('送信待ち',{exact:true}).count(),1);pass('mobile Today/List retain unknown timestamp, pending, conflict and unresolved PASS rather than hiding them');
   await p.locator('#mobileCalendar').tap();assert.equal(await text(p,'旧完了').count(),0);assert.equal(await text(p,'最近の完了').count(),1);
   await p.locator('#mobileCalendarMode').tap();assert.equal(await text(p,'旧完了').count(),0);
   await p.locator('#mobileMore').tap();await p.locator('#historyNav').tap();assert.equal(await p.locator('#workspace').getAttribute('data-scope'),'history');assert.equal(await card(p,old).count(),1);assert.equal(await card(p,trashed).count(),0);assert.equal(await card(p,archived).count(),1);
   await p.locator('#mobileTools').tap();await p.locator('#search').fill('旧完了');assert.equal(await p.locator('#board .task-card').count(),1);await p.locator('#search').fill('');pass('mobile calendar hides older Done; More → history accessible with search');
   const size=await p.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth}));assert(size.scroll<=size.width+1);
   await p.locator('#mobileMore').tap();await p.locator('#mobileKanbanNav').tap();await p.locator('#mobileLanes [data-status=Done]').tap();assert.equal(await card(p,old).count(),0);await p.locator('#doneLaneHistory').tap();assert.equal(await card(p,old).count(),1);assert.deepEqual(errors,[]);pass('mobile Kanban Done lane also opens history; no horizontal overflow');await c.close();
  }
  console.log(checks+'/'+checks+' browser checks passed');
 }finally{await b.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
