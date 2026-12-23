import {setupTransferUI} from './transfer-ui.js';
import {prepareBatchRestore} from './backup.js';
import {previewImport,queueImport,discardPassConflict,ledgerSnapshot} from './pass-ledger.js';
import * as categoryModel from './category.js';
import {STATUSES,PRIORITIES,blankState,activeTasks,stage,compareAndSet,mergeRecord,discardConflict,retryConflict,stats,uid,stageV3,allTasks,filterTasks,dashboardStats,categoryList,stageV2,upgradeDraft,decodeSubtasks,encodeSubtasks,allowedURL,categoryEntries,resolvedTaskCategories,resolveCategorySelection} from './model.js';
import {Store} from './storage.js';
import {firebaseConfig} from './firebase-config.js';
const $=id=>document.getElementById(id), elt=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
let store=null,sync=null,api=null,cloudModule=null,mode=null,state=blankState(),session=0,editing=null,readSeq=0;
let scope='dashboard',view='kanban',month=new Date(),dragId=null,authCheck=0;
const status=text=>{$('syncStatus').textContent=text;};
const notify=text=>{$('notice').textContent=text;$('notice').hidden=!text;};
const gate=text=>$('gateMessage').textContent=text;
function options(select,values){select.replaceChildren(...values.map(v=>{const n=elt('option','',v);n.value=v;return n;}));}
options($('taskStatus'),STATUSES);options($('priority'),PRIORITIES);options($('priorityFilter'),['',...PRIORITIES]);$('priorityFilter').firstChild.textContent='すべて';
function clearSession(){
 ++session;sync?.stop();sync=null;store?.close();store=null;mode=null;state=blankState();editing=null;
 if($('taskDialog').open)$('taskDialog').close();
 $('workspace').hidden=true;$('gate').hidden=false;$('logout').hidden=true;$('board').replaceChildren();$('conflictList').replaceChildren();$('metrics').replaceChildren();$('categoryFilter').replaceChildren();$('categories').replaceChildren();
 for(const id of ['title','notes','category','tags','due','dueTime','relatedURL','relatedURLs','search','quickTitle','newCategory'])$(id).value='';notify('');$('formError').textContent='';$('quickCategory').replaceChildren();$('tagFilter').replaceChildren();for(const id of ['dashboardLists','categoryProgress','categoryItems','subtasks','safeLink','taskTimestamps'])$(id).replaceChildren();scope='dashboard';view='kanban';month=new Date();transfer.clear();$('transferCenter').hidden=true;for(const id of ['priorityFilter','tagFilter'])$(id).value='';$('sortFilter').value='priority';
}
async function enter(which){
 clearSession();if(which==='cloud'&&!isOwner(api?.auth?.currentUser)){gate('本人認証を確認してください。');return;}const g=session;mode=which;store=new Store(which==='demo'?'demo-local':'owner:'+api.ownerUid);
 const currentStore=store;
 try{
 if(which==='demo')await currentStore.mutate(s=>{if(!Object.keys(s.records).length){for(const [title,status,priority,category] of [['週の計画を立てる','Backlog','P2','個人'],['授業資料を確認','To Do','P1','大学'],['試作の仕様を整理','Doing','P2','開発'],['確認結果を待つ','Waiting','P3','大学'],['サンプルタスク','Done','P3','個人']]){const id=uid();const op=stageV2(s,id,{title,status,priority,category},false,0);mergeRecord(s,compareAndSet(null,op,Date.now()));}}});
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
function titledOption(value,label=value){const n=elt('option','',label);n.value=value;return n;}
function refreshOptions(select,values,all=false){const old=select.value;select.replaceChildren(...(all?[titledOption('','すべて')]:[]),...values.map(v=>titledOption(v)));if([...select.options].some(o=>o.value===old))select.value=old;}
const supportsCategorySync=typeof categoryModel.stageCategory==='function';
function entries(s=state){return supportsCategorySync?categoryEntries(s):categoryList(s,allTasks(s)).map((name,i)=>({name,id:null,order:(i+1)*1024,virtual:true,rev:0,color:'#70cfff'}));}
function categories(){return [...new Set(entries().map(c=>c.name))];}
function visibleTasks(s=state){return supportsCategorySync?resolvedTaskCategories(s):allTasks(s);}
function applyCategorySelection(s,data){if(!supportsCategorySync||!Object.hasOwn(data,'category'))return data;return {...data,categoryId:resolveCategorySelection(s,data.category)};}
function filterConfig(){return {scope:['archive','trash'].includes(scope)?scope:'active',category:$('categoryFilter').value,priority:$('priorityFilter').value,tag:$('tagFilter').value,keyword:$('search').value,sort:$('sortFilter').value};}
function currentTasks(){return filterTasks(visibleTasks(),filterConfig());}
function taskDate(t){return t.due?t.due+(t.dueTime?' '+t.dueTime:''):'期限なし';}
function isOverdue(t){if(!t.due||t.status==='Done')return false;const n=new Date(),time=String(n.getHours()).padStart(2,'0')+':'+String(n.getMinutes()).padStart(2,'0');return t.due<today()||t.due===today()&&!!t.dueTime&&t.dueTime<time;}
function nav(which){scope=which;render();if(which==='transfer')transfer.open();}
function displayMode(which){view=which;render();}
function render(){
 if(!store)return;const tasks=visibleTasks(),cats=categories(),sum=dashboardStats(tasks);
 $('mainHeading').textContent={dashboard:'ダッシュボード',active:'すべてのタスク',archive:'アーカイブ',trash:'ゴミ箱',categories:'カテゴリ設定',transfer:'PASS・バックアップ'}[scope];
 $('dateText').textContent=new Date().toLocaleDateString('ja-JP',{year:'numeric',month:'long',day:'numeric',weekday:'long'});
 document.querySelectorAll('[data-scope]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.scope===scope)));
 document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===view)));
 $('dashboardContent').hidden=scope!=='dashboard';$('categorySettings').hidden=scope!=='categories';$('taskViews').hidden=scope==='categories'||scope==='transfer';$('transferCenter').hidden=scope!=='transfer';
 $('boardTitle').textContent=scope==='archive'?'アーカイブ済み':scope==='trash'?'ゴミ箱':'タスクボード';
 refreshOptions($('categoryFilter'),cats,true);refreshOptions($('quickCategory'),cats);
 $('categories').replaceChildren(...cats.map(c=>titledOption(c)));
 const tags=[...new Set(tasks.filter(t=>!t.deleted).flatMap(t=>String(t.tags??'').split(', ').filter(Boolean)))].sort();
 refreshOptions($('tagFilter'),tags,true);
 $('metrics').replaceChildren(...[['本日',sum.today.length],['期限超過',sum.overdue.length,'urgent'],['7日以内',sum.soon.length],['高優先',sum.priority.length,'urgent'],['進行中',sum.doing.length],['完了',sum.done.length]].map(([label,n,cls])=>{const m=elt('div','metric '+(cls??''));m.append(elt('small','',label),elt('b','',String(n)));return m;}));
 $('dashboardLists').replaceChildren(...[['本日のタスク',sum.today],['期限超過',sum.overdue],['近日中の期限',sum.soon],['優先タスク',sum.priority],['進行中',sum.doing],['最近の完了',[...sum.done].sort((a,b)=>(b.updatedAt??0)-(a.updatedAt??0))]].map(([label,list])=>{const box=elt('section','panel dash-box');box.append(elt('h3','',label+' ('+list.length+')'));if(!list.length)box.append(elt('p','','対象なし'));else for(const t of list.slice(0,8)){const b=elt('button','mini-task',t.title);b.type='button';b.append(elt('span','',taskDate(t)));b.onclick=()=>openEditor(t.id);box.append(b);}if(list.length>8){const b=elt('button','ghost','全タスク表示');b.onclick=()=>nav('active');box.append(b);}return box;}));
 $('categoryProgress').replaceChildren(...cats.map(cat=>{const info=sum.categories.find(c=>c.cat===cat)??{total:0,done:0};const row=elt('div','progress-row');const p=elt('progress');p.max=info.total||1;p.value=info.done;p.setAttribute('aria-label',cat+' の完了状況');row.append(elt('span','',cat),p,elt('span','',info.done+' / '+info.total));return row;}));
 renderCategories();renderBoard();
 const conflicts=Object.values(state.pending).filter(o=>o.state==='conflict');$('conflicts').hidden=!conflicts.length;
 $('conflictList').replaceChildren(...conflicts.map(o=>{const box=elt('div','conflict');const remote=state.records[o.id];box.append(elt('strong','',o.draft.title),elt('p','',o.reason),elt('pre','','端末内の案: '+JSON.stringify({...o.draft,deleted:o.deleted},null,2)+'\n現在のクラウド: '+JSON.stringify(remote??null,null,2)));const a=elt('div','actions');if(o.pass){const b=elt('button','secondary','PASS履歴で確認');b.type='button';b.onclick=()=>nav('transfer');a.append(b);box.append(a);return box;}for(const [label,action] of [['クラウド優先（案を破棄）','discard'],['別コピーとして保存','duplicate'],['端末内の案を採用','retry']]){const b=elt('button','secondary',label);b.type='button';if(action==='retry'&&(!remote||remote.deleted))b.disabled=true;b.onclick=()=>resolveConflict(o,action);a.append(b);}box.append(a);return box;}));
 if(mode==='cloud')$('logout').textContent='ログアウト';else $('logout').textContent='デモを終了';
 transfer.refreshReady();if(scope==='transfer')transfer.history();
}
function taskCard(t){
 const outer=elt('article','task-card'),card=elt('button','card');outer.dataset.id=t.id;card.type='button';card.dataset.id=t.id;const meta=elt('div','meta');const badge=elt('span','badge',t.priority);badge.dataset.priority=t.priority;meta.append(badge,elt('span','',t.category));if(t._pending)meta.append(elt('span','','送信待ち'));card.append(meta,elt('strong','',t.title));if(t.notes)card.append(elt('p','',t.notes.slice(0,90)+(t.notes.length>90?'…':'')));const end=elt('div','meta');if(t.due)end.append(elt('span','',taskDate(t)+(isOverdue(t)?' · 期限超過':'')));if(t.tags)end.append(elt('span','','#'+t.tags.split(', ').join(' #')));const subs=decodeSubtasks(t.subtasks);if(subs.length)end.append(elt('span','',subs.filter(x=>x.done).length+'/'+subs.length+' サブタスク'));if(t.url)end.append(elt('span','','関連URLあり'));if(t.passSource)end.append(elt('span','','PASS · '+t.passSource.source));card.append(end);card.onclick=()=>openEditor(t.id);outer.append(card);
 const actions=elt('div','task-actions'),blocked=!!state.pending[t.id]&&!t._pendingEditable||mode==='cloud'&&t.schemaVersion===3&&!passReady();
 if(!t.archived&&!t.trashed){const select=elt('select');options(select,STATUSES);select.value=t.status;select.setAttribute('aria-label',t.title+' の状態を移動');select.disabled=blocked;select.onchange=()=>updateTask(t,{status:select.value});actions.append(select);
 const done=elt('button','secondary',t.status==='Done'?'再開':'完了');done.type='button';done.disabled=blocked;done.onclick=()=>updateTask(t,{status:t.status==='Done'?'To Do':'Done'});actions.append(done);
 if($('sortFilter').value==='manual'){for(const [label,delta] of [['↑',-1],['↓',1]]){const b=elt('button','ghost order-move',label);b.type='button';b.disabled=blocked||t._pending;b.setAttribute('aria-label',t.title+' を'+(delta<0?'上':'下')+'へ');b.onclick=()=>moveOrder(t,delta);actions.append(b);}}
 if(!blocked&&!t._pending&&view==='kanban'){outer.draggable=true;outer.ondragstart=e=>{dragId=t.id;e.dataTransfer?.setData('text/plain',t.id);outer.classList.add('dragging');};outer.ondragend=()=>{dragId=null;outer.classList.remove('dragging');document.querySelectorAll('.drag-target').forEach(n=>n.classList.remove('drag-target'));};}
 }else{const b=elt('button','secondary','復元');b.type='button';b.disabled=blocked;b.onclick=()=>updateTask(t,t.trashed?{trashed:false}:{archived:false});actions.append(b);}
 outer.append(actions);return outer;
}
function renderBoard(){
 const board=$('board'),displayed=currentTasks();
 $('calendarControls').hidden=view!=='calendar';
 board.className='board '+(view==='list'?'list-mode':view==='calendar'?'calendar-mode':'');
 if(view==='calendar'){renderCalendar(displayed);return;}
 if(view==='list'){board.replaceChildren(...displayed.map(taskCard));if(!displayed.length)board.append(elt('p','empty','該当するタスクがありません。'));return;}
 board.replaceChildren(...STATUSES.map(s=>{const lane=elt('section','lane');lane.dataset.status=s;const list=displayed.filter(t=>t.status===s);const head=elt('div','lane-head');head.append(elt('i','dot'),elt('span','',s),elt('span','count',String(list.length)));lane.append(head);if(!list.length)lane.append(elt('div','empty','タスクなし'));for(const t of list)lane.append(taskCard(t));
 if(!['archive','trash'].includes(scope)){lane.ondragover=e=>{if(dragId){e.preventDefault();lane.classList.add('drag-target');}};lane.ondragleave=e=>{if(!lane.contains(e.relatedTarget))lane.classList.remove('drag-target');};lane.ondrop=e=>{if(!dragId)return;e.preventDefault();const id=dragId;dragId=null;lane.classList.remove('drag-target');const target=e.target.closest('.task-card')?.dataset.id??null;moveToLane(id,s,target);};}return lane;}));
}
function renderCalendar(tasks){const board=$('board'),year=month.getFullYear(),m=month.getMonth(),first=new Date(year,m,1).getDay(),count=new Date(year,m+1,0).getDate();$('calendarMonth').textContent=year+'年'+(m+1)+'月';const nodes=['日','月','火','水','木','金','土'].map(d=>elt('div','calendar-weekdays',d));for(let i=0;i<first;i++)nodes.push(elt('div',''));for(let day=1;day<=count;day++){const date=[year,String(m+1).padStart(2,'0'),String(day).padStart(2,'0')].join('-'),cell=elt('section','calendar-day'+(date===today()?' today':''));cell.append(elt('strong','',String(day)));for(const t of tasks.filter(t=>t.due===date)){const b=elt('button','secondary',t.title);b.setAttribute('aria-label',taskDate(t)+' '+t.title);b.onclick=()=>openEditor(t.id);cell.append(b);}nodes.push(cell);}const none=elt('section','panel calendar-none'),list=tasks.filter(t=>!t.due);none.append(elt('h3','','期限なし ('+list.length+')'));for(const t of list){const b=elt('button','secondary',t.title);b.onclick=()=>openEditor(t.id);none.append(b);}nodes.push(none);board.replaceChildren(...nodes);}
function renderCategories(){
 const list=$('categoryItems'),cats=entries(),tasks=visibleTasks();$('categorySettingsInfo').textContent=supportsCategorySync?(mode==='demo'?'端末内デモ。カテゴリ設定はクラウドへ送信しません。':'カテゴリの名称・表示順も差分同期します。初期カテゴリは編集時に登録し、既存タスクは必要な場合のみ更新します。'):'表示順と空カテゴリの登録はこの端末内に保存します。カテゴリ名を持つタスクのみ同期します。';
 const counts=new Map();cats.forEach(c=>counts.set(c.name,(counts.get(c.name)??0)+1));
 list.replaceChildren(...cats.map((cat,i)=>{const row=elt('div','category-row');row.append(elt('strong','',cat.name));const count=tasks.filter(t=>!t.deleted&&(cat.id?t.categoryId===cat.id||!t.categoryId&&t.category===cat.name:t.category===cat.name)).length;row.append(elt('span','meta',count+'件'));
 if(cat._pending)row.append(elt('span','meta','送信待ち'));if(counts.get(cat.name)>1)row.append(elt('span','meta','同名 '+String(cat.id).slice(0,8)));
 const rename=elt('button','secondary','名称変更');rename.type='button';rename.disabled=cat._pending&&!cat._pendingEditable;rename.onclick=()=>renameCategory(cat);row.append(rename);for(const [label,delta] of [['↑',-1],['↓',1]]){const b=elt('button','ghost',label);b.type='button';b.disabled=i+delta<0||i+delta>=cats.length||cat._pending&&!cat._pendingEditable;b.setAttribute('aria-label',cat.name+' を'+(delta<0?'上':'下')+'へ');b.onclick=()=>moveCategory(cat,delta);row.append(b);}return row;}));
 if(supportsCategorySync)for(const o of Object.values(state.categoryPending??{}).filter(x=>x.state==='conflict')){const box=elt('section','conflict');box.append(elt('strong','','カテゴリ競合: '+o.draft.name),elt('p','',o.reason??'別端末で変更されました。'),elt('pre','','端末内の案: '+JSON.stringify(o.draft,null,2)+'\n現在のクラウド: '+JSON.stringify(state.categoryRecords?.[o.id]??null,null,2)));for(const [label,action] of [['クラウド優先','discard'],['別コピーとして保存','copy'],['端末内の案を採用','retry']]){const b=elt('button','secondary',label);b.type='button';b.disabled=action==='retry'&&(!state.categoryRecords?.[o.id]||state.categoryRecords[o.id].deleted);b.onclick=()=>{if(confirm(label+' を実行しますか？'))mutateTasks(s=>action==='discard'?categoryModel.discardCategoryConflict(s,o.id,o.opId):categoryModel.retryCategoryConflict(s,o.id,o.opId,action==='copy'));};box.append(b);}list.append(box);}
}
async function mutateTasks(fn){if(!store)return;const g=session,st=store,md=mode;try{if(md==='cloud'&&!isOwner(api?.auth?.currentUser))throw Error('本人確認が必要です。');await st.mutate(s=>{if(g!==session||md==='cloud'&&!isOwner(api?.auth?.currentUser))throw Error('セッションが変わりました。');const apply=(id,d,del,rev,pendingId=null)=>{if(md==='cloud'&&(s.records[id]?.schemaVersion===3||s.pending[id]?.draft?.schemaVersion===3||d.schemaVersion===3||Object.hasOwn(d,'relatedUrls'))&&!passReady())throw Error('PASS対応データ規則を確認後、v3データを変更してください。');const op=stageV2(s,id,d,del,rev,pendingId);if(md==='demo'&&op)mergeRecord(s,compareAndSet(s.records[id],op,Date.now()));};const catApply=(id,d,rev,pendingId=null)=>{if(!supportsCategorySync)throw Error('カテゴリ同期は未導入です。');const op=categoryModel.stageCategory(s,id,d,false,rev,pendingId);if(md==='demo'&&op)categoryModel.mergeCategoryRecord(s,categoryModel.compareAndSetCategory(s.categoryRecords?.[id],op,Date.now()));};fn(s,apply,catApply);});if(g!==session)return;await refresh();sync?.flush();}catch(e){if(g===session)notify(e.message);return false;}return true;}
async function updateTask(t,patch){return mutateTasks((s,apply)=>apply(t.id,patch,false,t.rev,t._pendingOpId??null));}
async function reorderTask(id,status,targetId=null,delta=0){const expected=allTasks(state).find(t=>t.id===id);if(!expected||expected.deleted||expected._pending||expected.trashed||expected.archived)return false;
 const lane=filterTasks(allTasks(state),{sort:'manual'}).filter(t=>t.status===status),oldIndex=lane.findIndex(t=>t.id===id),ordered=lane.filter(t=>t.id!==id);let index=targetId?ordered.findIndex(t=>t.id===targetId):ordered.length;if(delta){if(oldIndex<0)return false;index=Math.min(ordered.length,Math.max(0,oldIndex+delta));}if(index<0)index=ordered.length;if(targetId===id)return true;ordered.splice(index,0,{...expected,status});const desired=ordered.map((t,i)=>({t,order:(i+1)*1024}));return mutateTasks((s,apply)=>{for(const {t,order} of desired){const old=s.records[t.id];if(t._pending||!old||old.rev!==t.rev||s.pending[t.id])throw Error('並べ替え中の送信待ち・変更を検出しました。同期後に再試行してください。');if(old.order!==order||old.status!==t.status)apply(t.id,{order,status:t.status},false,t.rev);}});}
async function moveToLane(id,status,before){$('sortFilter').value='manual';await reorderTask(id,status,before);}
async function moveOrder(t,delta){await reorderTask(t.id,t.status,null,delta);}
function categoryName(value){const x=String(value??'').trim();if(!x||x.length>60)throw Error('カテゴリ名は1〜60文字です。');return x;}
async function addCategory(name){return mutateTasks((s,apply,catApply)=>{const n=categoryName(name);const cats=entries(s);if(cats.some(c=>c.name===n))throw Error('同じカテゴリ名があります。');if(supportsCategorySync){catApply(uid(),{name:n,color:'#70cfff',order:Math.max(0,...cats.map(c=>c.order??0))+1024},0);}else s.uiCategories=[...cats.map(c=>c.name),n];});}
function freshCategory(c,s){const n=entries(s).find(e=>c.id?e.id===c.id:e.name===c.name&&e.virtual);if(!n||n.rev!==c.rev||n._pendingOpId!==c._pendingOpId||n.name!==c.name)throw Error('別の画面でカテゴリが変わりました。再試行してください。');return n;}
async function renameCategory(cat){const next=prompt('新しいカテゴリ名',cat.name);if(next===null||next===cat.name)return;await mutateTasks((s,apply,catApply)=>{const name=categoryName(next),cats=entries(s),c=freshCategory(cat,s);if(cats.some(x=>x.name===name))throw Error('同じカテゴリ名があります。');const id=c.id??uid(),oldName=c.name,ambiguous=cats.filter(x=>x.name===oldName).length>1;
 // Only legacy text-only records with an unambiguous prior name are migrated; linked tasks resolve through stable metadata.
 for(const t of allTasks(s).filter(t=>!t.deleted&&t.category===oldName&&(!supportsCategorySync||!t.categoryId&&!ambiguous))){if(s.pending[t.id])throw Error('そのカテゴリに送信待ちのタスクがあります。同期後に名称変更してください。');apply(t.id,supportsCategorySync?{category:name,categoryId:id}:{category:name},false,t.rev);}
 if(supportsCategorySync)catApply(id,{name,color:c.color??'#70cfff',order:c.order??0},c.rev,c._pendingOpId??null);else s.uiCategories=cats.map(x=>x.name===oldName?name:x.name);
 });}
async function moveCategory(cat,delta){await mutateTasks((s,apply,catApply)=>{const c=freshCategory(cat,s),cats=entries(s),index=cats.findIndex(x=>x.id?x.id===c.id:x.name===c.name&&x.virtual),n=index+delta;if(index<0||n<0||n>=cats.length)return;[cats[index],cats[n]]=[cats[n],cats[index]];
 if(supportsCategorySync){if(new Set(cats.map(x=>x.name)).size!==cats.length)throw Error('同名カテゴリを解消してから並べ替えてください。');for(let i=0;i<cats.length;i++){const x=cats[i],order=(i+1)*1024;if(!x.virtual&&x.order===order)continue;if(x._pending&&!x._pendingEditable)throw Error('送信中のカテゴリがあります。同期後に再試行してください。');catApply(x.id??uid(),{name:x.name,color:x.color??'#70cfff',order},x.rev,x._pendingOpId??null);}}
 else s.uiCategories=cats.map(x=>x.name);
 });}
function subtaskRow(t={title:'',done:false}){const row=elt('div','subtask-row'),check=elt('input'),text=elt('input'),del=elt('button','ghost','×');check.type='checkbox';check.checked=t.done;check.setAttribute('aria-label','サブタスク完了');text.type='text';text.maxLength=120;text.placeholder='サブタスク';text.value=t.title;text.setAttribute('aria-label','サブタスク名');del.type='button';del.setAttribute('aria-label','サブタスク削除');del.onclick=()=>row.remove();row.append(check,text,del);return row;}
function relatedLinks(){return $('multiURLWrap').hidden?[$('relatedURL').value.trim()].filter(Boolean):$('relatedURLs').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);}
function updateSafeLink(){$('safeLink').replaceChildren();for(const value of relatedLinks().slice(0,10))if(allowedURL(value)){const a=elt('a','','関連URLを開く: '+value);a.href=value;a.target='_blank';a.rel='noopener noreferrer';const p=elt('p');p.append(a);$('safeLink').append(p);}}
function formatDate(n){return Number.isFinite(n)&&n>0?new Date(n).toLocaleString('ja-JP'):'不明';}
function openEditor(id=null){
 if(!store)return;const t=id?visibleTasks().find(t=>t.id===id&&!t.deleted):null;if(id&&!t)return;
 if(t&&t.subtasks!=null){try{JSON.parse(encodeSubtasks(t.subtasks));}catch{notify('サブタスク形式に問題があり、データ保護のため編集を停止しました。');return;}}
 if(t?.schemaVersion===3&&mode==='cloud'&&!passReady()){notify('PASS対応データ規則が確認できないため、このタスクの編集を停止しています。');return;}
 const pending=state.pending[id];if(pending&&(pending.state!=='pending'||pending.attempted!==false)){notify('送信済みの可能性があるタスクまたは競合中です。同期後に編集できます。');return;}
 editing={id:id??uid(),baseRev:t?.rev??0,pendingOpId:pending?.opId??null,existing:!!t};$('dialogTitle').textContent=t?'タスク編集':'タスク追加';$('formError').textContent='';$('deleteTask').hidden=!t||t.trashed===true;$('archiveTask').hidden=!t||t.trashed===true;$('duplicateTask').hidden=!t;$('restoreTask').hidden=!t||(t.trashed!==true&&t.archived!==true);
 if(t)$('archiveTask').textContent=t.archived?'アーカイブ解除':'アーカイブ';
 for(const [key,input] of [['title','title'],['notes','notes'],['status','taskStatus'],['priority','priority'],['due','due'],['dueTime','dueTime'],['category','category'],['tags','tags'],['url','relatedURL']])$(input).value=t?.[key]??({status:'Backlog',priority:'P2',category:$('categoryFilter').value||'その他'}[key]??'');
 $('subtasks').replaceChildren(...decodeSubtasks(t?.subtasks).map(subtaskRow));const multi=t?.schemaVersion===3||passReady();$('singleURLWrap').hidden=multi;$('multiURLWrap').hidden=!multi;if(multi){let links;try{links=t?.relatedUrls?JSON.parse(t.relatedUrls):t?.url?[t.url]:[];if(!Array.isArray(links)||links.some(x=>typeof x!=='string'))throw Error('invalid');}catch{notify('関連URL形式が不正です。データ保護のため編集を停止しました。');return;}$('relatedURLs').value=links.join('\n');}else $('relatedURLs').value='';updateSafeLink();
 $('taskTimestamps').textContent=t?'作成: '+formatDate(t.createdAt)+'　更新: '+formatDate(t.updatedAt):'';
 $('taskDialog').showModal();$('title').focus();
}
function draft(){const links=relatedLinks();if(links.length>10||new Set(links).size!==links.length||links.some(u=>u.length>2048||!allowedURL(u)))throw Error('関連URLは重複のないHTTP(S) URLを最大10件まで指定できます。');const out={title:$('title').value,notes:$('notes').value,status:$('taskStatus').value,priority:$('priority').value,due:$('due').value,dueTime:$('dueTime').value,category:$('category').value,tags:$('tags').value,url:links[0]??'',subtasks:[...$('subtasks').querySelectorAll('.subtask-row')].map(row=>({title:row.querySelector('input[type=text]').value,done:row.querySelector('input[type=checkbox]').checked}))};if(!$('multiURLWrap').hidden)out.relatedUrls=JSON.stringify(links);return out;}
async function save(action='save'){
 if(!editing||!store)return;const g=session,item={...editing},currentStore=store,currentMode=mode,t=allTasks(state).find(t=>t.id===item.id);let data;try{data=action==='save'||action==='duplicate'?draft():{};}catch(e){$('formError').textContent=e.message;return;}
 if(action!=='save'&&!t)return;
 let id=item.id,rev=item.baseRev;if(action==='duplicate'){id=uid();rev=0;data={...data,archived:false,trashed:false,createdAt:Date.now(),order:Date.now()};}else if(action==='archive'){data={archived:!t.archived};}else if(action==='trash'){data={trashed:true};}else if(action==='restore'){data=t.trashed?{trashed:false}:{archived:false};}
 const controls=['saveTask','deleteTask','archiveTask','restoreTask','duplicateTask'];controls.forEach(x=>$(x).disabled=true);
 try{await currentStore.mutate(s=>{if(g!==session||currentMode==='cloud'&&!isOwner(api?.auth?.currentUser))throw Error('セッションが変わりました。');if(currentMode==='cloud'&&(s.records[id]?.schemaVersion===3||s.pending[id]?.draft?.schemaVersion===3||data.schemaVersion===3||Object.hasOwn(data,'relatedUrls'))&&!passReady())throw Error('PASS対応データ規則を確認後、v3データを変更してください。');const op=stageV2(s,id,applyCategorySelection(s,data),false,rev,action==='duplicate'?null:item.pendingOpId);if(currentMode==='demo'&&op)mergeRecord(s,compareAndSet(s.records[id],op,Date.now()));});if(g!==session)return;$('taskDialog').close();editing=null;await refresh();sync?.flush();}
 catch(e){if(g===session)$('formError').textContent=e.message;}
 finally{controls.forEach(x=>$(x).disabled=false);}
}
async function resolveConflict(o,action){
 const g=session,st=store;if(!st||mode==='cloud'&&!isOwner(api?.auth?.currentUser))return;
 if(!confirm(action==='discard'?'端末内の変更案を破棄しますか？':action==='retry'?'最新クラウド内容の上に端末内の案を保存しますか？':'別タスクとして案を保存しますか？'))return;
 try{await st.mutate(s=>{if(g!==session||mode==='cloud'&&!isOwner(api?.auth?.currentUser))throw Error('セッションが変わりました。');if(action!=='discard'&&mode==='cloud'&&(s.records[o.id]?.schemaVersion===3||s.pending[o.id]?.draft?.schemaVersion===3)&&!passReady())throw Error('PASS対応データ規則を確認後、v3データを変更してください。');return action==='discard'?discardConflict(s,o.id,o.opId):retryConflict(s,o.id,o.opId,action==='duplicate');});if(g!==session)return;await refresh();sync?.flush();}catch(e){if(g===session)notify(e.message);}
}
$('newTask').onclick=()=>openEditor();$('closeDialog').onclick=()=>$('taskDialog').close();$('taskForm').onsubmit=e=>{e.preventDefault();save();};$('deleteTask').onclick=()=>{if(confirm('タスクをゴミ箱へ移動しますか？ 後から復元できます。'))save('trash');};$('duplicateTask').onclick=()=>save('duplicate');$('archiveTask').onclick=()=>save('archive');$('restoreTask').onclick=()=>save('restore');$('relatedURL').oninput=updateSafeLink;$('relatedURLs').oninput=updateSafeLink;
$('addSubtask').onclick=()=>{if($('subtasks').children.length>=20){$('formError').textContent='PASS互換の新規サブタスクは最大20件です。';return;}$('subtasks').append(subtaskRow());};
for(const id of ['categoryFilter','priorityFilter','tagFilter','sortFilter'])$(id).onchange=render;$('search').oninput=render;
document.querySelectorAll('[data-scope]').forEach(b=>b.onclick=()=>nav(b.dataset.scope));document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>displayMode(b.dataset.view));
$('calendarPrev').onclick=()=>{month=new Date(month.getFullYear(),month.getMonth()-1,1);render();};$('calendarNext').onclick=()=>{month=new Date(month.getFullYear(),month.getMonth()+1,1);render();};$('calendarToday').onclick=()=>{month=new Date();render();};
$('quickForm').onsubmit=async e=>{e.preventDefault();const title=$('quickTitle').value,category=$('quickCategory').value||'その他';if(await mutateTasks((s,apply)=>apply(uid(),applyCategorySelection(s,{title,category,status:'Backlog'}),false,0)))$('quickTitle').value='';};
$('categoryForm').onsubmit=async e=>{e.preventDefault();if(await addCategory($('newCategory').value))$('newCategory').value='';};
const themeKey='nova-task-display-theme';function applyTheme(theme){document.documentElement.dataset.theme=theme;$('theme').textContent=theme==='light'?'ダーク':'ライト';document.querySelector('meta[name=theme-color]').content=theme==='light'?'#f1f5f9':'#0b111a';try{localStorage.setItem(themeKey,theme);}catch{}}
let firstTheme='dark';try{const saved=localStorage.getItem(themeKey);firstTheme=saved==='light'||saved==='dark'?saved:matchMedia('(prefers-color-scheme:light)').matches?'light':'dark';}catch{}applyTheme(firstTheme);$('theme').onclick=()=>applyTheme(document.documentElement.dataset.theme==='dark'?'light':'dark');
async function readTransferState(){const g=session,st=store;if(!st||mode==='cloud'&&!isOwner(api?.auth?.currentUser))throw Error('ワークスペースを開き、本人認証を確認してください。');const result=await st.read();if(g!==session||mode==='cloud'&&!isOwner(api?.auth?.currentUser))throw Error('セッションが変わりました。');return result;}
async function restoreTransferBatch(plan,selection,options){const g=session,st=store,md=mode;if(!st)throw Error('ワークスペースを開いてください。');const result=await st.mutate(s=>{if(g!==session||md==='cloud'&&!isOwner(api?.auth?.currentUser))throw Error('セッションが変わりました。');const commands=prepareBatchRestore(plan,selection,s,options);for(const c of commands.tasks){if((c.draft.schemaVersion===3||s.records[c.id]?.schemaVersion===3)&&md==='cloud'&&!passReady())throw Error('PASS対応データ規則を確認後、v3データを復元してください。');const op=stage(s,c.id,c.draft,c.deleted,c.expectedRev);if(md==='demo'&&op)mergeRecord(s,compareAndSet(s.records[c.id],op,Date.now()));}for(const c of commands.categories){const op=categoryModel.stageCategory(s,c.id,c.draft,c.deleted,c.expectedRev);if(md==='demo'&&op)categoryModel.mergeCategoryRecord(s,categoryModel.compareAndSetCategory(s.categoryRecords?.[c.id],op,Date.now()));}return commands.tasks.length+commands.categories.length;});if(g!==session)throw Error('セッションが変わりました。');await refresh();sync?.flush();return result.result;}
async function previewTaskPass(text){if(mode==='demo'){const {planImport}=await import('./pass.js');return planImport(text,ledgerSnapshot(await readTransferState()));}return previewImport(store,ledgerAuth(),text);}
async function applyTaskPass(review,indices){if(!passReady())throw Error('PASS対応データ規則が確認できません。');const g=session,st=store;const stageTask=(s,id,d,deleted,rev)=>{if(g!==session||!passReady())throw Error('PASS対応データ規則または本人認証が変わりました。');const old=s.records[id];const cat=old&&d.category===old.category?d:applyCategorySelection(s,d);return stageV3(s,id,cat,deleted,rev);};const result=await queueImport({store:st,auth:ledgerAuth(),stageTask,capabilities:api.capabilities},review,indices,{confirmed:true});if(g!==session)throw Error('セッションが変わりました。');await refresh();sync?.flush();return {count:result.result.queued.length};}
async function discardTaskPass(id,i){const g=session;if(mode!=='cloud'||!isOwner(api?.auth?.currentUser)||!store)throw Error('本人確認が必要です。');await discardPassConflict({store,auth:ledgerAuth()},id,i,{confirmed:true});if(g!==session)throw Error('セッションが変わりました。');await refresh();return true;}
const transfer=setupTransferUI({read:readTransferState,session:()=>session,restore:restoreTransferBatch,passReady,previewPass:previewTaskPass,applyPass:applyTaskPass,discardPass:discardTaskPass});
$('demo').onclick=()=>enter('demo');
$('logout').onclick=async()=>{if(mode==='demo'){clearSession();status('デモ終了');gate(configured?'Googleでログインするか端末内デモを開いてください。':'未接続：独立Firebaseプロジェクトの設定が必要です。');return;}try{const g=session,currentStore=store;const latest=await currentStore.read();if(g!==session)return;if(Object.keys(latest.pending).length||Object.keys(latest.categoryPending??{}).length){notify('未送信または競合中のデータがあります。解消してからログアウトしてください。');return;}sync?.stop();await api.logout();api.clearOwner?.();clearSession();status('ログアウト済み');}catch(e){notify('ログアウトエラー: '+e.message);}};
const configured=['apiKey','authDomain','databaseURL','projectId','appId'].every(k=>typeof firebaseConfig[k]==='string'&&firebaseConfig[k]);
function isOwner(user){return cloudModule?.isAllowedOwner(user,api?.ownerUid)===true;}
function passReady(){return mode==='cloud'&&!!store&&isOwner(api?.auth?.currentUser)&&api?.capabilities?.passSchema===true;}
function ledgerAuth(){return {isAuthorized:()=>mode==='cloud'&&!!store&&isOwner(api?.auth?.currentUser),sessionKey:()=>session,canSync:()=>document.visibilityState==='visible'&&navigator.onLine&&isOwner(api?.auth?.currentUser)};}
(async()=>{
 if(!configured){gate('未接続：独立Firebaseプロジェクトの設定が必要です。');status('未設定');return;}
 try{cloudModule=await import('./firebase.js');api=await cloudModule.connectFirebase(firebaseConfig,'',{accessMode:'sentinel'});$('login').disabled=false;gate('本人のGoogleアカウントでログインしてください。');status('ログイン待ち');
 api.onAccessRevoked=()=>{if(mode==='cloud')clearSession();gate('本人アクセス権を確認できません。認証を確認してください。');status('同期停止');};
 api.observe(async user=>{
   const check=++authCheck;
   if(!user){api.clearOwner?.();if(mode==='cloud'){clearSession();gate('本人のGoogleアカウントでログインしてください。');status('ログアウト済み');}return;}
   if(!cloudModule.isGoogleUser(user)){api.clearOwner?.();if(mode==='cloud')clearSession();gate('許可されたGoogleアカウントではありません。');await api.logout().catch(()=>{});return;}
   if(mode==='cloud'&&isOwner(user))return;
   if(mode==='demo')return;
   if(mode==='cloud')clearSession();
   api.clearOwner?.();gate('本人アクセス権を確認中…');status('本人確認中');
   try{const allowed=await api.verifyOwner(user,Store);if(check!==authCheck||!api.auth.currentUser||api.auth.currentUser.uid!==user.uid||mode==='demo')return;
     if(!allowed||!isOwner(user)){api.clearOwner?.();gate('許可された本人のGoogleアカウントではありません。');status('本人確認不可');await api.logout().catch(()=>{});return;}if(mode!=='cloud')enter('cloud');
   }catch(e){if(check!==authCheck||mode==='demo')return;api.clearOwner?.();gate('本人確認失敗: '+e.message);status('本人確認不可');}
 });
 $('login').onclick=async()=>{try{$('login').disabled=true;await api.login();}catch(e){gate('ログインできません: '+(e.code??e.message)+'。Safariの通常タブで再度試してください。');}finally{$('login').disabled=false;}};
 }catch(e){gate('認証機能を初期化できません: '+e.message);status('未接続');}
})();
document.addEventListener('visibilitychange',()=>{if(document.hidden)sync?.stop();else {refresh();sync?.refresh();}});
window.addEventListener('pagehide',()=>sync?.stop());window.addEventListener('pageshow',()=>{if(!document.hidden){refresh();sync?.refresh();}});
window.addEventListener('offline',()=>sync?.stop());window.addEventListener('online',()=>{if(!document.hidden){refresh();sync?.refresh();}});
if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js',{scope:'./'}).catch(()=>{});
