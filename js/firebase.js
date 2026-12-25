import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {getAuth,GoogleAuthProvider,signInWithPopup,onAuthStateChanged,signOut,setPersistence,browserLocalPersistence,inMemoryPersistence} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {getDatabase,goOffline,goOnline,ref,query,orderByChild,startAt,limitToFirst,onChildAdded,onChildChanged,onValue,get,runTransaction,serverTimestamp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js';
import {compareAndSet,mergeRecord,markConflict,claimPending} from './model.js';
import {categoryState,compareAndSetCategory,mergeCategoryRecord,markCategoryConflict,claimCategoryPending} from './category.js';
import {PassWorker,readLedger,isPassQuarantined,readPassQuarantine} from './pass-ledger.js';
import {createPassTransport} from './pass-transport.js';
import {chooseWidgetPublication,reconcileWidgetRecords,WIDGET_RECOVERY_LIMIT} from './widget-publisher.js';
import {chooseWidgetProjection,makeAllocation,widgetKindSidecar} from './widget-projection.js';
export function isGoogleUser(user){return !!user&&typeof user.uid==='string'&&!!user.uid&&user.emailVerified===true&&Array.isArray(user.providerData)&&user.providerData.some(p=>p.providerId==='google.com');}
export function isAllowedOwner(user,ownerUid){return !!ownerUid&&isGoogleUser(user)&&user.uid===ownerUid;}
// Read only the protected aggregate branch to confirm optional feature access.
// This gate prevents sending count payloads to a disabled feature. A later
// revoke still races with a request already sent; Rules remain authoritative.
export async function checkWidgetSummaryAccess(api,stillCurrent){
 const owner=api?.ownerUid,db=api?.db;
 const allowed=()=>!!db&&api.ownerUid===owner&&isAllowedOwner(api.auth.currentUser,owner)&&stillCurrent()&&!document.hidden&&navigator.onLine;
 if(!allowed())return 'unavailable';
 let timer;
 try{
  await Promise.race([get(ref(db,'widgetSummary')),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('widget gate timeout')),5000);})]);
  return allowed()?'allowed':'unavailable';
 }catch(e){return /permission.denied|permission_denied|permission-denied/i.test(String(e?.code??e?.message??e))?'denied':'unavailable';}
 finally{clearTimeout(timer);}
}
// Independent owner-only action capability check. Do not build titles or
// grants until this separately gated protected branch read succeeds.
export async function checkWidgetProjectionAccess(api,stillCurrent){
 const owner=api?.ownerUid,db=api?.db;
 const allowed=()=>!!db&&api.ownerUid===owner&&isAllowedOwner(api.auth.currentUser,owner)&&stillCurrent()&&!document.hidden&&navigator.onLine;
 if(!allowed())return 'unavailable';
 let timer;
 try{
  await Promise.race([get(ref(db,'widgetProjection')),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('widget action gate timeout')),5000);})]);
  return allowed()?'allowed':'unavailable';
 }catch(e){return /permission.denied|permission_denied|permission-denied/i.test(String(e?.code??e?.message??e))?'denied':'unavailable';}
 finally{clearTimeout(timer);}
}
// Atomic derived branch only. Canonical data is not writable through this
// publisher. Rules must additionally enforce the administrator action flag.
export async function publishWidgetProjection(api,candidate,stillCurrent){
 const owner=api?.ownerUid,db=api?.db;
 const allowed=()=>!!db&&api.ownerUid===owner&&isAllowedOwner(api.auth.currentUser,owner)&&stillCurrent()&&!document.hidden&&navigator.onLine;
 if(!allowed())return 'cancelled';
 const allocation=makeAllocation();
 let reason='cancelled';
 try{
  const result=await runTransaction(ref(db,'widgetProjection'),existing=>{
   if(!allowed()){reason='cancelled';return undefined;}
   const choice=chooseWidgetProjection(existing,candidate,serverTimestamp(),allocation);reason=choice.reason;return choice.value;
  },{applyLocally:false});
  const outcome=result.committed?'write':reason==='write'?'cancelled':reason;
  // Optional kind sidecar. The legacy v1 projection succeeds independently
  // even when the sidecar Rules are not installed. No polling, canonical
  // writes, extra fields in v1, or granting additional task access.
  if((outcome==='write'||outcome==='same')&&allowed()){
   const kinds=widgetKindSidecar(result.snapshot.val(),candidate);
   if(kinds!==undefined){
    try{await runTransaction(ref(db,'widgetProjectionKinds'),prior=>{
     if(!allowed())return undefined;
     if(JSON.stringify(prior)===JSON.stringify(kinds))return undefined;
     return kinds;
    },{applyLocally:false});}catch{/* capability optional; preserve v1 result */}
   }
  }
  return outcome;
 }catch(e){return /permission.denied|permission_denied|permission-denied/i.test(String(e?.code??e?.message??e))?'denied':'unavailable';}
}
// /.info/serverTimeOffset is Firebase client metadata. Only read it once per
// foreground connection via its listener; no separate server-data query.
export async function widgetServerOffset(api,stillCurrent){
 if(!api?.db||!isAllowedOwner(api.auth?.currentUser,api.ownerUid)||!stillCurrent()||document.hidden||!navigator.onLine)throw Error('widget clock unavailable');
 let off=()=>{},timer;
 try{return await new Promise((resolve,reject)=>{
  timer=setTimeout(()=>reject(Error('widget clock timeout')),4000);
  off=onValue(ref(api.db,'.info/serverTimeOffset'),snap=>{
   const offset=snap.val();
   if(!stillCurrent()||typeof offset!=='number'||!Number.isFinite(offset))reject(Error('widget clock unavailable'));else resolve(offset);
  },()=>reject(Error('widget clock unavailable')),{onlyOnce:true});
 });}finally{off();clearTimeout(timer);}
}
// Optional owner-only projection. The dedicated Rules must authorize this path.
// Permission failures must never be routed into ordinary task-sync invalidation.
export async function publishWidgetSummary(api,candidate,stillCurrent){
 const owner=api?.ownerUid,db=api?.db;
 const allowed=()=>!!db&&api.ownerUid===owner&&isAllowedOwner(api.auth.currentUser,owner)&&stillCurrent()&&!document.hidden&&navigator.onLine;
 if(!allowed())return 'cancelled';
 let reason='cancelled';
 try{
  const result=await runTransaction(ref(db,'widgetSummary'),existing=>{
   if(!allowed()){reason='cancelled';return undefined;}
   const choice=chooseWidgetPublication(existing,candidate,serverTimestamp());reason=choice.reason;return choice.value;
  },{applyLocally:false});
  return result.committed?'write':reason==='write'?'cancelled':reason;
 }catch(e){return /permission.denied|permission_denied|permission-denied/i.test(String(e?.code??e?.message??e))?'denied':'unavailable';}
}

export async function connectFirebase(config,ownerUid,options={}){
 const app=initializeApp(config),auth=getAuth(app),sentinel=options.accessMode==='sentinel';const db=ownerUid||sentinel?getDatabase(app):null;if(db)goOffline(db);
 await setPersistence(auth,ownerUid||sentinel?browserLocalPersistence:inMemoryPersistence);
 const api={auth,db,ownerUid,accessMode:sentinel?'sentinel':'fixed',passSchema:false,observe:fn=>onAuthStateChanged(auth,fn),login:()=>signInWithPopup(auth,new GoogleAuthProvider()),logout:()=>signOut(auth)};
 // A verified connection is required before reading the sentinel. No private task read is performed here.
 api.remoteOwner=async (user,stillCurrent=()=>true)=>{
  if(!sentinel)return isAllowedOwner(user,ownerUid);
  if(!db||!navigator.onLine||!isGoogleUser(user)||auth.currentUser?.uid!==user.uid)throw Error('本人認証または通信状態を確認できません。');
  // /.info/connected is client-local metadata. Keep its listener alive throughout
  // verification; get() targets serverSyncTree_ and may send an invalid server path.
  let connected=false,everConnected=false,interrupted=false,watchError=null,off=()=>{};
  const bounded=async(pending,message)=>{let timer;try{return await Promise.race([pending,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(message)),12000);})]);}finally{clearTimeout(timer);}};
  const check=()=>{if(watchError)throw watchError;if(!stillCurrent()||!connected||interrupted||auth.currentUser?.uid!==user.uid||!navigator.onLine)throw Error('本人確認中に認証または接続が変わりました。');};
  try{
   goOnline(db);
   await bounded(new Promise((resolve,reject)=>{off=onValue(ref(db,'.info/connected'),snap=>{connected=snap.val()===true;if(connected){everConnected=true;resolve();}else if(everConnected)interrupted=true;},error=>{watchError=error;interrupted=true;reject(error);});}),'本人認証の接続待ちがタイムアウトしました。');
   check();
   const value=await bounded(get(ref(db,'users/'+user.uid+'/access')),'本人アクセス権確認がタイムアウトしました。');
   check();
   const allowed=value.val()===true;let passSchema=false;
   if(allowed){
    let schema;try{schema=await bounded(get(ref(db,'users/'+user.uid+'/schemaVersion')),'スキーマ確認がタイムアウトしました。');}catch{/* unavailable capability remains preview only */}
    check();passSchema=schema?.val()===3;
   }
   check();api.passSchema=passSchema;return allowed;
  }finally{off();}
 };
 api.verifyOwner=async(user,Store)=>{
  if(!sentinel)return isAllowedOwner(user,ownerUid);if(api.ownerUid===user?.uid)api.clearOwner();if(!isGoogleUser(user)||auth.currentUser?.uid!==user.uid)return false;
  const local=new Store('owner:'+user.uid);
  try{if(!navigator.onLine){const record=await local.read();if(record.accessVerifiedAt>0&&auth.currentUser?.uid===user.uid){api.ownerUid=user.uid;api.passSchema=record.passSchemaVerifiedAt>0;return true;}throw Error('初回の本人確認にはインターネット接続が必要です。');}
   const allowed=await api.remoteOwner(user);if(!allowed){await local.mutate(s=>{delete s.accessVerifiedAt;delete s.passSchemaVerifiedAt;});return false;}if(auth.currentUser?.uid!==user.uid)return false;
   await local.mutate(s=>{s.accessVerifiedAt=Date.now();if(api.passSchema)s.passSchemaVerifiedAt=Date.now();else delete s.passSchemaVerifiedAt;});if(auth.currentUser?.uid!==user.uid)return false;api.ownerUid=user.uid;return true;
  }catch(e){if(/permission.denied|permission_denied|permission-denied/i.test(String(e.code??e.message)))await local.mutate(s=>{delete s.accessVerifiedAt;delete s.passSchemaVerifiedAt;});throw e;}
  finally{local.close();if(db)goOffline(db);}
 };
 api.clearOwner=()=>{if(sentinel)api.ownerUid='';api.passSchema=false;};Object.defineProperty(api,'capabilities',{get:()=>Object.freeze({passSchema:api.passSchema===true,relatedUrls:api.passSchema===true})});return api;
}
const collections=[{path:'categories',state:categoryState,merge:mergeCategoryRecord,claim:claimCategoryPending,cas:compareAndSetCategory,conflict:markCategoryConflict},{path:'tasks',state:s=>s,merge:mergeRecord,claim:claimPending,cas:compareAndSet,conflict:markConflict}];
// In-memory aggregate diagnostics only. No identifiers, record content, credentials,
// persistence, additional reads, or periodic timers. JSON byte estimates are not Firebase billing.
const nowMs=()=>globalThis.performance?.now?.()??Date.now();
const byteEstimate=value=>{try{return new TextEncoder().encode(JSON.stringify(value)??'').length;}catch{return 0;}};
function diagnostics(){return {started:nowMs(),starts:0,stops:0,reconnects:0,ownerChecks:0,ownerCheckMs:0,initialSnapshots:0,initialRecords:0,deltaEvents:0,estimatedReceivedBytes:0,transactions:0,transactionMs:0,transactionMaxMs:0,acks:0,conflicts:0,writeErrors:0,passBatches:0,passErrors:0,pendingTasks:0,pendingCategories:0,pendingPass:0};}
export class Sync {
 constructor(api,store,changed,status){if(!api.ownerUid||!api.db||!isAllowedOwner(api.auth.currentUser,api.ownerUid))throw Error('本人認証未確認のため同期不可');Object.assign(this,{api,store,changed,status});this.gen=0;this.connectionEpoch=0;this.link=false;this.everLinked=false;this.offs=[];this.targetOffs=new Set();this.active=false;this.connected=false;this.ready=false;this.initial=new Set();this.busy=false;this.requested=false;this.tail=Promise.resolve();this.passAttempted=new Set();this.metrics=diagnostics();this.queueState=null;this.flushError=false;}
 diagnosticsSnapshot(){const {started,...m}=this.metrics;return Object.freeze({...m,active:this.active,visible:!document.hidden,connected:this.connected,ready:this.ready,observedMs:Math.max(0,Math.round(nowMs()-started))});}
 queueStats(s){const ordinary=Object.values(s.pending??{}),categories=Object.values(s.categoryPending??{}),isolated=readPassQuarantine(s),pass=Object.values(readLedger(s).items).filter(e=>!Object.hasOwn(isolated,e.passId+':'+e.itemIndex));this.metrics.pendingTasks=ordinary.filter(x=>!x.pass).length;this.metrics.pendingCategories=categories.length;this.metrics.pendingPass=pass.filter(x=>['queued','pending','unknown','conflict'].includes(x.state)).length;this.queueState={conflict:[...ordinary,...categories,...pass].some(x=>x.state==='conflict'),unknown:[...ordinary,...categories,...pass].some(x=>x.state==='unknown'),pending:ordinary.length+categories.length+this.metrics.pendingPass>0,quarantined:Object.keys(isolated).length};}
 reportQueue(){if(!this.active||!this.connected||!this.ready||!this.allowed()||this.flushError||!this.queueState)return;const q=this.queueState;this.status(q.conflict?'競合あり / 要確認':q.unknown?'結果未確定 / 要確認':q.pending?'送信待ち':this.busy?'同期中':q.quarantined?'同期済み / PASS隔離 '+q.quarantined+'件（元結果未確定）':'同期済み',true);}
 observeRecord(record){this.metrics.estimatedReceivedBytes+=byteEstimate(record);}
 // Both derived publishers share one bounded recovery read per foreground link.
 async reconcileWidgetSource(){
  const g=this.gen,epoch=this.connectionEpoch,current=()=>this.alive(g)&&this.ready&&this.connected&&this.connectionEpoch===epoch;
  if(!current())return 'unavailable';
  const key=g+':'+epoch;
  if(this.widgetRecovery?.key===key)return this.widgetRecovery.done?(this.widgetRecovery.result==='merged'?'unavailable':this.widgetRecovery.result):this.widgetRecovery.promise;
  const promise=(async()=>{
   let timer;
   try{
    const {db,ownerUid}=this.api;
    const snap=await Promise.race([this.countedGet(query(ref(db,'users/'+ownerUid+'/tasks'),limitToFirst(WIDGET_RECOVERY_LIMIT+1))),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('照合タイムアウト')),10000);})]);
    if(!current())return 'unavailable';
    const val=snap.val()??{};
    if(byteEstimate(val)>8*1024*1024)return 'limit';
    const before=await this.store.read();if(!current())return 'unavailable';
    const preview=reconcileWidgetRecords(structuredClone(before),val);if(preview!=='merged')return preview;
    const {result}=await this.store.mutate(s=>current()?reconcileWidgetRecords(s,val):'unavailable');
    if(current()&&result==='merged'){this.changed();}
    return current()?result:'unavailable';
   }catch{return 'unavailable';}finally{clearTimeout(timer);}
  })();
  const attempt={key,promise,done:false};this.widgetRecovery=attempt;
  try{attempt.result=await promise;return attempt.result;}finally{attempt.done=true;}
 }
 async countedTransaction(...args){const start=nowMs();this.metrics.transactions++;try{return await runTransaction(...args);}finally{const ms=Math.max(0,Math.round(nowMs()-start));this.metrics.transactionMs+=ms;this.metrics.transactionMaxMs=Math.max(this.metrics.transactionMaxMs,ms);}}
 async countedGet(...args){const snap=await get(...args);this.observeRecord(snap.val());return snap;}
 // A one-shot get does not keep an SDK sync view alive. For a target outside the
 // modified-since query, runTransaction can otherwise see a cache-miss null
 // and abort before sending a valid update to the server. Keep an exact-path
 // listener until the transaction settles; never substitute a captured value
 // for the callback's current argument or weaken the revision comparison.
 async withTarget(path,current,action){
  if(!current())throw Error('同期条件が変わりました。');
  let off=()=>{},timer,rejectReady;
  const close=()=>{clearTimeout(timer);off();this.targetOffs.delete(close);rejectReady?.(Error('同期条件が変わりました。'));};
  this.targetOffs.add(close);
  try{
   await new Promise((resolve,reject)=>{
    rejectReady=reject;
    timer=setTimeout(()=>reject(Error('更新対象の取得がタイムアウトしました。')),12000);
    off=onValue(path,snapshot=>{this.observeRecord(snapshot.val());clearTimeout(timer);resolve();},reject);
   });
   if(!current())throw Error('同期条件が変わりました。');
   return await action();
  }finally{close();}
 }
 closeTargets(){for(const close of [...this.targetOffs])close();}

 allowed(){return isAllowedOwner(this.api.auth.currentUser,this.api.ownerUid)&&!document.hidden&&navigator.onLine;}
 alive(g){return g===this.gen&&this.active&&this.allowed();}
 denied(e){return /permission.denied|permission_denied|permission-denied/i.test(String(e?.code??e?.message??e));}
 async invalidate(g,message){if(!this.alive(g))return;const revokedUid=this.api.ownerUid;this.stop(message);const revokedGen=this.gen;try{await this.store.mutate(s=>{if(this.gen===revokedGen&&this.api.ownerUid===revokedUid){delete s.accessVerifiedAt;delete s.passSchemaVerifiedAt;}});}catch{/* local marker failure reported by UI; never overwrite drafts */}if(this.gen===revokedGen&&this.api.ownerUid===revokedUid){this.api.clearOwner();this.api.onAccessRevoked?.();}}
 stop(message='監視停止 / ローカル保存'){if(this.active)this.metrics.stops++;this.active=false;this.ready=false;this.connected=false;this.link=false;this.everLinked=false;this.initial.clear();this.queueState=null;this.requested=false;this.passAttempted.clear();++this.gen;++this.connectionEpoch;for(const off of this.offs.splice(0))off();this.closeTargets();goOffline(this.api.db);this.status(message);}
 async ownerGate(g,epoch=null){
  const current=()=>this.alive(g)&&(epoch===null||epoch===this.connectionEpoch&&this.link);
  if(this.api.accessMode!=='sentinel')return current();
  const began=nowMs();this.metrics.ownerChecks++;let allowed;
  try{allowed=await this.api.remoteOwner(this.api.auth.currentUser,current);}finally{this.metrics.ownerCheckMs+=Math.max(0,Math.round(nowMs()-began));}
  if(!current())return false;
  if(!allowed){await this.invalidate(g,'本人アクセス権を確認できません。');return false;}
  await this.store.mutate(s=>{if(current()){s.accessVerifiedAt=Date.now();if(this.api.passSchema)s.passSchemaVerifiedAt=Date.now();else delete s.passSchemaVerifiedAt;}});
  return current();
 }
 connectionChanged(g,up){
  if(!this.alive(g))return;
  // The initial owner gate just verified a live connection. If the main listener
  // first observes false, treat the next true as a reconnect, not the original link.
  if(up===this.link){if(!up&&this.api.accessMode==='sentinel')this.everLinked=true;return;}
  this.link=up;const epoch=++this.connectionEpoch;
  if(!up){this.connected=false;this.closeTargets();this.passAttempted.clear();this.status('オフライン / ローカル保存');return;}
  const reconnect=this.everLinked;this.everLinked=true;
  if(!reconnect){this.connected=true;this.status('同期中');this.flush();return;}
  this.metrics.reconnects++;this.connected=false;this.status('再接続 / 本人確認中');
  void (async()=>{try{if(!await this.ownerGate(g,epoch))return;if(!this.alive(g)||epoch!==this.connectionEpoch||!this.link)return;this.connected=true;this.status('同期中');this.flush();}catch(e){if(!this.alive(g)||epoch!==this.connectionEpoch)return;if(this.denied(e))void this.invalidate(g,'再接続拒否: '+e.message);else this.stop('再接続確認エラー: '+e.message);}})();
 }
 async refresh(){if(this.active||!this.allowed())return;this.active=true;this.flushError=false;this.queueState=null;this.status('同期準備中');this.metrics.starts++;const g=++this.gen,{db,ownerUid}=this.api;try{
   if(!await this.ownerGate(g))return;
   const cached=await this.store.read();if(!this.alive(g))return;this.queueStats(cached);
   const enqueue=fn=>{this.tail=this.tail.then(async()=>{if(!this.alive(g))return;await fn();if(this.alive(g)){this.reportQueue();this.changed();}}).catch(e=>{if(this.alive(g))this.stop('同期エラー: '+e.message);});};
   const err=e=>{if(this.alive(g)){this.metrics.writeErrors++;if(this.denied(e))void this.invalidate(g,'同期拒否: '+e.message);else this.stop('同期拒否: '+e.message);}};
   for(const c of collections){const q=query(ref(db,'users/'+ownerUid+'/'+c.path),orderByChild('updatedAt'),startAt(Math.max(0,c.state(cached).cursor-60000)));
    // Initial child_added callbacks duplicate the one-time snapshot; count only applied delta callbacks.
    const event=s=>enqueue(()=>this.initial.has(c.path)?this.store.mutate(st=>{if(this.alive(g)){const value=s.val();this.metrics.deltaEvents++;this.observeRecord(value);c.merge(st,value,true);this.queueStats(st);}}):Promise.resolve());
    this.offs.push(onChildAdded(q,event,err),onChildChanged(q,event,err));
    this.offs.push(onValue(q,s=>enqueue(async()=>{await this.store.mutate(st=>{if(this.alive(g)){this.metrics.initialSnapshots++;s.forEach(child=>{const value=child.val();this.metrics.initialRecords++;this.observeRecord(value);c.merge(st,value,true);});this.queueStats(st);}});if(!this.alive(g))return;this.initial.add(c.path);this.ready=this.initial.size===collections.length;this.status(this.ready?(this.connected?'同期中':'接続待ち'):'同期準備中');this.flush();}),err,{onlyOnce:true}));}
   this.offs.push(onValue(ref(db,'.info/connected'),s=>this.connectionChanged(g,s.val()===true),err));if(this.alive(g))goOnline(db);
 }catch(e){if(this.alive(g)){this.metrics.writeErrors++;if(this.denied(e))await this.invalidate(g,'同期拒否: '+e.message);else this.stop('同期エラー: '+e.message);}}}
 async flush(){if(this.busy){this.requested=true;return;}if(!this.active||!this.connected||!this.ready||!this.allowed())return;
  this.busy=true;this.requested=false;const g=this.gen,epoch=this.connectionEpoch,{db,ownerUid}=this.api;let failed=false;this.reportQueue();
  const current=()=>this.alive(g)&&this.connected&&epoch===this.connectionEpoch;
  try{while(current()){const state=await this.store.read();if(!current())break;this.queueStats(state);this.reportQueue();let chosen=null;for(const c of collections){const op=Object.values(c.state(state).pending).find(o=>o.state==='pending'&&!o.pass);if(op){chosen={c,op};break;}}if(!chosen||!current())break;
    const {c,op:pending}=chosen;const claimed=await this.store.mutate(s=>current()?c.claim(s,pending.id,pending.opId):null);const op=claimed.result;if(!current())break;if(!op)continue;
    const path=ref(db,'users/'+ownerUid+'/'+c.path+'/'+op.id);
    const result=await this.withTarget(path,current,()=>this.countedTransaction(path,cur=>!current()||cur?.lastOp===op.opId?undefined:c.cas(cur,op,serverTimestamp()),{applyLocally:false}));if(!current())break;
    if(result.committed){const value=result.snapshot.val();this.observeRecord(value);await this.store.mutate(s=>{if(current()){this.metrics.acks++;c.merge(s,value,false);this.queueStats(s);}});}else{const latest=await this.countedGet(path);if(!current())break;await this.store.mutate(s=>{if(current()){const value=latest.val();if(value?.lastOp!==op.opId&&(value?.rev??0)===op.baseRev&&!value?.deleted)throw Error('更新は未確定ですが、クラウドの版は一致しています。再表示または再接続後に再試行します。');if(value?.lastOp===op.opId)this.metrics.acks++;else this.metrics.conflicts++;c.conflict(s,op,value,'同じ対象が別の端末で更新または削除されました。');this.queueStats(s);}});}if(current())this.changed();
   }
   if(current()&&this.ready&&this.api.passSchema===true){const state=await this.store.read();if(!current())return;this.queueStats(state);this.reportQueue();const queued=Object.values(readLedger(state).items).filter(e=>['queued','pending','unknown'].includes(e.state)&&!isPassQuarantined(state,e));if(queued.some(e=>!this.passAttempted.has(e.opId))){for(const e of queued)this.passAttempted.add(e.opId);const canSync=()=>current()&&this.ready&&this.api.passSchema===true;const cloud=createPassTransport({db,ownerUid,ref,get:(...args)=>this.countedGet(...args),runTransaction:(...args)=>this.countedTransaction(...args),withTarget:(path,alive,action)=>this.withTarget(path,()=>canSync()&&alive(),action),serverTimestamp,compareAndSet,canSync,onDenied:e=>{if(current())void this.invalidate(g,'PASS送信拒否: '+e.message);}});const worker=new PassWorker({store:this.store,auth:{isAuthorized:()=>isAllowedOwner(this.api.auth.currentUser,ownerUid)&&this.api.ownerUid===ownerUid,sessionKey:()=>this.api.ownerUid===ownerUid?g+':'+epoch:null,canSync},cloud,mergeRecord,capabilities:{passSchema:true,relatedUrls:true}});this.metrics.passBatches++;const counts=await worker.flush();this.metrics.passErrors+=counts.unknown??0;if(canSync()){this.queueStats(await this.store.read());if(canSync())this.changed();}}}
   }catch(e){failed=true;this.metrics.writeErrors++;if(current())this.flushError=true;if(current()){if(this.denied(e))await this.invalidate(g,'送信拒否: '+e.message+'（未送信変更を保持）');else this.status('送信保留: '+e.message+'（再表示または再接続で再試行）');}}
   finally{const changedEpoch=g!==this.gen||epoch!==this.connectionEpoch;const retry=this.requested||changedEpoch;this.busy=false;this.requested=false;if(current()&&!failed){this.flushError=false;if(!retry)this.reportQueue();}if((!failed||changedEpoch)&&retry&&this.active&&this.connected&&this.ready&&this.allowed())queueMicrotask(()=>this.flush());}
 }
}
