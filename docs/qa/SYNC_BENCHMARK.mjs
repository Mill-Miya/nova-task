#!/usr/bin/env node
/** N.O.V.A. Task v0.6.1, synthetic Sync QA only.
 * No real Firebase SDK/network/login/DB/IndexedDB. No production data.
 * Node 24: node docs/qa/SYNC_BENCHMARK.mjs [repo-root]
 * The source Git blob SHA must match the v0.6.1 audited release.
 * --stdin-json: internal test mode, JSON object {path: UTF-8 source} on stdin.
 */
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
const expected={
  "js/firebase.js": "2ccf2cd95031ce4c3c058b3a35d335c583faabd2",
  "js/model.js": "e10877850113e2ab79395def203bc426d6179583",
  "js/category.js": "563007ea14d614ab69d971a9d6083a9e13247280",
  "js/pass-ledger.js": "40b343e6a5ebdf24484ebe5a4bf2269dc10aa000",
  "js/pass-transport.js": "b65b22bc4e17100937ff375aff1c932dadd3e3bd",
  "js/pass.js": "85f961f9ce536d335e0fec6a0d61413c8d297f5d",
  "js/adapter.js": "5e9765b6234038f7701bbb7ba814d28d2757fdf9"
};
const sourceInput=process.argv.includes('--stdin-json')?JSON.parse(readFileSync(0,'utf8')):null;
const root=resolve(process.argv[2]??'.');
const sources={};
for(const [p,sha] of Object.entries(expected)){
 const raw=sourceInput?sourceInput[p]:readFileSync(resolve(root,p),'utf8');
 if(typeof raw!=='string')throw Error('Missing source: '+p);
 const gitHash=s=>{const b=Buffer.from(s,'utf8');return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')};
 const normalized=gitHash(raw)===sha?raw:raw.replace(/\r\n/g,'\n');
 if(gitHash(normalized)!==sha)throw Error('Source SHA mismatch: '+p+'; check out audited v0.6.1 commit.');
 sources[p]=normalized;
}

const data=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64');
const urls={};
const mock=data(`
const f=()=>{};
const api=()=>globalThis.mock;
export const initializeApp=f,getAuth=f,GoogleAuthProvider=class{},signInWithPopup=f,onAuthStateChanged=f,signOut=f,setPersistence=f,browserLocalPersistence={},inMemoryPersistence={},getDatabase=f;
export const goOffline=(...a)=>api().goOffline(...a),goOnline=(...a)=>api().goOnline(...a),ref=(...a)=>api().ref(...a),query=(...a)=>api().query(...a),orderByChild=k=>({order:k}),startAt=v=>({min:v}),onChildAdded=(...a)=>api().listen('added',...a),onChildChanged=(...a)=>api().listen('changed',...a),onValue=(...a)=>api().listen('value',...a),get=(...a)=>api().get(...a),runTransaction=(...a)=>api().runTransaction(...a),serverTimestamp=()=>api().now();
`);
for(const p of ['js/model.js','js/category.js','js/pass.js','js/adapter.js','js/pass-ledger.js','js/pass-transport.js','js/firebase.js']){
 let s=sources[p];s=s.replace(/from ['"](\.\/[^'"]+)['"]/g,(m,q)=>'from '+JSON.stringify(urls['js/'+q.slice(2)]));s=s.replace(/from ['"]https:\/\/www\.gstatic\.com\/firebasejs\/13\.5\.1\/[^'"]+['"]/g,'from '+JSON.stringify(mock));urls[p]=data(s);
}
const {Sync}=await import(urls['js/firebase.js']); const {blankState,stageV2,uid}=await import(urls['js/model.js']);const assert=(await import('node:assert/strict')).default;
Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true});globalThis.document={hidden:false};const cfg={g:0};const user={uid:'fake-owner',emailVerified:true,providerData:[{providerId:'google.com'}]};const api={db:{},ownerUid:user.uid,auth:{currentUser:user},accessMode:'sentinel',passSchema:false,remoteOwner:async(_u,check)=>{cfg.g++;return check();}};
function snap(v){return{val:()=>v,forEach:fn=>{for(const x of Object.values(v||{}))fn(snap(x));}}}
const delay=ms=>new Promise(r=>setTimeout(r,ms));const tick=()=>new Promise(r=>setImmediate(r));
const rec=(id,t,i)=>({id,rev:1,lastOp:'op-'+i,deleted:false,updatedAt:t,title:'Synthetic QA '+i,notes:'abc'.repeat(30),status:'Backlog',priority:'P2',due:'',category:'Synthetic',tags:'',schemaVersion:2,dueTime:'',url:'',createdAt:t,order:i,archived:false,trashed:false,subtasks:'[]'});
function fixture(n,lat,hook=null){
 let t=1700000000000;let state=blankState();let counters={reads:0,mutates:0,cloneMs:0,render:0};const remote={tasks:{},categories:{}};for(let i=0;i<n;i++)remote.tasks['id'+i]=rec('id'+i,t+i*3600000,i);
 let now=t+n*3600000;let listeners=[],connected=true,log={listeners:0,offs:0,gates:0,gets:0,tx:0,queries:[],goOnline:0,goOffline:0};
 const dataFor=q=>{let out={};for(const [key,v] of Object.entries(remote[q.path.split('/').at(-1)]||{}))if(v.updatedAt>=q.min)out[key]=v;return out;}
 function emit(kind,path,v){for(const l of listeners.filter(x=>x.live&&x.kind===kind&&x.q.path===path&&(!x.q.min||v.updatedAt>=x.q.min)))l.cb(snap(v))}
 const mockImpl={now:()=>++now,goOffline:()=>{log.goOffline++;connected=false;},goOnline:()=>{log.goOnline++;connected=true;},ref:(_d,path)=>({path}),query:(r,...q)=>{let result={...r,...Object.assign({},...q)};log.queries.push({path:r.path,min:result.min});return result;},listen:(kind,q,cb,err,opts)=>{let l={kind,q,cb,live:true};listeners.push(l);log.listeners++;queueMicrotask(()=>{if(!l.live)return;if(q.path==='.info/connected'&&kind==='value'){cb(snap(connected));return;}if(kind==='added'){for(const v of Object.values(dataFor(q)))cb(snap(v));}if(kind==='value'){cb(snap(dataFor(q)));if(hook&&q.path.endsWith('/tasks'))hook({remote,emit});if(opts?.onlyOnce)l.live=false;}});return ()=>{if(l.live){l.live=false;log.offs++}};},get:async r=>{log.gets++;if(lat)await delay(lat);let a=r.path.split('/');return snap(remote[a.at(-2)]?.[a.at(-1)]??null);},runTransaction:async(r,cb)=>{log.tx++;if(lat)await delay(lat);let a=r.path.split('/'),c=remote[a.at(-2)],id=a.at(-1);let old=c[id],value=cb(old);if(value===undefined)return{committed:false,snapshot:snap(old)};c[id]=value;emit(old?'changed':'added','users/fake-owner/'+a.at(-2),value);return {committed:true,snapshot:snap(value)};}};
 globalThis.mock=mockImpl;cfg.g=0;api.remoteOwner=async(_u,check)=>{cfg.g++;connected=true;return check();};
 const clone=x=>{let a=performance.now();const r=structuredClone(x);counters.cloneMs+=performance.now()-a;return r}
 let tail=Promise.resolve();const store={read:async()=>{counters.reads++;await tail;return clone(state)},mutate:fn=>{counters.mutates++;const p=tail.then(()=>{const next=clone(state),result=fn(next);state=next;return{state:clone(state),result}});tail=p.then(()=>{},()=>{});return p}};
 const sync=new Sync(api,store,()=>{counters.render++},()=>{});
 const settle=async pred=>{for(let i=0;i<10000;i++){await tick();await sync.tail;if(pred()&&!sync.busy)return;}throw Error('did not settle')};
 return {remote,store,sync,counters,log,getState:()=>state,settle,active:()=>listeners.filter(x=>x.live).length,emit,connection(up){connected=up;for(const l of listeners.filter(x=>x.live&&x.q.path==='.info/connected'))l.cb(snap(up));},setRemote(id,v,kind='changed'){remote.tasks[id]=v;emit(kind,'users/fake-owner/tasks',v);},getNow:()=>now};
}
function delta(a,b){let o={};for(let k of Object.keys(a))if(typeof a[k]==='number')o[k]=a[k]-b[k];return o}


for(const n of [100,1000,5000]){
 const f=fixture(n,0);const before=performance.now();await f.sync.refresh();await f.settle(()=>f.sync.ready&&f.sync.connected);const initialMs=performance.now()-before;const first=f.sync.diagnosticsSnapshot();assert.equal(first.initialRecords,n);assert.equal(first.deltaEvents,0);assert.equal(f.getState().cursor,1700000000000+(n-1)*3600000);assert.equal(f.log.tx,0);const beforeIdle={...f.log};await delay(25);assert.equal(f.log.gets,beforeIdle.gets);assert.equal(f.log.tx,beforeIdle.tx);assert.equal(f.counters.mutates,3);const last='id'+(n-1);const initialState=f.getState().records[last];let start=performance.now();for(let i=2;i<=101;i++){const v={...initialState,rev:i,lastOp:'remote-'+i,updatedAt:f.getNow()+i};f.setRemote(last,v);}await f.settle(()=>f.getState().records[last].rev===101);const deltaMs=performance.now()-start;const after=f.sync.diagnosticsSnapshot();assert.equal(after.deltaEvents,100);const oldCursor=f.getState().cursor;document.hidden=true;f.sync.stop();assert(!f.sync.active);assert.equal(f.active(),0);let lastRec={...f.remote.tasks[last],rev:102,lastOp:'hidden-102',updatedAt:oldCursor+1000};f.setRemote(last,lastRec);assert.equal(f.getState().records[last].rev,101);document.hidden=false;start=performance.now();await f.sync.refresh();await f.settle(()=>f.sync.ready&&f.sync.connected&&f.getState().records[last].rev===102);const resumeMs=performance.now()-start;let resumed=f.sync.diagnosticsSnapshot();assert.equal(f.log.queries.at(-1).min,oldCursor-60000);assert.equal(resumed.initialRecords-after.initialRecords,1);
 const old=f.getState().records[last];await f.store.mutate(s=>stageV2(s,last,{...old,title:'Synthetic local edit'},false,old.rev));start=performance.now();await f.sync.flush();await f.settle(()=>!f.getState().pending[last]);const writeMs=performance.now()-start;const write=f.sync.diagnosticsSnapshot();assert.equal(f.log.tx,1);assert.equal(f.log.gets,1);assert.equal(f.getState().records[last].rev,103);
 console.log(JSON.stringify({n,initialMs:+initialMs.toFixed(3),initialRecords:first.initialRecords,initialBytes:first.estimatedReceivedBytes,initialMutates:3,changedCallbacks:f.counters.render,delta100Ms:+deltaMs.toFixed(3),deltaBytes:after.estimatedReceivedBytes-first.estimatedReceivedBytes,resumeMs:+resumeMs.toFixed(3),resumeRecords:resumed.initialRecords-after.initialRecords,resumeBytes:resumed.estimatedReceivedBytes-after.estimatedReceivedBytes,cursorOverlapMs:oldCursor-f.log.queries.at(-1).min,localWriteMs:+writeMs.toFixed(3),localGets:1,localTransactions:1,localAck:write.acks,storeReads:f.counters.reads,storeMutates:f.counters.mutates,simulatedCloneMs:+f.counters.cloneMs.toFixed(3),backgroundListeners:0,idleReads:0,ownerChecks:cfg.g}));
 f.sync.stop();
}


const passed=[];
const test=async(name,fn)=>{await fn();passed.push(name);console.log('PASS '+name)};
await test('post-snapshot child event delivered before snapshot mutation',async()=>{
 const f=fixture(100,0,({remote,emit})=>{const id='id99',v={...remote.tasks[id],rev:2,lastOp:'post-snapshot',updatedAt:remote.tasks[id].updatedAt+10};remote.tasks[id]=v;emit('changed','users/fake-owner/tasks',v)});
 await f.sync.refresh();await f.settle(()=>f.sync.ready&&f.getState().records.id99.rev===2);
 const d=f.sync.diagnosticsSnapshot();assert.equal(d.initialRecords,100);assert.equal(d.deltaEvents,1);assert.equal(f.getState().records.id99.lastOp,'post-snapshot');f.sync.stop();
});
await test('same timestamp two records, stale rev, tombstone, and >128 batch',async()=>{
 const f=fixture(100,0);await f.sync.refresh();await f.settle(()=>f.sync.ready&&f.sync.connected);
 const oldCursor=f.getState().cursor,t=oldCursor+10,a=f.remote.tasks.id98,b=f.remote.tasks.id99;
 for(let rev=2;rev<=257;rev++)f.setRemote(a.id,{...a,rev,lastOp:'a'+rev,updatedAt:t});
 f.setRemote(b.id,{...b,rev:2,lastOp:'b2',updatedAt:t});
 f.setRemote(b.id,{...b,rev:3,lastOp:'b3',updatedAt:t,deleted:true});
 f.emit('changed','users/fake-owner/tasks',{...b,rev:2,lastOp:'b2',updatedAt:t});
 await f.settle(()=>f.getState().records[a.id].rev===257&&f.getState().records[b.id].rev===3);
 const d=f.sync.diagnosticsSnapshot();assert.equal(d.deltaEvents,259);assert.equal(f.getState().records[b.id].deleted,true);assert.equal(f.getState().cursor,t);f.sync.stop();
});
await test('pending exact ack, unrelated stale event, and later revision',async()=>{
 const f=fixture(100,0);await f.sync.refresh();await f.settle(()=>f.sync.ready&&f.sync.connected);
 const old=f.getState().records.id99;const {result:op}=await f.store.mutate(s=>stageV2(s,old.id,{...old,title:'synthetic edit'},false,old.rev));
 const ack={...old,title:'synthetic edit',rev:2,lastOp:op.opId,updatedAt:f.getState().cursor+1};
 f.setRemote(old.id,ack);f.emit('changed','users/fake-owner/tasks',old);f.setRemote(old.id,{...ack,rev:3,lastOp:'another-remote-op',updatedAt:ack.updatedAt});
 await f.settle(()=>!f.getState().pending[old.id]&&f.getState().records[old.id].rev===3);
 assert.equal(f.getState().records[old.id].lastOp,'another-remote-op');assert.equal(f.sync.diagnosticsSnapshot().deltaEvents,3);f.sync.stop();
});
await test('stop before queued delta, resume overlap and no leak',async()=>{
 const f=fixture(100,0);await f.sync.refresh();await f.settle(()=>f.sync.ready&&f.sync.connected);
 const old=f.remote.tasks.id99,oldCursor=f.getState().cursor,g=f.sync.gen;
 f.setRemote(old.id,{...old,rev:2,lastOp:'while-hidden',updatedAt:oldCursor+1});
 document.hidden=true;f.sync.stop();await f.sync.tail;assert.equal(f.getState().records[old.id].rev,1);assert.equal(f.active(),0);
 document.hidden=false;await f.sync.refresh();await f.settle(()=>f.sync.ready&&f.sync.connected&&f.getState().records[old.id].rev===2);
 assert.equal(f.log.queries.at(-1).min,oldCursor-60000);f.sync.connectionChanged(g,false);assert.equal(f.sync.connected,true);f.sync.stop();
});
await test('duplicate start and reconnect owner recheck; no added listeners',async()=>{
 const f=fixture(100,0);await Promise.all([f.sync.refresh(),f.sync.refresh()]);await f.settle(()=>f.sync.ready&&f.sync.connected);const num=f.log.listeners,queries=f.log.queries.length,active=f.active();
 f.connection(false);assert.equal(f.sync.connected,false);f.connection(true);await f.settle(()=>f.sync.connected);
 assert.equal(f.sync.diagnosticsSnapshot().reconnects,1);assert.equal(cfg.g,2);assert.equal(f.log.listeners,num);assert.equal(f.log.queries.length,queries);assert.equal(f.active(),active);f.sync.stop();
});
await test('category/task interleave preserves each collection cursor',async()=>{
 const f=fixture(10,0);await f.sync.refresh();await f.settle(()=>f.sync.ready&&f.sync.connected);
 let t=f.getState().cursor+1;const c={id:'cat',name:'Synthetic',color:'#123456',order:1,rev:1,lastOp:'c1',deleted:false,updatedAt:t};const a=f.remote.tasks.id9;
 f.remote.categories.cat=c;f.emit('added','users/fake-owner/categories',c);f.setRemote(a.id,{...a,rev:2,lastOp:'t2',updatedAt:t});
 const c2={...c,rev:2,lastOp:'c2',updatedAt:t+1};f.remote.categories.cat=c2;f.emit('changed','users/fake-owner/categories',c2);
 await f.settle(()=>f.getState().categoryRecords.cat?.rev===2&&f.getState().records[a.id].rev===2);
 assert.equal(f.getState().categoryCursor,t+1);assert.equal(f.getState().cursor,t);assert.equal(f.sync.diagnosticsSnapshot().deltaEvents,3);f.sync.stop();
});
console.log('ADVERSARIAL '+passed.length+'/'+passed.length);
