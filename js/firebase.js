import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {getAuth,GoogleAuthProvider,signInWithPopup,onAuthStateChanged,signOut,setPersistence,browserLocalPersistence,inMemoryPersistence} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {getDatabase,goOffline,goOnline,ref,query,orderByChild,startAt,onChildAdded,onChildChanged,onValue,get,runTransaction,serverTimestamp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js';
import {compareAndSet,mergeRecord,markConflict,claimPending} from './model.js';
export function isAllowedOwner(user,ownerUid){return !!ownerUid&&!!user&&user.uid===ownerUid&&user.emailVerified===true&&Array.isArray(user.providerData)&&user.providerData.some(p=>p.providerId==='google.com');}
export async function connectFirebase(config,ownerUid){
 const app=initializeApp(config);const auth=getAuth(app);const db=ownerUid?getDatabase(app):null;if(db)goOffline(db);
 await setPersistence(auth,ownerUid?browserLocalPersistence:inMemoryPersistence);
 return {auth,db,ownerUid,observe:fn=>onAuthStateChanged(auth,fn),login:()=>signInWithPopup(auth,new GoogleAuthProvider()),logout:()=>signOut(auth)};
}
export class Sync {
 constructor(api,store,changed,status){if(!api.ownerUid||!api.db||!isAllowedOwner(api.auth.currentUser,api.ownerUid))throw Error('本人認証未確認のため同期不可');Object.assign(this,{api,store,changed,status});this.gen=0;this.offs=[];this.active=false;this.connected=false;this.ready=false;this.initial=false;this.busy=false;this.requested=false;this.tail=Promise.resolve();}
 allowed(){return isAllowedOwner(this.api.auth.currentUser,this.api.ownerUid)&&!document.hidden&&navigator.onLine;}
 alive(g){return g===this.gen&&this.active&&this.allowed();}
 stop(message='監視停止 / ローカル保存'){this.active=false;this.ready=false;this.connected=false;this.initial=false;this.requested=false;++this.gen;for(const off of this.offs.splice(0))off();goOffline(this.api.db);this.status(message);}
 async refresh(){if(this.active||!this.allowed())return;this.active=true;const g=++this.gen;const {db,ownerUid}=this.api;try{
   const cached=await this.store.read();if(!this.alive(g))return;
   const q=query(ref(db,'users/'+ownerUid+'/tasks'),orderByChild('updatedAt'),startAt(Math.max(0,cached.cursor-60000)));
   const enqueue=fn=>{this.tail=this.tail.then(async()=>{if(!this.alive(g))return;await fn();if(this.alive(g))this.changed();}).catch(e=>{if(this.alive(g))this.stop('同期エラー: '+e.message);});};
   const err=e=>{if(this.alive(g))this.stop('同期拒否: '+e.message);};
   // Initial snapshot is persisted atomically before advancing the durable cursor.
   const event=s=>enqueue(()=>this.initial?this.store.mutate(st=>{if(this.alive(g))mergeRecord(st,s.val(),true);}):Promise.resolve());
   this.offs.push(onChildAdded(q,event,err),onChildChanged(q,event,err));
   this.offs.push(onValue(q,s=>enqueue(async()=>{await this.store.mutate(st=>{if(this.alive(g))s.forEach(child=>mergeRecord(st,child.val(),true));});if(!this.alive(g))return;this.initial=true;this.ready=true;this.status(this.connected?'同期中':'接続待ち');this.flush();}),err,{onlyOnce:true}));
   this.offs.push(onValue(ref(db,'.info/connected'),s=>{if(!this.alive(g))return;this.connected=s.val()===true;this.status(this.connected?'同期中':'オフライン / ローカル保存');if(this.connected)this.flush();},err));
   if(this.alive(g))goOnline(db);
 }catch(e){if(this.alive(g))this.stop('同期エラー: '+e.message);}}
 async flush(){
   if(this.busy){this.requested=true;return;}
   if(!this.active||!this.connected||!this.ready||!this.allowed())return;
   this.busy=true;this.requested=false;const g=this.gen,{db,ownerUid}=this.api;let failed=false;
   try{
     while(this.alive(g)&&this.connected){
       const state=await this.store.read();const pending=Object.values(state.pending).find(o=>o.state==='pending');if(!pending||!this.alive(g)||!this.connected)break;
       const claimed=await this.store.mutate(s=>this.alive(g)&&this.connected?claimPending(s,pending.id,pending.opId):null);const op=claimed.result;if(!this.alive(g)||!this.connected)break;if(!op)continue;
       const path=ref(db,'users/'+ownerUid+'/tasks/'+op.id);
       await get(path);if(!this.alive(g)||!this.connected)break;
       const result=await runTransaction(path,cur=>!this.alive(g)||cur?.lastOp===op.opId?undefined:compareAndSet(cur,op,serverTimestamp()),{applyLocally:false});
       if(!this.alive(g))break;
       if(result.committed){await this.store.mutate(s=>{if(this.alive(g))mergeRecord(s,result.snapshot.val(),false);});}
       else {const latest=await get(path);if(!this.alive(g))break;await this.store.mutate(s=>{if(this.alive(g))markConflict(s,op,latest.val(),'同じタスクが別の端末で更新または削除されました。');});}
       if(this.alive(g))this.changed();
     }
   }catch(e){failed=true;if(this.alive(g))this.status('送信保留: '+e.message+'（再表示または再接続で再試行）');}
   finally{const retry=this.requested||g!==this.gen;this.busy=false;this.requested=false;if((!failed||g!==this.gen)&&retry&&this.active&&this.connected&&this.ready&&this.allowed())queueMicrotask(()=>this.flush());}
 }
}
