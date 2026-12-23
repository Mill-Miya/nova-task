import {initializeApp,deleteApp} from '@firebase/app';
import {getDatabase,connectDatabaseEmulator,ref,get,goOffline,goOnline,onValue,update,set,serverTimestamp} from '@firebase/database';
import {Sync} from './firebase.batch.js';
import {Store} from './storage.js';
import {stageV3} from './model.js';
const OWNER='DEMO_OWNER_ONLY',PROJECT='demo-nova-task',PORT=19002;
const uid=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
const user={uid:OWNER,emailVerified:true,providerData:[{providerId:'google.com'}]};
const app=initializeApp({projectId:PROJECT,databaseURL:'http://127.0.0.1:'+PORT+'?ns='+PROJECT},'browser-QA');
const db=getDatabase(app);connectDatabaseEmulator(db,'127.0.0.1',PORT,{mockUserToken:{sub:OWNER,user_id:OWNER,firebase:{sign_in_provider:'google.com',identities:{}},email_verified:true}});goOffline(db);
const store=new Store('DEMO_BROWSER_OWNER');const statuses=[];let changed=0,mutations=0;const rawMutate=store.mutate.bind(store);store.mutate=fn=>{mutations++;return rawMutate(fn);};
async function connected(){return new Promise((resolve,reject)=>{let off;const timer=setTimeout(()=>{off?.();reject(Error('connected timeout'));},8000);off=onValue(ref(db,'.info/connected'),snap=>{if(snap.val()===true){clearTimeout(timer);off?.();resolve();}},e=>{clearTimeout(timer);off?.();reject(e);});});}
const api={db,ownerUid:OWNER,auth:{currentUser:user},accessMode:'sentinel',passSchema:true,remoteOwner:async(_user,current)=>{goOnline(db);await connected();if(!current())return false;const access=(await get(ref(db,'users/'+OWNER+'/access'))).val()===true;if(!current())return false;if(access)api.passSchema=(await get(ref(db,'users/'+OWNER+'/schemaVersion'))).val()===3;return access;},clearOwner:()=>{api.ownerUid='';api.passSchema=false;},onAccessRevoked:()=>statuses.push('REVOKED')};
const sync=new Sync(api,store,()=>changed++,s=>statuses.push(s));
window.qa={uid, state:()=>store.read(), metrics:()=>sync.diagnosticsSnapshot(), status:()=>statuses.slice(-8), visible:()=>!document.hidden, online:()=>navigator.onLine,start:()=>sync.refresh(),stop:async()=>{sync.stop();await sync.tail;},flush:()=>{void sync.flush();},sdkOffline:()=>goOffline(db),sdkOnline:()=>goOnline(db),stage:async(i,title,rev=0,deleted=false)=>(await store.mutate(s=>stageV3(s,uid(i),{title,status:'To Do',priority:'P2',category:'Other'},deleted,rev))).result,remote:async i=>(await get(ref(db,'users/'+OWNER+'/tasks/'+uid(i)))).val(),cleanup:async()=>{sync.stop();await sync.tail;store.close();goOffline(db);await deleteApp(app);}};


window.qa.counts=()=>({mutations,changed,metrics:sync.diagnosticsSnapshot()});window.qa.settled=()=>sync.tail;window.qa.bulk=(start,count,rev)=>update(ref(db,'users/'+OWNER+'/tasks'),Object.fromEntries(Array.from({length:count},(_,n)=>{const i=start+n;return [uid(i),{id:uid(i),title:'QA burst '+i+' v'+rev,notes:'',status:'To Do',priority:'P2',due:'',category:'Other',tags:'',deleted:false,rev,lastOp:uid(rev*100000+i),updatedAt:serverTimestamp(),schemaVersion:3,dueTime:'',url:'',createdAt:0,archived:false,trashed:false,subtasks:'[]',order:0,relatedUrls:'[]'}];})));window.qa.category=rev=>set(ref(db,'users/'+OWNER+'/categories/DEMO_BURST'),{id:'DEMO_BURST',name:'QA category '+rev,color:'#123456',order:1,deleted:false,rev,lastOp:uid(900000+rev),updatedAt:serverTimestamp()});
