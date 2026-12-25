export const STATUSES=['Backlog','To Do','Doing','Waiting','Done'];
export const PRIORITIES=['P0','P1','P2','P3'];
export const DEFAULT_CATEGORIES=['大学','天文部','開発','就職活動','資格','生活','その他'];
export const uid=()=>crypto.randomUUID();
export function cleanDraft(d) {
 const x={title:String(d.title??'').trim(),notes:String(d.notes??'').trim(),status:d.status??'Backlog',priority:d.priority??'P2',due:String(d.due??''),category:String(d.category??'未分類').trim()||'未分類',tags:[...new Set(String(d.tags??'').split(/[、,]/).map(x=>x.trim()).filter(Boolean))].join(', ')};
 if(!x.title||x.title.length>120||x.notes.length>2000||x.category.length>60||x.tags.length>240||!STATUSES.includes(x.status)||!PRIORITIES.includes(x.priority)||!validDue(x.due)) throw Error('入力を確認してください（タイトル必須、各文字数・日付の制限あり）');
 if(Number(d.schemaVersion)===2||Number(d.schemaVersion)===3||Object.hasOwn(d,'passSource')||Object.hasOwn(d,'relatedUrls')||['dueTime','url','createdAt','archived','trashed','subtasks','order','categoryId'].some(k=>Object.hasOwn(d,k))){
   const dueTime=String(d.dueTime??'');if(dueTime&&(!x.due||!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(dueTime)))throw Error('期限時刻には期限日も必要です。');
   const url=String(d.url??'').trim();if(url.length>2048||!validSyncURL(url))throw Error('関連URLは小文字の http:// または https:// から始まる、空白のないURLで入力してください。');
   const createdAt=Number(d.createdAt??0),order=Number(d.order??0);if(!Number.isSafeInteger(createdAt)||createdAt<0||!Number.isSafeInteger(order)||order<0)throw Error('日時・並べ替え情報が不正です。');
   Object.assign(x,{schemaVersion:2,dueTime,url,createdAt,order,archived:d.archived===true,trashed:d.trashed===true,subtasks:encodeSubtasks(d.subtasks??[])});
   if(d.categoryId!=null&&d.categoryId!==''){const categoryId=String(d.categoryId);if(!/^[a-zA-Z0-9_-]{1,80}$/.test(categoryId))throw Error('カテゴリID不正');x.categoryId=categoryId;}
 }
 if(Number(d.schemaVersion)===3||Object.hasOwn(d,'passSource')||Object.hasOwn(d,'relatedUrls')){
   x.schemaVersion=3;let links=d.relatedUrls??(x.url?[x.url]:[]);if(typeof links==='string'){if(links.length>40960)throw Error('関連URL容量超過');try{links=JSON.parse(links);}catch{throw Error('関連URL形式不正');}}
   if(!Array.isArray(links)||links.length>10||new Set(links).size!==links.length||links.some(u=>typeof u!=='string'||!u||u.length>2048||!validSyncURL(u)))throw Error('関連URLは最大10件、小文字の http:// または https:// から始まる、空白のないURLのみ');if((links[0]??'')!==x.url)throw Error('主URLと関連URLの不一致');x.relatedUrls=JSON.stringify(links);
   if(d.passSource!==undefined){const m=d.passSource;if(!m||typeof m!=='object'||Array.isArray(m)||Object.keys(m).sort().join(',')!=='externalId,fingerprint,lastPassId,source,sourceVersion'||!/^[A-Z0-9][A-Z0-9._-]{0,63}$/.test(m.source)||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(m.externalId)||!Number.isInteger(m.sourceVersion)||m.sourceVersion<1||m.sourceVersion>1e9||!/^[a-f0-9]{64}$/.test(m.fingerprint)||!/^NOVA-PASS-[A-F0-9]{12}$/.test(m.lastPassId))throw Error('PASS出典情報が不正です。');x.passSource={...m};}
 }
 return x;
}
export function allowedURL(s){if(!s)return true;try{const u=new URL(s);return /^https?:$/.test(u.protocol)&&!u.username&&!u.password;}catch{return false;}}
export function validSyncURL(s){return s===''||typeof s==='string'&&/^https?:\/\/.+$/.test(s)&&!/\s/.test(s)&&allowedURL(s);}
export function encodeSubtasks(input){
 let list=input;
 if(typeof input==='string'){if(input.length>12000)throw Error('サブタスクが長すぎます。');try{list=JSON.parse(input);}catch{throw Error('サブタスクの形式が不正です。');}}
 if(!Array.isArray(list)||list.length>30)throw Error('サブタスクは最大30件です。');
 const normal=list.map(t=>{if(!t||typeof t!=='object'||typeof t.title!=='string'||typeof t.done!=='boolean')throw Error('サブタスクの形式が不正です。');const title=t.title.trim();if(!title||title.length>120)throw Error('サブタスクは1〜120文字です。');return {title,done:t.done};});const encoded=JSON.stringify(normal);if(encoded.length>12000)throw Error('サブタスクが長すぎます。');return encoded;
}
export function decodeSubtasks(value){try{return JSON.parse(encodeSubtasks(value??[]));}catch{return [];}}
export function upgradeDraft(t={},opts={}) {return {...t,schemaVersion:2,dueTime:t.dueTime??'',url:t.url??'',createdAt:t.createdAt??(opts.isNew?Date.now():0),order:t.order??(opts.isNew?Date.now():0),archived:t.archived===true,trashed:t.trashed===true,subtasks:t.subtasks??'[]'};}
export function allTasks(state){
 const merged={...state.records};for(const [id,op] of Object.entries(state.pending))if(op.state==='pending')merged[id]={...op.draft,id,rev:op.baseRev,updatedAt:state.records[id]?.updatedAt??0,deleted:op.deleted,_pending:true,_pendingOpId:op.opId,_pendingEditable:op.attempted===false};
 return Object.values(merged);
}
export function filterTasks(tasks,{scope='active',category='',priority='',tag='',keyword='',sort='priority'}={}){
 let list=tasks.filter(t=>!t.deleted&&(scope==='trash'?t.trashed===true:scope==='archive'?t.archived===true&&!t.trashed:scope==='history'?t.status==='Done'&&!t.trashed:!t.archived&&!t.trashed));
 const q=keyword.trim().toLocaleLowerCase();
 list=list.filter(t=>(!category||t.category===category)&&(!priority||t.priority===priority)&&(!tag||String(t.tags??'').split(', ').includes(tag))&&(!q||[t.title,t.notes,t.category,t.tags,t.url,t.relatedUrls,...decodeSubtasks(t.subtasks).map(x=>x.title)].some(x=>String(x??'').toLocaleLowerCase().includes(q))));
 const due=t=>t.due?t.due+'T'+(t.dueTime||'23:59'):'9999';
 const byPriority=(a,b)=>a.priority.localeCompare(b.priority)||due(a).localeCompare(due(b));
 const comparators={dueNeutral:(a,b)=>due(a).localeCompare(due(b)),manualNeutral:(a,b)=>(a.order??0)-(b.order??0)||due(a).localeCompare(due(b)),priority:byPriority,due:(a,b)=>due(a).localeCompare(due(b))||byPriority(a,b),updated:(a,b)=>(b.updatedAt??0)-(a.updatedAt??0),manual:(a,b)=>(a.order??0)-(b.order??0)||byPriority(a,b)};
 return list.sort((a,b)=>(comparators[sort]??byPriority)(a,b)||a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
}
export function dashboardStats(tasks,now=new Date()){
 const day=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
 const today=day(now),next=new Date(now);next.setDate(next.getDate()+7);const upcoming=day(next),time=String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0');
 const active=filterTasks(tasks),open=active.filter(t=>t.status!=='Done');
 return {today:open.filter(t=>t.due===today),overdue:open.filter(t=>t.due&&(t.due<today||t.due===today&&t.dueTime&&t.dueTime<time)),soon:open.filter(t=>t.due>today&&t.due<=upcoming),priority:open.filter(t=>['P0','P1'].includes(t.priority)),doing:open.filter(t=>t.status==='Doing'),done:active.filter(t=>t.status==='Done'),open:open.length,total:active.length,categories:[...new Set(active.map(t=>t.category))].map(cat=>({cat,total:active.filter(t=>t.category===cat).length,done:active.filter(t=>t.category===cat&&t.status==='Done').length}))};
}
// Category metadata is authoritative when present. Legacy text fields remain the fallback.
export function projectedCategories(state){
 const merged={...(state.categoryRecords??{})};
 for(const [id,op] of Object.entries(state.categoryPending??{}))if(op.state==='pending')merged[id]={...op.draft,id,rev:op.baseRev,deleted:op.deleted,_pending:true,_pendingOpId:op.opId,_pendingEditable:op.attempted===false};
 return Object.values(merged).filter(c=>c&&!c.deleted&&typeof c.name==='string');
}
export function resolvedTaskCategories(state){const metadata=new Map(projectedCategories(state).map(c=>[c.id,c.name]));return allTasks(state).map(t=>metadata.has(t.categoryId)?{...t,category:metadata.get(t.categoryId)}:t);}
export function categoryEntries(state,tasks=resolvedTaskCategories(state)){
 const synced=projectedCategories(state),names=new Set(synced.map(c=>c.name)),ids=new Set([...Object.keys(state.categoryRecords??{}),...Object.keys(state.categoryPending??{})]);
 const initial=DEFAULT_CATEGORIES.map((name,i)=>({id:'base-'+i,name,color:'#70cfff',order:(i+1)*1024,rev:0,virtual:true})).filter(c=>!ids.has(c.id)&&!names.has(c.name));
 const list=[...synced,...initial];const known=new Set(list.map(c=>c.name));let order=Math.max(0,...list.map(c=>Number(c.order)||0));
 for(const name of [...new Set(tasks.filter(t=>!t.deleted).map(t=>t.category))])if(!known.has(name)){list.push({id:null,name,color:'#70cfff',order:order+=1024,rev:0,virtual:true});known.add(name);}
 return list.sort((a,b)=>(a.order??0)-(b.order??0)||a.name.localeCompare(b.name)||String(a.id).localeCompare(String(b.id)));
}
export function resolveCategorySelection(state,name){const matches=categoryEntries(state).filter(c=>c.name===name);if(matches.length>1)throw Error('同名のカテゴリがあります。カテゴリ設定で名称を分けてください。');return matches[0]?.id??'';}
const editorCategoryName=value=>String(value??'').trim()||'未分類';
export function editorCategoryChoice(state,value){
 const name=editorCategoryName(value);
 return {name,ids:categoryEntries(state).filter(c=>c.name===name).map(c=>c.id??'').sort()};
}
export function editorCategorySnapshot(state,task,value){
 const originalName=editorCategoryName(value),originalId=task?.categoryId??'';
 return {existing:!!task,originalName,originalId,linkedKnown:!!originalId&&categoryEntries(state).some(c=>c.id===originalId),choice:editorCategoryChoice(state,value)};
}
// Unchanged category text means preserve its original relationship, even if the
// linked metadata was renamed while a title/note editor was open. Explicit input
// is bound to the category identities observed when it was entered.
export function resolveEditorCategory(state,snapshot,value){
 const name=editorCategoryName(value);
 if(!snapshot)throw Error('カテゴリの確認情報がありません。再度開いてください。');
 if(snapshot.existing&&name===snapshot.originalName){
  const id=snapshot.originalId;
  const linked=id?categoryEntries(state).find(c=>c.id===id):null;
  if(id&&snapshot.linkedKnown&&!linked)throw Error('編集中にカテゴリが変更または削除されました。再確認してください。');
  return {category:linked?.name??name,categoryId:id};
 }
 const now=editorCategoryChoice(state,name),prior=snapshot.choice;
 if(!prior||prior.name!==name||JSON.stringify(prior.ids)!==JSON.stringify(now.ids))throw Error('編集中にカテゴリ候補が変わりました。カテゴリを選び直してください。');
 return {category:name,categoryId:resolveCategorySelection(state,name)};
}
export function categoryList(state,tasks=[]){return [...new Set([...(Array.isArray(state.uiCategories)?state.uiCategories:DEFAULT_CATEGORIES),...tasks.filter(t=>!t.deleted).map(t=>t.category)])];}
export function stageV2(state,id,draft,deleted=false,expectedRev=0,expectedPendingOpId=null){
 const old=state.records[id],op=expectedPendingOpId&&state.pending[id]?.opId===expectedPendingOpId?state.pending[id]:null;if(old?.schemaVersion===3||op?.draft?.schemaVersion===3||draft.schemaVersion===3||Object.hasOwn(draft,'passSource')||Object.hasOwn(draft,'relatedUrls'))return stageV3(state,id,draft,deleted,expectedRev,expectedPendingOpId);return stage(state,id,upgradeDraft({...old,...op?.draft,...draft},{isNew:!old&&!op}),deleted,expectedRev,expectedPendingOpId);
}

export function stageV3(state,id,draft,deleted=false,expectedRev=0,expectedPendingOpId=null){
 const old=state.records[id],prior=expectedPendingOpId&&state.pending[id]?.opId===expectedPendingOpId?state.pending[id]:null;const base={...old,...prior?.draft};const next={...upgradeDraft({...base,...draft},{isNew:!old&&!prior}),schemaVersion:3};
 if(!Object.hasOwn(draft,'relatedUrls')&&Object.hasOwn(draft,'url')){let links;try{links=JSON.parse(base.relatedUrls??'[]');}catch{throw Error('既存URL形式不正');}next.relatedUrls=JSON.stringify(next.url?[next.url,...links.slice(1).filter(x=>x!==next.url)]:links.slice(1));if(!next.url&&links.length>1)next.url=links[1];}
 if(next.relatedUrls===undefined)next.relatedUrls=JSON.stringify(next.url?[next.url]:[]);
 if(base.passSource){const b=base.passSource,m=next.passSource;if(!m||m.source!==b.source||m.externalId!==b.externalId||m.sourceVersion<b.sourceVersion||m.sourceVersion===b.sourceVersion&&(m.fingerprint!==b.fingerprint||m.lastPassId!==b.lastPassId))throw Error('PASS出典情報の変更・降格はできません。');}
 return stage(state,id,next,deleted,expectedRev,expectedPendingOpId);
}

function validDue(s){if(!s)return true;if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+'T00:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===s;}
export const blankState=()=>({records:{},pending:{},cursor:0});
// Never silently replace corrupt persisted data with an empty account.
export function checkedState(value){if(value===undefined)return blankState();if(!value||typeof value!=='object'||!value.records||typeof value.records!=='object'||Array.isArray(value.records)||!value.pending||typeof value.pending!=='object'||Array.isArray(value.pending)||!Number.isFinite(value.cursor)||value.cursor<0)throw Error('保存データの形式が不正です。上書きは行いません。');return value;}
export function activeTasks(state){
 const merged={...state.records};for(const [id,op] of Object.entries(state.pending))if(op.state==='pending')merged[id]={...op.draft,id,rev:op.baseRev,deleted:op.deleted,_pending:true};
 return Object.values(merged).filter(t=>!t.deleted&&!t.archived&&!t.trashed).sort((a,b)=>a.priority.localeCompare(b.priority)||(a.due||'9999').localeCompare(b.due||'9999')||a.title.localeCompare(b.title));
}
export function stage(state,id,draft,deleted=false,expectedRev=0,expectedPendingOpId=null) {
 const prior=state.pending[id];
 if(prior){
  // Operations from older clients lack attempted=false and are conservatively immutable.
  if(!expectedPendingOpId||prior.opId!==expectedPendingOpId||prior.state!=='pending'||prior.attempted!==false||prior.deleted||prior.baseRev!==expectedRev)throw Error('送信済みの可能性がある変更または競合です。同期完了後に編集してください。');
  const nextDraft=cleanDraft(draft);
  if(deleted&&prior.baseRev===0&&!state.records[id]){delete state.pending[id];return null;}
  const replacement={...prior,opId:uid(),draft:nextDraft,deleted:!!deleted};state.pending[id]=replacement;return replacement;
 }
 if(expectedPendingOpId)throw Error('表示中の未送信変更が更新されました。再度開いてください。');
 const old=state.records[id]; if((old?.rev??0)!==expectedRev||old?.deleted)throw Error('他の画面で更新されました。再度開いてください。');
 const op={id,opId:uid(),baseRev:expectedRev,draft:cleanDraft(draft),deleted:!!deleted,state:'pending',attempted:false};
 state.pending[id]=op;return op;
}
// Claim before any network operation so another tab cannot compact an in-flight draft.
export function claimPending(state,id,opId){const op=state.pending[id];if(!op||op.state!=='pending'||op.opId!==opId)return null;op.attempted=true;return {...op,draft:{...op.draft}};}
export function compareAndSet(current,op,time) {
 if(current?.lastOp===op.opId)return current;
 if((current?.rev??0)!==op.baseRev||current?.deleted)return undefined;
 return {...op.draft,id:op.id,rev:op.baseRev+1,lastOp:op.opId,deleted:op.deleted,updatedAt:time};
}
export function mergeRecord(state,t,advance=false){
 if(!t||!Number.isSafeInteger(t.rev)||t.rev<1||!Number.isFinite(t.updatedAt)||typeof t.id!=='string')return;
 const known=state.records[t.id];if(!known||t.rev>known.rev){state.records[t.id]=t;}else if(t.rev===known.rev&&t.lastOp===known.lastOp){state.records[t.id]={...known,...t};}
 if(state.pending[t.id]?.opId===t.lastOp&&!state.pending[t.id]?.pass)delete state.pending[t.id];
 if(advance)state.cursor=Math.max(state.cursor,t.updatedAt);
}
export function markConflict(state,op,remote,reason) {
 if(remote)mergeRecord(state,remote,false);
 if(state.pending[op.id]?.opId!==op.opId)return;
 state.pending[op.id]={...op,state:'conflict',reason};
}
export function discardConflict(state,id,opId){const op=state.pending[id];if(op?.pass)throw Error('PASSの競合はPASS確認画面から処理してください。');if(op?.state==='conflict'&&op.opId===opId)delete state.pending[id];else throw Error('競合情報が更新されました。');}
export function conflictRemoteVersion(record){
 if(!record||record.deleted||typeof record.id!=='string'||!Number.isSafeInteger(record.rev)||record.rev<1)return null;
 return {id:record.id,rev:record.rev,lastOp:record.lastOp??null};
}
export function assertConflictRemote(record,expected){
 const now=conflictRemoteVersion(record);
 if(!now||!expected||now.id!==expected.id||now.rev!==expected.rev||now.lastOp!==expected.lastOp)throw Error('確認後にクラウドの内容が変わりました。競合情報を再確認してください。');
}
export function retryConflict(state,id,opId,duplicate=false,expectedRemote=null) {
 const op=state.pending[id];if(op?.pass)throw Error('PASSの競合はPASS確認画面から処理してください。');if(op?.state!=='conflict'||op.opId!==opId)throw Error('競合情報が更新されました。');
 const old=state.records[id];
 if(duplicate){delete state.pending[id];const copy={...op.draft};delete copy.passSource;return stage(state,uid(),copy,false,0);}
 if(!old||old.deleted)throw Error('対象は削除済みです。コピーとして保存してください。');
 assertConflictRemote(old,expectedRemote);
 delete state.pending[id];return old.schemaVersion>=2?stageV2(state,id,op.draft,op.deleted,old.rev):stage(state,id,op.draft,op.deleted,old.rev);
}
export function stats(tasks,today){
 const open=tasks.filter(t=>t.status!=='Done');
 return {open:open.length,doing:open.filter(t=>t.status==='Doing').length,urgent:open.filter(t=>t.priority==='P0'||t.priority==='P1').length,overdue:open.filter(t=>t.due&&t.due<today).length,done:tasks.length-open.length};
}
