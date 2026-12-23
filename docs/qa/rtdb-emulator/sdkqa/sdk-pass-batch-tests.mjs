import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from '@firebase/app';
import {getDatabase,connectDatabaseEmulator,ref,get,set,goOffline,goOnline,serverTimestamp,onValue,runTransaction} from '@firebase/database';
import 'fake-indexeddb/auto';
import {Sync} from './firebase.batch.js';
import {Store} from './storage.js';
import {stageV3,compareAndSet,mergeRecord} from './model.js';
import {previewImport,queueImport,readLedger,PassWorker} from './pass-ledger.js';
import {createPassTransport} from './pass-transport.js';
import {stageCategory} from './category.js';
const OWNER='DEMO_OWNER_ONLY', PROJECT='demo-nova-task', PORT=19001;
const URL='http://127.0.0.1:'+PORT+'?ns='+PROJECT;
const uid=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
const user={uid:OWNER,emailVerified:true,providerData:[{providerId:'google.com'}]};
Object.defineProperty(globalThis,'document',{configurable:true,value:{hidden:false}});
Object.defineProperty(globalThis.navigator,'onLine',{configurable:true,value:true});
const results=[];let all=[];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(label,fn,limit=12000){const end=performance.now()+limit;while(performance.now()<end){const result=await fn();if(result)return result;await sleep(30);}throw Error('timeout: '+label);}
function pass(label,detail=''){results.push(label);console.log(label,'PASS',detail);}
async function connected(db){return new Promise((resolve,reject)=>{let off;const timer=setTimeout(()=>{off?.();reject(Error('connected timeout'));},5000);off=onValue(ref(db,'.info/connected'),s=>{if(s.val()===true){clearTimeout(timer);off?.();resolve();}},e=>{clearTimeout(timer);off?.();reject(e);});});}
function createClient(label){
 const app=initializeApp({projectId:PROJECT,databaseURL:URL},label);
 const db=getDatabase(app);
 connectDatabaseEmulator(db,'127.0.0.1',PORT,{mockUserToken:{sub:OWNER,user_id:OWNER,firebase:{sign_in_provider:'google.com',identities:{}},email_verified:true}});
 const store=new Store('DEMO_LOGICAL_DEVICE_'+label);
 const statuses=[];
 const api={db,ownerUid:OWNER,auth:{currentUser:user},accessMode:'sentinel',passSchema:true,
 remoteOwner:async(_user,current)=>{goOnline(db);await connected(db);if(!current())return false;const access=(await get(ref(db,'users/'+OWNER+'/access'))).val()===true;if(!current())return false;if(access)api.passSchema=(await get(ref(db,'users/'+OWNER+'/schemaVersion'))).val()===3;return access;},
 clearOwner:()=>{api.ownerUid='';api.passSchema=false;},onAccessRevoked:()=>statuses.push('REVOKED')};
 let client={label,app,db,store,api,statuses,changed:0,sync:null};
 client.sync=new Sync(api,store,()=>client.changed++,s=>statuses.push(s));
 all.push(client);return client;
}
async function start(c){await c.sync.refresh();await waitFor(c.label+' ready',()=>c.sync.ready&&c.sync.connected);}
async function stop(c){c.sync.stop();await c.sync.tail;await waitFor(c.label+' not busy',()=>!c.sync.busy);}
async function state(c){return c.store.read();}
async function stageTask(c,i,title,base=0,deleted=false){return (await c.store.mutate(s=>stageV3(s,uid(i),{title,status:'To Do',priority:'P2',category:'Other'},deleted,base))).result;}
async function observed(c,i,rev,title){return waitFor(c.label+' task '+i+' rev '+rev,async()=>{const s=await state(c);return s.records[uid(i)]?.rev===rev&&(!title||s.records[uid(i)].title===title)&&s.records[uid(i)];});}
async function clean(c){return waitFor(c.label+' pending ack',async()=>!Object.values((await state(c)).pending).some(p=>p.state==='pending'));}
const path=i=>'users/'+OWNER+'/tasks/'+uid(i);
const draft=(i,t)=>({id:uid(i),title:'SEED-'+i,notes:'',status:'To Do',priority:'P2',due:'',category:'Other',tags:'',deleted:false,rev:1,lastOp:uid(9000+i),updatedAt:t,schemaVersion:3,dueTime:'',url:'',createdAt:0,archived:false,trashed:false,subtasks:'[]',order:0,relatedUrls:'[]'});
try{
 const A=createClient('A'),B=createClient('B');await connected(B.db);
 const time=Date.now();
 // same timestamp, two separate owner writes; category also real SDK.
 await Promise.all([set(ref(B.db,path(1)),draft(1,time)),set(ref(B.db,path(2)),draft(2,time)),set(ref(B.db,'users/'+OWNER+'/categories/DEMO_CAT'),{id:'DEMO_CAT',name:'Initial category',color:'#123456',order:1,deleted:false,rev:1,lastOp:uid(9003),updatedAt:time})]);
 await Promise.all([start(A),start(B)]);await Promise.all([observed(A,1,1),observed(A,2,1),observed(B,1,1),observed(B,2,1)]);
 await Promise.all([A.sync.tail,B.sync.tail]);
 for(const c of [A,B]){const s=await state(c),m=c.sync.diagnosticsSnapshot();assert.equal(s.cursor,time);assert.equal(s.categoryCursor,time);assert.equal(s.categoryRecords.DEMO_CAT.name,'Initial category');assert.equal(m.initialSnapshots,2);assert.equal(m.initialRecords,3);assert.equal(m.deltaEvents,0);}
 pass('real SDK initial callbacks / equal timestamp / task and category cursors');
 let begin=performance.now();const edit=await stageTask(B,1,'B edit',1);B.sync.flush();await observed(A,1,2,'B edit');await observed(B,1,2,'B edit');await clean(B);assert.equal((await state(B)).records[uid(1)].lastOp,edit.opId);assert.equal((await get(ref(B.db,path(1)))).val().lastOp,edit.opId);
 pass('real Sync transaction / exact pending acknowledgement / cross-client delta','local-emulator ms='+Math.round(performance.now()-begin));
 // A stops; its staged edit is kept while B advances the task.
 await stop(A);const stale=await stageTask(A,1,'A offline stale draft',2);
 assert.equal((await state(A)).pending[uid(1)].attempted,false);
 // close and reopen actual Store on fake-indexeddb, retaining pending payload.
 A.store.close();A.store=new Store('DEMO_LOGICAL_DEVICE_A');A.sync.store=A.store;
 assert.equal((await state(A)).pending[uid(1)].opId,stale.opId);
 pass('offline pending retained across Store close/reopen (fake-indexeddb process only)');
 await stageTask(B,1,'B while A offline',2);B.sync.flush();await observed(B,1,3,'B while A offline');await clean(B);
 assert.equal((await state(A)).records[uid(1)].rev,2);
 const offlineNew=await stageTask(A,3,'A offline create');
 await start(A);await observed(A,1,3,'B while A offline');await waitFor('preserved conflict',async()=>(await state(A)).pending[uid(1)]?.state==='conflict');await observed(B,3,1,'A offline create');await observed(A,3,1,'A offline create');await clean(A);
 assert.equal((await state(A)).pending[uid(1)].draft.title,'A offline stale draft');assert.equal((await state(A)).records[uid(3)].lastOp,offlineNew.opId);
 pass('resume catches missed delta, keeps stale draft as conflict and flushes independent pending create');
 // Both offline stage the same independent existing task at equal base revision.
 await Promise.all([stop(A),stop(B)]);const ca=await stageTask(A,2,'A simultaneous',1),cb=await stageTask(B,2,'B simultaneous',1);
 await Promise.all([start(A),start(B)]);await Promise.all([observed(A,2,2),observed(B,2,2)]);await Promise.all([clean(A),clean(B)]);
 const aa=await state(A),bb=await state(B),winner=aa.records[uid(2)].lastOp;
 assert.equal(winner,bb.records[uid(2)].lastOp);assert.ok([ca.opId,cb.opId].includes(winner));assert.equal([aa,bb].filter(s=>s.pending[uid(2)]?.state==='conflict').length,1);assert.equal([aa,bb].filter(s=>!s.pending[uid(2)]).length,1);assert.equal((await get(ref(B.db,path(2)))).val().rev,2);
 pass('two logical clients at same base revision: exactly one commit and loser conflict');
 const cat=await B.store.mutate(s=>stageCategory(s,'DEMO_CAT',{name:'Changed category',color:'#abcdef',order:3},false,1));B.sync.flush();
 await waitFor('category delta',async()=>(await state(A)).categoryRecords.DEMO_CAT?.rev===2&&(await state(B)).categoryRecords.DEMO_CAT?.rev===2);
 await waitFor('category ack',async()=>!(await state(B)).categoryPending.DEMO_CAT);assert.equal((await state(A)).categoryRecords.DEMO_CAT.lastOp,cat.result.opId);
 pass('actual SDK category transaction/delta/ack independent of task cursor');
 // Physical disconnect, existing listeners survive. Queue SDK updates from B.
 const reconnects=A.sync.diagnosticsSnapshot().reconnects,ownerChecks=A.sync.diagnosticsSnapshot().ownerChecks;
 goOffline(A.db);await waitFor('A disconnected',()=>!A.sync.connected);
 await stageTask(B,3,'Deleted while A disconnected',1,true);B.sync.flush();await observed(B,3,2);await clean(B);
 goOnline(A.db);await waitFor('A link ready after reconnect',()=>A.sync.connected&&A.sync.ready);await observed(A,3,2);
 assert.equal((await state(A)).records[uid(3)].deleted,true);assert.equal(A.sync.diagnosticsSnapshot().reconnects,reconnects+1);assert.equal(A.sync.diagnosticsSnapshot().ownerChecks,ownerChecks+1);
 const gone=await state(A);assert.throws(()=>stageV3(gone,uid(3),{title:'resurrect'},false,2));
 pass('SDK actual offline/online transport, real delta tombstone, owner gate recheck');
 await Promise.all([stop(A),stop(B)]);
 const cap={passSchema:true,relatedUrls:true};
 const mkAuth=(c,canSync=()=>true)=>({isAuthorized:()=>c.api.ownerUid===OWNER,sessionKey:()=>c.label+':local-test',canSync});
 const mkPass=(pid,prefix)=>JSON.stringify({protocol:'NOVA-PASS',version:'1.1',transport:'inline',passId:pid,issuer:'DOTS',recipient:'N.O.V.A. Task',issuedAt:new Date().toISOString(),dataType:'task',operation:'task.create',payload:{items:[0,1].map(i=>({source:'NOVA-QA',externalId:prefix+'-'+i,sourceVersion:1,task:{title:'SDK PASS '+prefix+' '+i,category:'Other'}}))}});
 const queue=async(c,text,sel)=>{const auth=mkAuth(c),review=await previewImport(c.store,auth,text);assert.ok(sel.every(i=>review.rows[i].eligible));return (await queueImport({store:c.store,auth,stageTask:stageV3,capabilities:cap},review,sel,{confirmed:true})).result;};
 const pid='NOVA-PASS-CCCCCCCCCCCC',s=mkPass(pid,'same');
 const qa=await queue(A,s,[0]),qb=await queue(B,s,[0,1]);
 assert.equal(qa.queued[0].taskId,qb.queued[0].taskId);assert.equal(Object.keys(readLedger(await state(A)).items).length,1);
 await Promise.all([start(A),start(B)]);
 const applied=async(c,pid,indices)=>indices.every(i=>readLedger(c).items[pid+':'+i]?.state==='applied');
 await waitFor('PASS ledgers acknowledged',async()=>(await applied(await state(A),pid,[0]))&&(await applied(await state(B),pid,[0,1])),18000);
 const remote=(await get(ref(B.db,'users/'+OWNER+'/tasks'))).val();const same=Object.values(remote).filter(t=>t.passSource?.lastPassId===pid);assert.equal(same.length,2);assert.ok(same.every(t=>t.rev===1&&t.passSource.sourceVersion===1));
 const pRec=(await get(ref(B.db,'users/'+OWNER+'/passReceipts/'+pid))).val();assert.ok(pRec.items['0']&&pRec.items['1']);assert.equal(pRec.items['0'].taskId,qa.queued[0].taskId);assert.equal(pRec.items['1'].taskId,qb.queued[1].taskId);
 const pAgain=await previewImport(A.store,mkAuth(A),s);assert.ok(pAgain.rows.every(x=>!x.eligible));
 pass('actual SDK concurrent same PASS, selected subsets, 2 unique tasks and immutable receipts');
 await stop(A);const lostId='NOVA-PASS-DDDDDDDDDDDD',qLost=await queue(A,mkPass(lostId,'lost'),[0,1]);goOnline(A.db);await connected(A.db);let lostInjected=false;
 const cTransport=createPassTransport({db:A.db,ownerUid:OWNER,ref,get,runTransaction:async(...args)=>{const r=await runTransaction(...args);if(!lostInjected&&r.committed&&args[0].toString().includes('/tasks/')){lostInjected=true;throw Error('Synthetic lost successful reply, local emulator only');}return r;},serverTimestamp,compareAndSet,canSync:()=>A.api.ownerUid===OWNER});
 const worker=new PassWorker({store:A.store,auth:mkAuth(A),cloud:cTransport,mergeRecord,capabilities:cap});await worker.flush();assert.ok(lostInjected);
 const afterLoss=readLedger(await state(A)).items;assert.equal(afterLoss[lostId+':0'].state,'unknown');assert.equal(afterLoss[lostId+':1'].state,'queued');
 const lossFirst=(await get(ref(B.db,'users/'+OWNER+'/tasks/'+qLost.queued[0].taskId))).val();assert.equal(lossFirst.rev,1);assert.equal((await get(ref(B.db,'users/'+OWNER+'/passReceipts/'+lostId+'/items/0'))).val(),null);assert.equal((await get(ref(B.db,'users/'+OWNER+'/tasks/'+qLost.queued[1].taskId))).val(),null);
 goOffline(A.db);await start(A);await waitFor('PASS uncertain retry',async()=>applied(await state(A),lostId,[0,1]),18000);
 const finalLoss=(await get(ref(B.db,'users/'+OWNER+'/tasks/'+qLost.queued[0].taskId))).val();assert.equal(finalLoss.lastOp,lossFirst.lastOp);assert.equal(finalLoss.rev,1);assert.equal((await get(ref(B.db,'users/'+OWNER+'/tasks/'+qLost.queued[1].taskId))).val().rev,1);
 const receiptBoth=(await get(ref(B.db,'users/'+OWNER+'/passReceipts/'+lostId))).val();assert.ok(receiptBoth.items['0']&&receiptBoth.items['1']);
 pass('actual SDK task commit then intentionally lost reply, unknown+queued, Sync reconnect reconciles without duplicate');

 // Record local marker revocation and an unsent draft, simulate owner access denial.
 await stop(A);const retained=await stageTask(A,4,'Draft retained on denied access');
 const adminUrl='http://127.0.0.1:'+PORT+'/users/'+OWNER+'/access.json?ns='+PROJECT;
 const deny=await fetch(adminUrl,{method:'PUT',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:'false'});assert.equal(deny.status,200);
 await A.sync.refresh();await waitFor('owner gate revocation',()=>A.api.ownerUid===''&&!A.sync.active&&A.statuses.includes('REVOKED'));
 const held=await state(A);assert.equal(held.pending[uid(4)].opId,retained.opId);assert.equal(held.accessVerifiedAt,undefined);assert.equal(held.passSchemaVerifiedAt,undefined);
 pass('real emulator revoked access stops Sync and preserves unsubmitted draft (mock auth)');
 const mA=A.sync.diagnosticsSnapshot(),mB=B.sync.diagnosticsSnapshot();
 console.log('metrics synthetic run A',JSON.stringify(mA));console.log('metrics synthetic run B',JSON.stringify(mB));console.log('SDK QA',results.length+'/10 passed');
 assert.equal(results.length,10);
}catch(e){console.error('FAIL',e.stack);process.exitCode=1;}finally{
 for(const c of all){try{c.sync.stop();await c.sync.tail;c.store.close();goOffline(c.db);await deleteApp(c.app);}catch{}}
}
