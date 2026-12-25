const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]),exe=path.resolve(process.argv[3]);
const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://localhost').pathname,f=path.resolve(root,p.slice(1)||'index.html');if(!f.startsWith(root+'/')||!fs.existsSync(f)||!fs.statSync(f).isFile())return res.writeHead(404).end();res.writeHead(200,{'Content-Type':p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':p.endsWith('.svg')?'image/svg+xml':p.endsWith('.png')?'image/png':'text/html'});res.end(fs.readFileSync(f));});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:exe,headless:true,chromiumSandbox:true,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','--disable-background-networking']});
let n=0;const pass=x=>{n++;console.log('PASS',x)},full=['Backlog','To Do','Doing','Waiting','Done'];
async function records(p,title,count){await p.waitForFunction(async({title,count})=>{const {Store}=await import('./js/storage.js');const s=new Store('demo-local'),r=await s.read();s.close();return Object.values(r.records).filter(x=>x.title===title).length>=count;},{title,count});return p.evaluate(async title=>{const {Store}=await import('./js/storage.js');const s=new Store('demo-local'),r=await s.read();s.close();return Object.values(r.records).filter(x=>x.title===title);},title);}
const opts=p=>p.locator('#taskStatus option').evaluateAll(ns=>ns.map(n=>n.value));
const examples=[['合成資格受験','event'],['合成期末試験','event'],['合成試験対策','progress'],['合成説明会に参加','event'],['合成会議参加','event'],['合成面接予定','event'],['合成説明会参加申し込み','progress']];
try{
 for(const [width,height] of [[1365,768],[320,720]]){
  const mobile=width<761,c=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block',timezoneId:'Asia/Tokyo'}),p=await c.newPage(),errors=[],outbound=[];
  p.on('pageerror',e=>errors.push(String(e)));await c.route('**/*',r=>{if(new URL(r.request().url()).origin===origin)return r.continue();outbound.push(r.request().url());return r.abort();});
  await p.goto(origin);await p.locator('#demo').click();await p.locator('#workspace').waitFor({state:'visible'});
  for(const [title,kind] of examples){const expected=kind==='event'?'To Do':'Backlog';
   await p.locator(mobile?'#mobileAdd':'#newTask').click();await p.locator('#title').fill(title);
   assert.deepEqual(await opts(p),kind==='event'?['To Do','Done']:full,title);
   await p.locator('#saveTask').click();await p.locator('#taskDialog').waitFor({state:'hidden'});
   const [manual]=await records(p,title,1);assert.equal(manual.status,expected);assert.equal(manual.tags,'');
   // Memo registration with exactly the same title, but a distinct explicit date.
   if(mobile){await p.locator('#mobileAdd').tap();await p.locator('#openTextIntakeFromEditor').tap();}
   else{await p.locator('#openTextIntake').click();}
   await p.locator('#textIntakeInput').fill('2027年1月8日 '+title);await p.locator('#textIntakeQuick').click();
   await p.locator('#textIntakeDialog').waitFor({state:'hidden'});
   const both=await records(p,title,2);const memo=both.find(x=>x.due==='2027-01-08');assert(memo,title);assert.equal(memo.status,expected);
   if(/試験|受験/u.test(title))assert(memo.tags.includes('試験'),title);
   assert(!Object.hasOwn(memo,'taskKind'));assert(!Object.hasOwn(manual,'taskKind'));
   pass(width+'px real browser manual/memo: '+title+' → '+expected);
  }
  if(!mobile){await p.locator('#dashboardNav').click();for(const [title,kind] of [['合成TOEIC受験','event'],['合成受験勉強','progress']]){
   await p.locator('#quickTitle').fill(title);await p.locator('#quickSubmit').click();const [t]=await records(p,title,1);assert.equal(t.status,kind==='event'?'To Do':'Backlog');pass('desktop quick form: '+title+' → '+t.status);
  }}
  assert.deepEqual(errors,[]);assert(outbound.every(s=>s.startsWith('https://www.gstatic.com/')));await c.close();
 }
 console.log(n+'/'+n+' browser checks passed');
}finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
