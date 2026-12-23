import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {getAuth,GoogleAuthProvider,signInWithPopup,onAuthStateChanged,signOut,setPersistence,browserLocalPersistence,inMemoryPersistence} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {getDatabase,goOffline,goOnline,ref,query,orderByChild,startAt,onChildAdded,onChildChanged,onValue,get,runTransaction,serverTimestamp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js';
import {compareAndSet,mergeRecord,markConflict,claimPending} from './model.js';
import {categoryState,compareAndSetCategory,mergeCategoryRecord,markCategoryConflict,claimCategoryPending} from './category.js';
import {PassWorker,readLedger} from './pass-ledger.js';
import {createPassTransport} from './pass-transport.js';
export function isGoogleUser(user){return !!user&&typeof user.uid==='string'&&!!user.uid&&user.emailVerified===true&&Array.isArray(user.providerData)&&user.providerData.some(p=>p.providerId==='google.com');}
export function isAllowedOwner(user,ownerUid){return !!ownerUid&&isGoogleUser(user)&&user.uid===ownerUid;}
export async function connectFirebase(config,ownerUid,options={}){
 const app=initializeApp(config),auth=getAuth(app),sentinel=options.accessMode==='sentinel';const db=ownerUid||sentinel?getDatabase(app):null;if(db)goOffline(db);
 await setPersistence(auth,ownerUid||sentinel?browserLocalPersistence:inMemoryPersistence);
 const api={auth,db,ownerUid,accessMode:sentinel?'sentinel':'fixed',passSchema:false,observe:fn=>onAuthStateChanged(auth,fn),login:()=>signInWithPopup(auth,new GoogleAuthProvider()),logout:()=>signOut(auth)};
 // A verified connection is required before reading the sentinel. No private task read is performed here.
 api.remoteOwner=async user=>{
  if(!sentinel)return isAllowedOwner(user,ownerUid);
  if(!db||!navigator.onLine||!isGoogleUser(user)||auth.currentUser?.uid!==user.uid)throw Error('本人認証または通信状態を確認できません。');
  // /.info/connected is client-local metadata. Keep its listener alive throughout
  // verification; get() targets serverSyncTree_ and may send an invalid server path.
  let connected=false,everConnected=false,interrupted=false,watchError=null,off=()=>{};
  const bounded=async(pending,message)=>{let timer;try{return await Promise.race([pending,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(message)),12000);})]);}finally{clearTimeout(timer);}};
  const check=()=>{if(watchError)throw watchError;if(!connected||interrupted||auth.currentUser?.uid!==user.uid||!navigator.onLine)throw Error('本人確認中に認証または接続が変わりました。');};
  try{
   goOnline(db);
   await bounded(new Promise((resolve,reject)=>{off=onValue(ref(db,'.info/connected'),snap=>{connected=snap.val()===true;if(connected){everConnected=true;resolve();}else if(everConnected)interrupted=true;},error=>{watchError=error;interrupted=true;reject(error);});}),'本人認証の接続待ちがタイムアウトしました。');
   check();
   const value=await bounded(get(ref(db,'users/'+user.uid+'/access')),'本人アクセス権確認がタイムアウトしました。');
   check();
   const allowed=value.val()===true;api.passSchema=false;
   if(allowed){
    let schema;try{schema=await bounded(get(ref(db,'users/'+user.uid+'/schemaVersion')),'スキーマ確認がタイムアウトしました。');}catch{/* unavailable capability remains preview only */}
    check();api.passSchema=schema?.val()===3;
   }
   return allowed;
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
export class Sync {
 constructor(api,store,changed,status){if(!api.ownerUid||!api.db||!isAllowedOwner(api.auth.currentUser,api.ownerUid))throw Error('本人認証未確認のため同期不可');Object.assign(this,{api,store,changed,status});this.gen=0;this.offs=[];this.active=false;this.connected=false;this.ready=false;this.initial=new Set();this.busy=false;this.requested=false;this.tail=Promise.resolve();this.passAttempted=new Set();}
 allowed(){return isAllowedOwner(this.api.auth.currentUser,this.api.ownerUid)&&!document.hidden&&navigator.onLine;}
 alive(g){return g===this.gen&&this.active&&this.allowed();}
 denied(e){return /permission.denied|permission_denied|permission-denied/i.test(String(e?.code??e?.message??e));}
 async invalidate(g,message){if(!this.alive(g))return;const revokedUid=this.api.ownerUid;this.stop(message);const revokedGen=this.gen;try{await this.store.mutate(s=>{delete s.accessVerifiedAt;delete s.passSchemaVerifiedAt;});}catch{/* local marker failure reported by UI; never overwrite drafts */}this.api.clearOwner();this.api.onAccessRevoked?.();}
 stop(message='監視停止 / ローカル保存'){this.active=false;this.ready=false;this.connected=false;this.initial.clear();this.requested=false;this.passAttempted.clear();++this.gen;for(const off of this.offs.splice(0))off();goOffline(this.api.db);this.status(message);}
 async refresh(){if(this.active||!this.allowed())return;this.active=true;const g=++this.gen,{db,ownerUid}=this.api;try{
   if(this.api.accessMode==='sentinel'){const allowed=await this.api.remoteOwner(this.api.auth.currentUser);if(!this.alive(g))return;if(!allowed){await this.store.mutate(s=>{delete s.accessVerifiedAt;delete s.passSchemaVerifiedAt;});this.stop('本人アクセス権を確認できません。');this.api.clearOwner();this.api.onAccessRevoked?.();return;}await this.store.mutate(s=>{if(this.alive(g)){s.accessVerifiedAt=Date.now();if(this.api.passSchema)s.passSchemaVerifiedAt=Date.now();else delete s.passSchemaVerifiedAt;}});}
   const cached=await this.store.read();if(!this.alive(g))return;
   const enqueue=fn=>{this.tail=this.tail.then(async()=>{if(!this.alive(g))return;await fn();if(this.alive(g))this.changed();}).catch(e=>{if(this.alive(g))this.stop('同期エラー: '+e.message);});};
   const err=e=>{if(this.alive(g)){if(this.denied(e))void this.invalidate(g,'同期拒否: '+e.message);else this.stop('同期拒否: '+e.message);}};
   for(const c of collections){const q=query(ref(db,'users/'+ownerUid+'/'+c.path),orderByChild('updatedAt'),startAt(Math.max(0,c.state(cached).cursor-60000)));
    const event=s=>enqueue(()=>this.initial.has(c.path)?this.store.mutate(st=>{if(this.alive(g))c.merge(st,s.val(),true);}):Promise.resolve());
    this.offs.push(onChildAdded(q,event,err),onChildChanged(q,event,err));
    this.offs.push(onValue(q,s=>enqueue(async()=>{await this.store.mutate(st=>{if(this.alive(g))s.forEach(child=>c.merge(st,child.val(),true));});if(!this.alive(g))return;this.initial.add(c.path);this.ready=this.initial.size===collections.length;this.status(this.ready?(this.connected?'同期中':'接続待ち'):'同期準備中');this.flush();}),err,{onlyOnce:true}));}
   this.offs.push(onValue(ref(db,'.info/connected'),s=>{if(!this.alive(g))return;this.connected=s.val()===true;this.status(this.connected?'同期中':'オフライン / ローカル保存');if(this.connected)this.flush();},err));if(this.alive(g))goOnline(db);
 }catch(e){if(this.alive(g)){const denied=/permission.denied|permission_denied|permission-denied/i.test(String(e.code??e.message));if(denied)await this.store.mutate(s=>{delete s.accessVerifiedAt;delete s.passSchemaVerifiedAt;}).catch(()=>{});this.stop('同期エラー: '+e.message);if(denied){this.api.clearOwner();this.api.onAccessRevoked?.();}}}}
 async flush(){if(this.busy){this.requested=true;return;}if(!this.active||!this.connected||!this.ready||!this.allowed())return;
  this.busy=true;this.requested=false;const g=this.gen,{db,ownerUid}=this.api;let failed=false;
  try{while(this.alive(g)&&this.connected){const state=await this.store.read();let chosen=null;for(const c of collections){const op=Object.values(c.state(state).pending).find(o=>o.state==='pending'&&!o.pass);if(op){chosen={c,op};break;}}if(!chosen||!this.alive(g)||!this.connected)break;
    const {c,op:pending}=chosen;const claimed=await this.store.mutate(s=>this.alive(g)&&this.connected?c.claim(s,pending.id,pending.opId):null);const op=claimed.result;if(!this.alive(g)||!this.connected)break;if(!op)continue;
    const path=ref(db,'users/'+ownerUid+'/'+c.path+'/'+op.id);await get(path);if(!this.alive(g)||!this.connected)break;
    const result=await runTransaction(path,cur=>!this.alive(g)||cur?.lastOp===op.opId?undefined:c.cas(cur,op,serverTimestamp()),{applyLocally:false});if(!this.alive(g))break;
    if(result.committed)await this.store.mutate(s=>{if(this.alive(g))c.merge(s,result.snapshot.val(),false);});else{const latest=await get(path);if(!this.alive(g))break;await this.store.mutate(s=>{if(this.alive(g))c.conflict(s,op,latest.val(),'同じ対象が別の端末で更新または削除されました。');});}if(this.alive(g))this.changed();
   }
   if(this.alive(g)&&this.connected&&this.ready&&this.api.passSchema===true){const current=await this.store.read();const queued=Object.values(readLedger(current).items).filter(e=>['queued','pending','unknown'].includes(e.state));if(queued.some(e=>!this.passAttempted.has(e.opId))){for(const e of queued)this.passAttempted.add(e.opId);const canSync=()=>this.alive(g)&&this.connected&&this.ready&&this.api.passSchema===true;const cloud=createPassTransport({db,ownerUid,ref,get,runTransaction,serverTimestamp,compareAndSet,canSync,onDenied:e=>void this.invalidate(g,'PASS送信拒否: '+e.message)});const worker=new PassWorker({store:this.store,auth:{isAuthorized:()=>isAllowedOwner(this.api.auth.currentUser,ownerUid)&&this.api.ownerUid===ownerUid,sessionKey:()=>this.api.ownerUid===ownerUid?g:null,canSync},cloud,mergeRecord,capabilities:{passSchema:true,relatedUrls:true}});await worker.flush();if(canSync())this.changed();}}
   }catch(e){failed=true;if(this.alive(g)){if(this.denied(e))await this.invalidate(g,'送信拒否: '+e.message+'（未送信変更を保持）');else this.status('送信保留: '+e.message+'（再表示または再接続で再試行）');}}
   finally{const retry=this.requested||g!==this.gen;this.busy=false;this.requested=false;if((!failed||g!==this.gen)&&retry&&this.active&&this.connected&&this.ready&&this.allowed())queueMicrotask(()=>this.flush());}
 }
}
