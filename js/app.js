import {encodeWidgetSnapshot} from './widget-snapshot.js';
import {WidgetPublisher} from './widget-publisher.js';
import {buildWidgetProjection} from './widget-projection.js';
import {dueFilter,overdue,sanitizedDiagnostics,canReorderSnapshot,operationGate,dialogViewport,resolveMMDD,deadlineCalendarMonth,deadlineCalendarShift,nextDateBoundary,doneHistoryProtection,agedDone,taskKind,binaryTask,newTaskStatus,taskMoveStatuses,taskModeOverride,tagsWithTaskMode} from './ui-helpers.js';
import {setupKanbanDrag} from './kanban-drag.js';
import {setupTransferUI} from './transfer-ui.js';
import {setupTextIntakeUI,prepareTextIntakeBatch} from './text-intake-ui.js';
import {prepareBatchRestore} from './backup.js';
import {previewImport,queueImport,discardPassConflict,ledgerSnapshot,conflictTrashPlan,resolveConflictTrash,quarantineUnknownPass} from './pass-ledger.js';
import * as categoryModel from './category.js';
import {STATUSES,blankState,activeTasks,stage,compareAndSet,mergeRecord,discardConflict,retryConflict,stats,uid,stageV3,allTasks,filterTasks,dashboardStats,categoryList,stageV2,upgradeDraft,decodeSubtasks,encodeSubtasks,allowedURL,categoryEntries,resolvedTaskCategories,resolveCategorySelection,conflictRemoteVersion,editorCategoryChoice,editorCategorySnapshot,resolveEditorCategory} from './model.js';
import {Store} from './storage.js';
import {firebaseConfig} from './firebase-config.js';
const $=id=>document.getElementById(id), elt=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
let store=null,sync=null,api=null,cloudModule=null,mode=null,state=blankState(),session=0,editing=null,readSeq=0;
let mobileLane='To Do',mobileStatsOpen=false,mobileMonthGrid=false,mobileEditorSnapshot='',historyReturnFilters=null;
const phoneLayout=matchMedia('(max-width:760px)');
let scope=phoneLayout.matches?'dashboard':'active',view=phoneLayout.matches?'list':'kanban',month=new Date(),dragId=null,authCheck=0,moveSnapshot=null,editorOrigin=null,moveOrigin=null,diagnosticText='',swRegistration=null;
const editorFlight=operationGate(),moveFlight=operationGate(),quickFlight=operationGate(),dashboardBusy=new Set();
const editorControls=['saveTask','deleteTask','archiveTask','restoreTask','duplicateTask','closeDialog','openTextIntakeFromEditor'];
function editorBusy(value){if(value)closeDueCalendar(false);$('dueCalendarToggle').disabled=value;for(const id of editorControls)$(id).disabled=value;for(const field of $('taskForm').querySelectorAll('input,textarea,select,#addSubtask,.subtask-row button,.tag-chip'))field.disabled=value;}
function moveBusy(value){for(const id of ['moveApply','closeMove','moveStatus','moveBefore'])$(id).disabled=value;}
function widgetAutoContext(){
 if(mode!=='cloud'||!store||$('workspace').hidden||!isOwner(api?.auth?.currentUser)||!sync?.active||!sync.connected||!sync.ready||document.hidden||!navigator.onLine)return null;
 return {session,key:session+':'+sync.gen+':'+sync.connectionEpoch,store,api,sync};
}
const widgetPublisher=new WidgetPublisher({context:widgetAutoContext,read:c=>c.store.read(),reconcile:c=>c.sync.reconcileWidgetSource(),checkAccess:(c,current)=>cloudModule.checkWidgetSummaryAccess(c.api,current),prepareClock:(c,current)=>cloudModule.widgetServerOffset(c.api,current),monotonic:()=>performance.now(),publish:(candidate,current)=>cloudModule.publishWidgetSummary(api,candidate,current),status:text=>{$('widgetAutoStatus').textContent=text;}});
const projectionPublisher=new WidgetPublisher({context:widgetAutoContext,read:c=>c.store.read(),reconcile:c=>c.sync.reconcileWidgetSource(),build:buildWidgetProjection,midnightGuard:0,checkAccess:(c,current)=>cloudModule.checkWidgetProjectionAccess(c.api,current),prepareClock:(c,current)=>cloudModule.widgetServerOffset(c.api,current),monotonic:()=>performance.now(),publish:(candidate,current)=>cloudModule.publishWidgetProjection(api,candidate,current),status:text=>{$('widgetActionStatus').textContent=text.replaceAll('自動集計','操作枠').replaceAll('集計','操作枠');}});
const status=(text,displayOnly=false)=>{$('syncStatus').textContent=text;if(displayOnly)return;updateWidgetAvailability();widgetPublisher.signal();projectionPublisher.signal();};
const notify=text=>{const demo=text==='デモデータです。クラウドへの送信はありません。';$('notice').dataset.kind=demo?'demo':'notice';$('notice').textContent=text;$('notice').hidden=!text;};
const gate=text=>{const n=$('gateMessage');n.textContent=text;n.hidden=!text;};
function options(select,values){select.replaceChildren(...values.map(v=>{const n=elt('option','',v);n.value=v;return n;}));}
options($('taskStatus'),STATUSES);options($('moveStatus'),STATUSES);options($('laneJump'),['',...STATUSES]);$('laneJump').firstChild.textContent='選択してください';for(const v of STATUSES){const b=elt('div','',v);b.dataset.dropStatus=v;$('touchDropBar').append(b);}
function clearSession(){
 stopDateRefresh();historyReturnFilters=null;textIntake.reset();
 editorFlight.reset();moveFlight.reset();quickFlight.reset();$('quickSubmit').disabled=false;dashboardBusy.clear();editorBusy(false);moveBusy(false);selectMobileLane('To Do');closeMobileMenu();setFilterDisclosure(false);clearWidgetExport();
 widgetPublisher.reset();projectionPublisher.reset();++session;touchDrag.cancel();dragId=null;moveSnapshot=null;editorOrigin=null;moveOrigin=null;diagnosticText='';$('diagnosticsOutput').textContent='';$('diagnosticsCopy').disabled=true;$('diagnosticsStatus').textContent='';if($('moveDialog').open)$('moveDialog').close();sync?.stop();sync=null;store?.close();store=null;mode=null;state=blankState();editing=null;
 if($('taskDialog').open)$('taskDialog').close();
 $('workspace').hidden=true;$('gate').hidden=false;$('logout').hidden=true;$('mobileMore').hidden=true;$('board').replaceChildren();$('conflictList').replaceChildren();$('metrics').replaceChildren();$('categoryFilter').replaceChildren();$('categories').replaceChildren();
 for(const id of ['title','notes','category','tags','due','dueMMDD','dueTime','relatedURL','relatedURLs','search','quickTitle','newCategory'])$(id).value='';initDueEditor('');notify('');$('formError').textContent='';$('quickCategory').replaceChildren();$('tagFilter').replaceChildren();for(const id of ['dashboardLists','categoryProgress','categoryItems','subtasks','safeLink','taskTimestamps'])$(id).replaceChildren();scope=phoneLayout.matches?'dashboard':'active';view=phoneLayout.matches?'list':'kanban';month=new Date();mobileStatsOpen=false;mobileMonthGrid=false;$('mobileStatsToggle').setAttribute('aria-expanded','false');transfer.clear();$('transferCenter').hidden=true;for(const id of ['tagFilter','dueFilter','laneJump'])$(id).value='';$('sortFilter').value='due';
}
async function enter(which){
 clearSession();if(which==='cloud'&&!isOwner(api?.auth?.currentUser)){gate('本人認証を確認してください。');return;}const g=session;mode=which;store=new Store(which==='demo'?'demo-local':'owner:'+api.ownerUid);
 const currentStore=store;
 try{
 if(which==='demo')await currentStore.mutate(s=>{if(!Object.keys(s.records).length){for(const [title,status,priority,category] of [['週の計画を立てる','Backlog','P2','個人'],['授業資料を確認','To Do','P1','大学'],['試作の仕様を整理','Doing','P2','開発'],['確認結果を待つ','Waiting','P3','大学'],['サンプルタスク','Done','P3','個人']]){const id=uid();const op=stageV2(s,id,{title,status,priority,category},false,0);mergeRecord(s,compareAndSet(null,op,Date.now()));}}});
 if(g!==session)return;
 state=await currentStore.read();if(g!==session)return;
 scope=phoneLayout.matches?'dashboard':'active';view=phoneLayout.matches?'list':'kanban';
 currentStore.subscribe(()=>{if(g===session){refresh();sync?.flush();}});
 $('workspace').hidden=false;$('gate').hidden=true;$('logout').hidden=false;$('mobileMore').hidden=false;$('mode').textContent=which==='demo'?'LOCAL DEMO · 端末内のみ':'PRIVATE WORKSPACE · 本人専用';
 notify(which==='demo'?'デモデータです。クラウドへの送信はありません。':'');
 if(which==='cloud'){sync=new cloudModule.Sync(api,currentStore,refresh,status);sync.refresh();}else status('端末内デモ / 同期なし');
 render();
 }catch(e){if(g===session){clearSession();gate('ローカル保存を利用できません: '+e.message);status('保存不可');}}
}
async function refresh(){if(!store)return;const g=session,seq=++readSeq;try{const next=await store.read();if(g===session&&seq===readSeq){state=next;render();widgetPublisher.signal();projectionPublisher.signal();}}catch(e){if(g===session)notify('読み込み失敗: '+e.message);}}
function titledOption(value,label=value){const n=elt('option','',label);n.value=value;return n;}
function refreshOptions(select,values,all=false){const old=select.value;select.replaceChildren(...(all?[titledOption('','すべて')]:[]),...values.map(v=>titledOption(v)));if([...select.options].some(o=>o.value===old))select.value=old;}
const supportsCategorySync=typeof categoryModel.stageCategory==='function';
function entries(s=state){return supportsCategorySync?categoryEntries(s):categoryList(s,allTasks(s)).map((name,i)=>({name,id:null,order:(i+1)*1024,virtual:true,rev:0,color:'#70cfff'}));}
function categories(){return [...new Set(entries().map(c=>c.name))];}
function visibleTasks(s=state){return supportsCategorySync?resolvedTaskCategories(s):allTasks(s);}
function applyCategorySelection(s,data){if(!supportsCategorySync||!Object.hasOwn(data,'category'))return data;return {...data,categoryId:resolveCategorySelection(s,data.category)};}
function filterConfig(){return {scope:['archive','trash','history'].includes(scope)?scope:'active',category:$('categoryFilter').value,tag:$('tagFilter').value,keyword:$('search').value,sort:neutralSort($('sortFilter').value)};}
const neutralSort=v=>v==='manual'?'manualNeutral':v==='updated'?'updated':'dueNeutral';
const neutralTasks=(tasks,sort='due')=>filterTasks(tasks,{sort:neutralSort(sort)});
function currentTasks(now=Date.now(),protectedIds=doneHistoryProtection(state)){
 const filtered=dueFilter(filterTasks(visibleTasks(),filterConfig()),$('dueFilter').value,new Date(now));
 return filterConfig().scope==='active'?filtered.filter(t=>!agedDone(t,now,protectedIds)):filtered;
}
function taskBlocked(t){return !!state.pending[t.id]&&!t._pendingEditable||mode==='cloud'&&t.schemaVersion===3&&!passReady();}
async function completeDashboard(t){
 if(taskBlocked(t)||dashboardBusy.has(t.id))return;
 const g=session,origin=captureFocus();dashboardBusy.add(t.id);
 for(const b of $('dashboardLists').querySelectorAll('[data-dashboard-complete]'))if(b.dataset.dashboardComplete===t.id)b.disabled=true;
 for(const card of $('board').querySelectorAll('.task-card[data-id]'))if(card.dataset.id===t.id)for(const control of card.querySelectorAll('.task-actions button,.task-actions select'))control.disabled=true;
 try{await updateTask(t,{status:'Done'});}finally{if(g===session){dashboardBusy.delete(t.id);render();if(scope==='dashboard'){if(origin?.dashboardKey&&document.activeElement===document.body&&!$('taskDialog').open&&!$('moveDialog').open&&!$('infoDialog').open){if(!focusTask(origin)&&!focusTask({dashboardKey:'5:'+t.id}))$('mainHeading').focus({preventScroll:true});}}}}
}
function mobileMeta(t,omitDate=false){return [ t.category&&t.category!=='その他'?t.category:'',t.due?(omitDate?t.dueTime:taskDate(t)):'',t._pending?'送信待ち':'' ].filter(Boolean).join(' · ');}
function taskDate(t){return t.due?t.due+(t.dueTime?' '+t.dueTime:''):'期限なし';}
function isOverdue(t){return overdue(t);}
function positionMobileMenu(){if(phoneLayout.matches&&$('workspaceNav').classList.contains('mobile-open'))$('workspaceNav').style.setProperty('--mobile-menu-top',Math.ceil(document.querySelector('.top').getBoundingClientRect().bottom+4)+'px');}
function closeMobileMenu(){ $('workspaceNav').classList.remove('mobile-open');$('mobileMore').setAttribute('aria-expanded','false'); }
function setFilterDisclosure(open){$('taskFilters').classList.toggle('expanded',open);$('toggleFilters').setAttribute('aria-expanded',String(open));if(phoneLayout.matches){$('taskViews').classList.toggle('mobile-tools-open',open);$('mobileTools').setAttribute('aria-expanded',String(open));$('viewDetails').open=open;}requestAnimationFrame(fitKanbanBoard);}
function selectMobileLane(which){if(!STATUSES.includes(which))return;mobileLane=which;for(const b of $('mobileLanes').querySelectorAll('[data-status]'))b.setAttribute('aria-pressed',String(b.dataset.status===which));for(const lane of $('board').querySelectorAll('.lane'))lane.classList.toggle('mobile-current',lane.dataset.status===which);}
const historyFilterIds=['search','categoryFilter','tagFilter','dueFilter','sortFilter'];
function nav(which){
 if(which==='history'&&scope!=='history'){historyReturnFilters={view,values:Object.fromEntries(historyFilterIds.map(id=>[id,$(id).value]))};for(const id of historyFilterIds)$(id).value=id==='sortFilter'?'updated':'';view='list';}
 else if(scope==='history'&&which!=='history'&&historyReturnFilters){for(const id of historyFilterIds)$(id).value=historyReturnFilters.values[id];if(which!=='active')view=historyReturnFilters.view;historyReturnFilters=null;}
 if(phoneLayout.matches)setFilterDisclosure(false);const changed=scope!==which,menuWasOpen=$('workspaceNav').classList.contains('mobile-open');scope=which;closeMobileMenu();render();if(which==='transfer')transfer.open();if((phoneLayout.matches&&(changed||menuWasOpen))||which==='history'){if(changed)window.scrollTo(0,0);$('mainHeading').focus({preventScroll:true});}}

function displayMode(which){if(scope==='history')return;view=which;render();if(phoneLayout.matches){setFilterDisclosure(false);$('mobileTools').focus({preventScroll:true});}}
function showMobileStats(open){mobileStatsOpen=open;$('dashboardContent').classList.toggle('show-secondary',open);$('mobileStatsToggle').setAttribute('aria-expanded',String(open));$('mobileStatsToggle').textContent=open?'集計・その他のタスクを閉じる':'集計・その他のタスクを表示';}
function mobileScope(next){view=next;nav('active');window.scrollTo(0,0);$('mainHeading').focus({preventScroll:true});}
const managementIds=['duplicateTask','archiveTask','deleteTask','restoreTask'];
function mobileOptionalLayout(){
 $('toggleFilters').textContent=phoneLayout.matches?'検索・絞込・並替':'絞込・並替';
 const desc=$('descriptionWrap'),due=$('dueWrap'),time=$('dueTimeWrap'),container=$('mobileOptionalFields');
 if(phoneLayout.matches){
  $('title').closest('label').after(due);container.append(desc);
  for(const id of managementIds)$('mobileTaskActions').append($(id));
  $('mobileTaskManagement').hidden=!editing?.existing;
  setFilterDisclosure(false);if(!$('taskDialog').open){$('editorDetails').open=false;$('mobileEssentials').open=false;}
 }else{
  $('taskForm').insertBefore(desc,$('mobileEssentials'));$('mobileEssentials').querySelector('.grid2').prepend(due);due.after(time);
  const footer=$('saveTask').closest('.edit-actions'),spacer=footer.querySelector('.spacer');
  for(const id of managementIds)footer.insertBefore($(id),spacer);
  $('mobileTaskManagement').hidden=true;
  $('viewDetails').open=true;$('editorDetails').open=true;$('mobileEssentials').open=true;
 }
}
let dateRefreshTimer=null,dateRefreshPending=false;
function stopDateRefresh(){clearTimeout(dateRefreshTimer);dateRefreshTimer=null;dateRefreshPending=false;}
function scheduleDateRefresh(tasks,now,protectedIds){clearTimeout(dateRefreshTimer);dateRefreshTimer=null;if(!store||document.hidden)return;const g=session;dateRefreshTimer=setTimeout(()=>{dateRefreshTimer=null;if(g===session&&store&&!document.hidden)render(true);},Math.max(1,nextDateBoundary(tasks,new Date(now),protectedIds)-Date.now()+20));}
function finishDeferredDateRefresh(){if(dateRefreshPending&&store&&!document.hidden&&!dragId&&$('touchDropBar').hidden){dateRefreshPending=false;render(true);}}
for(const event of ['pointerup','pointercancel','dragend'])document.addEventListener(event,()=>requestAnimationFrame(finishDeferredDateRefresh));
function render(timeOnly=false){
 if(!store)return;const focusedDash=document.activeElement?.dataset?.dashboardKey??null;const tasks=visibleTasks(),cats=categories(),now=Date.now(),protectedIds=doneHistoryProtection(state),sum=dashboardStats(tasks,new Date(now));scheduleDateRefresh(tasks,now,protectedIds);$('dateText').textContent=new Date().toLocaleDateString('ja-JP',{year:'numeric',month:'long',day:'numeric',weekday:'long'});
 if(timeOnly!==true){$('workspace').dataset.scope=scope;$('mobileMore').setAttribute('aria-current',['archive','trash','history','categories','transfer'].includes(scope)?'page':'false');$('mobileToday').setAttribute('aria-pressed',String(scope==='dashboard'));$('mobileTasks').setAttribute('aria-pressed',String(scope==='active'&&view==='list'));$('mobileKanbanNav').setAttribute('aria-pressed',String(scope==='active'&&view==='kanban'));$('mobileCalendar').setAttribute('aria-pressed',String(scope==='active'&&view==='calendar'));$('mobileMore').classList.toggle('selected',['archive','trash','history','categories','transfer'].includes(scope));
 $('mainHeading').textContent={dashboard:phoneLayout.matches?'今日':'ダッシュボード',active:phoneLayout.matches&&view==='calendar'?'予定':!phoneLayout.matches&&view==='kanban'?'カンバン':'すべてのタスク',archive:'アーカイブ',trash:'ゴミ箱',history:'完了履歴',categories:'カテゴリ設定',transfer:'PASS・バックアップ'}[scope];
 document.querySelectorAll('[data-scope]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.scope===scope)));
 document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===view)));
 $('dashboardContent').hidden=scope!=='dashboard';$('categorySettings').hidden=scope!=='categories';$('taskViews').hidden=scope==='categories'||scope==='transfer';$('transferCenter').hidden=scope!=='transfer';
 $('boardTitle').textContent=scope==='archive'?'アーカイブ済み':scope==='trash'?'ゴミ箱':scope==='history'?'完了履歴':'タスクボード';$('historyHint').hidden=scope!=='history';$('viewDetails').hidden=scope==='history';
 refreshOptions($('categoryFilter'),cats,true);refreshOptions($('quickCategory'),cats);
 $('categories').replaceChildren(...cats.map(c=>titledOption(c)));
 const tags=[...new Set(tasks.filter(t=>!t.deleted).flatMap(t=>String(t.tags??'').split(', ').filter(Boolean)))].sort();
 refreshOptions($('tagFilter'),tags,true);}
 $('metrics').replaceChildren(...[['本日',sum.today.length],['期限超過',sum.overdue.length,'urgent'],['進行中',sum.doing.length],['7日以内',sum.soon.length],['未完了',sum.open],['完了',sum.done.length]].map(([label,n,cls])=>{const m=elt('div','metric '+(cls??''));m.append(elt('small','',label),elt('b','',String(n)));return m;}));
 const open=neutralTasks(tasks).filter(t=>t.status!=='Done'),undated=open.filter(t=>!t.due);
 const sorted=list=>neutralTasks(list);
 const desktopGroups=[['本日のタスク',sorted(sum.today)],['期限超過',sorted(sum.overdue)],['進行中',sorted(sum.doing)],['近日中の期限',sorted(sum.soon)],['期限なし',undated],['最近の完了',neutralTasks(sum.done.filter(t=>!agedDone(t,now,protectedIds)),'updated')]];
 const seen=new Set(),unique=list=>list.filter(t=>{if(seen.has(t.id))return false;seen.add(t.id);return true;});
 const mobileGroups=[['期限超過',unique(sorted(sum.overdue))],['本日のタスク',unique(sorted(sum.today))],['進行中・着手待ち',unique(open.filter(t=>t.status==='Doing'||t.status==='To Do'&&!t.due))],['期限なし',unique(undated)],['近日中の期限',unique(sorted(sum.soon))],desktopGroups[5]];
 const groups=phoneLayout.matches?mobileGroups:desktopGroups;
 $('mobileDailySummary').textContent='本日 '+mobileGroups[1][1].length+'件 · 期限超過 '+mobileGroups[0][1].length+'件';showMobileStats(mobileStatsOpen);
 $('dashboardLists').replaceChildren(...groups.map(([label,list],group)=>{const box=elt('section','panel dash-box');if(phoneLayout.matches){box.dataset.mobileGroup=String(group);if(!list.length&&group!==1)box.classList.add('mobile-empty');}box.append(elt('h3','',phoneLayout.matches?label.replace('のタスク',''):label+' ('+list.length+')'));if(!list.length)box.append(elt('p','','対象なし'));else for(const t of list.slice(0,8)){const row=elt('div','mini-task-row'),b=elt('button','mini-task');b.type='button';b.dataset.dashboardKey=group+':'+t.id;b.append(elt('strong','mini-title',t.title));const metadata=phoneLayout.matches?mobileMeta(t,group===1):taskDate(t)+(t._pending?' · 送信待ち':'');if(metadata)b.append(elt('span','',metadata));b.setAttribute('aria-label',t.title+' を編集、'+taskDate(t)+(t._pending?'、送信待ち':''));b.onclick=()=>openEditor(t.id);row.append(b);if(t.status!=='Done'){const done=elt('button','secondary mini-complete','完了');done.type='button';done.dataset.completionState=t.status==='Done'?'done':'open';done.dataset.dashboardComplete=t.id;done.dataset.dashboardKey=group+':'+t.id+':complete';done.setAttribute('aria-label',t.title+' を完了');done.disabled=taskBlocked(t)||dashboardBusy.has(t.id);done.onclick=()=>completeDashboard(t);row.append(done);}box.append(row);}if(list.length>8){const b=elt('button','ghost',group===5?'完了履歴':'全タスク表示');b.onclick=()=>group===5?nav('history'):phoneLayout.matches?mobileScope('list'):nav('active');box.append(b);}return box;}));
 $('categoryProgress').replaceChildren(...cats.map(cat=>{const info=sum.categories.find(c=>c.cat===cat)??{total:0,done:0};const row=elt('div','progress-row');const p=elt('progress');p.max=info.total||1;p.value=info.done;p.setAttribute('aria-label',cat+' の完了状況');row.append(elt('span','',cat),p,elt('span','',info.done+' / '+info.total));return row;}));
 if(timeOnly===true){if(scope!=='categories'&&scope!=='transfer'){if(dragId||!$('touchDropBar').hidden)dateRefreshPending=true;else {dateRefreshPending=false;renderBoard();}}if(focusedDash&&scope==='dashboard'&&!$('taskDialog').open&&!$('moveDialog').open&&!$('infoDialog').open&&document.activeElement===document.body){if(!focusTask({dashboardKey:focusedDash}))$('mainHeading').focus({preventScroll:true});}return;}
 renderCategories();renderBoard();
 const conflicts=Object.values(state.pending).filter(o=>o.state==='conflict');$('conflicts').hidden=!conflicts.length;
 $('mobileCategoryConflict').hidden=!Object.values(state.categoryPending??{}).some(o=>o.state==='conflict');
 $('conflictHeading').textContent='競合・送信保留 '+conflicts.length+'件';
 const conflictFocus=document.activeElement?.dataset?.conflictAction?{op:document.activeElement.dataset.conflictOp,action:document.activeElement.dataset.conflictAction}:null;
 const expandedConflicts=new Set([...$('conflictList').querySelectorAll('details[open]')].map(n=>n.dataset.op));
 $('conflictList').replaceChildren(...conflicts.map(o=>{
  const box=elt('div','conflict'),remote=state.records[o.id],expectedRemote=conflictRemoteVersion(remote),a=elt('div','actions conflict-actions');
  box.append(elt('strong','conflict-title',o.draft.title),elt('p','conflict-reason',o.reason||'端末とクラウドの変更が一致しません。'));
  // A failed trash request means the user wanted to remove the task, not to
  // replace newer cloud fields with a full stale draft. Make the narrow action
  // the primary choice, and keep full-draft recovery clearly separate.
  const deletionDraft=!o.pass&&o.deleted===false&&o.draft.trashed===true;
  if(deletionDraft)box.append(elt('p','','ゴミ箱への移動が競合しました。現在のクラウド内容を残したまま、ゴミ箱への移動だけをやり直せます。'));
  const otherActions=[];
  if(o.pass){const b=elt('button','secondary','PASS履歴で確認');b.type='button';b.dataset.conflictOp=o.opId;b.dataset.conflictAction='pass';b.onclick=()=>{nav('transfer');requestAnimationFrame(()=>$('passHistory').scrollIntoView({block:'start'}));};otherActions.push(b);}
  else for(const [label,action] of [[deletionDraft?'削除を取り消す（クラウドを維持）':'クラウドを維持（案を破棄）','discard'],['別コピーとして保存','duplicate'],['端末内の案を採用','retry']]){
   const b=elt('button','secondary',label);b.type='button';b.dataset.conflictOp=o.opId;b.dataset.conflictAction=action;if(action==='retry'&&(!remote||remote.deleted))b.disabled=true;b.onclick=()=>resolveConflict(o,action,expectedRemote);otherActions.push(b);
  }
  try{
   const plan=conflictTrashPlan(state,o.id,o.opId),b=elt('button',deletionDraft?'danger':'secondary',plan.clearOnly?'競合案だけを解除（移動済み・削除済み）':deletionDraft?'ゴミ箱へ移動（競合を解消）':'競合案を破棄してゴミ箱へ');
   b.type='button';b.dataset.conflictOp=o.opId;b.dataset.conflictAction='trash';b.onclick=()=>trashConflict(plan);
   if(deletionDraft){a.append(b);a.append(otherActions.shift());}
   else a.append(...otherActions.splice(0),b);
   if(!plan.clearOnly)box.append(elt('p','','移動対象（現在の正本）: '+plan.title));
  }catch(e){box.append(elt('p','',e.message));if(deletionDraft)a.append(otherActions.shift());else a.append(...otherActions.splice(0));}
  if(otherActions.length){
   const alternatives=elt('details','conflict-details');alternatives.dataset.op=o.opId+':alternative';alternatives.open=expandedConflicts.has(alternatives.dataset.op);
   const summary=elt('summary','','ほかの変更案を扱う');summary.dataset.conflictOp=o.opId;summary.dataset.conflictAction='alternate';
   const controls=elt('div','actions conflict-actions');controls.append(...otherActions);alternatives.append(summary,elt('p','','端末内の案には古い項目が含まれる場合があります。ゴミ箱への移動だけが目的なら、上のボタンを使用してください。'),controls);a.append(alternatives);
  }
  box.append(a);
  const details=elt('details','conflict-details');details.dataset.op=o.opId;details.open=expandedConflicts.has(o.opId);
  const summary=elt('summary','','技術詳細（端末・クラウドの記録）');summary.dataset.conflictOp=o.opId;summary.dataset.conflictAction='details';
  details.append(summary,elt('pre','','端末内の案: '+JSON.stringify({...o.draft,deleted:o.deleted},null,2)+'\n現在のクラウド: '+JSON.stringify(remote??null,null,2)));
  box.append(details);return box;
 }));
 if(conflictFocus&&document.activeElement===document.body){const target=[...$('conflictList').querySelectorAll('[data-conflict-action]')].find(n=>n.dataset.conflictOp===conflictFocus.op&&n.dataset.conflictAction===conflictFocus.action);if(target&&!target.disabled)target.focus({preventScroll:true});}
 if(mode==='cloud')$('logout').textContent='ログアウト';else $('logout').textContent='デモを終了';
 if(focusedDash&&scope==='dashboard'&&!$('taskDialog').open&&!$('moveDialog').open&&!$('infoDialog').open&&document.activeElement===document.body){if(!focusTask({dashboardKey:focusedDash}))$('mainHeading').focus({preventScroll:true});}
 transfer.refreshReady();if(scope==='transfer')transfer.history();
}
function captureFocus(){const e=document.activeElement,card=e?.closest?.('.task-card[data-id]');return card?{id:card.dataset.id,action:e.dataset.action??'edit'}:e?.dataset?.dashboardKey?{dashboardKey:e.dataset.dashboardKey}:e?.id?{elementId:e.id}:null;}
function focusTask(snapshot){if(!snapshot)return false;let target=null;if(snapshot.id){const card=[...$('board').querySelectorAll('.task-card[data-id]')].find(n=>n.dataset.id===snapshot.id);target=card&&([...card.querySelectorAll('[data-action]')].find(n=>n.dataset.action===snapshot.action&&!n.disabled)??card.querySelector('.card'));}else if(snapshot.dashboardKey)target=[...$('dashboardLists').querySelectorAll('[data-dashboard-key]')].find(n=>n.dataset.dashboardKey===snapshot.dashboardKey);else if(snapshot.elementId)target=$(snapshot.elementId);if(target&&target.isConnected&&!target.hidden&&!target.disabled&&target.getClientRects().length){target.focus({preventScroll:true});return document.activeElement===target;}return false;}
function captureBoardFocus(){return $('board').contains(document.activeElement)?captureFocus():null;}
function restoreBoardFocus(f){if(f&&!$('taskDialog').open&&!$('moveDialog').open&&!$('infoDialog').open){if(!focusTask(f)){const target=phoneLayout.matches&&view==='kanban'&&!$('mobileLanes').hidden&&$('board').getClientRects().length?$('mobileLanes').querySelector('[aria-pressed=true]'):$('board');if(target?.getClientRects().length)target.focus({preventScroll:true});}}}
function taskCard(t){
 const binary=binaryTask(t),outer=elt('article','task-card'),card=elt('button','card');outer.dataset.id=t.id;outer.dataset.taskKind=taskKind(t);outer.dataset.binary=String(binary);card.type='button';card.dataset.id=t.id;card.dataset.action='edit';const meta=elt('div','meta');if(!(phoneLayout.matches&&view==='list')||t.category&&t.category!=='その他')meta.append(elt('span','',t.category));if(t._pending)meta.append(elt('span','','送信待ち'));if(scope==='history'&&t.archived)meta.append(elt('span','','アーカイブ済み'));if(!(phoneLayout.matches&&view==='list')||meta.children.length)card.append(meta);card.append(elt('strong','',t.title));if(t.notes&&!(phoneLayout.matches&&view==='list'))card.append(elt('p','',t.notes.slice(0,90)+(t.notes.length>90?'…':'')));const end=elt('div','meta');if(t.due)end.append(elt('span','',taskDate(t)+(isOverdue(t)?' · 期限超過':'')));if(t.tags&&!(phoneLayout.matches&&view==='list'))end.append(elt('span','','#'+t.tags.split(', ').join(' #')));const subs=decodeSubtasks(t.subtasks);if(subs.length&&!(phoneLayout.matches&&view==='list'))end.append(elt('span','',subs.filter(x=>x.done).length+'/'+subs.length+' サブタスク'));if(t.url&&!(phoneLayout.matches&&view==='list'))end.append(elt('span','','関連URLあり'));if(t.passSource&&!(phoneLayout.matches&&view==='list'))end.append(elt('span','','PASS · '+t.passSource.source));card.append(end);if(phoneLayout.matches&&view==='list'){if(!binary&&!['To Do','Backlog'].includes(t.status))card.append(elt('span','mobile-status-label',t.status));card.setAttribute('aria-label',t.title+' を編集、'+(binary?(t.status==='Done'?'完了':'未完了'):t.status)+(t._pending?'、送信待ち':''));}card.onclick=()=>openEditor(t.id);outer.append(card);
 const actions=elt('div','task-actions'),blocked=taskBlocked(t)||dashboardBusy.has(t.id);
 if(!t.archived&&!t.trashed){if(!binary){const select=elt('select');options(select,STATUSES);select.value=t.status;select.dataset.action='status';select.setAttribute('aria-label',t.title+' の状態を移動');select.disabled=blocked;select.onchange=()=>updateTask(t,{status:select.value});actions.append(select);}
 const done=elt('button','secondary',t.status==='Done'?'再開':'完了');done.type='button';done.dataset.completionState=t.status==='Done'?'done':'open';done.dataset.action='complete';done.setAttribute('aria-label',t.title+(t.status==='Done'?' を再開':' を完了'));done.disabled=blocked;done.onclick=()=>{if(!dashboardBusy.has(t.id))updateTask(t,{status:t.status==='Done'?'To Do':'Done'});};actions.append(done);
 if(!binary&&scope!=='history'&&$('sortFilter').value==='manual'){for(const [label,delta] of [['↑',-1],['↓',1]]){const b=elt('button','ghost order-move',label);b.type='button';b.dataset.action=delta<0?'up':'down';b.disabled=blocked||t._pending;b.setAttribute('aria-label',t.title+' を'+(delta<0?'上':'下')+'へ');b.onclick=()=>moveOrder(t,delta);actions.append(b);}}
 if(scope!=='history'&&!blocked&&!t._pending){if((!binary&&view!=='kanban')||view==='kanban'&&(phoneLayout.matches||matchMedia('(pointer:coarse)').matches)){const handle=elt('button','ghost drag-handle','↕ 移動');handle.type='button';handle.dataset.action='move';handle.setAttribute('aria-label',t.title+' を移動（タップで位置選択、押しながらドラッグも可能）');if(view==='kanban')touchDrag.bind(handle,t);else handle.onclick=()=>openMove(t);actions.append(handle);}if(view==='kanban'){outer.draggable=true;outer.ondragstart=e=>{dragId={id:t.id,rev:t.rev,allowed:taskMoveStatuses(t)};e.dataTransfer?.setData('text/plain',t.id);outer.classList.add('dragging');};outer.ondragend=()=>{dragId=null;outer.classList.remove('dragging');document.querySelectorAll('.drag-target').forEach(n=>n.classList.remove('drag-target'));};}}
 }else{const b=elt('button','secondary','復元');b.type='button';b.dataset.action='restore';b.disabled=blocked;b.onclick=()=>updateTask(t,t.trashed?{trashed:false}:{archived:false});actions.append(b);}
 outer.append(actions);return outer;
}
// Kanban lanes are real drop targets, not a visual overlay. On desktop, keep
// their minimum floor near the viewport bottom without depending on scroll
// position, and let CSS stretch all lanes to match the tallest one.
function fitKanbanBoard(){
 const board=$('board');if(!board)return;
 if(!store||phoneLayout.matches||scope!=='active'||view!=='kanban'||!board.getClientRects().length){board.style.removeProperty('--kanban-min-height');return;}
 const top=board.getBoundingClientRect().top+window.scrollY;
 board.style.setProperty('--kanban-min-height',Math.max(280,Math.floor(window.innerHeight-top-24))+'px');
}
window.addEventListener('resize',()=>{requestAnimationFrame(fitKanbanBoard);positionMobileMenu();});
function renderBoard(){
 requestAnimationFrame(fitKanbanBoard);
 const board=$('board'),now=Date.now(),protectedIds=doneHistoryProtection(state),displayed=currentTasks(now,protectedIds),saved=captureBoardFocus();touchDrag.cancel();dragId=null;
 $('calendarControls').hidden=view!=='calendar';$('laneJumpWrap').hidden=view!=='kanban';$('mobileLanes').hidden=view!=='kanban';
 for(const b of $('mobileLanes').querySelectorAll('[data-status]'))b.textContent=b.dataset.status+' '+displayed.filter(t=>t.status===b.dataset.status).length;

 const scopeTasks=filterTasks(visibleTasks(),{scope:filterConfig().scope,sort:'dueNeutral'}),hiddenDone=scopeTasks.filter(t=>filterConfig().scope==='active'&&agedDone(t,now,protectedIds)).length;
 $('filterSummary').textContent=(phoneLayout.matches&&view==='calendar'&&displayed.length!==scopeTasks.length-hiddenDone?'絞込中 · ':'')+'表示対象 '+displayed.length+' / '+(scopeTasks.length-hiddenDone)+' 件'+(hiddenDone?' · 完了履歴へ '+hiddenDone+'件':'');$('resetFilters').disabled=![$('search').value,$('categoryFilter').value,$('tagFilter').value,$('dueFilter').value].some(Boolean);
 board.className='board '+(view==='list'?'list-mode':view==='calendar'?'calendar-mode':'');board.tabIndex=-1;
 if(view==='calendar'){if(phoneLayout.matches){if(mobileMonthGrid)renderMobileMonth(displayed);else renderAgenda(displayed);}else renderCalendar(displayed);$('mobileCalendarMode').textContent=mobileMonthGrid?'日付別一覧':'月表示';$('mobileCalendarMode').setAttribute('aria-pressed',String(mobileMonthGrid));restoreBoardFocus(saved);return;}
 if(view==='list'){board.replaceChildren(...displayed.map(taskCard));if(!displayed.length)board.append(elt('p','empty','該当するタスクがありません。'));restoreBoardFocus(saved);return;}
 board.replaceChildren(...STATUSES.map(s=>{const lane=elt('section','lane');lane.dataset.status=s;lane.classList.toggle('mobile-current',s===mobileLane);lane.setAttribute('aria-label',s+' のタスク');const list=displayed.filter(t=>t.status===s);const head=elt('div','lane-head');head.append(elt('i','dot'),elt('span','',s),elt('span','count',String(list.length)));lane.append(head);if(!list.length)lane.append(elt('div','empty','タスクなし'));for(const t of list)lane.append(taskCard(t));if(scope==='active'&&s==='Done'){const link=elt('button','ghost done-history-link','完了履歴'+(hiddenDone?'（'+hiddenDone+'件を非表示）':''));link.type='button';link.id='doneLaneHistory';link.onclick=()=>nav('history');lane.append(link);}
 if(!['archive','trash'].includes(scope)){lane.ondragover=e=>{if(dragId?.allowed?.includes(s)){e.preventDefault();lane.classList.add('drag-target');}};lane.ondragleave=e=>{if(!lane.contains(e.relatedTarget))lane.classList.remove('drag-target');};lane.ondrop=e=>{if(!dragId)return;e.preventDefault();const snapshot=dragId;dragId=null;lane.classList.remove('drag-target');const target=e.target.closest('.task-card')?.dataset.id??null;moveToLane(snapshot.id,s,target,snapshot.rev);};}return lane;}));
 restoreBoardFocus(saved);
}
function renderCalendar(tasks){const board=$('board'),year=month.getFullYear(),m=month.getMonth(),first=new Date(year,m,1).getDay(),count=new Date(year,m+1,0).getDate();$('calendarMonth').textContent=year+'年'+(m+1)+'月';const nodes=['日','月','火','水','木','金','土'].map(d=>elt('div','calendar-weekdays',d));for(let i=0;i<first;i++)nodes.push(elt('div',''));for(let day=1;day<=count;day++){const date=[year,String(m+1).padStart(2,'0'),String(day).padStart(2,'0')].join('-'),cell=elt('section','calendar-day'+(date===today()?' today':''));cell.setAttribute('aria-label',year+'年'+(m+1)+'月'+day+'日');if(date===today())cell.setAttribute('aria-current','date');cell.append(elt('strong','',String(day)));for(const t of tasks.filter(t=>t.due===date)){const b=elt('button','secondary',t.title);b.setAttribute('aria-label',taskDate(t)+' '+t.title);b.onclick=()=>openEditor(t.id);cell.append(b);}nodes.push(cell);}const none=elt('section','panel calendar-none'),list=tasks.filter(t=>!t.due);none.append(elt('h3','','期限なし ('+list.length+')'));for(const t of list){const b=elt('button','secondary',t.title);b.onclick=()=>openEditor(t.id);none.append(b);}nodes.push(none);board.replaceChildren(...nodes);}
function renderMobileMonth(tasks){
 const board=$('board'),year=month.getFullYear(),m=month.getMonth(),first=new Date(year,m,1).getDay(),count=new Date(year,m+1,0).getDate(),nodes=['日','月','火','水','木','金','土'].map(d=>elt('div','calendar-weekdays',d));
 $('calendarMonth').textContent=year+'年'+(m+1)+'月';board.classList.add('month-overview');const totals=new Map();for(const t of tasks)if(t.due)totals.set(t.due,(totals.get(t.due)||0)+1);
 for(let i=0;i<first;i++)nodes.push(elt('div'));
 for(let day=1;day<=count;day++){const date=[year,String(m+1).padStart(2,'0'),String(day).padStart(2,'0')].join('-'),n=totals.get(date)||0,cell=elt('div','calendar-day'+(date===today()?' today':''));cell.setAttribute('aria-label',year+'年'+(m+1)+'月'+day+'日 '+n+'件');cell.append(elt('strong','',String(day)));if(n)cell.append(elt('span','month-count',n+'件'));nodes.push(cell);}
 const foot=elt('div','calendar-none');foot.append(elt('p','','日付別一覧でタスクを確認・編集できます。期限なし '+tasks.filter(t=>!t.due).length+'件'));const switcher=elt('button','secondary','日付別一覧へ');switcher.type='button';switcher.onclick=()=>{mobileMonthGrid=false;render();$('mobileCalendarMode').focus();};foot.append(switcher);nodes.push(foot);board.replaceChildren(...nodes);
}
function renderAgenda(tasks){
 const board=$('board'),year=month.getFullYear(),m=month.getMonth(),monthPrefix=year+'-'+String(m+1).padStart(2,'0')+'-';
 $('calendarMonth').textContent=year+'年'+(m+1)+'月';board.classList.add('agenda-mode');
 const days=new Map();for(const t of tasks){if(t.due?.startsWith(monthPrefix)){if(!days.has(t.due))days.set(t.due,[]);days.get(t.due).push(t);}}
 const nodes=[];const append=(label,list)=>{const section=elt('section','panel agenda-group');section.append(elt('h3','',label+'（'+list.length+'件）'));for(const t of list){const row=elt('div','mini-task-row'),edit=elt('button','mini-task');edit.type='button';edit.dataset.id=t.id;edit.dataset.action='edit';edit.append(elt('strong','mini-title',t.title));const metadata=mobileMeta(t,true);if(metadata)edit.append(elt('span','',metadata));edit.setAttribute('aria-label',t.title+' を編集');edit.onclick=()=>openEditor(t.id);row.append(edit);if(!t.archived&&!t.trashed){const done=elt('button','secondary mini-complete',t.status==='Done'?'再開':'完了');done.type='button';done.dataset.completionState=t.status==='Done'?'done':'open';done.disabled=taskBlocked(t)||dashboardBusy.has(t.id);done.setAttribute('aria-label',t.title+(t.status==='Done'?' を再開':' を完了'));done.onclick=()=>t.status==='Done'?updateTask(t,{status:'To Do'}):completeDashboard(t);row.append(done);}section.append(row);}nodes.push(section);};
 for(const [date,list] of [...days].sort((a,b)=>a[0].localeCompare(b[0])))append(Number(date.slice(-2))+'日'+(date===today()?' · 今日':''),list);
 if(!nodes.length)nodes.push(elt('p','empty','この月に期限のあるタスクはありません。'));
 const none=tasks.filter(t=>!t.due);if(none.length)append('期限なし',none);board.replaceChildren(...nodes);
}
function renderCategories(){
 const list=$('categoryItems'),cats=entries(),tasks=visibleTasks();$('categorySettingsInfo').textContent=supportsCategorySync?(mode==='demo'?'端末内デモ。カテゴリ設定はクラウドへ送信しません。':'カテゴリの名称・表示順も差分同期します。初期カテゴリは編集時に登録し、既存タスクは必要な場合のみ更新します。'):'表示順と空カテゴリの登録はこの端末内に保存します。カテゴリ名を持つタスクのみ同期します。';
 const counts=new Map();cats.forEach(c=>counts.set(c.name,(counts.get(c.name)??0)+1));
 list.replaceChildren(...cats.map((cat,i)=>{const row=elt('div','category-row');row.append(elt('strong','',cat.name));const count=tasks.filter(t=>!t.deleted&&(cat.id?t.categoryId===cat.id||!t.categoryId&&t.category===cat.name:t.category===cat.name)).length;row.append(elt('span','meta',count+'件'));
 if(cat._pending)row.append(elt('span','meta','送信待ち'));if(counts.get(cat.name)>1)row.append(elt('span','meta','同名 '+String(cat.id).slice(0,8)));
 const rename=elt('button','secondary','名称変更');rename.type='button';rename.disabled=cat._pending&&!cat._pendingEditable;rename.onclick=()=>renameCategory(cat);row.append(rename);for(const [label,delta] of [['↑',-1],['↓',1]]){const b=elt('button','ghost',label);b.type='button';b.disabled=i+delta<0||i+delta>=cats.length||cat._pending&&!cat._pendingEditable;b.setAttribute('aria-label',cat.name+' を'+(delta<0?'上':'下')+'へ');b.onclick=()=>moveCategory(cat,delta);row.append(b);}return row;}));
 if(supportsCategorySync)for(const o of Object.values(state.categoryPending??{}).filter(x=>x.state==='conflict')){const expectedRemote=conflictRemoteVersion(state.categoryRecords?.[o.id]),box=elt('section','conflict');box.append(elt('strong','','カテゴリ競合: '+o.draft.name),elt('p','',o.reason??'別端末で変更されました。'),elt('pre','','端末内の案: '+JSON.stringify(o.draft,null,2)+'\n現在のクラウド: '+JSON.stringify(state.categoryRecords?.[o.id]??null,null,2)));for(const [label,action] of [['クラウド優先','discard'],['別コピーとして保存','copy'],['端末内の案を採用','retry']]){const b=elt('button','secondary',label);b.type='button';b.disabled=action==='retry'&&(!state.categoryRecords?.[o.id]||state.categoryRecords[o.id].deleted);b.onclick=()=>{if(confirm(label+' を実行しますか？'))mutateTasks(s=>action==='discard'?categoryModel.discardCategoryConflict(s,o.id,o.opId):categoryModel.retryCategoryConflict(s,o.id,o.opId,action==='copy',expectedRemote));};box.append(b);}list.append(box);}
}
async function mutateTasks(fn){if(!store)return;const g=session,st=store,md=mode;try{if(md==='cloud'&&!isOwner(api?.auth?.currentUser))throw Error('本人確認が必要です。');await st.mutate(s=>{if(g!==session||md==='cloud'&&!isOwner(api?.auth?.currentUser))throw Error('セッションが変わりました。');const apply=(id,d,del,rev,pendingId=null)=>{if(md==='cloud'&&(s.records[id]?.schemaVersion===3||s.pending[id]?.draft?.schemaVersion===3||d.schemaVersion===3||Object.hasOwn(d,'relatedUrls'))&&!passReady())throw Error('PASS対応データ規則を確認後、v3データを変更してください。');const op=stageV2(s,id,d,del,rev,pendingId);if(md==='demo'&&op)mergeRecord(s,compareAndSet(s.records[id],op,Date.now()));};const catApply=(id,d,rev,pendingId=null)=>{if(!supportsCategorySync)throw Error('カテゴリ同期は未導入です。');const op=categoryModel.stageCategory(s,id,d,false,rev,pendingId);if(md==='demo'&&op)categoryModel.mergeCategoryRecord(s,categoryModel.compareAndSetCategory(s.categoryRecords?.[id],op,Date.now()));};fn(s,apply,catApply);});if(g!==session)return;await refresh();sync?.flush();}catch(e){if(g===session)notify(e.message);return false;}return true;}
async function updateTask(t,patch){const g=session,startedScope=scope,startedView=view,startedLane=mobileLane,result=await mutateTasks((s,apply)=>apply(t.id,patch,false,t.rev,t._pendingOpId??null));if(result&&g===session&&scope===startedScope&&view===startedView&&mobileLane===startedLane&&startedScope==='active'&&phoneLayout.matches&&patch.status&&view==='kanban'&&!$('taskViews').hidden&&!$('taskDialog').open&&!$('moveDialog').open&&!$('infoDialog').open){selectMobileLane(patch.status);if(!focusTask({id:t.id,action:'status'})){const b=$('mobileLanes').querySelector('[aria-pressed=true]');if(b?.getClientRects().length)b.focus({preventScroll:true});}}return result;}
async function reorderTask(id,status,targetId=null,delta=0){const expected=allTasks(state).find(t=>t.id===id);if(!expected||expected.deleted||expected._pending||expected.trashed||expected.archived||!taskMoveStatuses(expected).includes(status))return false;
 const now=Date.now(),protectedIds=doneHistoryProtection(state),lane=filterTasks(allTasks(state),{sort:'manualNeutral'}).filter(t=>t.status===status&&!agedDone(t,now,protectedIds)),oldIndex=lane.findIndex(t=>t.id===id),ordered=lane.filter(t=>t.id!==id);let index=targetId?ordered.findIndex(t=>t.id===targetId):ordered.length;if(delta){if(oldIndex<0)return false;index=Math.min(ordered.length,Math.max(0,oldIndex+delta));}if(index<0)index=ordered.length;if(targetId===id)return true;ordered.splice(index,0,{...expected,status});const desired=ordered.map((t,i)=>({t,order:(i+1)*1024}));return mutateTasks((s,apply)=>{for(const {t,order} of desired){const old=s.records[t.id];if(t._pending||!old||old.rev!==t.rev||s.pending[t.id])throw Error('並べ替え中の送信待ち・変更を検出しました。同期後に再試行してください。');if(old.order!==order||old.status!==t.status)apply(t.id,{order,status:t.status},false,t.rev);}});}
async function moveToLane(id,status,before,expectedRev){const task=allTasks(state).find(t=>t.id===id);if(!canReorderSnapshot(task,{id,rev:expectedRev})){notify('移動前に内容が変わったため再確認してください。');return false;}if(!taskMoveStatuses(task).includes(status)){notify('予定型は未完了・完了の2状態です。進捗を管理する場合は種類を変更してください。');return false;}if(before&&before!==id){const target=allTasks(state).find(t=>t.id===before);if(!target||target.status!==status||target._pending||target.archived||target.trashed||target.deleted||agedDone(target,Date.now(),doneHistoryProtection(state))){notify('移動先の位置が変わったため再確認してください。');return false;}}$('sortFilter').value='manual';const g=session,startedScope=scope,startedView=view,startedLane=mobileLane,result=await reorderTask(id,status,before);if(result&&g===session&&scope===startedScope&&view===startedView&&mobileLane===startedLane&&phoneLayout.matches)selectMobileLane(status);return result;}
async function moveOrder(t,delta){const current=allTasks(state).find(x=>x.id===t.id);if(!canReorderSnapshot(current,t)){notify('並べ替え前に内容が変わりました。');return false;}return reorderTask(t.id,t.status,null,delta);}
function moveOptions(){if(!moveSnapshot)return;const selected=$('moveBefore').value,status=$('moveStatus').value,now=Date.now(),protectedIds=doneHistoryProtection(state),items=filterTasks(visibleTasks(),{sort:'manualNeutral'}).filter(t=>t.status===status&&t.id!==moveSnapshot.id&&!t._pending&&!agedDone(t,now,protectedIds));$('moveBefore').replaceChildren(titledOption('','列の末尾'),...items.map(t=>titledOption(t.id,t.title+' の前')));if(items.some(t=>t.id===selected))$('moveBefore').value=selected;}
function openMove(t){if(moveFlight.busy||$('moveDialog').open)return;if(!canReorderSnapshot(allTasks(state).find(x=>x.id===t.id),t)){notify('このタスクは移動前に内容が変わりました。同期後に再試行してください。');return;}moveSnapshot={id:t.id,rev:t.rev};moveOrigin=captureFocus();$('moveTaskName').textContent=t.title;const statuses=taskMoveStatuses(t);options($('moveStatus'),statuses);if(binaryTask(t)){for(const o of $('moveStatus').options)o.textContent=o.value==='Done'?'完了':'未完了';}$('moveStatus').value=statuses.includes(t.status)?t.status:'To Do';$('moveError').textContent='';moveOptions();$('moveDialog').showModal();$('moveStatus').focus();}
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
function openEditor(id=null,continuous=false){
 if(!store||editorFlight.busy||$('taskDialog').open||$('textIntakeDialog').open)return;const t=id?visibleTasks().find(t=>t.id===id&&!t.deleted):null;if(id&&!t)return;
 if(id&&state.pending[id]?.state==='conflict'){
  const opId=state.pending[id].opId,actions=[...$('conflictList').querySelectorAll('[data-conflict-action]')].filter(n=>n.dataset.conflictOp===opId);
  const target=actions.find(n=>n.dataset.conflictAction==='trash')??actions.find(n=>n.dataset.conflictAction==='discard')??actions.find(n=>n.dataset.conflictAction==='pass');
  notify('このタスクは競合中です。競合の解消操作を確認してください。');
  if(target){target.scrollIntoView({block:'center'});target.focus({preventScroll:true});}
  return;
 }

 if(t&&t.subtasks!=null){try{JSON.parse(encodeSubtasks(t.subtasks));}catch{notify('サブタスク形式に問題があり、データ保護のため編集を停止しました。');return;}}
 if(t?.schemaVersion===3&&mode==='cloud'&&!passReady()){notify('PASS対応データ規則が確認できないため、このタスクの編集を停止しています。');return;}
 const pending=state.pending[id];if(pending&&(pending.state!=='pending'||pending.attempted!==false)){if(pending.pass){notify('PASSの送信結果を確認してください。条件を満たす未確定記録は、証拠を保全して通常操作を復旧できます。');nav('transfer');requestAnimationFrame(()=>$('passHistory').scrollIntoView({block:'start'}));}else notify('送信済みの可能性があるタスクまたは競合中です。同期後に編集できます。');return;}
 $('editorDetails').open=!phoneLayout.matches;$('mobileEssentials').open=!phoneLayout.matches;$('continueAddWrap').hidden=!!t;$('continueAdd').checked=!t&&continuous;editing={id:id??uid(),baseRev:t?.rev??0,pendingOpId:pending?.opId??null,existing:!!t,statusTouched:false,preserveMulti:!!(t&&(t.schemaVersion===3||Object.hasOwn(t,'relatedUrls')||Object.hasOwn(t,'passSource'))),priority:t?.priority??'P2'};$('dialogTitle').textContent=t?'タスク編集':'タスク追加';$('formError').textContent='';$('deleteTask').hidden=!t||t.trashed===true;$('archiveTask').hidden=!t||t.trashed===true;$('duplicateTask').hidden=!t;$('restoreTask').hidden=!t||(t.trashed!==true&&t.archived!==true);
 $('mobileTaskManagement').hidden=!phoneLayout.matches||!t;$('openTextIntakeFromEditor').hidden=!!t;
 if(t)$('archiveTask').textContent=t.archived?'アーカイブ解除':'アーカイブ';
 options($('taskStatus'),STATUSES);for(const [key,input] of [['title','title'],['notes','notes'],['status','taskStatus'],['dueTime','dueTime'],['category','category'],['tags','tags'],['url','relatedURL']])$(input).value=t?.[key]??({status:'Backlog',category:$('categoryFilter').value||'その他'}[key]??'');
 editing.categorySnapshot=editorCategorySnapshot(state,t,$('category').value);
 initDueEditor(t?.due??'');renderTagSuggestions();updateEditorKind();$('subtasks').replaceChildren(...decodeSubtasks(t?.subtasks).map(subtaskRow));const multi=editing.preserveMulti||passReady();$('singleURLWrap').hidden=multi;$('multiURLWrap').hidden=!multi;if(multi){let links;try{links=t?.relatedUrls?JSON.parse(t.relatedUrls):t?.url?[t.url]:[];if(!Array.isArray(links)||links.some(x=>typeof x!=='string'))throw Error('invalid');}catch{notify('関連URL形式が不正です。データ保護のため編集を停止しました。');return;}$('relatedURLs').value=links.join('\n');}else $('relatedURLs').value='';updateSafeLink();
 $('taskTimestamps').textContent=t?'作成: '+formatDate(t.createdAt)+'　更新: '+formatDate(t.updatedAt):'';
 mobileEditorSnapshot=editorSnapshot();editorOrigin=captureFocus();$('taskDialog').showModal();$('title').focus();
}
const COMMON_TAGS=['課題','レポート','試験','提出','予習','復習','打ち合わせ','開発','手続き','予定','行事'];
function tagValues(){return [...new Set($('tags').value.split(/[、,]/).map(t=>t.trim()).filter(Boolean))];}
function renderTagSuggestions(){const selected=new Set(tagValues());$('tagSuggestions').replaceChildren(...COMMON_TAGS.map(tag=>{const b=elt('button','ghost tag-chip',tag);b.type='button';b.setAttribute('aria-pressed',String(selected.has(tag)));b.disabled=editorFlight.busy;b.onclick=()=>{if(editorFlight.busy)return;const list=tagValues(),next=(list.includes(tag)?list.filter(t=>t!==tag):[...list,tag]).join(', ');if(next.length>240){$('formError').textContent='タグは240文字までです。';return;}$('tags').value=next;renderTagSuggestions();updateEditorKind();[...$('tagSuggestions').children].find(n=>n.textContent===tag)?.focus({preventScroll:true});};return b;}));}
function updateEditorKind(){
 if(!editing||editorFlight.busy)return;
 const chooser=$('taskKind'),statusSelect=$('taskStatus'),hint=$('taskKindHint'),mode=taskModeOverride($('tags').value);
 const t={title:$('title').value,tags:$('tags').value,status:statusSelect.value||'Backlog'};
 chooser.value=mode;const kind=taskKind(t);chooser.options[0].textContent='自動（'+(taskKind({...t,tags:tagValues().filter(x=>x!=='予定型'&&x!=='進捗型').join(', ')})==='event'?'予定型':'進捗型')+'）';
 if(!editing.existing&&!editing.statusTouched)t.status=newTaskStatus(t);
 const binary=binaryTask(t),legacy=kind==='event'&&!binary,allowed=binary?[t.status==='Backlog'?'Backlog':'To Do','Done']:STATUSES;
 options(statusSelect,allowed);if(binary){for(const o of statusSelect.options)o.textContent=o.value==='Done'?'完了':'未完了';}statusSelect.value=t.status;
 hint.hidden=!legacy;hint.textContent=legacy?'既存の進捗状態を保持します。未完了・完了に変更すると予定型の表示になります。':'';
}
$('tags').oninput=()=>{renderTagSuggestions();updateEditorKind();};
$('title').oninput=updateEditorKind;
$('taskStatus').onchange=()=>{if(editing){editing.statusTouched=true;updateEditorKind();}};
$('taskKind').onchange=()=>{if(!editing||editorFlight.busy)return;try{$('tags').value=tagsWithTaskMode($('tags').value,$('taskKind').value);$('formError').textContent='';renderTagSuggestions();}catch(e){$('formError').textContent=e.message;}updateEditorKind();};
$('category').oninput=()=>{if(editing&&!editorFlight.busy)editing.categorySnapshot.choice=editorCategoryChoice(state,$('category').value);};
let dueReference='',dueOriginal='',dueYearExplicit=false;
function initDueEditor(original){
 closeDueCalendar(false);dueReference=today();dueOriginal=original;dueYearExplicit=false;
 const y=Number(dueReference.slice(0,4)),select=$('dueYear');
 select.replaceChildren(titledOption('auto','自動'),titledOption('current',String(y)+'年'),titledOption('next',String(y+1)+'年'));
 if(original){select.append(titledOption('original','元の年'));select.value='original';}
 else select.value='auto';
 $('dueMMDD').value=original?original.slice(5).replace('-',''):'';
 updateDueEditor();
}
function updateDueEditor(){
 const input=$('dueMMDD'),select=$('dueYear'),originalOpt=select.querySelector('[value=original]');
 const canOriginal=!!dueOriginal&&input.value===dueOriginal.slice(5).replace('-','');
 if(originalOpt){originalOpt.disabled=!canOriginal;if(select.value==='original'&&!canOriginal)select.value='auto';else if(canOriginal&&!dueYearExplicit)select.value='original';}
 const result=resolveMMDD(input.value,select.value,dueReference,dueOriginal);
 $('due').value=result.iso;input.setCustomValidity(result.error);input.setAttribute('aria-invalid',String(!!result.error));
 $('duePreview').textContent=result.error|| (result.iso?result.iso.replaceAll('-','/'):'期限なし');
 $('duePreview').classList.toggle('form-error',!!result.error);
 return result;
}
$('dueMMDD').addEventListener('input',()=>{const input=$('dueMMDD');input.value=input.value.replace(/[０-９]/g,c=>String(c.charCodeAt(0)-65296));closeDueCalendar(false);updateDueEditor();});
$('dueYear').addEventListener('change',()=>{dueYearExplicit=$('dueYear').value!=='original';closeDueCalendar(false);updateDueEditor();});

let dueCalYear=0,dueCalMonth=0;
function closeDueCalendar(focus=true){
 const panel=$('dueCalendar'),wasOpen=!panel.hidden;panel.hidden=true;$('dueCalendarToggle').setAttribute('aria-expanded','false');
 if(wasOpen&&focus)$('dueCalendarToggle').focus({preventScroll:true});
}
function renderDueCalendar(focusDay=false){
 const selected=$('due').value,referenceYear=Number(dueReference.slice(0,4)),data=deadlineCalendarMonth(dueCalYear,dueCalMonth);
 $('dueCalendarMonth').textContent=dueCalYear+'年 '+dueCalMonth+'月';
 $('dueCalendarPrev').disabled=!deadlineCalendarShift(dueCalYear,dueCalMonth,-1,referenceYear);
 $('dueCalendarNext').disabled=!deadlineCalendarShift(dueCalYear,dueCalMonth,1,referenceYear);
 const days=$('dueCalendarDays'),head=['日','月','火','水','木','金','土'].map(d=>{const n=elt('span','due-calendar-weekday',d);n.setAttribute('aria-hidden','true');return n;});
 const blanks=Array.from({length:data.leading},()=>{const n=elt('span','due-calendar-blank');n.setAttribute('aria-hidden','true');return n;});
 const preferred=data.days.includes(selected)?selected:data.days.includes(dueReference)?dueReference:data.days[0];
 const buttons=data.days.map(iso=>{
  const b=elt('button','ghost due-calendar-day',String(Number(iso.slice(8))));b.type='button';b.dataset.date=iso;
  b.setAttribute('aria-label',iso.replaceAll('-','/'));b.setAttribute('aria-pressed',String(iso===selected));if(iso===dueReference)b.setAttribute('aria-current','date');
  b.tabIndex=iso===preferred?0:-1;
  b.onclick=()=>{if(editorFlight.busy||$('dueCalendar').hidden)return;const y=Number(iso.slice(0,4));if(y<referenceYear||y>referenceYear+1)return;
   $('dueMMDD').value=iso.slice(5).replace('-','');dueYearExplicit=true;$('dueYear').value=y===referenceYear?'current':'next';updateDueEditor();closeDueCalendar();};
  b.onkeydown=e=>{const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[e.key];if(delta===undefined)return;e.preventDefault();const all=[...days.querySelectorAll('button[data-date]')],target=all[all.indexOf(b)+delta];if(target){for(const item of all)item.tabIndex=item===target?0:-1;target.focus();}};
  return b;
 });
 days.replaceChildren(...head,...blanks,...buttons);
 if(focusDay)buttons.find(b=>b.tabIndex===0)?.focus();
}
function shiftDueCalendar(delta){
 const moved=deadlineCalendarShift(dueCalYear,dueCalMonth,delta,Number(dueReference.slice(0,4)));if(!moved)return;
 dueCalYear=moved.year;dueCalMonth=moved.month;renderDueCalendar();
 // A boundary may disable the currently focused nav button; move focus to month day then.
 if(document.activeElement===document.body||document.activeElement?.disabled)$('dueCalendarDays').querySelector('[tabindex="0"]')?.focus();
}
$('dueCalendarToggle').onclick=()=>{
 if(editorFlight.busy)return;
 if(!$('dueCalendar').hidden){closeDueCalendar();return;}
 const refYear=Number(dueReference.slice(0,4)),selected=$('due').value,y=Number(selected.slice(0,4)),start=y>=refYear&&y<=refYear+1?selected:dueReference;
 dueCalYear=Number(start.slice(0,4));dueCalMonth=Number(start.slice(5,7));
 $('dueCalendar').hidden=false;$('dueCalendarToggle').setAttribute('aria-expanded','true');renderDueCalendar(true);
};
$('dueCalendarPrev').onclick=()=>shiftDueCalendar(-1);$('dueCalendarNext').onclick=()=>shiftDueCalendar(1);$('dueCalendarClose').onclick=()=>closeDueCalendar();
$('taskDialog').addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('dueCalendar').hidden){e.preventDefault();e.stopPropagation();closeDueCalendar();}},true);

function editorSnapshot(){return JSON.stringify([...$('taskForm').querySelectorAll('input:not(#continueAdd),textarea,select')].map(el=>[el.id||el.type,el.type==='checkbox'?el.checked:el.value]));}
function canCloseEditor(){return !editorFlight.busy&&(editorSnapshot()===mobileEditorSnapshot||confirm('未保存の編集を閉じますか？'));}
function draft(){const dueResult=updateDueEditor();if(dueResult.error){$('dueMMDD').focus();throw Error(dueResult.error);}let dueTime=$('dueTime').value;if(!dueResult.iso&&dueTime){$('mobileEssentials').open=true;if(!confirm('期限日を設定しない場合は、期限時刻も解除します。よろしいですか？')){$('dueTime').focus();throw Error('期限日を設定するか、期限時刻を解除してください。');}dueTime='';}const links=relatedLinks();if(links.length>10||new Set(links).size!==links.length||links.some(u=>u.length>2048||!allowedURL(u)))throw Error('関連URLは重複のないHTTP(S) URLを最大10件まで指定できます。');const out={title:$('title').value,notes:$('notes').value,status:$('taskStatus').value,priority:editing?.priority??'P2',due:dueResult.iso,dueTime,category:$('category').value,tags:$('tags').value,url:links[0]??'',subtasks:[...$('subtasks').querySelectorAll('.subtask-row')].map(row=>({title:row.querySelector('input[type=text]').value,done:row.querySelector('input[type=checkbox]').checked}))};if(editing?.preserveMulti||links.length>1)out.relatedUrls=JSON.stringify(links);return out;}
async function save(action='save',next=false){
 if(!editing||!store||editorFlight.busy)return;const g=session,item={...editing},currentStore=store,currentMode=mode,t=allTasks(state).find(t=>t.id===item.id);let data;try{data=action==='save'||action==='duplicate'?draft():{};}catch(e){$('editorDetails').open=true;$('formError').textContent=e.message;return;}
 if(action!=='save'&&!t)return;
 let id=item.id,rev=item.baseRev;if(action==='duplicate'){id=uid();rev=0;data={...data,archived:false,trashed:false,createdAt:Date.now(),order:Date.now()};}else if(action==='archive'){data={archived:!t.archived};}else if(action==='trash'){data={trashed:true};}else if(action==='restore'){data=t.trashed?{trashed:false}:{archived:false};}
 const operation=editorFlight.begin();if(!operation)return;editorBusy(true);
 try{await currentStore.mutate(s=>{if(g!==session||!editorFlight.current(operation)||currentMode==='cloud'&&!isOwner(api?.auth?.currentUser))throw Error('セッションが変わりました。');if(currentMode==='cloud'&&(s.records[id]?.schemaVersion===3||s.pending[id]?.draft?.schemaVersion===3||data.schemaVersion===3||Object.hasOwn(data,'relatedUrls'))&&!passReady())throw Error('PASS対応データ規則を確認後、v3データを変更してください。');const selected=supportsCategorySync&&Object.hasOwn(data,'category')?{...data,...resolveEditorCategory(s,item.categorySnapshot,data.category)}:data;const op=stageV2(s,id,selected,false,rev,action==='duplicate'?null:item.pendingOpId);if(currentMode==='demo'&&op)mergeRecord(s,compareAndSet(s.records[id],op,Date.now()));});if(g!==session||!editorFlight.current(operation))return;await refresh();if(g!==session||!editorFlight.current(operation))return;editorFlight.finish(operation);editorBusy(false);$('taskDialog').close();editing=null;sync?.flush();if(next&&g===session&&!item.existing){requestAnimationFrame(()=>{if(g===session&&!$('taskDialog').open)openEditor(null,true);});}}
 catch(e){if(g===session&&editorFlight.current(operation)){$('editorDetails').open=true;$('formError').textContent=e.message;}}
 finally{if(editorFlight.finish(operation))editorBusy(false);}
}
async function trashConflict(plan){
 const g=session,st=store,md=mode;
 const owner=()=>g===session&&st===store&&md===mode&&(md==='demo'||md==='cloud'&&isOwner(api?.auth?.currentUser));
 const ready=()=>owner()&&(md==='demo'||sync?.active===true&&sync?.ready===true&&sync?.connected===true&&navigator.onLine&&document.visibilityState==='visible');
 if(!st||!ready()||plan.pass&&md!=='cloud'){notify('本人確認と初回同期・接続が必要です。再接続後に再確認してください。');return;}
 if(!confirm(plan.clearOnly?'「'+plan.title+'」はゴミ箱移動済み、または削除済みです。未反映の競合案だけを破棄しますか？':'未反映の競合案を破棄し、現在の正本「'+plan.title+'」をゴミ箱へ移動しますか？ クラウドのタイトル・内容は維持されます。正本は後から復元できます。破棄した競合案は復元できません。'))return;
 try{await resolveConflictTrash({store:st,auth:{isAuthorized:owner,sessionKey:()=>session,canResolve:ready},canStageV3:passReady,demo:md==='demo'},plan,{confirmed:true});if(!owner())return;await refresh();if(!owner())return;sync?.flush();notify(plan.clearOnly?'競合案を解除しました。':'競合案を解除し、ゴミ箱への移動を保存しました。'+(md==='cloud'?' 同期状態を確認してください。':''));}catch(e){if(owner()){notify(e.message);await refresh();}}
}
async function resolveConflict(o,action,expectedRemote){
 const g=session,st=store;if(!st||mode==='cloud'&&!isOwner(api?.auth?.currentUser))return;
 if(!confirm(action==='discard'?'端末内の変更案を破棄しますか？':action==='retry'?'最新クラウド内容の上に端末内の案を保存しますか？':'別タスクとして案を保存しますか？'))return;
 try{await st.mutate(s=>{if(g!==session||mode==='cloud'&&!isOwner(api?.auth?.currentUser))throw Error('セッションが変わりました。');if(action!=='discard'&&mode==='cloud'&&(s.records[o.id]?.schemaVersion===3||s.pending[o.id]?.draft?.schemaVersion===3)&&!passReady())throw Error('PASS対応データ規則を確認後、v3データを変更してください。');return action==='discard'?discardConflict(s,o.id,o.opId):retryConflict(s,o.id,o.opId,action==='duplicate',expectedRemote);});if(g!==session)return;await refresh();sync?.flush();}catch(e){if(g===session)notify(e.message);}
}
const touchDrag=setupKanbanDrag({statuses:STATUSES,statusesForTask:taskMoveStatuses,bar:$('touchDropBar'),ghost:$('touchGhost'),onDrop:t=>moveToLane(t.id,t.status,t.before,t.rev),onTap:openMove});
$('closeMove').onclick=()=>{if(!moveFlight.busy)$('moveDialog').close();};$('moveDialog').addEventListener('cancel',e=>{if(moveFlight.busy)e.preventDefault();});$('moveStatus').onchange=moveOptions;$('moveDialog').addEventListener('close',()=>{if($('moveDialog').open)return;const f=moveOrigin;moveOrigin=null;moveSnapshot=null;$('moveTaskName').textContent='';if(f&&!focusTask(f)&&phoneLayout.matches){const b=$('mobileLanes').querySelector('[aria-pressed=true]');if(b?.getClientRects().length)b.focus({preventScroll:true});}});
$('moveApply').onclick=async()=>{const t=moveSnapshot,g=session;if(!t||moveFlight.busy)return;const operation=moveFlight.begin();if(!operation)return;moveBusy(true);try{const moved=await moveToLane(t.id,$('moveStatus').value,$('moveBefore').value||null,t.rev);if(g!==session||!moveFlight.current(operation))return;if(moved){moveFlight.finish(operation);moveBusy(false);$('moveDialog').close();}else $('moveError').textContent='タスクまたは同期状態が変わりました。閉じてから再度操作してください。';}finally{if(moveFlight.finish(operation))moveBusy(false);}};

$('taskDialog').addEventListener('cancel',e=>{if(!canCloseEditor())e.preventDefault();});
$('taskDialog').addEventListener('close',()=>{if($('taskDialog').open)return;closeDueCalendar(false);const f=editorOrigin;editorOrigin=null;editing=null;if(f&&!focusTask(f)&&!$('workspace').hidden)(phoneLayout.matches?$('mobileAdd'):$('newTask')).focus({preventScroll:true});});
$('resetFilters').onclick=()=>{for(const id of ['search','categoryFilter','tagFilter','dueFilter'])$(id).value='';render();$('search').focus({preventScroll:true});};
for(const label of STATUSES){const b=elt('button','',label);b.type='button';b.dataset.status=label;b.setAttribute('aria-pressed',String(label===mobileLane));b.onclick=()=>selectMobileLane(label);$('mobileLanes').append(b);}
$('mobileToday').onclick=()=>nav('dashboard');$('mobileTasks').onclick=()=>mobileScope('list');$('mobileCalendar').onclick=()=>mobileScope('calendar');$('mobileCalendarMode').onclick=()=>{mobileMonthGrid=!mobileMonthGrid;render();};$('mobileStatsToggle').onclick=()=>showMobileStats(!mobileStatsOpen);$('mobileStatsNav').onclick=()=>{nav('dashboard');showMobileStats(true);$('metrics').scrollIntoView({block:'start'});};$('mobileKanbanNav').onclick=()=>mobileScope('kanban');$('mobileThemeNav').onclick=()=>{$('theme').click();closeMobileMenu();$('mobileMore').focus();};$('mobileInfoNav').onclick=()=>{closeMobileMenu();$('appInfo').click();};$('mobileLogoutNav').onclick=()=>{$('logout').click();closeMobileMenu();};$('mobileCategoryConflict').onclick=()=>nav('categories');$('mobileTools').onclick=()=>setFilterDisclosure($('mobileTools').getAttribute('aria-expanded')!=='true');$('mobileAdd').onclick=()=>{closeMobileMenu();openEditor();};$('mobileMore').onclick=()=>{const open=$('workspaceNav').classList.toggle('mobile-open');$('mobileMore').setAttribute('aria-expanded',String(open));if(open){positionMobileMenu();$('transferNav').focus({preventScroll:true});}};
$('workspaceNav').addEventListener('keydown',e=>{if(e.key==='Escape'&&phoneLayout.matches){closeMobileMenu();$('mobileMore').focus();}});
document.addEventListener('pointerdown',e=>{if(phoneLayout.matches&&$('workspaceNav').classList.contains('mobile-open')&&!$('workspaceNav').contains(e.target)&&!$('mobileMore').contains(e.target))closeMobileMenu();});
$('toggleFilters').onclick=()=>setFilterDisclosure($('toggleFilters').getAttribute('aria-expanded')!=='true');
mobileOptionalLayout();phoneLayout.addEventListener('change',()=>{mobileOptionalLayout();touchDrag.cancel();dragId=null;const lane=document.activeElement?.closest?.('.lane');if(phoneLayout.matches&&lane)selectMobileLane(lane.dataset.status);if(phoneLayout.matches&&view==='kanban'&&scope==='active'&&!lane)view='list';closeMobileMenu();if(store){render();if(phoneLayout.matches&&document.activeElement?.getClientRects?.().length===0)$('mainHeading').focus({preventScroll:true});}});
$('laneJump').onchange=()=>{const lane=[...$('board').querySelectorAll('.lane')].find(n=>n.dataset.status===$('laneJump').value);if(lane)lane.scrollIntoView({block:'start',behavior:'auto'});$('laneJump').value='';};
$('newTask').onclick=()=>openEditor();$('closeDialog').onclick=()=>{if(canCloseEditor())$('taskDialog').close();};$('taskForm').addEventListener('invalid',e=>{if($('editorDetails').contains(e.target))$('editorDetails').open=true;if($('mobileEssentials').contains(e.target))$('mobileEssentials').open=true;},true);$('taskForm').onsubmit=e=>{e.preventDefault();save('save',phoneLayout.matches&&$('continueAdd').checked&&!editing?.existing);};$('deleteTask').onclick=()=>{if(confirm('タスクをゴミ箱へ移動しますか？ 後から復元できます。'))save('trash');};$('duplicateTask').onclick=()=>save('duplicate');$('archiveTask').onclick=()=>save('archive');$('restoreTask').onclick=()=>save('restore');$('relatedURL').oninput=updateSafeLink;$('relatedURLs').oninput=updateSafeLink;
$('addSubtask').onclick=()=>{if($('subtasks').children.length>=20){$('formError').textContent='PASS互換の新規サブタスクは最大20件です。';return;}$('subtasks').append(subtaskRow());};
for(const id of ['categoryFilter','tagFilter','dueFilter','sortFilter'])$(id).onchange=render;$('search').oninput=render;
document.querySelectorAll('[data-scope]').forEach(b=>b.onclick=()=>{if(b.id==='tasksNav'&&!phoneLayout.matches)view='kanban';nav(b.dataset.scope);});document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>displayMode(b.dataset.view));
$('calendarPrev').onclick=()=>{month=new Date(month.getFullYear(),month.getMonth()-1,1);render();};$('calendarNext').onclick=()=>{month=new Date(month.getFullYear(),month.getMonth()+1,1);render();};$('calendarToday').onclick=()=>{month=new Date();render();};
$('quickForm').onsubmit=async e=>{e.preventDefault();const token=quickFlight.begin();if(!token)return;const g=session,title=$('quickTitle').value,selected=$('quickCategory').value,category=selected||'その他';$('quickSubmit').disabled=true;try{const ok=await mutateTasks((s,apply)=>apply(uid(),applyCategorySelection(s,{title,category,status:newTaskStatus({title})}),false,0));if(ok&&g===session&&quickFlight.current(token)&&$('quickTitle').value===title&&$('quickCategory').value===selected)$('quickTitle').value='';}finally{if(g===session&&quickFlight.finish(token))$('quickSubmit').disabled=false;}};
$('categoryForm').onsubmit=async e=>{e.preventDefault();if(await addCategory($('newCategory').value))$('newCategory').value='';};
const themeKey='nova-task-display-theme';function applyTheme(theme){document.documentElement.dataset.theme=theme;$('theme').textContent=theme==='light'?'ダーク':'ライト';document.querySelector('meta[name=theme-color]').content=theme==='light'?'#f1f5f9':'#0b111a';try{localStorage.setItem(themeKey,theme);}catch{}}
let firstTheme='dark';try{const saved=localStorage.getItem(themeKey);firstTheme=saved==='light'||saved==='dark'?saved:matchMedia('(prefers-color-scheme:light)').matches?'light':'dark';}catch{}applyTheme(firstTheme);$('theme').onclick=()=>applyTheme(document.documentElement.dataset.theme==='dark'?'light':'dark');
async function readTransferState(){const g=session,st=store;if(!st||mode==='cloud'&&!isOwner(api?.auth?.currentUser))throw Error('ワークスペースを開き、本人認証を確認してください。');const result=await st.read();if(g!==session||mode==='cloud'&&!isOwner(api?.auth?.currentUser))throw Error('セッションが変わりました。');return result;}
async function restoreTransferBatch(plan,selection,options){const g=session,st=store,md=mode;if(!st)throw Error('ワークスペースを開いてください。');const result=await st.mutate(s=>{if(g!==session||md==='cloud'&&!isOwner(api?.auth?.currentUser))throw Error('セッションが変わりました。');const commands=prepareBatchRestore(plan,selection,s,options);for(const c of commands.tasks){if((c.draft.schemaVersion===3||s.records[c.id]?.schemaVersion===3)&&md==='cloud'&&!passReady())throw Error('PASS対応データ規則を確認後、v3データを復元してください。');const op=stage(s,c.id,c.draft,c.deleted,c.expectedRev);if(md==='demo'&&op)mergeRecord(s,compareAndSet(s.records[c.id],op,Date.now()));}for(const c of commands.categories){const op=categoryModel.stageCategory(s,c.id,c.draft,c.deleted,c.expectedRev);if(md==='demo'&&op)categoryModel.mergeCategoryRecord(s,categoryModel.compareAndSetCategory(s.categoryRecords?.[c.id],op,Date.now()));}return commands.tasks.length+commands.categories.length;});if(g!==session)throw Error('セッションが変わりました。');await refresh();sync?.flush();return result.result;}
async function previewTaskPass(text){if(mode==='demo'){const {planImport}=await import('./pass.js');return planImport(text,ledgerSnapshot(await readTransferState()));}return previewImport(store,ledgerAuth(),text);}
async function applyTaskPass(review,indices){if(!passReady())throw Error('PASS対応データ規則が確認できません。');const g=session,st=store;const stageTask=(s,id,d,deleted,rev)=>{if(g!==session||!passReady())throw Error('PASS対応データ規則または本人認証が変わりました。');const old=s.records[id];const cat=old&&d.category===old.category?d:applyCategorySelection(s,d);return stageV3(s,id,cat,deleted,rev);};const result=await queueImport({store:st,auth:ledgerAuth(),stageTask,capabilities:api.capabilities},review,indices,{confirmed:true});if(g!==session)throw Error('セッションが変わりました。');await refresh();sync?.flush();return {count:result.result.queued.length};}
async function discardTaskPass(id,i){const g=session;if(mode!=='cloud'||!isOwner(api?.auth?.currentUser)||!store)throw Error('本人確認が必要です。');await discardPassConflict({store,auth:ledgerAuth()},id,i,{confirmed:true});if(g!==session)throw Error('セッションが変わりました。');await refresh();return true;}
async function quarantineTaskPass(plan){
 const g=session,st=store,owner=()=>g===session&&st===store&&passReady();
 const ready=()=>owner()&&sync?.active===true&&sync?.ready===true&&sync?.connected===true&&sync?.busy===false&&navigator.onLine&&document.visibilityState==='visible';
 if(!ready())throw Error('本人確認・初回同期・接続が必要です。再接続後に確認してください。');
 await quarantineUnknownPass({store:st,auth:{isAuthorized:owner,sessionKey:()=>session,canResolve:ready}},plan,{confirmed:true});
 if(!owner())throw Error('セッションが変わりました。');await refresh();sync?.flush();return true;
}
const transfer=setupTransferUI({read:readTransferState,session:()=>session,restore:restoreTransferBatch,passReady,previewPass:previewTaskPass,applyPass:applyTaskPass,discardPass:discardTaskPass,quarantinePass:quarantineTaskPass});
function intakeAllowed(){return !!store&&!$('workspace').hidden&&(mode==='demo'||mode==='cloud'&&isOwner(api?.auth?.currentUser));}
async function saveTextIntakeBatch(selection,current){
 const g=session,st=store,md=mode;
 const guard=()=>{if(g!==session||store!==st||mode!==md||!intakeAllowed()||!current())throw Error('セッション・候補確認の状態が変わりました。');};
 guard();
 const result=await st.mutate(s=>{
  guard();const drafts=prepareTextIntakeBatch(s,selection,{allowRelatedUrls:md==='demo'||passReady()});
  for(const draft of drafts){
   const id=uid();if(s.records[id]||s.pending[id])throw Error('タスクIDが重複しました。再試行してください。');
   // Single-URL intake uses v2; multiple related URLs use the existing v3
   // capability gate and stageV2's normal v3 dispatch.
   if(md==='cloud'&&(draft.schemaVersion===3||Object.hasOwn(draft,'relatedUrls'))&&!passReady())throw Error('PASS対応データ規則を確認してください。');
   const op=stageV2(s,id,draft,false,0);if(md==='demo'&&op)mergeRecord(s,compareAndSet(s.records[id],op,Date.now()));
  }
  return drafts.length;
 });
 guard();await refresh();guard();sync?.flush();return result.result;
}
const textIntake=setupTextIntakeUI({read:readTransferState,session:()=>session,allowed:intakeAllowed,save:saveTextIntakeBatch,allowRelatedUrls:()=>mode==='demo'||passReady(),onSaved:(n,result)=>notify(n+'件を新規登録しました。'+(result?' 重複スキップ '+result.skipped+'件・要確認 '+result.review+'件。':'')+(mode==='cloud'?'同期状態を確認してください。':''))});
$('openTextIntake').onclick=()=>textIntake.open();
$('openTextIntakeFromEditor').onclick=()=>{
 if(!editing||editing.existing||!intakeAllowed()||!canCloseEditor())return;
 const g=session;$('taskDialog').close();requestAnimationFrame(()=>{if(g===session&&!$('taskDialog').open)textIntake.open();});
};

// The public sign-in screen has no demo route; local QA keeps an isolated demo store.
const localDemo=['localhost','127.0.0.1','[::1]'].includes(location.hostname);
$('demo').hidden=!localDemo;$('demo').disabled=!localDemo;if(localDemo)$('demo').onclick=()=>enter('demo');
$('logout').onclick=async()=>{if(mode==='demo'){clearSession();status('デモ終了');gate(configured?'':'未接続：独立Firebaseプロジェクトの設定が必要です。');return;}try{const g=session,currentStore=store;const latest=await currentStore.read();if(g!==session)return;if(Object.keys(latest.pending).length||Object.keys(latest.categoryPending??{}).length){notify('未送信または競合中のデータがあります。解消してからログアウトしてください。');return;}sync?.stop();await api.logout();api.clearOwner?.();clearSession();gate('');status('ログアウト済み');}catch(e){notify('ログアウトエラー: '+e.message);}};
const configured=['apiKey','authDomain','databaseURL','projectId','appId'].every(k=>typeof firebaseConfig[k]==='string'&&firebaseConfig[k]);
function isOwner(user){return cloudModule?.isAllowedOwner(user,api?.ownerUid)===true;}
function passReady(){return mode==='cloud'&&!!store&&isOwner(api?.auth?.currentUser)&&api?.capabilities?.passSchema===true;}
function ledgerAuth(){return {isAuthorized:()=>mode==='cloud'&&!!store&&isOwner(api?.auth?.currentUser),sessionKey:()=>session,canSync:()=>document.visibilityState==='visible'&&navigator.onLine&&isOwner(api?.auth?.currentUser)};}
(async()=>{
 if(!configured){gate('未接続：独立Firebaseプロジェクトの設定が必要です。');status('未設定');return;}
 try{cloudModule=await import('./firebase.js');api=await cloudModule.connectFirebase(firebaseConfig,'',{accessMode:'sentinel'});$('login').disabled=false;gate('');status('ログイン待ち');
 api.onAccessRevoked=()=>{if(mode==='cloud')clearSession();gate('本人アクセス権を確認できません。認証を確認してください。');status('同期停止');};
 api.observe(async user=>{
   const check=++authCheck;
   if(!user){api.clearOwner?.();if(mode==='cloud'){clearSession();gate('');status('ログアウト済み');}return;}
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
function showUpdateState(){const r=swRegistration;$('updateStatus').textContent=!('serviceWorker'in navigator)?'このブラウザではPWAの更新管理を利用できません。':!r?'Service Worker の登録を確認中または利用不可。':r.waiting?'更新版が準備済みです。すべてのアプリ画面を閉じてから開き直してください。':r.installing?'更新内容を読み込み中です。':r.active?'アプリは登録済みです。必要に応じて更新確認を実行してください。':'アプリ登録の確認待ちです。';}
const metricLabels={active:'監視中',visible:'画面表示中',connected:'接続中',ready:'準備完了',starts:'監視開始',stops:'監視停止',reconnects:'再接続',ownerChecks:'同期時の本人確認',ownerCheckMs:'本人確認累計(ms)',initialSnapshots:'初期差分取得',initialRecords:'初期レコード件数',deltaEvents:'差分イベント',estimatedReceivedBytes:'受信JSON概算(bytes)',transactions:'更新処理',transactionMs:'更新処理累計(ms)',transactionMaxMs:'更新処理最大(ms)',acks:'確認済み更新',conflicts:'競合',writeErrors:'同期エラー',passBatches:'PASSバッチ',passErrors:'PASS確認保留',pendingTasks:'前回観測の送信待ちタスク',pendingCategories:'前回観測の送信待ちカテゴリ',pendingPass:'前回観測の送信待ちPASS',observedMs:'セッション観測時間(ms)'};
function updateDiagnostics(){const clean=mode==='cloud'&&isOwner(api?.auth?.currentUser)?sanitizedDiagnostics(sync?.diagnosticsSnapshot?.()):null;diagnosticText=clean?JSON.stringify({scope:'NOVA-TASK session aggregate',estimatedBytesAreNotQuota:true,metrics:clean},null,2):'';$('diagnosticsOutput').textContent=clean?Object.entries(clean).map(([k,v])=>(metricLabels[k]??k)+': '+(typeof v==='boolean'?(v?'はい':'いいえ'):v)).join('\n'):'';$('diagnosticsCopy').disabled=!clean;$('diagnosticsStatus').textContent=clean?'集計を更新しました。未送信件数は最終観測時点です。':mode==='demo'?'デモではクラウド同期診断はありません。':'本人ワークスペースの診断を利用できません。';}
let widgetGeneration=0,widgetBuilding=false;
function clearWidgetExport(){ ++widgetGeneration;widgetBuilding=false;$('widgetExport').hidden=true;$('widgetPreview').hidden=true;$('widgetOutput').value='';$('widgetStatus').textContent='';$('widgetCopy').disabled=true;$('widgetBuild').disabled=true; }
function widgetOwnerAllowed(){return mode==='cloud'&&!!store&&!$('workspace').hidden&&isOwner(api?.auth?.currentUser);}
function widgetAllowed(){return widgetOwnerAllowed()&&sync?.ready===true&&sync?.connected===true;}
function updateWidgetAvailability(){if($('widgetExport').hidden||!$('infoDialog').open)return;const ready=widgetAllowed();$('widgetBuild').disabled=!ready||widgetBuilding;if(!ready){++widgetGeneration;widgetBuilding=false;$('widgetPreview').hidden=true;$('widgetOutput').value='';$('widgetCopy').disabled=true;$('widgetStatus').textContent='オンラインで初回同期が完了してから生成してください。';}else if($('widgetPreview').hidden&&!widgetBuilding)$('widgetStatus').textContent='生成可能です。端末内の件数を取得します。';}
$('widgetBuild').onclick=async()=>{if(!widgetAllowed()||widgetBuilding)return;const g=session,n=++widgetGeneration;widgetBuilding=true;$('widgetPreview').hidden=true;$('widgetOutput').value='';$('widgetCopy').disabled=true;$('widgetBuild').disabled=true;$('widgetStatus').textContent='件数を確認中…';try{const current=await readTransferState();if(g!==session||n!==widgetGeneration||!widgetAllowed()||!$('infoDialog').open)return;$('widgetOutput').value=encodeWidgetSnapshot(current);$('widgetPreview').hidden=false;$('widgetCopy').disabled=false;$('widgetStatus').textContent='端末内の全体件数です。日時は生成時刻であり、サーバーの最終同期時刻ではありません。';$('widgetCopy').focus();}catch(e){if(g===session&&n===widgetGeneration)$('widgetStatus').textContent=e.message;}finally{if(g===session&&n===widgetGeneration){widgetBuilding=false;$('widgetBuild').disabled=!widgetAllowed();} }};
$('widgetCopy').onclick=async()=>{if(!widgetAllowed()||$('widgetPreview').hidden||!$('widgetOutput').value)return;const g=session,n=widgetGeneration;try{await navigator.clipboard.writeText($('widgetOutput').value);if(g===session&&n===widgetGeneration&&widgetAllowed())$('widgetStatus').textContent='件数のみコピーしました。Scriptable側へ手動で貼り付けてください。';}catch{if(g===session&&n===widgetGeneration&&widgetAllowed()){$('widgetStatus').textContent='コピーできない場合は確認用データを手動で選択してコピーしてください。';$('widgetOutput').focus();$('widgetOutput').select();}}};
$('infoDialog').addEventListener('close',clearWidgetExport);
$('appInfo').onclick=()=>{clearWidgetExport();$('widgetExport').hidden=!widgetOwnerAllowed();$('infoDialog').showModal();updateWidgetAvailability();showUpdateState();updateDiagnostics();$('closeInfo').focus();};$('closeInfo').onclick=()=>$('infoDialog').close();$('diagnosticsRefresh').onclick=updateDiagnostics;$('diagnosticsCopy').onclick=async()=>{if(!diagnosticText||mode!=='cloud'||!isOwner(api?.auth?.currentUser))return;const g=session;try{await navigator.clipboard.writeText(diagnosticText);if(g===session)$('diagnosticsStatus').textContent='集計値だけをコピーしました。';}catch{if(g===session)$('diagnosticsStatus').textContent='コピーできませんでした。表示されている集計を手動で確認してください。';}};
$('checkUpdate').onclick=async()=>{if(!swRegistration||!navigator.onLine){$('updateStatus').textContent='更新確認にはオンライン状態とService Worker登録が必要です。';return;}$('checkUpdate').disabled=true;try{await swRegistration.update();showUpdateState();}catch{$('updateStatus').textContent='更新確認に失敗しました。接続を確認して後で再試行してください。';}finally{$('checkUpdate').disabled=false;}};
$('reloadApp').onclick=()=>{if(confirm('アプリを再読込しますか？ 保存済み・未送信データは消去しません。未保存の編集は先に保存してください。'))location.reload();};
document.addEventListener('visibilitychange',()=>{if(document.hidden){stopDateRefresh();widgetPublisher.pause();projectionPublisher.pause();touchDrag.cancel();dragId=null;sync?.stop();}else {render(true);refresh();sync?.refresh();}});
window.addEventListener('pagehide',()=>{stopDateRefresh();widgetPublisher.pause();projectionPublisher.pause();touchDrag.cancel();dragId=null;sync?.stop();});window.addEventListener('pageshow',()=>{if(!document.hidden){render(true);refresh();sync?.refresh();}});
window.addEventListener('offline',()=>{widgetPublisher.pause();projectionPublisher.pause();sync?.stop('オフライン / ローカル保存');});window.addEventListener('online',()=>{if(!document.hidden){refresh();sync?.refresh();}});
if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js',{scope:'./'}).then(r=>{swRegistration=r;showUpdateState();r.addEventListener('updatefound',()=>{showUpdateState();const worker=r.installing;worker?.addEventListener('statechange',()=>{if(worker.state==='redundant')$('updateStatus').textContent='更新版を準備できなかったため、現在の版を維持します。時間をおいて再試行してください。';else showUpdateState();});});}).catch(()=>showUpdateState());

function updateDialogViewport(){const vv=window.visualViewport,root=document.documentElement,m=dialogViewport({height:vv?.height,offsetTop:vv?.offsetTop,scale:vv?.scale,layoutHeight:window.innerHeight});if(!m){root.style.removeProperty('--nova-visible-height');root.style.removeProperty('--nova-visible-top');delete root.dataset.softKeyboard;return;}root.style.setProperty('--nova-visible-height',m.height+'px');root.style.setProperty('--nova-visible-top',m.top+'px');root.dataset.softKeyboard=String(m.keyboard);}
window.visualViewport?.addEventListener('resize',updateDialogViewport);window.visualViewport?.addEventListener('scroll',updateDialogViewport);window.addEventListener('resize',updateDialogViewport);updateDialogViewport();
