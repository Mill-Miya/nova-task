// Explicit conversion layer for v1 and proposed v2 record representations.
// A future v3 passSource/receipt-aware store must preserve metadata. No writes here.
import {PassError} from './pass.js';
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const err=(code,msg)=>{throw new PassError(code,msg)};
function arrayField(value,name){
 if(value===undefined||value==='')return [];
 if(Array.isArray(value))return structuredClone(value);
 if(typeof value!=='string')err('ADAPTER_INVALID',name+'が配列形式ではありません。');
 let x;try{x=JSON.parse(value)}catch{err('ADAPTER_INVALID',name+'のJSONが不正です。')}
 if(!Array.isArray(x))err('ADAPTER_INVALID',name+'が配列形式ではありません。');
 return x;
}
export function toPortableRecord(r){
 if(!r||typeof r!=='object')err('ADAPTER_INVALID','記録が不正です。');
 let links=own(r,'relatedUrls')?arrayField(r.relatedUrls,'relatedUrls'):(r.url?[r.url]:[]);
 // No loss from an inconsistent migration. If legacy URL is nonempty, primary
 // alias must match first related URL, else require repair/review.
 if(r.url&&own(r,'relatedUrls')&&r.url!==links[0])err('ADAPTER_CONFLICT','旧URLと関連URLが一致しません。');
 const subtasks=arrayField(r.subtasks,'subtasks').map(s=>{
  if(!s||typeof s!=='object'||typeof s.title!=='string')err('ADAPTER_INVALID','サブタスクが不正です。');
  const done=own(s,'completed')?s.completed:s.done;
  if(typeof done!=='boolean'||own(s,'completed')&&own(s,'done')&&s.completed!==s.done)err('ADAPTER_INVALID','サブタスク完了情報が不正です。');
  return {title:s.title,completed:done};
 });
 const portable={id:r.id,rev:r.rev,title:r.title,notes:r.notes??'',status:r.status??'Backlog',priority:r.priority??'P2',due:r.due??'',dueTime:r.dueTime??'',category:r.category??'その他',tags:r.tags??'',relatedUrls:links,subtasks,archived:r.archived??false,deleted:r.deleted??false,trashed:r.trashed??false,updatedAt:r.updatedAt??0};
 if(r.passSource!=null){
  if(typeof r.passSource!=='object'||Array.isArray(r.passSource))err('ADAPTER_INVALID','PASS出典情報が未対応です。');
  const m=r.passSource;portable.passSource={source:m.source,externalId:m.externalId,sourceVersion:m.sourceVersion,fingerprint:m.fingerprint,lastPassId:m.lastPassId};
 }
 if(r.pending||r._pending)portable.pending=true;
 return portable;
}
export function toPortableSnapshot(state,{receipts=[],passRegistry=[]}={}){
 if(!state?.records||typeof state.records!=='object')err('ADAPTER_INVALID','ローカル記録が不正です。');
 return {tasks:Object.values(state.records).map(toPortableRecord),pendingIds:Object.keys(state.pending??{}),receipts:structuredClone(receipts),passRegistry:structuredClone(passRegistry)};
}
// A grant that explicitly supports relatedUrls and provenance must be active before
// any command is queued. v1/v2 production schemas reject passSource.
// Caller uses stageV2/updated v3 stage with expectedRev; do NOT store returned
// draft directly or mutate records. Preserve unrelated fields in staging adapter.
export function toStagingCommand(command,{supportsRelatedUrls=false,supportsPassSource=false}={}){
 if(!supportsPassSource)err('PASS_SCHEMA_REQUIRED','PASS同期対応のデータ規則が必要です。');
 const {task:t}=command;const links=t.relatedUrls??[];
 if(!supportsRelatedUrls&&links.length>1)err('ADAPTER_LIMIT','この版は関連URL1件までです。PASSを変更せず、対応版を使用してください。');
 const draft={title:t.title,notes:t.notes,status:t.status,priority:t.priority,due:t.due,dueTime:t.dueTime,category:t.category,tags:t.tags,url:links[0]??'',subtasks:JSON.stringify(t.subtasks.map(st=>({title:st.title,done:st.completed}))),archived:t.archived,passSource:structuredClone(command.passSource)};
 if(supportsRelatedUrls)draft.relatedUrls=JSON.stringify(links);
 // Schema version designation is not chosen by this module; stage/adapter owns it.
 return {id:command.taskId,expectedRev:command.baseRev,draft,receipt:structuredClone(command.receipt)};
}
