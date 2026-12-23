import {initializeApp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {getAuth,GoogleAuthProvider,signInWithPopup,onAuthStateChanged,signOut,setPersistence,browserLocalPersistence,inMemoryPersistence} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {getDatabase,goOffline,goOnline,ref,query,orderByChild,startAt,onChildAdded,onChildChanged,onValue,get,runTransaction,serverTimestamp} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js';
import {compareAndSet,mergeRecord,markConflict} from './model.js';
export async function connectFirebase(config,ownerUid){
 const app=initializeApp(config);const auth=getAuth(app);
 // Bootstrap obtains an Auth UID only. Do not initialize RTDB at all while UID is unset.
 const db=ownerUid?getDatabase(app):null;if(db)goOffline(db);
 await setPersistence(auth,ownerUid?browserLocalPersistence:inMemoryPersistence);
 return {auth,db,ownerUid,observe:fn=>onAuthStateChanged(auth,fn),login:()=>signInWithPopup(auth,new GoogleAuthProvider()),logout:()=>signOut(auth)};
}
export class Sync {
 constructor(api,store,changed,status){if(!api.ownerUid||!api.db)throw Error('本人UID未設定のため同期不可');Object.assign(this,{api,store,changed,status});this.gen=0;this.offs=[];this.active=false;this.connected=false;this.ready=false;this.initial=false;this.busy=false;this.tail=Promise.resolve();}
 stop(){this.active=false;this.ready=false;this.connected=false;this.initial=false;++this.gen;for(const off of this.offs.splice(0))off();goOffline(this.api.db);this.status('監視停止 / ローカル保存');}
 async refresh(){if(this.active||document.hidden||!navigator.onLine)return;this.active=true;const g=++this.gen;const {db,ownerUid}=this.api;try{
   const cached=await this.store.read();if(g!==this.gen)return;
   // Inclusive cursor: replay equal timestamps. 60s overlap covers clock edge cases;
   // one bootstrap read, then only records updated in this bounded range.
   const q=query(ref(db,'users/'+ownerUid+'/tasks'),orderByChild('updatedAt'),startAt(Math.max(0,cached.cursor-60000)));
   const enqueue=fn=>{this.tail=this.tail.then(async()=>{if(g!==this.gen)return;await fn();if(g===this.gen)this.changed();}).catch(e=>{if(g===this.gen){this.status('同期エラー: '+e.message);this.stop();}});};
   const err=e=>{if(g===this.gen){this.stop();this.status('同期拒否: '+e.message);}};
   const event=s=>enqueue(()=>this.initial?this.store.mutate(st=>mergeRecord(st,s.val(),true)):Promise.resolve());
   this.offs.push(onChildAdded(q,event,err),onChildChanged(q,event,err));
   this.offs.push(onValue(q,s=>enqueue(async()=>{await this.store.mutate(st=>{s.forEach(child=>mergeRecord(st,child.val(),true));});this.initial=true;this.ready=true;this.status(this.connected?'同期中':'接続待ち');this.flush();}),err,{onlyOnce:true}));
   this.offs.push(onValue(ref(db,'.info/connected'),s=>{if(g!==this.gen)return;this.connected=s.val()===true;this.status(this.connected?'同期中':'オフライン / ローカル保存');if(this.connected)this.flush();},err));
   goOnline(db);
 }catch(e){if(g===this.gen){this.stop();this.status('同期エラー: '+e.message);}}}
 async flush(){
   if(this.busy||!this.active||!this.connected||!this.ready||document.hidden)return;
   this.busy=true;const g=this.gen, {db,ownerUid}=this.api;
   try{
     while(g===this.gen&&this.active&&this.connected&&!document.hidden){
       const state=await this.store.read();const op=Object.values(state.pending).find(o=>o.state==='pending');if(!op||g!==this.gen)break;
       const path=ref(db,'users/'+ownerUid+'/tasks/'+op.id);
       // Prefetch this one task so the transaction sees remote state even after a page reload.
       await get(path);if(g!==this.gen||document.hidden)break;
       const result=await runTransaction(path,cur=>cur?.lastOp===op.opId?undefined:compareAndSet(cur,op,serverTimestamp()),{applyLocally:false});
       if(g!==this.gen)break; // The durable outbox remains. Retry is idempotent or explicit conflict.
       if(result.committed){await this.store.mutate(s=>mergeRecord(s,result.snapshot.val(),false));}
       else {const latest=await get(path);if(g!==this.gen)break;await this.store.mutate(s=>markConflict(s,op,latest.val(),'同じタスクが別の端末で更新または削除されました。'));}
       this.changed();
     }
   }catch(e){if(g===this.gen)this.status('送信保留: '+e.message+'（再表示または再接続で再試行）');}
   finally{this.busy=false;if(g!==this.gen&&this.active&&this.connected)this.flush();}
 }
}
