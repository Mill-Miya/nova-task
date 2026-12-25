// Pure N.O.V.A. PASS inline v1.1 task extension.
// This module does not fetch, mutate storage, authenticate, render HTML or apply commands.
export const VERSION='1.1', RECIPIENT='N.O.V.A. Task', MAX_BYTES=262144, MAX_ITEMS=100;
const RE_ID=/^NOVA-PASS-[0-9A-F]{12}$/, RE_NS=/^[A-Z0-9][A-Z0-9._-]{0,63}$/, RE_EXT=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const RE_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const STATUS=['Backlog','To Do','Doing','Waiting','Done'], PRIORITY=['P0','P1','P2','P3'];
const MUTATIONS=['task.create','task.update','task.upsert','task.complete','task.archive'];
const FIELDS=['title','notes','status','priority','due','dueTime','category','tags','relatedUrls','subtasks'];
const dangerous=['__proto__','prototype','constructor'];
const encoder=new TextEncoder();
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const canonical=o=>Array.isArray(o)?'['+o.map(canonical).join(',')+']':o!==null&&typeof o==='object'?'{' + Object.keys(o).sort().map(k=>JSON.stringify(k)+':'+canonical(o[k])).join(',')+'}':JSON.stringify(o);
const eq=(a,b)=>canonical(a)===canonical(b);
export class PassError extends Error {
 constructor(code,message,path=''){super(message);this.name='PassError';this.code=code;this.path=path;}
}
const fail=(code,message,path='')=>{throw new PassError(code,message,path)};
const assert=(cond,message,path='')=>{if(!cond)fail('INVALID',message,path)};
const object=(v,path,required,allowed)=>{
 assert(v!==null&&typeof v==='object'&&!Array.isArray(v),'オブジェクトが必要です。',path);
 for(const key of Object.keys(v))assert(allowed.includes(key)&&!dangerous.includes(key),'未定義の項目です。',path+'.'+key);
 for(const key of required)assert(own(v,key),'必須項目がありません。',path+'.'+key);
};
function string(v,min,max,path,{trim=false}={}){
 assert(typeof v==='string'&&v.length>=min&&v.length<=max&&(!trim||v.trim().length>=min),'文字列の長さが範囲外です。',path);
 assert(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v),'制御文字は使用できません。',path);
}
function pattern(v,re,path){assert(typeof v==='string'&&re.exec(v)?.[0]===v,'形式が不正です。',path)}
function integer(v,min,max,path){assert(Number.isSafeInteger(v)&&v>=min&&v<=max,'整数の範囲外です。',path)}
function bool(v,path){assert(typeof v==='boolean','真偽値が必要です。',path)}
function list(v,min,max,path){assert(Array.isArray(v)&&v.length>=min&&v.length<=max,'配列の件数が範囲外です。',path)}
function enumOf(v,choices,path){assert(choices.includes(v),'未定義の値です。',path)}
function validDate(v){if(v==='')return true;if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const d=new Date(v+'T00:00:00Z');return !Number.isNaN(+d)&&d.toISOString().slice(0,10)===v;}
function validTime(v){return v===''||typeof v==='string'&&v.length===5&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v)}
function validTimestamp(v) {
 if(typeof v!=='string')return false;
 const m=/^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(v);
 return !!m&&m[0]===v&&validDate(m[1])&&Number.isFinite(Date.parse(v));
}
function url(v,path,httpsOnly=false){
 string(v,1,2048,path);
 assert(!/\s/.test(v)&&/^https?:\/\//.test(v),'小文字の http:// または https:// から始まる、空白のないURLのみ使用できます。',path);
 let a;try{a=new URL(v)}catch{fail('INVALID','URLが不正です。',path)}
 assert((httpsOnly?a.protocol==='https:':['http:','https:'].includes(a.protocol))&&!a.username&&!a.password&&!!a.hostname,'安全なURL形式ではありません。',path);
}

// JSON.parse alone accepts duplicate keys. A bounded lexical pass rejects them and
// excessive nesting prior to normal schema checking; no eval, no recursive merging.
function parseJSONStrict(text){
 let i=0;const ws=()=>{while(i<text.length&&/[ \t\r\n]/.test(text[i]))i++};
 const syntax=()=>fail('INVALID_JSON','JSONの形式が不正です。');
 const readStr=()=>{
   if(text[i]!=='"')syntax();const start=i++;
   while(i<text.length){const c=text[i++];if(c==='"'){try{return JSON.parse(text.slice(start,i))}catch{syntax()}}if(c==='\\')i++;}
   syntax();
 };
 function value(depth){
  if(depth>18)fail('TOO_DEEP','JSONの階層が深すぎます。');
  ws();const c=text[i];
  if(c==='{'){i++;ws();const keys=new Set();if(text[i]==='}'){i++;return}
    while(i<text.length){ws();const key=readStr();if(keys.has(key))fail('DUPLICATE_KEY','JSONに同名キーがあります。',key);
      if(dangerous.includes(key))fail('UNSAFE_KEY','使用できないキーです。',key);keys.add(key);ws();if(text[i++]!==':')syntax();value(depth+1);ws();if(text[i]==='}'){i++;return}if(text[i++]!==',')syntax();}
    syntax();
  }else if(c==='['){i++;ws();if(text[i]===']'){i++;return}
    while(i<text.length){value(depth+1);ws();if(text[i]===']'){i++;return}if(text[i++]!==',')syntax();}syntax();
  }else if(c==='"'){readStr()}
  else {const token=/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(i));if(!token)syntax();i+=token[0].length}
 }
 value(0);ws();if(i!==text.length)syntax();
 try{return JSON.parse(text)}catch{syntax()}
}
function taskPatch(t,path,operation){
 const exporting=operation==='task.export';
 object(t,path,exporting?[...FIELDS,'archived']:[],exporting?[...FIELDS,'archived']:FIELDS);
 assert(Object.keys(t).length>0,'taskの項目が空です。',path);
 if(own(t,'title'))string(t.title,1,120,path+'.title',{trim:true});
 if(own(t,'notes'))string(t.notes,0,2000,path+'.notes');
 if(own(t,'status'))enumOf(t.status,STATUS,path+'.status');
 if(own(t,'priority'))enumOf(t.priority,PRIORITY,path+'.priority');
 if(own(t,'due'))assert(validDate(t.due),'実在する日付を指定してください。',path+'.due');
 if(own(t,'dueTime'))assert(validTime(t.dueTime),'時刻の形式が不正です。',path+'.dueTime');
 if(own(t,'category'))string(t.category,1,60,path+'.category',{trim:true});
 if(own(t,'tags'))string(t.tags,0,240,path+'.tags');
 if(own(t,'relatedUrls')){
  list(t.relatedUrls,0,10,path+'.relatedUrls');const seen=new Set();
  t.relatedUrls.forEach((u,i)=>{url(u,path+'.relatedUrls['+i+']');assert(!seen.has(u),'URLの重複があります。',path+'.relatedUrls');seen.add(u)});
 }
 if(own(t,'subtasks')){
  list(t.subtasks,0,20,path+'.subtasks');
  t.subtasks.forEach((s,i)=>{const p=path+'.subtasks['+i+']';object(s,p,['title','completed'],['title','completed']);string(s.title,1,120,p+'.title',{trim:true});bool(s.completed,p+'.completed')});
 }
 if(own(t,'archived'))bool(t.archived,path+'.archived');
 if(own(t,'dueTime')&&t.dueTime&&own(t,'due')&&!t.due)fail('INVALID','期限時刻には期限日が必要です。',path+'.dueTime');
}
function validateEnvelope(p){
 object(p,'$',['protocol','version','transport','passId','issuer','recipient','issuedAt','dataType','operation','payload'],['protocol','version','transport','passId','issuer','recipient','issuedAt','dataType','operation','payload','meta']);
 assert(p.protocol==='NOVA-PASS'&&p.version===VERSION&&p.transport==='inline','対応外の規格・バージョンです。','$');
 pattern(p.passId,RE_ID,'$.passId');
 assert(p.dataType==='task','対応外のデータ種別です。','$.dataType');
 if(![...MUTATIONS,'task.export'].includes(p.operation))fail('UNSUPPORTED_OPERATION','対応外の操作です。','$.operation');
 const exporting=p.operation==='task.export';
 if(exporting){assert(p.issuer===RECIPIENT,'エクスポート発行元が不正です。','$.issuer');assert(typeof p.recipient==='string'&&(RE_NS.test(p.recipient)||p.recipient===RECIPIENT),'送信先が不正です。','$.recipient')}
 else{pattern(p.issuer,RE_NS,'$.issuer');assert(p.recipient===RECIPIENT,'N.O.V.A. Task宛てではありません。','$.recipient')}
 assert(validTimestamp(p.issuedAt),'発行日時をISO 8601形式で指定してください。','$.issuedAt');
 object(p.payload,'$.payload',['items'],['items']);list(p.payload.items,1,MAX_ITEMS,'$.payload.items');
 const identities=new Set(), ids=new Set();
 p.payload.items.forEach((it,i)=>{
  const path='$.payload.items['+i+']';
  object(it,path,['source','externalId','sourceVersion'],['source','externalId','sourceVersion','taskId','baseRev','task']);
  pattern(it.source,RE_NS,path+'.source');pattern(it.externalId,RE_EXT,path+'.externalId');integer(it.sourceVersion,1,1e9,path+'.sourceVersion');
  const identity=it.source+'\u001f'+it.externalId;
  assert(!identities.has(identity),'同じ外部タスクが複数含まれます。',path);identities.add(identity);
  if(own(it,'taskId')){pattern(it.taskId,RE_UUID,path+'.taskId');assert(!ids.has(it.taskId),'同じローカルタスクが複数含まれます。',path);ids.add(it.taskId)}
  if(own(it,'baseRev'))integer(it.baseRev,['task.create','task.upsert'].includes(p.operation)?0:1,1e9,path+'.baseRev');
  if(['task.update','task.complete','task.archive','task.export'].includes(p.operation))assert(own(it,'baseRev'),'baseRevが必要です。',path);
  if(p.operation==='task.create')assert(!own(it,'taskId'),'作成にはtaskIdを指定できません。',path);
  if(p.operation==='task.upsert'&&(!own(it,'baseRev')||it.baseRev===0))assert(!own(it,'taskId'),'新規upsertにはtaskIdを指定できません。',path);
  if(['task.create','task.update','task.upsert','task.export'].includes(p.operation)){
   assert(own(it,'task'),'taskが必要です。',path+'.task');taskPatch(it.task,path+'.task',p.operation);
   if(p.operation==='task.create')assert(own(it.task,'title')&&(!own(it,'baseRev')||it.baseRev===0),'作成にはタイトルが必要でありbaseRevは0です。',path);
   if(p.operation==='task.upsert'&&(!own(it,'baseRev')||it.baseRev===0))assert(own(it.task,'title'),'新規upsertにはタイトルが必要です。',path);
   if(exporting)assert(own(it,'taskId')&&own(it,'baseRev'),'エクスポートにはtaskIdとbaseRevが必要です。',path);
  } else assert(!own(it,'task'),'この操作ではtaskパッチを指定できません。',path);
 });
 if(own(p,'meta')){
  object(p.meta,'$.meta',[],['project','previousPassId','summary','references']);
  if(own(p.meta,'project'))string(p.meta.project,1,64,'$.meta.project');
  if(own(p.meta,'previousPassId'))pattern(p.meta.previousPassId,RE_ID,'$.meta.previousPassId');
  if(own(p.meta,'summary'))string(p.meta.summary,0,500,'$.meta.summary');
  if(own(p.meta,'references')){list(p.meta.references,0,10,'$.meta.references');p.meta.references.forEach((u,i)=>url(u,'$.meta.references['+i+']',true));assert(new Set(p.meta.references).size===p.meta.references.length,'参照URLが重複しています。','$.meta.references');}
 }
 return p;
}
function deepFreeze(o){if(o&&typeof o==='object'&&!Object.isFrozen(o)){Object.freeze(o);for(const v of Object.values(o))deepFreeze(v)}return o}
export function parsePass(input) {
 assert(typeof input==='string','PASSの文字列を貼り付けてください。');
 assert(input.length<=MAX_BYTES&&encoder.encode(input).length<=MAX_BYTES,'PASSの容量上限は256 KiBです。');
 const text=input.trim();
 if(/^(?:PASS\s*:\s*)?NOVA-PASS-[0-9A-F]{12}$/i.test(text))
   fail('LEGACY_ID','この文字列は既存PASSの検索IDです。AIで引き継ぎ資料を取得し、Task用インラインJSONを発行してください。');
 // Require exact JSON, never execute prose or auto-extract from prose.
 return deepFreeze(validateEnvelope(parseJSONStrict(text)));
}
const hash=async value=>{
 if(!globalThis.crypto?.subtle)fail('CRYPTO_UNAVAILABLE','安全なブラウザ環境が必要です。');
 return [...new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value)))].map(x=>x.toString(16).padStart(2,'0')).join('');
};
export async function deterministicTaskId(source,externalId){
 pattern(source,RE_NS,'source');pattern(externalId,RE_EXT,'externalId');
 const h=await hash('NOVA-PASS/inline-task/v1\u001f'+source+'\u001f'+externalId);
 // UUIDv8 namespace-derived using SHA-256, RFC 9562 variant, 122 retained bits.
 return h.slice(0,8)+'-'+h.slice(8,12)+'-8'+h.slice(13,16)+'-'+((parseInt(h[16],16)&3)|8).toString(16)+h.slice(17,20)+'-'+h.slice(20,32);
}
function keyFor(source,externalId){return source+'\u001f'+externalId}
function baseTask(){
 return {title:'',notes:'',status:'Backlog',priority:'P2',due:'',dueTime:'',category:'その他',tags:'',relatedUrls:[],subtasks:[],archived:false};
}
// Adapter contract: snapshot.tasks is an array of PORTABLE records; metadata and
// acknowledged receipts must come from the owner-scoped sync store. No UID needed.
// Empty/missing metadata does not imply unrelated tasks can be silently merged.
function snapshotMaps(snapshot) {
 assert(snapshot&&Array.isArray(snapshot.tasks),'タスクスナップショットが必要です。');
 const byId=new Map(), bySource=new Map(), byReceipt=new Map(), byPass=new Map();
 for(const reg of snapshot.passRegistry??[]){pattern(reg.passId,RE_ID,'snapshot.registry.passId');pattern(reg.envelopeFingerprint,/^[0-9a-f]{64}$/,'snapshot.registry.envelopeFingerprint');assert(!byPass.has(reg.passId)||byPass.get(reg.passId)===reg.envelopeFingerprint,'PASS登録記録が競合しています。');byPass.set(reg.passId,reg.envelopeFingerprint)}
 for(const record of snapshot.tasks){
  assert(record&&typeof record==='object','スナップショット形式が不正です。');
  pattern(record.id,RE_UUID,'snapshot.task.id');integer(record.rev,0,1e9,'snapshot.task.rev');
  assert(!byId.has(record.id),'IDが重複しています。','snapshot.task.id');byId.set(record.id,record);
  if(record.passSource!=null){const m=record.passSource;pattern(m.source,RE_NS,'snapshot.passSource.source');pattern(m.externalId,RE_EXT,'snapshot.passSource.externalId');integer(m.sourceVersion,1,1e9,'snapshot.passSource.sourceVersion');pattern(m.fingerprint,/^[0-9a-f]{64}$/,'snapshot.passSource.fingerprint');
   const k=keyFor(m.source,m.externalId);const a=bySource.get(k)||[];a.push(record);bySource.set(k,a);
  }
 }
 for(const r of snapshot.receipts??[]){
  pattern(r.passId,RE_ID,'snapshot.receipt.passId');pattern(r.envelopeFingerprint,/^[0-9a-f]{64}$/,'snapshot.receipt.envelopeFingerprint');integer(r.itemIndex,0,MAX_ITEMS-1,'snapshot.receipt.itemIndex');
  enumOf(r.state,['queued','pending','applied','conflict','failed','skipped'],'snapshot.receipt.state');assert(!byPass.has(r.passId)||byPass.get(r.passId)===r.envelopeFingerprint,'PASS受領記録が登録情報と競合しています。');byPass.set(r.passId,r.envelopeFingerprint);const key=r.passId+':'+r.itemIndex;assert(!byReceipt.has(key),'受領記録が重複しています。','snapshot.receipt');byReceipt.set(key,r);
 }
 return {byId,bySource,byReceipt,byPass};
}
function portableFrom(record){
 const out=baseTask();
 for(const k of [...FIELDS,'archived'])if(own(record,k))out[k]=structuredClone(record[k]);
 return out;
}
function diffTasks(before,after){
 return Object.fromEntries([...FIELDS,'archived'].filter(k=>!eq(before[k],after[k])).map(k=>[k,{before:before[k],after:after[k]}]));
}
const blocked=(index,it,reason,code,status='conflict',extra={})=>({index,source:it.source,externalId:it.externalId,status,code,reason,eligible:false,...extra});
async function planItem(p,it,index,m,envelopeFingerprint,snapshot){
 const effect={operation:p.operation,source:it.source,externalId:it.externalId,sourceVersion:it.sourceVersion,task:it.task??null};
 const fingerprint=await hash(canonical(effect));
 if(m.byPass.has(p.passId)&&m.byPass.get(p.passId)!==envelopeFingerprint)return blocked(index,it,'同じPASS IDで内容が異なります。','PASS_ID_REUSED');
 const receipt=m.byReceipt.get(p.passId+':'+index);
 if(receipt?.state==='applied')return blocked(index,it,'同じPASS項目を反映済みです。','PASS_REPLAY','duplicate');
 if(receipt&&['queued','pending'].includes(receipt.state))return blocked(index,it,'このPASS項目は同期待ちです。','PASS_PENDING','pending');
 // NOVA-TASK is the native record namespace, not an external source that
 // may create a different UUID. A stale/partial device must never hash an
 // unknown native UUID into a new task; refresh and export the existing task.
 if(it.source==='NOVA-TASK'){
  if(!RE_UUID.test(it.externalId)||it.taskId&&it.taskId!==it.externalId)return blocked(index,it,'ネイティブタスクの外部IDとローカルIDは同じUUIDです。','INVALID_NATIVE_ID');
  if(!m.byId.has(it.externalId))return blocked(index,it,'ネイティブタスクがこの端末で確認できません。同期して最新の情報を取得してください。','NATIVE_TARGET_NOT_FOUND');
 }
 const canonicalId=await deterministicTaskId(it.source,it.externalId);
 const mapped=m.bySource.get(keyFor(it.source,it.externalId))??[];
 if(mapped.length>1)return blocked(index,it,'外部IDが複数の既存タスクに対応しています。','AMBIGUOUS_SOURCE');
 const explicit=it.taskId?m.byId.get(it.taskId):null;
 const native=it.source==='NOVA-TASK'&&RE_UUID.test(it.externalId)?m.byId.get(it.externalId):undefined;
 let target=mapped[0]??explicit??native??m.byId.get(canonicalId);
 if(native&&target?.id!==native.id)return blocked(index,it,'ネイティブIDと出典の参照先が異なります。','TARGET_MISMATCH');
 if(target&&it.taskId&&target.id!==it.taskId)return blocked(index,it,'ローカルIDと外部IDの参照先が異なります。','TARGET_MISMATCH');
 if(target?.passSource&&keyFor(target.passSource.source,target.passSource.externalId)!==keyFor(it.source,it.externalId))return blocked(index,it,'別の外部IDに紐付いています。','SOURCE_MISMATCH');
 const nativeMatch=target&&it.source==='NOVA-TASK'&&it.externalId===target.id;
 if(target&&!target.passSource&&!explicit&&!nativeMatch)return blocked(index,it,'識別子が既存の別タスクと衝突しています。','IDENTITY_COLLISION');
 if(target&&!target.passSource&&explicit&&!nativeMatch)return blocked(index,it,'未紐付けタスクを外部IDへ暗黙で変更できません。','BINDING_REQUIRED');
 if(target?.deleted||target?.trashed)return blocked(index,it,'削除・ゴミ箱内のタスクは自動更新できません。','DELETED');
 if(snapshot.pendingIds?.includes(target?.id??it.taskId??canonicalId)||target&&(target.pending||target._pending))return blocked(index,it,'ローカルの未同期更新・競合があります。','LOCAL_PENDING','pending');
 if(nativeMatch&&!target.passSource&&it.sourceVersion<=target.rev)return blocked(index,it,'ネイティブタスクの新規外部バージョンが必要です。','STALE_SOURCE');
 if(target?.passSource){
   const old=target.passSource;
   if(it.sourceVersion<old.sourceVersion)return blocked(index,it,'既により新しい外部バージョンが反映されています。','STALE_SOURCE');
   if(it.sourceVersion===old.sourceVersion){
    return old.fingerprint===fingerprint?blocked(index,it,'同一外部バージョンの内容は反映済みです。','SOURCE_REPLAY','duplicate'):blocked(index,it,'同一外部バージョンで内容が異なります。','VERSION_CONFLICT');
   }
 }
 const creating=!target;
 if(creating){
   if(!['task.create','task.upsert'].includes(p.operation))return blocked(index,it,'更新対象が見つかりません。','NOT_FOUND');
   if(it.taskId&&it.taskId!==canonicalId)return blocked(index,it,'新規作成のローカルIDは決定的IDと一致させる必要があります。','INVALID_CREATE_ID');
   if(own(it,'baseRev')&&it.baseRev!==0)return blocked(index,it,'新規タスクに既存リビジョンは指定できません。','INVALID_CREATE_REV');
   if(!own(it.task,'title'))return blocked(index,it,'新規作成にはタイトルが必要です。','MISSING_TITLE');
 }else{
   if(p.operation==='task.create')return blocked(index,it,'既存タスクです。作成では上書きしません。','ALREADY_EXISTS');
   if(!own(it,'baseRev')||it.baseRev!==target.rev)return blocked(index,it,'対象のリビジョンが一致しません。最新情報でPASSを再発行してください。','REV_CONFLICT','conflict',{taskId:target.id,currentRev:target.rev});
   if(target.rev===1e9)return blocked(index,it,'リビジョン上限に到達しました。','REV_LIMIT');
 }
 const before=target?portableFrom(target):baseTask();
 let after={...before,...structuredClone(it.task??{})};
 if(p.operation==='task.complete')after.status='Done';
 if(p.operation==='task.archive')after.archived=true;
 if(after.dueTime&&!after.due)return blocked(index,it,'期限時刻には期限日が必要です。','DUE_TIME_CONFLICT');
 // Validate portable resultant, including inherited fields (migration adapter required).
 try{taskPatch(after,'result','task.export')}catch(e){if(e instanceof PassError)return blocked(index,it,'現在のタスクと更新内容が互換ではありません。','MODEL_CONFLICT');throw e}
 const command={type:creating?'create':'update',taskId:creating?canonicalId:target.id,baseRev:target?.rev??0,task:after,passSource:{source:it.source,externalId:it.externalId,sourceVersion:it.sourceVersion,fingerprint,lastPassId:p.passId},receipt:{passId:p.passId,itemIndex:index,envelopeFingerprint,state:'queued',taskId:creating?canonicalId:target.id}};
 return {index,source:it.source,externalId:it.externalId,status:creating?'create':'update',eligible:true,taskId:command.taskId,baseRev:command.baseRev,changes:creating?Object.fromEntries(Object.entries(after).map(([k,v])=>[k,{before:null,after:v}])):diffTasks(before,after),command};
}
export async function planImport(input,snapshot) {
 const p=typeof input==='string'?parsePass(input):parsePass(JSON.stringify(input));
 if(p.operation==='task.export')fail('EXPORT_ONLY','これはエクスポート資料です。取り込みには更新用PASSを発行してください。');
 const envelopeFingerprint=await hash(canonical(p)), m=snapshotMaps(snapshot);
 const rows=[];
 for(let index=0;index<p.payload.items.length;index++)rows.push(await planItem(p,p.payload.items[index],index,m,envelopeFingerprint,snapshot));
 // Different imported source identities or explicit aliases must not target one
 // record within a batch. Disable every colliding row, never pick arbitrarily.
 const targetCounts=new Map();
 for(const row of rows)if(row.eligible)targetCounts.set(row.taskId,(targetCounts.get(row.taskId)||0)+1);
 for(let i=0;i<rows.length;i++)if(rows[i].eligible&&targetCounts.get(rows[i].taskId)>1)rows[i]=blocked(i,p.payload.items[i],'同一タスクへの複数操作があります。','TARGET_DUPLICATE');
 return deepFreeze({pass:p,envelopeFingerprint,rows,counts:{eligible:rows.filter(x=>x.eligible).length,create:rows.filter(x=>x.status==='create').length,update:rows.filter(x=>x.status==='update').length,duplicate:rows.filter(x=>x.status==='duplicate').length,conflict:rows.filter(x=>x.status==='conflict').length,pending:rows.filter(x=>x.status==='pending').length}});
}
// Must be invoked only after explicit user confirmation. Caller must atomically
// check revision + pending status + receipts and append selected commands/outbox
// using owner-scoped IndexedDB transaction; no effect is committed here.
export async function prepareImportCommit(review,selectedIndices,freshSnapshot,{confirmed=false}={}){
 if(confirmed!==true)fail('APPROVAL_REQUIRED','選択した変更を本人が承認してください。');
 assert(Array.isArray(selectedIndices)&&selectedIndices.length>0&&selectedIndices.length<=MAX_ITEMS,'承認対象がありません。');
 assert(new Set(selectedIndices).size===selectedIndices.length,'承認項目が重複しています。');
 const next=await planImport(review.pass,freshSnapshot);
 assert(next.envelopeFingerprint===review.envelopeFingerprint,'PASSが変更されました。');
 const commands=[];
 for(const index of selectedIndices){
  integer(index,0,next.rows.length-1,'selectedIndices');
  const old=review.rows[index],now=next.rows[index];
  if(!old?.eligible||!now?.eligible||!eq(old.command,now.command)||!eq(old.changes,now.changes))
   fail('REVIEW_STALE','プレビュー後に対象情報が更新されました。再プレビューしてください。','item '+index);
  commands.push(structuredClone(now.command));
 }
 return deepFreeze({passId:next.pass.passId,envelopeFingerprint:next.envelopeFingerprint,commands});
}
function randomPassId(){if(!globalThis.crypto?.getRandomValues)fail('CRYPTO_UNAVAILABLE','安全なブラウザ環境が必要です。');return 'NOVA-PASS-'+[...crypto.getRandomValues(new Uint8Array(6))].map(x=>x.toString(16).padStart(2,'0').toUpperCase()).join('')}
function selectForExport(records,filter){
 assert(Array.isArray(records),'タスク配列が必要です。');
 const selected=records.filter(r=>!r.deleted&&!r.trashed&&(!r.archived||filter.includeArchived===true||Array.isArray(filter.ids)&&filter.ids.includes(r.id))&&(!filter.incomplete||r.status!=='Done')&&(!filter.ids||filter.ids.includes(r.id))&&(!filter.category||r.category===filter.category)&&(!filter.dueFrom||r.due&&r.due>=filter.dueFrom)&&(!filter.dueTo||r.due&&r.due<=filter.dueTo)&&(!filter.updatedSince||r.updatedAt>filter.updatedSince));
 if(filter.ids!==undefined){
   assert(Array.isArray(filter.ids)&&filter.ids.length>0&&new Set(filter.ids).size===filter.ids.length,'選択したタスクIDが不正です。');
   if(selected.length!==filter.ids.length||new Set(selected.map(r=>r.id)).size!==filter.ids.length||filter.ids.some(id=>!selected.some(r=>r.id===id)))fail('EXPORT_SELECTION_STALE','選択したタスクが変更・削除されました。再選択してください。');
 }
 return selected;
}
export function exportPass(records,{recipient='DOTS',passId,issuedAt,meta,filter={}}={}){
 const chosen=selectForExport(records,filter);
 // Portable export includes no auth/storage/sync transport internals.
 // Sensitive human-entered text still needs user preview/redaction before copying.
 assert(chosen.length>=1&&chosen.length<=MAX_ITEMS,'エクスポートは1～100件ずつ選択してください。');
 if(chosen.some(r=>r.pending||r._pending))fail('UNSYNCED_EXPORT','未同期タスクは更新用の正確なリビジョンを発行できません。');
 const items=chosen.map(r=>({
  source:r.passSource?.source??'NOVA-TASK',externalId:r.passSource?.externalId??r.id,sourceVersion:r.passSource?.sourceVersion??r.rev,taskId:r.id,baseRev:r.rev,task:portableFrom(r)
 }));
 const pass={protocol:'NOVA-PASS',version:VERSION,transport:'inline',passId:passId??randomPassId(),issuer:RECIPIENT,recipient,issuedAt:issuedAt??new Date().toISOString(),dataType:'task',operation:'task.export',payload:{items},...(meta?{meta}: {})};
 return parsePass(JSON.stringify(pass));
}
export function stringifyPass(p){
 const verified=parsePass(JSON.stringify(p));const pretty=JSON.stringify(verified,null,2);
 return encoder.encode(pretty).length<=MAX_BYTES?pretty:JSON.stringify(verified);
}
// Split large exports deterministically by selection order and bounded wire size.
// Every batch inherits one timestamp; each new ID is independently CSPRNG-generated.
export function exportPassBatches(records,{recipient='DOTS',issuedAt=new Date().toISOString(),meta,filter={}}={}){
 const chosen=selectForExport(records,filter);assert(chosen.length>0,'エクスポート対象がありません。');
 const out=[];let pos=0;
 while(pos<chosen.length){
  let count=Math.min(MAX_ITEMS,chosen.length-pos), envelope;
  while(count>0){
   try {envelope=exportPass(chosen.slice(pos,pos+count),{recipient,issuedAt,meta});break}
   catch(e){if(!(e instanceof PassError)||!String(e.message).startsWith('PASSの容量上限')||count===1)throw e;count=Math.floor(count/2)}
  }
  out.push(envelope);pos+=count;
 }
 return deepFreeze(out);
}
