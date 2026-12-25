// Portable backup/restore is pure data processing; no network, DOM, Firebase,
// authentication, filesystem, or implicit command execution.
export const FORMAT='N.O.V.A.Task.Backup';
export const VERSION='1.0.0';
export const MODEL='nova-task-v1-v2';
export const LIMITS=Object.freeze({bytes:5*1024*1024,records:10000,pending:1000,categories:1000,receipts:10000});
const STATUS=['Backlog','To Do','Doing','Waiting','Done'];
const PRIORITY=['P0','P1','P2','P3'];
const CORE=['title','notes','status','priority','due','category','tags'];
const V2=['schemaVersion','dueTime','url','createdAt','archived','trashed','subtasks','order','categoryId'];
const RUNTIME=['id','rev','updatedAt','deleted','lastOp','_pending','_conflict'];
const DEFAULT_V2=Object.freeze({dueTime:'',url:'',createdAt:0,archived:false,trashed:false,subtasks:'[]',order:0});
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const rec=o=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&[Object.prototype,null].includes(Object.getPrototypeOf(o));
const bad=(m)=>{throw new Error(m);};
function obj(o,allowed,label,required=allowed){
 if(!rec(o)||Object.keys(o).some(k=>!allowed.includes(k))||required.some(k=>!own(o,k)))bad(label+' の形式または項目が不正です。');
 return o;
}
const str=(v,min,max,label)=>typeof v==='string'&&v.length>=min&&v.length<=max?v:bad(label+' の文字数または型が不正です。');
const int=(v,min,max,label)=>Number.isSafeInteger(v)&&v>=min&&v<=max?v:bad(label+' の数値が不正です。');
const bool=(v,label)=>typeof v==='boolean'?v:bad(label+' の型が不正です。');
const one=(v,x,label)=>x.includes(v)?v:bad(label+' が不正です。');
function date(s,empty=true){
 str(s,0,10,'期限日');if(!s&&empty)return s;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s))bad('期限日が不正です。');
 const d=new Date(s+'T00:00:00Z');if(!Number.isFinite(d.valueOf())||d.toISOString().slice(0,10)!==s)bad('期限日が不正です。');
 return s;
}
function timestamp(s){str(s,24,24,'日時');const d=new Date(s);if(!Number.isFinite(d.valueOf())||d.toISOString()!==s)bad('UTC日時が不正です。');return s;}
const maxTime=8640000000000000;
function id(s){return typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s)?s:bad('タスクIDが不正です。');}
function subtasks(s){
 str(s,2,12000,'サブタスク');let a;try{a=parseJSONStrict(s)}catch{bad('サブタスクJSONが不正です。');}
 if(!Array.isArray(a)||a.length>30)bad('サブタスク数が不正です。');
 return JSON.stringify(a.map(x=>{obj(x,['title','done'],'サブタスク');const title=str(x.title,1,120,'サブタスク名');if(!title.trim()||title.trim()!==title)bad('サブタスク名が不正です。');return {title,done:bool(x.done,'サブタスク完了')};}));
}
function url(v){
 str(v,0,2048,'URL');if(!v)return v;let u;
 try{u=new URL(v);}catch{bad('URLが不正です。');}
 if(!['http:','https:'].includes(u.protocol)||u.username||u.password||v.trim()!==v)bad('URLは認証情報を含まないHTTP(S)のみです。');
 return v;
}
function normalizeForStage(d){return {...d,title:d.title.trim(),notes:d.notes.trim(),category:d.category.trim(),tags:[...new Set(d.tags.split(/[、,]/).map(x=>x.trim()).filter(Boolean))].join(', ')};}
function validateDraft(d){
 obj(d,[...CORE,...V2],'タスク内容',CORE);
 const clean={title:str(d.title,1,120,'タイトル'),notes:str(d.notes,0,2000,'詳細'),status:one(d.status,STATUS,'ステータス'),priority:one(d.priority,PRIORITY,'優先度'),due:date(d.due),category:str(d.category,1,60,'カテゴリ'),tags:str(d.tags,0,240,'タグ')};
 if(!clean.title.trim()||!clean.category.trim())bad('タイトルとカテゴリは必須です。');
 const hasV2=V2.some(k=>own(d,k));
 if(hasV2){
  if(d.schemaVersion!==2)bad('タスクスキーマバージョンが不正です。');
  const x={...DEFAULT_V2,...d};
  str(x.dueTime,0,5,'期限時刻');
  if(x.dueTime&&(!/^([01]\d|2[0-3]):[0-5]\d$/.test(x.dueTime)||!clean.due))bad('期限時刻が不正です。');
  Object.assign(clean,{schemaVersion:2,dueTime:x.dueTime,url:url(x.url),createdAt:int(x.createdAt,0,maxTime,'作成日時'),archived:bool(x.archived,'アーカイブ'),trashed:bool(x.trashed,'ゴミ箱'),subtasks:subtasks(x.subtasks),order:int(x.order,0,Number.MAX_SAFE_INTEGER,'表示順')});
  if(own(d,'categoryId')){if(typeof d.categoryId!=='string'||!(/^[a-zA-Z0-9_-]{1,80}$/).test(d.categoryId))bad('カテゴリIDが不正です。');clean.categoryId=d.categoryId;}
 }
 return clean;
}
/** Adapter can extend with new specifically approved PASS/schema fields by changing
 * the model ID and implementing explicit validation. Do not pass unconstrained identity
 * functions: unknown fields deliberately rejected. */
export const defaultAdapter=Object.freeze({
 model:MODEL,
 draftFields:Object.freeze([...CORE,...V2]),validateDraft,applyDraft:normalizeForStage,
 externalKey:()=>null,
 // permanent tombstones never restored; reversible trash/archive are v2 draft fields.
 canRestoreDeleted:false
});
function passSource(v){
 obj(v,['source','externalId','sourceVersion','fingerprint','lastPassId'],'PASS出所情報');
 return {source:pattern(v.source,/^[A-Z0-9][A-Z0-9._-]{0,63}$/,'PASS出所'),externalId:pattern(v.externalId,/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/,'外部ID'),sourceVersion:int(v.sourceVersion,1,1000000000,'外部版'),fingerprint:pattern(v.fingerprint,/^[0-9a-f]{64}$/,'PASS項目指紋'),lastPassId:pattern(v.lastPassId,/^NOVA-PASS-[0-9A-F]{12}$/,'最終PASS ID')};
}
/** Explicit future v3 adapter, not a feature switch for deployed v0.1.
 * Select the actual storage representation after v3 integration review.
 * Provenance creation stays blocked unless the caller verifies the v3 storage
 * CAS supports source identity and all required restrictions. */
export function makePassBackupAdapter({relatedUrlsStorage='none',allowProvenanceRestore=false}={}){
 one(relatedUrlsStorage,['none','json-string','array'],'関連URLの格納形式');
 const fields=[...CORE,...V2,'passSource',...(relatedUrlsStorage==='none'?[]:['relatedUrls'])];
 function validate(d){
  if(d?.schemaVersion!==3&&!own(d??{},'passSource')&&!own(d??{},'relatedUrls'))return validateDraft(d);
  obj(d,fields,'v3 タスク内容',[...CORE,'schemaVersion']);
  if(d.schemaVersion!==3)bad('PASS出所を保持するタスクはv3が必要です。');
  const base=Object.fromEntries([...CORE,...V2].filter(k=>own(d,k)).map(k=>[k,k==='schemaVersion'?2:d[k]]));
  const out={...validateDraft(base),schemaVersion:3};
  if(own(d,'passSource'))out.passSource=passSource(d.passSource);
  if(own(d,'relatedUrls')||relatedUrlsStorage!=='none'){
   let q=own(d,'relatedUrls')?d.relatedUrls:(relatedUrlsStorage==='json-string'?JSON.stringify(out.url?[out.url]:[]):out.url?[out.url]:[]);
   if(relatedUrlsStorage==='json-string'){str(q,2,40960,'関連URL記録');q=parseJSONStrict(q);}
   if(!Array.isArray(q)||q.length>10||q.some(x=>!x))bad('関連URL件数・形式が不正です。');
   const list=q.map(url);uniqueBy(list,x=>x,'関連URL');if((list[0]??'')!==out.url)bad('主URLと関連URLリストが一致しません。');
   out.relatedUrls=relatedUrlsStorage==='json-string'?JSON.stringify(list):list;
  }
  return out;
 }
 return Object.freeze({model:'nova-task-v1-v2-v3-'+relatedUrlsStorage,compatibleModels:[MODEL],draftFields:Object.freeze(fields),validateDraft:validate,applyDraft:normalizeForStage,
  externalKey:d=>d.passSource?d.passSource.source+'\u001f'+d.passSource.externalId:null,
  canRestoreDeleted:false,allowProvenanceRestore:allowProvenanceRestore===true});
}
// Staged v3 adapter matching the reviewed local v0.2 model; new PASS source restoration stays disabled.
export const v3Adapter=makePassBackupAdapter({relatedUrlsStorage:'json-string',allowProvenanceRestore:false});
function adapterCheck(a){
 if(!a||typeof a.model!=='string'||!Array.isArray(a.draftFields)||typeof a.validateDraft!=='function'||typeof a.externalKey!=='function')bad('バックアップ・アダプタが不正です。');
 const deny=['uid','ownerUid','owner','auth','token','apiKey','password','credential','accessToken','refreshToken','email','lastOp','opId','__proto__','constructor','prototype'];
 if(a.draftFields.some(k=>deny.includes(k)))bad('認証等の項目をバックアップには含められません。');
 return a;
}
function objectToDraft(r,a){
 obj(r,[...RUNTIME,...a.draftFields],'ローカルタスク',['id','rev','deleted','updatedAt',...CORE]);
 return a.validateDraft(Object.fromEntries(a.draftFields.filter(k=>own(r,k)).map(k=>[k,r[k]])));
}
function categoryId(v){return typeof v==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(v)?v:bad('カテゴリIDが不正です。');}
function categoryDraft(d){
 obj(d,['name','color','order'],'カテゴリ内容');
 const name=str(d.name,1,60,'カテゴリ名');if(!name.trim()||name.trim()!==name)bad('カテゴリ名が不正です。');
 if(typeof d.color!=='string'||!/^#[0-9a-fA-F]{6}$/.test(d.color))bad('カテゴリ色が不正です。');
 return {name,color:d.color,order:int(d.order,0,Number.MAX_SAFE_INTEGER,'カテゴリ順')};
}
const categoryAdapter={draftFields:['name','color','order'],validateDraft:categoryDraft,externalKey:()=>null,canRestoreDeleted:false};
function outputCategory(r){
 obj(r,['id','rev','updatedAt','deleted','name','color','order','lastOp'],'現在カテゴリ',['id','rev','updatedAt','deleted','name','color','order']);
 return {id:categoryId(r.id),rev:int(r.rev,1,1000000000,'カテゴリの版'),updatedAt:int(r.updatedAt,0,maxTime,'カテゴリの更新日時'),deleted:bool(r.deleted,'カテゴリ削除状態'),draft:categoryDraft({name:r.name,color:r.color,order:r.order})};
}
function pendingCategory(p){
 obj(p,['id','baseRev','deleted','draft','state','attempted','opId','reason'],'未送信カテゴリ',['id','baseRev','deleted','draft','state']);
 return {id:categoryId(p.id),baseRev:int(p.baseRev,0,1000000000,'カテゴリ元版'),deleted:bool(p.deleted,'カテゴリ削除予定'),state:one(p.state,['pending','conflict'],'カテゴリ未送信状態'),draft:categoryDraft(p.draft)};
}
function categoryBackupRow(t,pending=false){
 obj(t,pending?['id','baseRev','deleted','state','draft']:['id','rev','updatedAt','deleted','draft'],'バックアップカテゴリ');
 return pending?{id:categoryId(t.id),baseRev:int(t.baseRev,0,1000000000,'カテゴリ元版'),deleted:bool(t.deleted,'カテゴリ削除予定'),state:one(t.state,['pending','conflict'],'カテゴリ未送信状態'),draft:categoryDraft(t.draft)}:
 {id:categoryId(t.id),rev:int(t.rev,1,1000000000,'カテゴリの版'),updatedAt:int(t.updatedAt,0,maxTime,'カテゴリ更新日時'),deleted:bool(t.deleted,'カテゴリ削除状態'),draft:categoryDraft(t.draft)};
}
function pattern(v,re,label){if(typeof v!=='string'||!re.test(v))bad(label+' が不正です。');return v;}
const RECEIPT_FIELDS=['passId','itemIndex','envelopeFingerprint','state','taskId','baseRev','sourceFingerprint','sourceVersion','source','externalId','appliedRev','mayHaveWritten','resolutionAllowed','reason','attemptCount'];
function passContext(r){
 obj(r,['passId','itemIndex','envelopeFingerprint','sourceFingerprint','sourceVersion'],'PASS未完了履歴');
 return {passId:pattern(r.passId,/^NOVA-PASS-[0-9A-F]{12}$/,'PASS ID'),itemIndex:int(r.itemIndex,0,99,'PASS項目番号'),envelopeFingerprint:pattern(r.envelopeFingerprint,/^[0-9a-f]{64}$/,'PASS指紋'),sourceFingerprint:pattern(r.sourceFingerprint,/^[0-9a-f]{64}$/,'PASS出所指紋'),sourceVersion:int(r.sourceVersion,1,1000000000,'外部版')};
}
function registryRow(r){
 obj(r,['passId','envelopeFingerprint'],'PASS認識記録');
 return {passId:pattern(r.passId,/^NOVA-PASS-[0-9A-F]{12}$/,'PASS ID'),envelopeFingerprint:pattern(r.envelopeFingerprint,/^[0-9a-f]{64}$/,'PASS指紋')};
}
function registryList(x){
 if(!Array.isArray(x)||x.length>LIMITS.receipts)bad('PASS認識記録の件数が上限を超えています。');
 const rows=x.map(registryRow);uniqueBy(rows,r=>r.passId,'PASS認識記録');return rows;
}
function checkPendingPass(p){if(p.passContext){const m=p.draft.passSource,c=p.passContext;if(!m||m.lastPassId!==c.passId||m.fingerprint!==c.sourceFingerprint||m.sourceVersion!==c.sourceVersion)bad('未完了PASSとタスク出所が不一致です。');}return p;}
function receipt(r){
 obj(r,RECEIPT_FIELDS,'PASS受領記録',RECEIPT_FIELDS.slice(0,5));
 const out={...registryRow({passId:r.passId,envelopeFingerprint:r.envelopeFingerprint}),itemIndex:int(r.itemIndex,0,99,'PASS項目番号'),state:one(r.state,['queued','pending','applied','conflict','failed','skipped','unknown'],'PASS記録状態'),taskId:id(r.taskId)};
 for(const k of ['baseRev','sourceVersion','appliedRev'])if(own(r,k))out[k]=int(r[k],k==='baseRev'?0:1,1000000000,k);
 for(const [k,re] of [['sourceFingerprint',/^[0-9a-f]{64}$/],['source',/^[A-Z0-9][A-Z0-9._-]{0,63}$/],['externalId',/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/]])if(own(r,k))out[k]=pattern(r[k],re,k);
 for(const k of ['mayHaveWritten','resolutionAllowed'])if(own(r,k))out[k]=bool(r[k],k);
 if(own(r,'reason'))out.reason=str(r.reason,0,500,'PASS履歴理由');
 if(own(r,'attemptCount'))out.attemptCount=int(r.attemptCount,0,Number.MAX_SAFE_INTEGER,'PASS試行回数');
 if(own(out,'baseRev')&&own(out,'appliedRev')&&out.appliedRev!==out.baseRev+1)bad('PASS受領版と元版が不一致です。');
 return out;
}
function receiptList(x,registry=[]){
 if(!Array.isArray(x)||x.length>LIMITS.receipts)bad('PASS受領記録が上限を超えています。');
 const rows=x.map(receipt),fingerprints=new Map(registry.map(r=>[r.passId,r.envelopeFingerprint]));uniqueBy(rows,r=>r.passId+':'+r.itemIndex,'PASS受領記録');
 for(const r of rows){const known=fingerprints.get(r.passId);if(known&&known!==r.envelopeFingerprint)bad('同一PASS IDで異なる指紋があります。');fingerprints.set(r.passId,r.envelopeFingerprint);}
 return rows;
}
function historyList(x,registry=[],receipts=[]){
 if(!Array.isArray(x)||x.length>LIMITS.receipts)bad('PASS監査履歴が上限を超えています。');
 const fingerprints=new Map(registry.map(r=>[r.passId,r.envelopeFingerprint]));for(const r of receipts)fingerprints.set(r.passId,r.envelopeFingerprint);
 return x.map(r=>{
  obj(r,[...RECEIPT_FIELDS,'audit'],'PASS監査履歴',[...RECEIPT_FIELDS.slice(0,5),'audit']);
  const normalized=receipt(Object.fromEntries(RECEIPT_FIELDS.filter(k=>own(r,k)).map(k=>[k,r[k]])));
  const known=fingerprints.get(normalized.passId);if(known&&known!==normalized.envelopeFingerprint)bad('PASS監査履歴と認識情報の指紋が不一致です。');
  fingerprints.set(normalized.passId,normalized.envelopeFingerprint);
  return {...normalized,audit:one(r.audit,['requeued','keep-current'],'PASS監査区分')};
 });
}
function ledgerSnapshots(state){
 if(!own(state,'passLedger'))return {registry:[],receipts:[],history:[]};
 const l=obj(state.passLedger,['registry','items','history'],'PASS台帳',['registry','items']);
 if(!rec(l.registry)||!rec(l.items))bad('PASS台帳が不正です。');
 const registry=registryList(Object.entries(l.registry).map(([passId,envelopeFingerprint])=>({passId,envelopeFingerprint})));
 const rows=Object.entries(l.items).map(([key,r])=>{
  obj(r,[...RECEIPT_FIELDS,'opId','remoteOpId'],'PASS台帳項目',RECEIPT_FIELDS.slice(0,5));
  if(key!==r.passId+':'+r.itemIndex)bad('PASS履歴のID対応が不正です。');
  return receipt(Object.fromEntries(RECEIPT_FIELDS.filter(k=>own(r,k)).map(k=>[k,r[k]])));
 });
 const receipts=receiptList(rows,registry);
 const rawHistory=own(l,'history')?l.history:[];if(!Array.isArray(rawHistory)||rawHistory.length>LIMITS.receipts)bad('PASS台帳履歴が不正です。');
 const history=historyList(rawHistory.map(r=>{
  obj(r,[...RECEIPT_FIELDS,'opId','remoteOpId','audit'],'PASS台帳履歴',[...RECEIPT_FIELDS.slice(0,5),'audit']);
  return Object.fromEntries([...RECEIPT_FIELDS,'audit'].filter(k=>own(r,k)).map(k=>[k,r[k]]));
 }),registry,receipts);
 return {registry,receipts,history};
}
// Quarantined unknown PASS evidence is exported independently of pending drafts.
// It is audit data only: never converted into restore commands or receipts.
function quarantineRow(q,a){
 obj(q,['at','entry','op','opId','attempted','opReason','remote','remoteLastOp'],'PASS隔離証拠',['at','entry','op','opId','attempted','remote','remoteLastOp']);
 const e=receipt(q.entry),o=q.op,r=q.remote;
 obj(o,['id','baseRev','deleted','state','draft','passContext'],'隔離元案');
 const op=checkPendingPass({id:id(o.id),baseRev:int(o.baseRev,0,1000000000,'元版'),deleted:bool(o.deleted,'削除予定'),state:one(o.state,['pending'],'隔離元状態'),draft:a.validateDraft(o.draft),passContext:passContext(o.passContext)});
 obj(r,['id','rev','updatedAt','deleted','draft'],'隔離正本');
 const remote={id:id(r.id),rev:int(r.rev,1,1000000000,'正本版'),updatedAt:int(r.updatedAt,0,maxTime,'正本日時'),deleted:bool(r.deleted,'正本削除'),draft:a.validateDraft(r.draft)};
 const m=remote.draft.passSource,p=op.passContext,source=op.draft.passSource;
 if(e.state!=='unknown'||e.resolutionAllowed===true||e.mayHaveWritten!==true||q.attempted!==true||op.id!==e.taskId||op.baseRev!==e.baseRev||remote.id!==e.taskId||remote.rev<=e.baseRev+1||p.passId!==e.passId||p.itemIndex!==e.itemIndex||p.envelopeFingerprint!==e.envelopeFingerprint||p.sourceFingerprint!==e.sourceFingerprint||p.sourceVersion!==e.sourceVersion||!m||!source||m.source!==e.source||m.externalId!==e.externalId||source.source!==e.source||source.externalId!==e.externalId||m.lastPassId!==e.passId||m.fingerprint!==e.sourceFingerprint||m.sourceVersion!==e.sourceVersion)bad('PASS隔離証拠の対応が不正です。');
 return {at:int(q.at,0,maxTime,'隔離日時'),entry:e,op,opId:id(q.opId),attempted:true,...(own(q,'opReason')?{opReason:str(q.opReason,0,500,'元案理由')}:{}),remote,remoteLastOp:id(q.remoteLastOp)};
}
function quarantineList(rows,a,registry,receipts){
 if(!Array.isArray(rows)||rows.length>LIMITS.receipts)bad('PASS隔離件数が上限を超えています。');
 const result=rows.map(q=>quarantineRow(q,a)),rm=new Map(registry.map(r=>[r.passId,r.envelopeFingerprint])),em=new Map(receipts.map(r=>[r.passId+':'+r.itemIndex,r]));
 uniqueBy(result,q=>q.entry.passId+':'+q.entry.itemIndex,'PASS隔離記録');for(const q of result){const e=q.entry,current=em.get(e.passId+':'+e.itemIndex);if(rm.get(e.passId)!==e.envelopeFingerprint||!current||current.taskId!==e.taskId||current.envelopeFingerprint!==e.envelopeFingerprint||!['unknown','applied'].includes(current.state))bad('PASS隔離と受領・認識記録が不一致です。');}return result;
}
function quarantineSnapshots(state,a){
 if(!own(state,'passQuarantine'))return [];
 if(!rec(state.passQuarantine))bad('PASS隔離記録が不正です。');
 return Object.entries(state.passQuarantine).map(([k,q])=>{
  obj(q,['at','entry','op','remote'],'PASS隔離元');const e=q.entry,o=q.op,r=q.remote;
  obj(e,[...RECEIPT_FIELDS,'opId','remoteOpId'],'PASS隔離元台帳',RECEIPT_FIELDS.slice(0,5));
  if(k!==e.passId+':'+e.itemIndex||e.opId!==o.opId)bad('PASS隔離IDが不一致です。');
  return quarantineRow({at:q.at,entry:receipt(Object.fromEntries(RECEIPT_FIELDS.filter(k=>own(e,k)).map(k=>[k,e[k]]))),op:pendingTask(o,a),opId:o.opId,attempted:o.attempted,...(own(o,'reason')?{opReason:o.reason}:{}),remote:outputTask(r,a),remoteLastOp:r.lastOp},a);
 });
}
function outputTask(r,a){
 return {id:id(r.id),rev:int(r.rev,1,1000000000,'更新バージョン'),updatedAt:int(r.updatedAt,0,maxTime,'更新日時'),deleted:bool(r.deleted,'削除状態'),draft:objectToDraft(r,a)};
}
function pendingTask(p,a){
 obj(p,['id','baseRev','deleted','draft','state','opId','reason','attempted','pass'],'未送信データ',['id','baseRev','deleted','draft','state']);
 return checkPendingPass({id:id(p.id),baseRev:int(p.baseRev,0,1000000000,'元バージョン'),deleted:bool(p.deleted,'削除予定'),state:one(p.state,['pending','conflict'],'未送信状態'),draft:a.validateDraft(p.draft),...(own(p,'pass')?{passContext:passContext(p.pass)}:{})});
}
// Lexical validation before JSON.parse: duplicate keys (including escaped forms),
// unsafe inherited-property keys, and excessive nesting are rejected.
function parseJSONStrict(text){
 let i=0;const ws=()=>{while(i<text.length&&/[ \t\r\n]/.test(text[i]))i++;};
 const syntax=()=>bad('JSONの形式が不正です。');
 const token=/(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/y;
 function readStr(){
  if(text[i]!=='"')syntax();const start=i++;
  while(i<text.length){const c=text[i++];if(c==='"'){try{return JSON.parse(text.slice(start,i));}catch{syntax();}}if(c==='\\')i++;}
  syntax();
 }
 function value(depth){
  if(depth>18)bad('JSONの階層が深すぎます。');
  ws();const c=text[i];
  if(c==='{'){
   i++;ws();const seen=new Set();if(text[i]==='}'){i++;return;}
   while(i<text.length){
    ws();const k=readStr();if(seen.has(k))bad('JSONに重複したキーがあります。');
    if(['__proto__','constructor','prototype'].includes(k))bad('JSONに使用できないキーがあります。');
    seen.add(k);ws();if(text[i++]!==':')syntax();value(depth+1);ws();
    if(text[i]==='}'){i++;return;}if(text[i++]!==',')syntax();
   }syntax();
  }else if(c==='['){
   i++;ws();if(text[i]===']'){i++;return;}
   while(i<text.length){value(depth+1);ws();if(text[i]===']'){i++;return;}if(text[i++]!==',')syntax();}syntax();
  }else if(c==='"')readStr();
  else{token.lastIndex=i;const m=token.exec(text);if(!m)syntax();i=token.lastIndex;}
 }
 value(0);ws();if(i!==text.length)syntax();
 try{return JSON.parse(text);}catch{syntax();}
}
const bytes=s=>new TextEncoder().encode(s).byteLength;
function boundText(s){if(typeof s!=='string'||s.length>LIMITS.bytes||bytes(s)>LIMITS.bytes)bad('バックアップのサイズは5 MiB以下にしてください。');return s;}
function canon(v){
 if(Array.isArray(v))return '['+v.map(canon).join(',')+']';
 if(rec(v))return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}';
 return JSON.stringify(v);
}
function uniqueBy(a,key,label){const seen=new Set();for(const x of a){const k=key(x);if(k==null)continue;if(seen.has(k))bad(label+' が重複しています。');seen.add(k);}}
function validateBackupObject(b,adapter){
 const a=adapterCheck(adapter);
 obj(b,['format','version','taskModel','exportedAt','tasks','pending','categories','categoryPending','passReceipts','passRegistry','passHistory','passQuarantine'],'バックアップ',['format','version','taskModel','exportedAt','tasks','pending']);
 if(b.format!==FORMAT||b.version!==VERSION||(b.taskModel!==a.model&&!a.compatibleModels?.includes(b.taskModel)))bad('未対応のバックアップ規格・バージョンです。');
 // Older declared formats are checked using the older schema, not upgraded by trusting extra data.
 const schema=b.taskModel===MODEL?defaultAdapter:a;
 if(!Array.isArray(b.tasks)||b.tasks.length>LIMITS.records||!Array.isArray(b.pending)||b.pending.length>LIMITS.pending)bad('バックアップ件数が上限を超えています。');
 const tasks=b.tasks.map(t=>{obj(t,['id','rev','updatedAt','deleted','draft'],'バックアップタスク');return {id:id(t.id),rev:int(t.rev,1,1000000000,'更新バージョン'),updatedAt:int(t.updatedAt,0,maxTime,'更新日時'),deleted:bool(t.deleted,'削除状態'),draft:schema.validateDraft(t.draft)};});
 const pending=b.pending.map(t=>{obj(t,['id','baseRev','deleted','state','draft','passContext'],'未送信タスク',['id','baseRev','deleted','state','draft']);return checkPendingPass({id:id(t.id),baseRev:int(t.baseRev,0,1000000000,'元バージョン'),deleted:bool(t.deleted,'削除予定'),state:one(t.state,['pending','conflict'],'未送信状態'),draft:schema.validateDraft(t.draft),...(own(t,'passContext')?{passContext:passContext(t.passContext)}:{})});});
 uniqueBy(tasks,x=>x.id,'タスクID');uniqueBy(tasks,x=>a.externalKey(x.draft),'外部ID');uniqueBy(pending,x=>x.id,'未送信タスクID');
 const extra={};
 if(own(b,'categories')){
  if(!Array.isArray(b.categories)||b.categories.length>LIMITS.categories)bad('カテゴリの件数が上限を超えています。');
  extra.categories=b.categories.map(t=>categoryBackupRow(t));uniqueBy(extra.categories,t=>t.id,'カテゴリID');
 }
 if(own(b,'categoryPending')){
  if(!Array.isArray(b.categoryPending)||b.categoryPending.length>LIMITS.categories)bad('未送信カテゴリ件数が上限を超えています。');
  extra.categoryPending=b.categoryPending.map(t=>categoryBackupRow(t,true));uniqueBy(extra.categoryPending,t=>t.id,'未送信カテゴリID');
 }
 if(own(b,'passRegistry'))extra.passRegistry=registryList(b.passRegistry);
 if(own(b,'passReceipts'))extra.passReceipts=receiptList(b.passReceipts,extra.passRegistry??[]);
 if(own(b,'passHistory'))extra.passHistory=historyList(b.passHistory,extra.passRegistry??[],extra.passReceipts??[]);
 if(own(b,'passQuarantine'))extra.passQuarantine=quarantineList(b.passQuarantine,schema,extra.passRegistry??[],extra.passReceipts??[]);
 const rmap=new Map((extra.passRegistry??[]).map(r=>[r.passId,r.envelopeFingerprint]));for(const p of pending){if(p.passContext&&rmap.has(p.passContext.passId)&&rmap.get(p.passContext.passId)!==p.passContext.envelopeFingerprint)bad('未完了PASSと認識記録の指紋が不一致です。');}
 return {format:FORMAT,version:VERSION,taskModel:b.taskModel,exportedAt:timestamp(b.exportedAt),tasks,pending,...extra};
}
export function parseBackup(text,{adapter=defaultAdapter}={}){
 let b;try{b=parseJSONStrict(boundText(text))}catch(e){bad('バックアップを読み込めません: '+e.message);}
 return validateBackupObject(b,adapter);
}
function values(o,label){
 if(Array.isArray(o))return o;
 if(rec(o))return Object.entries(o).map(([k,v])=>{if(!rec(v)||v.id!==k)bad(label+' のID対応が不正です。');return v;});
 bad(label+' の形式が不正です。');
}
/** Filtering works on flattened canonical records, not visible merged optimistic state. */
export function selectTasks(records,{ids,category,priority,status,tag,keyword,openOnly=false,dueFrom,dueTo,updatedAfter,updatedSince,includeDeleted=false,includeArchived=true,includeTrashed=true}={}){
 const selected=ids==null?null:new Set(ids.map(id));
 if(dueFrom!=null)date(dueFrom,false);if(dueTo!=null)date(dueTo,false);
 if(dueFrom&&dueTo&&dueFrom>dueTo)bad('期限範囲が不正です。');
 if(updatedAfter!=null)int(updatedAfter,0,maxTime,'更新差分');if(updatedSince!=null)int(updatedSince,0,maxTime,'更新差分');
 if((tag!=null&&typeof tag!=='string')||(keyword!=null&&typeof keyword!=='string'))bad('検索条件の形式が不正です。');
 return values(records,'タスク').filter(x=>{
  return (includeDeleted||!x.deleted)&&(includeArchived||!x.archived)&&(includeTrashed||!x.trashed)&&(!selected||selected.has(x.id))&&
  (category==null||x.category===category)&&(priority==null||x.priority===priority)&&(status==null||x.status===status)&&(!openOnly||x.status!=='Done')&&
  (tag==null||String(x.tags??'').split(/[、,]/).map(s=>s.trim()).includes(tag))&&(keyword==null||[x.title,x.notes,x.category,x.tags].some(v=>String(v??'').toLowerCase().includes(keyword.toLowerCase())))&&
  (!dueFrom||x.due&&x.due>=dueFrom)&&(!dueTo||x.due&&x.due<=dueTo)&&(updatedAfter==null||x.updatedAt>updatedAfter)&&(updatedSince==null||x.updatedAt>=updatedSince);
 });
}
/** By default a full backup contains all committed rows incl tombstones and
 * recoverable pending/conflict drafts (without internal opId or reason). */
export function makeBackup(state,{adapter=defaultAdapter,filter=null,includePending=true,receiptSnapshots=null,now=new Date().toISOString()}={}){
 const a=adapterCheck(adapter);
 if(!rec(state))bad('バックアップ元が不正です。');
 const original=values(state.records??{},'タスク');
 const pending=values(state.pending??{},'未送信タスク');
 const rows=filter?selectTasks(original,filter):original;
 // A pending new draft is exported if no filter, or if it independently matches
 // the explicit filter. Updated drafts use virtual merged values with no credentials.
 const drafts=includePending?pending.filter(p=>!filter||selectTasks([{...p.draft,id:p.id,deleted:p.deleted,updatedAt:original.find(x=>x.id===p.id)?.updatedAt??0}],filter).length):[];
 const b={format:FORMAT,version:VERSION,taskModel:a.model,exportedAt:now,tasks:rows.map(x=>outputTask(x,a)),pending:drafts.map(x=>pendingTask(x,a))};
 const relevantIds=new Set([...rows,...drafts].map(x=>x.id));
 const categoryIds=new Set([...rows,...drafts.map(x=>x.draft)].map(x=>x.categoryId).filter(Boolean));
 const categoryNames=new Set([...rows,...drafts.map(x=>x.draft)].map(x=>x.category));
 if(own(state,'categoryRecords'))b.categories=values(state.categoryRecords,'カテゴリ').filter(x=>!filter||categoryIds.has(x.id)||categoryNames.has(x.name)).map(outputCategory);
 if(own(state,'categoryPending'))b.categoryPending=includePending?values(state.categoryPending,'未送信カテゴリ').filter(x=>!filter||categoryIds.has(x.id)||categoryNames.has(x.draft.name)).map(pendingCategory):[];
 // Adapter supplies normalized receipt snapshots; never read raw auth or cloud
 // registry from here. Exported state is historical evidence, not an authority.
 const snapshots=receiptSnapshots!==null?receiptSnapshots:(own(state,'passReceipts')?state.passReceipts:null);
 const ledger=ledgerSnapshots(state),combined=new Map(ledger.receipts.map(r=>[r.passId+':'+r.itemIndex,r]));
 if(snapshots!==null)for(const r of receiptList(snapshots,ledger.registry)){
  const k=r.passId+':'+r.itemIndex,old=combined.get(k);
  if(old&&Object.entries(r).some(([prop,value])=>own(old,prop)&&old[prop]!==value))bad('PASS受領情報が現在台帳と矛盾しています。');
  combined.set(k,{...r,...old});
 }
 if(snapshots!==null||own(state,'passLedger'))b.passReceipts=[...combined.values()].filter(x=>!filter||relevantIds.has(x.taskId));
 if(own(state,'passLedger')){
  b.passHistory=ledger.history.filter(x=>!filter||relevantIds.has(x.taskId));
  if(own(state,'passQuarantine'))b.passQuarantine=quarantineSnapshots(state,a).filter(x=>!filter||relevantIds.has(x.entry.taskId));
  const selectedPassIds=new Set([...(b.passReceipts??[]).map(r=>r.passId),...b.passHistory.map(r=>r.passId),...b.pending.filter(p=>p.passContext).map(p=>p.passContext.passId)]);
  b.passRegistry=ledger.registry.filter(r=>!filter||selectedPassIds.has(r.passId));
 }
 const safe=validateBackupObject(b,a);
 boundText(JSON.stringify(safe));
 return safe;
}
export function stringifyBackup(b,{adapter=defaultAdapter}={}){return boundText(JSON.stringify(validateBackupObject(b,adapter),null,2)+'\n');}
function portableState(state,a){
 if(!rec(state))bad('現在状態の形式が不正です。');
 const rows=values(state.records??{},'現在タスク').map(x=>outputTask(x,a));
 const pend=values(state.pending??{},'現在未送信').map(x=>pendingTask(x,a));
 uniqueBy(rows,x=>x.id,'現在タスクID');uniqueBy(pend,x=>x.id,'現在未送信ID');
 const map=new Map(rows.map(x=>[x.id,x])),pm=new Map(pend.map(x=>[x.id,x])),external=new Map();
 for(const x of [...rows,...pend]){
  const k=a.externalKey(x.draft);if(k!=null){const set=external.get(k)??new Set();set.add(x.id);external.set(k,set);}
 }
 return {map,pm,external};
}
function match(a,b){return a.deleted===b.deleted&&canon(a.draft)===canon(b.draft);}
function describe(incoming,kind,ctx,a){
 const local=ctx.map.get(incoming.id),pending=ctx.pm.get(incoming.id);
 // A v1 backup does not claim v2 fields. Preserve locally known v2 metadata.
 const rawIncoming=incoming;
 if((local?.draft.schemaVersion??1)>(incoming.draft.schemaVersion??1)){
  incoming={...incoming,draft:a.validateDraft({...local.draft,...incoming.draft,schemaVersion:local.draft.schemaVersion})};
 }else if(local?.draft.passSource&&!incoming.draft.passSource){
  incoming={...incoming,draft:a.validateDraft({...incoming.draft,passSource:local.draft.passSource})};
 }
 if(a.applyDraft)incoming={...incoming,draft:a.validateDraft(a.applyDraft(incoming.draft))};
 const ext=a.externalKey(incoming.draft),duplicates=ext==null?[]:[...(ctx.external.get(ext)??new Set())].filter(x=>x!==incoming.id);
 let action='skip',reason='',selectable=false,defaultSelected=false,expectedRev=local?.rev??0;
 const isPending=kind.endsWith('pending');
 const srcRev=isPending?incoming.baseRev:incoming.rev;
 const oldSource=local?.draft.passSource,newSource=incoming.draft.passSource;
 if(pending){action='conflict';reason='現在の未送信データ・競合があります。';}
 else if(oldSource&&newSource&&a.externalKey(local.draft)!==a.externalKey(incoming.draft)){action='source-conflict';reason='既存のPASS出所と異なるため、変更できません。';}
 else if(oldSource&&newSource&&newSource.sourceVersion<oldSource.sourceVersion){action='stale-source';reason='外部データの旧版は復元できません。';}
 else if(oldSource&&newSource&&newSource.sourceVersion>oldSource.sourceVersion){action='source-review';reason='バックアップだけでPASS外部版を進めることはできません。正規のPASS取込・照合が必要です。';}
 else if(oldSource&&newSource&&newSource.sourceVersion===oldSource.sourceVersion&&(newSource.fingerprint!==oldSource.fingerprint||newSource.lastPassId!==oldSource.lastPassId)){action='source-conflict';reason='外部版が同じですが内容指紋が異なります。';}
 else if(incoming.passContext){action='pass-pending-audit';reason='未完了PASSは履歴のみ。PASS専用の照合・再開手順が必要です。';}
 else if(newSource&&!oldSource&&!a.allowProvenanceRestore){action='source-review';reason='出所を新規登録するため、v3の独立検証を要します。';}
 else if([incoming.draft.url,...(typeof incoming.draft.relatedUrls==='string'?JSON.parse(incoming.draft.relatedUrls):Array.isArray(incoming.draft.relatedUrls)?incoming.draft.relatedUrls:[])].some(v=>v&&(!/^https?:\/\/.+$/.test(v)||/\s/.test(v)))){action='unsupported';reason='関連URLの形式が現行の保存規則に適合しません。元データを保持し、URLを修正して再確認してください。';}
 else if(duplicates.length){action='duplicate-external';reason='発行元・外部IDが異なる既存IDと重複します。';}
 else if(!local){
  if(incoming.deleted){action='unsupported';reason='永久削除記録は新規書き込みできません。監査用に保持します。';}
  else if(isPending&&srcRev!==0){action='recover-copy';reason='元タスクの版がないため、自動復元せず内容を確認してください。';}
  else {action='create';selectable=true;defaultSelected=!isPending;reason=isPending?'未送信ドラフトの復元候補（選択必須）':'未登録タスクです。';}
 }else if(match(local,rawIncoming)||match(local,incoming)){action='duplicate';reason='現在データと内容が一致します。';}
 else if(local.deleted&&!a.canRestoreDeleted){action='deleted';reason='永久削除済みタスクは復活できません。';}
 else if(incoming.deleted){action='deleted-record';reason='バックアップから永久削除は実行しません。監査用に保持します。';}
 else if(srcRev<local.rev){action='stale';reason='古いバージョンは上書きできません。';}
 else if(isPending&&srcRev!==local.rev){action='conflict';reason='未送信ドラフトの元版が異なります。';}
 else{
  action='update';selectable=true;defaultSelected=false;reason=isPending?'未送信データ（選択必須）':srcRev===local.rev?'同じ版で異なる内容（選択必須）':'バックアップに新しい版があります（選択必須）';
 }
 const key=kind+':'+incoming.id;
 return {key,id:incoming.id,kind,action,reason,selectable,defaultSelected,expectedRev,sourceRev:srcRev,current:local??null,incoming,rawIncoming,duplicateIds:duplicates,signature:canon({key,action,expectedRev,current:local??null,pending:pending??null,incoming,duplicates})};
}
export function planRestore(input,state,{adapter=defaultAdapter}={}){
 const a=adapterCheck(adapter),b=typeof input==='string'?parseBackup(input,{adapter:a}):validateBackupObject(input,a);
 boundText(JSON.stringify(b));
 const ctx=portableState(state,a),entries=[...b.tasks.map(x=>describe(x,'task',ctx,a)),...b.pending.map(x=>describe(x,'pending',ctx,a))];
 const counts={};for(const e of entries)counts[e.action]=(counts[e.action]??0)+1;
 const categoryRows=values(state.categoryRecords??{},'現在カテゴリ').map(outputCategory);
 const categoryDrafts=values(state.categoryPending??{},'現在未送信カテゴリ').map(pendingCategory);
 uniqueBy(categoryRows,x=>x.id,'現在カテゴリID');uniqueBy(categoryDrafts,x=>x.id,'現在未送信カテゴリID');
 const cctx={map:new Map(categoryRows.map(x=>[x.id,x])),pm:new Map(categoryDrafts.map(x=>[x.id,x])),external:new Map()};
 const categoryEntries=[...(b.categories??[]).map(x=>describe(x,'category',cctx,categoryAdapter)),...(b.categoryPending??[]).map(x=>describe(x,'category-pending',cctx,categoryAdapter))];
 const categoryCounts={};for(const e of categoryEntries)categoryCounts[e.action]=(categoryCounts[e.action]??0)+1;
 return {backup:b,entries,counts,defaultSelected:entries.filter(x=>x.defaultSelected).map(x=>x.key),categoryEntries,categoryCounts,defaultCategorySelected:categoryEntries.filter(x=>x.defaultSelected).map(x=>x.key),
  receiptSnapshots:(b.passReceipts??[]).map(r=>({...r,verified:false,restoreState:'audit-only'})),registrySnapshots:(b.passRegistry??[]).map(r=>({...r,verified:false,restoreState:'audit-only'})),historySnapshots:(b.passHistory??[]).map(r=>({...r,verified:false,restoreState:'audit-only'})),quarantineSnapshots:(b.passQuarantine??[]).map(r=>({...r,verified:false,restoreState:'audit-only'}))};
}
/** After user approval, rebuild against the latest local transaction snapshot
 * and compare every selected plan entry to its preview. Do not stage on mismatch.
 * Commands are data for caller's own existing model stage/CAS, not executable code. */
export function prepareRestore(plan,selectedKeys,currentState,{adapter=defaultAdapter}={}){
 if(!rec(plan)||!Array.isArray(plan.entries)||!Array.isArray(selectedKeys)||selectedKeys.length>LIMITS.records+LIMITS.pending||selectedKeys.some(x=>typeof x!=='string'))bad('復元選択の形式が不正です。');
 uniqueBy(selectedKeys,x=>x,'復元選択');
 const fresh=planRestore(plan.backup,currentState,{adapter}),old=new Map(plan.entries.map(x=>[x.key,x])),newMap=new Map(fresh.entries.map(x=>[x.key,x]));
 const result=[],ids=new Set(),keys=new Set();
 for(const k of selectedKeys){
  const e=newMap.get(k),prev=old.get(k);
  if(!e||!prev||!e.selectable||!prev.selectable||e.signature!==prev.signature)bad('プレビュー後に状態が変化しました。もう一度確認してください。');
  if(ids.has(e.id))bad('同一タスクの複数変更を同時選択できません。');
  const external=adapter.externalKey(e.incoming.draft);if(external!=null&&keys.has(external))bad('同じ外部IDを同時選択できません。');
  ids.add(e.id);if(external!=null)keys.add(external);
  result.push({kind:e.action,id:e.id,draft:adapter.validateDraft(e.incoming.draft),deleted:e.incoming.deleted,expectedRev:e.expectedRev,sourceRev:e.sourceRev});
 }
 return result;
}
/** Category writes are planned separately; apply only through stageCategory CAS
 * in the same local transaction as task restores, if category sync is supported. */
export function prepareCategoryRestore(plan,selectedKeys,currentState,{adapter=defaultAdapter}={}){
 if(!rec(plan)||!Array.isArray(plan.categoryEntries)||!Array.isArray(selectedKeys)||selectedKeys.length>2*LIMITS.categories||selectedKeys.some(k=>typeof k!=='string'))bad('カテゴリ復元選択の形式が不正です。');
 uniqueBy(selectedKeys,x=>x,'カテゴリ選択');
 const fresh=planRestore(plan.backup,currentState,{adapter}),old=new Map(plan.categoryEntries.map(e=>[e.key,e])),entries=new Map(fresh.categoryEntries.map(e=>[e.key,e])),seen=new Set(),result=[];
 for(const k of selectedKeys){
  const prev=old.get(k),e=entries.get(k);
  if(!e||!prev||!e.selectable||!prev.selectable||e.signature!==prev.signature)bad('カテゴリの状態が変化しました。再確認してください。');
  if(seen.has(e.id))bad('同一カテゴリの複数変更を同時選択できません。');seen.add(e.id);
  result.push({kind:e.action,id:e.id,draft:categoryDraft(e.incoming.draft),deleted:e.incoming.deleted,expectedRev:e.expectedRev,sourceRev:e.sourceRev});
 }
 return result;
}
/** Returns only approved task/category descriptors; no receipt writes exist. */
export function prepareBatchRestore(plan,{taskKeys=[],categoryKeys=[]}={},currentState,options={}){
 const tasks=prepareRestore(plan,taskKeys,currentState,options);
 const categories=prepareCategoryRestore(plan,categoryKeys,currentState,options);
 return {tasks,categories};
}
const columns=['id','rev','updatedAt','deleted',...CORE,...V2];
const csvCell=value=>{
 let s=value==null?'':(rec(value)||Array.isArray(value)?JSON.stringify(value):String(value));
 // Quote and prefix potential formulas incl full-width operator variants. Tabs,
 // newlines, BOM/zero-width chars are not ignored by the injection check.
 if(/^[\s\uFEFF\u200B-\u200D]*[=+\-@＝＋－＠]/u.test(s)||/^[\t\r\n]/.test(s))s="'"+s;
 return '"'+s.replace(/"/g,'""')+'"';
};
function flatten(x){return {id:x.id,rev:x.rev,updatedAt:x.updatedAt,deleted:x.deleted,...x.draft};}
export function exportCSV(input,{adapter=defaultAdapter}={}){
 const b=typeof input==='string'?parseBackup(input,{adapter}):validateBackupObject(input,adapter);
 const extra=adapter.draftFields.filter(k=>!columns.includes(k)),cols=[...columns,...extra];
 // UTF-8 BOM for Excel and CRLF, all fields quoted.
 return '\uFEFF'+[cols.map(csvCell).join(','),...b.tasks.map(flatten).map(x=>cols.map(k=>csvCell(x[k])).join(','))].join('\r\n')+'\r\n';
}
function escapeMarkdown(v){
 // HTML is neutralized, then literal structural Markdown punctuation escaped.
 return String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/[\\|`*_[\]~!#{}()+=.\-]/g,'\\$&').replace(/\r\n|\n|\r/g,' ↵ ');
}
export function exportMarkdown(input,{adapter=defaultAdapter}={}){
 const b=typeof input==='string'?parseBackup(input,{adapter}):validateBackupObject(input,adapter);
 const cols=['title','status','priority','due','dueTime','category','tags','notes','url','subtasks','archived','trashed','deleted','createdAt','updatedAt','rev','id'];
 return '# N.O.V.A. Task エクスポート\n\n'+escapeMarkdown(b.exportedAt)+'\n\n| '+cols.join(' | ')+' |\n| '+cols.map(()=>':---').join(' | ')+' |\n'+b.tasks.map(flatten).map(t=>'| '+cols.map(k=>escapeMarkdown(t[k])).join(' | ')+' |').join('\n')+'\n';
}
