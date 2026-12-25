const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),http=require('http'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]),exe=path.resolve(process.argv[3]);
const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname,f=path.resolve(root,p.slice(1)||'index.html');if(!f.startsWith(root+'/')||!fs.existsSync(f)||!fs.statSync(f).isFile())return res.writeHead(404).end();res.writeHead(200,{'Content-Type':p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':p.endsWith('.svg')?'image/svg+xml':p.endsWith('.png')?'image/png':'text/html'});res.end(fs.readFileSync(f))});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port,b=await chromium.launch({executablePath:exe,headless:true,chromiumSandbox:true,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','--disable-background-networking']});
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));let checks=0;
 function pass(msg){console.log('PASS',msg);checks++;}
 async function make(width,height,mobile){const c=await b.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});await c.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(String(e)));await p.goto(origin);await p.locator('#demo').click();await p.locator('#workspace').waitFor({state:'visible'});return {c,p,errors};}
 async function read(p,id){return p.evaluate(async id=>{const {Store}=await import('./js/storage.js');const st=new Store('demo-local'),s=await st.read();st.close();return s.records[id]},id);}
 const statuses=['Backlog','To Do','Doing','Waiting','Done'];
 const lane=(p,s)=>p.locator('#board .lane[data-status="'+s+'"]');
 const card=(p,id)=>p.locator('#board .task-card[data-id="'+id+'"]');
 async function inLane(p,id,s){await lane(p,s).locator('.task-card[data-id="'+id+'"]').waitFor({state:'visible'});assert.equal((await read(p,id)).status,s);}
 try{
  {const {c,p,errors}=await make(1365,768,false);
   assert.equal(await p.locator('#workspace').getAttribute('data-scope'),'active');assert.equal(await p.locator('#mainHeading').innerText(),'カンバン');assert.equal(await p.locator('#tasksNav').getAttribute('aria-pressed'),'true');assert.match(await p.locator('#tasksNav').innerText(),/カンバン/);
   assert.equal(await p.locator('#dashboardContent').isVisible(),false);assert.deepEqual(await p.locator('#board .lane:visible').evaluateAll(a=>a.map(n=>n.dataset.status)),statuses);
   async function checkLanes(){
    await p.waitForFunction(()=>document.querySelector('#board').style.getPropertyValue('--kanban-min-height')!==''&&[...document.querySelectorAll('#board .lane')].every(n=>n.getBoundingClientRect().height>=280));
    const grid=await p.locator('#board .lane:visible').evaluateAll(a=>a.map(n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,height:r.height,bottom:r.bottom};}));assert(grid.every((r,i)=>i===0||r.x>grid[i-1].x&&Math.abs(r.y-grid[0].y)<1&&Math.abs(r.height-grid[0].height)<1));
    const v=await p.evaluate(()=>({height:innerHeight,width:innerWidth,scrollWidth:document.documentElement.scrollWidth}));assert(grid.every(r=>r.bottom>=v.height-40));assert(v.scrollWidth<=v.width+1);
   }
   await checkLanes();pass('desktop immediately displays five equal-height columns filling viewport, no horizontal overflow');
   // Clearing the Doing lane with keyboard dropdown establishes a genuine empty drop lane.
   const doing=lane(p,'Doing').locator('.task-card').first(),oldId=await doing.getAttribute('data-id');await doing.locator('[data-action="status"]').focus();await p.keyboard.press('ArrowDown');await p.keyboard.press('Enter');await inLane(p,oldId,'Waiting');assert.equal(await lane(p,'Doing').locator('.task-card').count(),0);pass('keyboard dropdown moves status without a separate drag-handle button');
   const back=lane(p,'Backlog').locator('.task-card').first(),id=await back.getAttribute('data-id');assert.equal(await back.getAttribute('draggable'),'true');assert.equal(await p.locator('#board [data-action="move"]').count(),0);assert.equal(await back.locator('.card strong').evaluate(n=>getComputedStyle(n).cursor),'grab');assert.notEqual(await back.locator('[data-action="status"]').evaluate(n=>getComputedStyle(n).cursor),'grab');
   const target=lane(p,'Doing');await target.locator('.empty').waitFor({state:'visible'});const rect=await target.boundingBox();const targetPosition={x:Math.floor(rect.width/2),y:Math.floor(rect.height-18)};const hit=await target.evaluate((el,pos)=>{const r=el.getBoundingClientRect();return document.elementFromPoint(r.left+pos.x,r.top+pos.y)===el;},targetPosition);assert.equal(hit,true,'blank lower region must be actual lane hit target');
   await back.dragTo(target,{sourcePosition:{x:8,y:8},targetPosition});await inLane(p,id,'Doing');pass('desktop native drag Backlog to lower blank area of empty Doing persists in IndexedDB');
   await card(p,id).locator('[data-action="status"]').focus();await p.keyboard.press('ArrowDown');await p.keyboard.press('Enter');await inLane(p,id,'Waiting');pass('desktop keyboard status fallback persists after drag');
   await p.setViewportSize({width:1365,height:900});await p.waitForFunction(()=>document.querySelector('#board .lane').getBoundingClientRect().bottom>=innerHeight-40);await checkLanes();pass('desktop viewport resize preserves full-height equal lanes');
   await p.locator('[data-view="list"]').click();assert.equal(await p.locator('#board').evaluate(n=>n.classList.contains('list-mode')),true);assert((await p.locator('#board [data-action=move]').count())>0);await p.locator('#dashboardNav').click();assert.equal(await p.locator('#dashboardContent').isVisible(),true);await p.locator('#tasksNav').click();assert.equal(await p.locator('#dashboardContent').isVisible(),false);assert.equal(await p.locator('#board .lane:visible').count(),5);pass('dashboard reachable; sidebar returns straight to Kanban from List');
   await p.locator('#logout').click();await p.locator('#gate').waitFor({state:'visible'});await p.locator('#demo').click();await p.locator('#workspace').waitFor({state:'visible'});assert.equal(await p.locator('#workspace').getAttribute('data-scope'),'active');assert.equal(await p.locator('#board .lane:visible').count(),5);await inLane(p,id,'Waiting');assert.deepEqual(errors,[]);pass('desktop session re-entry opens Kanban, retaining edited task');await c.close();
  }
  {const {c,p,errors}=await make(390,844,true);
   assert.equal(await p.locator('#workspace').getAttribute('data-scope'),'dashboard');assert.equal(await p.locator('#mainHeading').innerText(),'今日');assert.equal(await p.locator('#dashboardContent').isVisible(),true);assert.equal(await p.locator('#taskViews').isVisible(),false);pass('mobile Today remains initial view');
   await p.locator('#mobileMore').click();await p.locator('#mobileKanbanNav').tap();assert.equal(await p.locator('#workspace').getAttribute('data-scope'),'active');assert.equal(await p.locator('#mobileLanes').isVisible(),true);assert.equal(await p.locator('#mobileLanes [data-status]').count(),5);await p.locator('#mobileLanes [data-status="Backlog"]').tap();let back=lane(p,'Backlog').locator('.task-card').first(),id=await back.getAttribute('data-id');assert.equal(await back.locator('[data-action="move"]').isVisible(),true);pass('mobile More → Kanban retains five lane choices + move handle');
   // A real CDP emulated touch sequence moves the explicit handle to the drop bar.
   const handle=back.locator('[data-action="move"]');await handle.evaluate(e=>e.scrollIntoView({block:'center',inline:'center'}));await sleep(100);const h=await handle.boundingBox(),x=Math.round(h.x+h.width/2),y=Math.round(h.y+h.height/2),cdp=await c.newCDPSession(p),point=(x,y)=>({x,y,id:1,radiusX:1,radiusY:1,force:1});
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point(x,y)]});await sleep(50);
   await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[point(x+18,y)]});await sleep(50);
   await p.locator('#touchDropBar').waitFor({state:'visible'});
   const drop=await p.locator('#touchDropBar [data-drop-status="Doing"]').boundingBox();await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[point(Math.round(drop.x+drop.width/2),Math.round(drop.y+drop.height/2))]});await sleep(70);
   await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await p.locator('#touchDropBar').waitFor({state:'hidden'});await inLane(p,id,'Doing');pass('mobile emulated touch drag Backlog to Doing persists in IndexedDB');
   await sleep(550);await card(p,id).locator('[data-action="move"]').tap();await p.locator('#moveDialog').waitFor({state:'visible'});await p.locator('#moveStatus').selectOption('Waiting');await p.locator('#moveApply').tap();await p.locator('#moveDialog').waitFor({state:'hidden'});await inLane(p,id,'Waiting');pass('mobile tap-to-move fallback persists status');
   await p.locator('#mobileTasks').tap();assert.equal(await p.locator('#board').evaluate(n=>n.classList.contains('list-mode')),true);await p.locator('#mobileToday').tap();assert.equal(await p.locator('#mainHeading').innerText(),'今日');assert.deepEqual(errors,[]);pass('mobile Tasks list / Today navigation unchanged');await c.close();
  }
  console.log('Total:',checks,'checks passed');
 }finally{await b.close();server.close()}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
