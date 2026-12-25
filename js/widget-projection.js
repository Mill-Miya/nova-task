// Derived, bounded direct-action grants. Only the owner can publish this branch.
// No canonical task writes occur here. Rules must authorize each individual action.
import {STATUSES,validSyncURL} from './model.js';
import {taskKind} from './ui-helpers.js';
import {cleanWidgetState,jstDay} from './widget-publisher.js';
const MAX_TASKS=3,MAX_ADDS=16,UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const int=(x,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>obj(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const sha=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)))),b=>b.toString(16).padStart(2,'0')).join('');
const uuid=()=>crypto.randomUUID();
const CONTROL=['revSum','sourceUpdatedAt','recordCount','fingerprint'];
const actionKeys=['op1','op2','op3','op4'];
const permitKeys=['baseRev','maxRev',...actionKeys];
const map=x=>x===undefined?{}:x;
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const validControl=x=>exact(x,CONTROL)&&int(x.revSum)&&int(x.sourceUpdatedAt)&&int(x.recordCount)&&x.revSum>=x.recordCount&&/^[a-f0-9]{64}$/.test(x.fingerprint)&&(x.recordCount>0?x.sourceUpdatedAt>0:x.revSum===0&&x.sourceUpdatedAt===0);
const validPermit=x=>exact(x,permitKeys)&&int(x.baseRev,1)&&x.maxRev===x.baseRev+4&&int(x.maxRev)&&actionKeys.every(k=>UUID.test(x[k]))&&new Set(actionKeys.map(k=>x[k])).size===4;
const validAdd=x=>exact(x,['opId'])&&UUID.test(x.opId);
const validTitle=x=>typeof x==='string'&&x.length>0&&x.length<=120&&x.trim()===x;
function validMap(x,limit,valid){return obj(x)&&Object.keys(x).length<=limit&&Object.entries(x).every(([id,p])=>UUID.test(id)&&valid(p));}
const eq=(a,b,keys)=>keys.every(k=>a[k]===b[k]);
function keysEqual(a,b){return Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k));}
function validStored(x){
 if(!exact(x,['current','grants','control'])||!validControl(x.control))return false;
 const c=x.current,g=x.grants;if(!obj(c)||!obj(g)||Object.keys(c).some(k=>!['schemaVersion','generatedAt','tasks','addSlots'].includes(k))||Object.keys(g).some(k=>!['taskPermits','addPermits'].includes(k))||c.schemaVersion!==1||!int(c.generatedAt,1)||x.control.sourceUpdatedAt>c.generatedAt)return false;
 const tasks=map(c.tasks),adds=map(c.addSlots),perm=map(g.taskPermits),addPerm=map(g.addPermits);
 if(!validMap(tasks,MAX_TASKS,p=>exact(p,['title','status',...permitKeys])&&validTitle(p.title)&&STATUSES.includes(p.status)&&p.status!=='Done'&&validPermit(Object.fromEntries(permitKeys.map(k=>[k,p[k]]))))||!validMap(perm,MAX_TASKS,validPermit)||!validMap(adds,MAX_ADDS,validAdd)||!validMap(addPerm,MAX_ADDS,validAdd)||!keysEqual(tasks,perm)||!keysEqual(adds,addPerm))return false;
 return Object.keys(tasks).every(k=>eq(tasks[k],perm[k],permitKeys))&&Object.keys(adds).every(k=>adds[k].opId===addPerm[k].opId&&!Object.hasOwn(tasks,k));
}
// Only ordinary v3 rows whose URL metadata passes the canonical client
// constraints are eligible; never copy URL contents to the projection.
function widgetSchemaEligible(t){
 if(Object.hasOwn(t,'passSource'))return false;
 if(t.schemaVersion===2)return !Object.hasOwn(t,'relatedUrls');
 if(t.schemaVersion!==3||typeof t.relatedUrls!=='string'||t.relatedUrls.length>40960)return false;
 try{const urls=JSON.parse(t.relatedUrls);return Array.isArray(urls)&&urls.length<=10&&new Set(urls).size===urls.length&&(urls[0]??'')===t.url&&urls.every(u=>typeof u==='string'&&u.length>0&&u.length<=2048&&validSyncURL(u));}catch{return false;}
}
export async function buildWidgetProjection(state,now=Date.now(),hash=sha){
 if(!cleanWidgetState(state))return null;
 const entries=Object.entries(state.records).sort(([a],[b])=>cmp(a,b)),vector=[],eligible=[];let revSum=0,sourceUpdatedAt=0;
 for(const [id,t] of entries){
  if(!t||t.id!==id||!int(t.rev,1)||!int(revSum+t.rev)||!int(t.updatedAt,1)||typeof t.deleted!=='boolean'||!STATUSES.includes(t.status)||!validTitle(t.title))throw Error('projection invalid source');
  revSum+=t.rev;sourceUpdatedAt=Math.max(sourceUpdatedAt,t.updatedAt);
  vector.push([id,t.rev,t.updatedAt,t.deleted,t.archived===true,t.trashed===true,t.status,t.title,t.priority,t.due,t.dueTime??'',t.schemaVersion??1,Object.hasOwn(t,'passSource'),Object.hasOwn(t,'relatedUrls')]);
  if(UUID.test(id)&&!t.deleted&&!t.archived&&!t.trashed&&t.status!=='Done'&&widgetSchemaEligible(t)&&int(t.rev+4))eligible.push({id,title:t.title,status:t.status,baseRev:t.rev,binary:taskKind(t)==='event',due:t.due||'9999',dueTime:t.dueTime||'23:59'});
 }
 eligible.sort((a,b)=>cmp(a.due,b.due)||cmp(a.dueTime,b.dueTime)||cmp(a.id,b.id));
 const source=eligible.slice(0,MAX_TASKS).map(({id,title,status,baseRev,binary})=>({id,title,status,baseRev,binary}));
 const control={revSum,sourceUpdatedAt,recordCount:entries.length,fingerprint:await hash(vector)};
 if(!validControl(control)||sourceUpdatedAt>now+300000)throw Error('projection source invalid');
 const day=jstDay(now);
 return {current:{schemaVersion:1,day,source},control,recordIds:new Set(entries.map(([id])=>id)),nextAt:null};
}
// Allocate UUIDs outside the transaction callback; callback retries reuse the
// same allocation plan and prior live permits where applicable.
export function makeAllocation(newId=uuid){return {taskOps:Array.from({length:MAX_TASKS},()=>Object.fromEntries(actionKeys.map(k=>[k,newId()]))),addSlots:Array.from({length:MAX_ADDS},()=>({id:newId(),opId:newId()}))};}
export function chooseWidgetProjection(existing,candidate,stamp,allocation){
 const {current,control,recordIds}=candidate;
 if(!validControl(control)||!(recordIds instanceof Set)||!Array.isArray(current?.source)||current.source.length>MAX_TASKS||!allocation)return {reason:'invalid'};
 if(existing!=null){
  if(!validStored(existing))return {reason:'invalid-existing'};
  const old=existing.control;
  if(control.revSum<old.revSum||control.recordCount<old.recordCount||control.sourceUpdatedAt<old.sourceUpdatedAt)return {reason:'older'};
  if(control.revSum===old.revSum){
   if(!eq(control,old,CONTROL))return {reason:'incomparable'};
   const oldRows=map(existing.current.tasks);
   // Same canonical revision can gain eligible v3 rows when publisher upgrades.
   // Reuse matching live permits and keep add slots, but rotate removed rows.
   if(current.source.length===Object.keys(oldRows).length&&current.source.every(t=>oldRows[t.id]&&eq(oldRows[t.id],t,['title','status','baseRev'])))return {reason:'same'};
  }
 }
 const priorTasks=map(existing?.grants.taskPermits),priorAdds=map(existing?.grants.addPermits),tasks={},taskPermits={},addSlots={},addPermits={};
 for(const [i,t] of current.source.entries()){
  if(!UUID.test(t.id)||!validTitle(t.title)||!STATUSES.includes(t.status)||t.status==='Done'||!int(t.baseRev,1)||!int(t.baseRev+4))return {reason:'invalid'};
  const earlier=priorTasks[t.id];const permit=earlier?.baseRev===t.baseRev?earlier:{baseRev:t.baseRev,maxRev:t.baseRev+4,...allocation.taskOps[i]};
  if(!validPermit(permit))return {reason:'invalid'};
  taskPermits[t.id]={...permit};tasks[t.id]={title:t.title,status:t.status,...permit};
 }
 // Only consume slot IDs observed as canonical records, even tombstones. Keep
 // unconsumed IDs+opIds across owner clients; do not recycle an observed ID.
 for(const [id,p] of Object.entries(priorAdds))if(!recordIds.has(id)){addPermits[id]={...p};addSlots[id]={...p};}
 for(const p of allocation.addSlots){
  if(Object.keys(addSlots).length>=MAX_ADDS)break;
  if(!UUID.test(p.id)||!validAdd({opId:p.opId})||recordIds.has(p.id)||Object.hasOwn(addSlots,p.id)||Object.hasOwn(tasks,p.id)||Object.hasOwn(priorAdds,p.id))continue;
  addSlots[p.id]={opId:p.opId};addPermits[p.id]={opId:p.opId};
 }
 if(Object.keys(addSlots).length!==MAX_ADDS)return {reason:'invalid-allocation'};
 // RTDB drops empty maps. Omit them deliberately for zero open tasks.
 const value={current:{schemaVersion:1,generatedAt:stamp,...(Object.keys(tasks).length?{tasks}:{}),addSlots},grants:{...(Object.keys(taskPermits).length?{taskPermits}:{}),addPermits},control};
 return {reason:'write',value};
}

// The v1 projection and fingerprint are intentionally byte-compatible with
// legacy clients. One derived Boolean is separately bound to its exact grant
// op1; it is not a canonical setting nor an authorization for a task write.
export function widgetKindSidecar(existing,candidate){
 if(!validStored(existing)||!validControl(candidate?.control)||!eq(existing.control,candidate.control,CONTROL)||!Array.isArray(candidate.current?.source))return undefined;
 const tasks=map(existing.current.tasks);
 const src=candidate.current.source;
 if(src.length!==Object.keys(tasks).length||src.length>MAX_TASKS)return undefined;
 const value={};
 for(const t of src){
  const row=tasks[t.id];
  if(!row||row.baseRev!==t.baseRev||row.title!==t.title||row.status!==t.status||typeof t.binary!=='boolean'||!UUID.test(row.op1)||Object.hasOwn(value,t.id))return undefined;
  value[t.id]={[row.op1]:t.binary};
 }
 return Object.keys(value).length?value:null;
}
