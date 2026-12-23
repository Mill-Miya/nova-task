import {STATUSES,PRIORITIES,blankState,activeTasks,stage,compareAndSet,mergeRecord,discardConflict,retryConflict,stats,uid} from './model.js';
import {Store} from './storage.js';
import {firebaseConfig,ownerUid} from './firebase-config.js';
const $=id=>document.getElementById(id), elt=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
let store=null,sync=null,api=null,cloudModule=null,mode=null,state=blankState(),session=0,editing=null,readSeq=0;
const status=text=>$('syncStatus').textContent=text;
const notify=text=>{$('notice').textContent=text;$('notice').hidden=!text;};
const gate=text=>$('gateMessage').textContent=text;
function options(select,values){select.replaceChildren(...values.map(v=>{const n=elt('option','',v);n.value=v;return n;}));}
options($('taskStatus'),STATUSES);options($('priority'),PRIORITIES);
function clearSession(){
 ++session;sync?.stop();sync=null;store?.close();store=null;mode=null;state=blankState();editing=null;
 if($('taskDialog').open)$('taskDialog').close();
 $('workspace').hidden=true;$('gate').hidden=false;$('logout').hidden=true;$('board').replaceChildren();$('conflictList').replaceChildren();$('metrics').replaceChildren();$('categoryFilter').replaceChildren();$('categories').replaceChildren();
 for(const id of ['title','notes','category','tags','due'])$(id).value='';
}
async function enter(which){
 clearSession();if(which==='cloud'&&!cloudModule?.isAllowedOwner(api?.auth?.currentUser,ownerUid)){gate('本人認証を確認してください。');return;}const g=session;mode=which;store=new Store(which==='demo'?'demo-local':'owner:'+ownerUid);
 const currentStore=store;
 try{
 if(which==='demo')await currentStore.mutate(s=>{if(!Object.keys(s.records).length){for(const [title,status,priority,category] of [['週の計画を立てる','Backlog','P2','個人'],['授業資料を確認','To Do','P1','大学'],['試作の仕様を整理','Doing','P2','開発'],['確認結果を待つ','Waiting','P3','大学'],['サンプルタスク','Done','P3','個人']]){const id=uid();const op=stage(s,id,{title,status,priority,category},false,0);mergeRecord(s,compareAndSet(null,op,Date.now()));}}});
 if(g!==session)return;
 state=await currentStore.read();if(g!==session)return;
 currentStore.subscribe(()=>{if(g===session){refresh();sync?.flush();}});
 $('workspace').hidden=false;$('gate').hidden=true;$('logout').hidden=false;$('mode').textContent=which==='demo'?'LOCAL DEMO · 端末内のみ':'PRIVATE WORKSPACE · 本人専用';
 notify(which==='demo'?'デモデータです。クラウドへの送信はありません。':'');
 if(which==='cloud'){sync=new cloudModule.Sync(api,currentStore,refresh,status);sync.refresh();}else status('端末内デモ / 同期なし');
 render();
 }catch(e){if(g===session){clearSession();gate('ローカル保存を利用できません: '+e.message);status('保存不可');}}
}
async function refresh(){if(!store)return;const g=session,seq=++readSeq;try{const next=await store.read();if(g===session&&seq===readSeq){state=next;render();}}catch(e){if(g===session)notify('読み込み失敗: '+e.message);}}
function render(){
 const tasks=activeTasks(state),sum=stats(tasks,today());
 $('dateText').textContent=new Date().toLocaleDateString('ja-JP',{year:'numeric',month:'long',day:'numeric',weekday:'long'});
 $('metrics').replaceChildren(...[['未完了',sum.open],['進行中',sum.doing],['高優先',sum.urgent,'urgent'],['期限超過',sum.overdue,'urgent'],['完了',sum.done]].map(([label,n,cls])=>{const m=elt('div','metric '+(cls??''));m.append(elt('small','',label),elt('b','',String(n)));return m;}));
 const filter=$('categoryFilter'),previous=filter.value,cats=[...new Set(tasks.map(t=>t.category))].sort();
 filter.replaceChildren(elt('option','','すべて'),...cats.map(c=>{const n=elt('option','',c);n.value=c;return n;}));filter.firstChild.value='';filter.value=cats.includes(previous)?previous:'';
 $('categories').replaceChildren(...cats.map(c=>{const n=elt('option');n.value=c;return n;}));
 const displayed=tasks.filter(t=>!filter.value||t.category===filter.value);
 $('board').replaceChildren(...STATUSES.map(s=>{
   const lane=elt('section','lane');lane.dataset.status=s;
   const list=displayed.filter(t=>t.status===s);const head=elt('div','lane-head');head.append(elt('i','dot'),elt('span','',s),elt('span','count',String(list.length)));lane.append(head);
   if(!list.length)lane.append(elt('div','empty','タスクなし'));
   for(const t of list){const card=elt('button','card');card.type='button';card.dataset.id=t.id;const meta=elt('div','meta');const badge=elt('span','badge',t.priority);badge.dataset.priority=t.priority;meta.append(badge,elt('span','',t.category));if(t._pending)meta.append(elt('span','','送信待ち'));card.append(meta,elt('strong','',t.title));if(t.notes)card.append(elt('p','',t.notes.slice(0,90)+(t.notes.length>90?'…':'')));const end=elt('div','meta');if(t.due)end.append(elt('span','',t.due+(s!=='Done'&&t.due<today()?' · 期限超過':'')));if(t.tags)end.append(elt('span','','#'+t.tags.split(', ').join(' #')));card.append(end);card.onclick=()=>openEditor(t.id);lane.append(card);}return lane;
 }));
 const conflicts=Object.values(state.pending).filter(o=>o.state==='conflict');$('conflicts').hidden=!conflicts.length;
 $('conflictList').replaceChildren(...conflicts.map(o=>{const box=elt('div','conflict');const remote=state.records[o.id];box.append(elt('strong','',o.draft.title),elt('p','',o.reason),elt('pre','','端末内の案: '+JSON.stringify({...o.draft,deleted:o.deleted},null,2)+'\n現在のクラウド: '+JSON.stringify(remote??null,null,2)));const a=elt('div','actions');for(const [label,action] of [['クラウド優先（案を破棄）','discard'],['別コピーとして保存','duplicate'],['端末内の案を採用','retry']]){const b=elt('button','secondary',label);b.type='button';if(action==='retry'&&(!remote||remote.deleted))b.disabled=true;b.onclick=()=>resolveConflict(o,action);a.append(b);}box.append(a);return box;}));
 if(mode==='cloud')$('logout').textContent='ログアウト';else $('logout').textContent='デモを終了';
}
function openEditor(id=null){
 if(!store)return;const t=id?activeTasks(state).find(t=>t.id===id):null;if(id&&!t)return;
 const pending=state.pending[id];if(pending&&(pending.state!=='pending'||pending.attempted!==false)){notify('送信済みの可能性があるタスクまたは競合中です。同期後に編集できます。');return;}
 editing={id:id??uid(),baseRev:t?.rev??0,pendingOpId:pending?.opId??null,existing:!!t};$('dialogTitle').textContent=t?'タスク編集':'タスク追加';$('formError').textContent='';$('deleteTask').hidden=!t;
 for(const [key,input] of [['title','title'],['notes','notes'],['status','taskStatus'],['priority','priority'],['due','due'],['category','category'],['tags','tags']])$(input).value=t?.[key]??({status:'Backlog',priority:'P2',category:$('categoryFilter').value||'未分類'}[key]??'');
 $('taskDialog').showModal();$('title').focus();
}
function draft(){return {title:$('title').value,notes:$('notes').value,status:$('taskStatus').value,priority:$('priority').value,due:$('due').value,category:$('category').value,tags:$('tags').value};}
async function save(deleted=false){
 if(!editing||!store)return;const g=session,item={...editing},currentStore=store,currentMode=mode;const data=deleted?(state.records[item.id]??activeTasks(state).find(t=>t.id===item.id)):draft();if(!data)return;
 $('saveTask').disabled=true;$('deleteTask').disabled=true;
 try{await currentStore.mutate(s=>{const op=stage(s,item.id,data,deleted,item.baseRev,item.pendingOpId);if(currentMode==='demo'&&op)mergeRecord(s,compareAndSet(s.records[item.id],op,Date.now()));});if(g!==session)return;$('taskDialog').close();editing=null;await refresh();sync?.flush();}
 catch(e){if(g===session)$('formError').textContent=e.message;}
 finally{$('saveTask').disabled=false;$('deleteTask').disabled=false;}
}
async function resolveConflict(o,action){
 if(!confirm(action==='discard'?'端末内の変更案を破棄しますか？':action==='retry'?'最新クラウド内容の上に端末内の案を保存しますか？':'別タスクとして案を保存しますか？'))return;
 try{await store.mutate(s=>action==='discard'?discardConflict(s,o.id,o.opId):retryConflict(s,o.id,o.opId,action==='duplicate'));await refresh();sync?.flush();}catch(e){notify(e.message);}
}
$('newTask').onclick=()=>openEditor();$('closeDialog').onclick=()=>$('taskDialog').close();$('taskForm').onsubmit=e=>{e.preventDefault();save();};$('deleteTask').onclick=()=>{if(confirm('タスクを削除しますか？'))save(true);};$('categoryFilter').onchange=render;
$('demo').onclick=()=>enter('demo');
$('logout').onclick=async()=>{if(mode==='demo'){clearSession();status('デモ終了');gate(configured?'Googleでログインするか端末内デモを開いてください。':'未接続：独立Firebaseプロジェクトの設定と本人UIDが必要です。');return;}try{const g=session,currentStore=store;const latest=await currentStore.read();if(g!==session)return;if(Object.keys(latest.pending).length){notify('未送信または競合中のデータがあります。解消してからログアウトしてください。');return;}sync?.stop();await api.logout();clearSession();status('ログアウト済み');}catch(e){notify('ログアウトエラー: '+e.message);}};
const configured=['apiKey','authDomain','databaseURL','projectId','appId'].every(k=>typeof firebaseConfig[k]==='string'&&firebaseConfig[k]);
const isOwner=user=>cloudModule?.isAllowedOwner(user,ownerUid)===true;
(async()=>{
 if(!configured){gate('未接続：独立Firebaseプロジェクトの設定と本人UIDが必要です。');status('未設定');return;}
 try{cloudModule=await import('./firebase.js');api=await cloudModule.connectFirebase(firebaseConfig,ownerUid);$('login').disabled=false;gate(ownerUid?'本人のGoogleアカウントでログインしてください。':'初期設定モード：GoogleログインでUIDを確認します。データベースには接続しません。');status('ログイン待ち');
 api.observe(async user=>{
   if(!user){if(mode==='cloud'){clearSession();gate('本人のGoogleアカウントでログインしてください。');status('ログアウト済み');}return;}
   if(!ownerUid){if(user.emailVerified&&user.providerData.some(p=>p.providerId==='google.com')){gate('初期設定用の本人UID: '+user.uid+' （Firebase Consoleでも照合してください。データ接続は未実施）');status('UID確認待ち / DB未接続');}else{gate('Google認証済みアカウントを確認できません。');}await api.logout().catch(()=>{});return;}
   if(!isOwner(user)){if(mode==='cloud')clearSession();gate('許可された本人のGoogleアカウントではありません。');await api.logout().catch(()=>{});return;}
   if(mode!=='demo'&&mode!=='cloud')enter('cloud');
 });
 $('login').onclick=async()=>{try{$('login').disabled=true;const result=await api.login();if(isOwner(result.user)&&mode!=='cloud'&&mode!=='demo')enter('cloud');}catch(e){gate('ログインできません: '+(e.code??e.message)+'。Safariのポップアップ許可も確認してください。');}finally{$('login').disabled=false;}};
 }catch(e){gate('認証機能を初期化できません: '+e.message);status('未接続');}
})();
document.addEventListener('visibilitychange',()=>{if(document.hidden)sync?.stop();else {refresh();sync?.refresh();}});
window.addEventListener('pagehide',()=>sync?.stop());window.addEventListener('pageshow',()=>{if(!document.hidden){refresh();sync?.refresh();}});
window.addEventListener('offline',()=>sync?.stop());window.addEventListener('online',()=>{if(!document.hidden){refresh();sync?.refresh();}});
if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js',{scope:'./'}).catch(()=>{});
