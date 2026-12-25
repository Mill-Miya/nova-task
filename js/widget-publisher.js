// Derived aggregate only. No task records, credentials or IDs leave this module.
// A publication is a clean local sync snapshot, not an atomic snapshot of all clients.
import {STATUSES,mergeRecord} from './model.js';
import {readLedger,readPassQuarantine} from './pass-ledger.js';
const COUNT_KEYS=['open','doing','today','overdue'];
const CONTROL_KEYS=['revSum','sourceUpdatedAt','recordCount','fingerprint'];
const exact=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const int=(x,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const jstOffset=9*60*60*1000;
const dateKey=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
export function jstDay(now){if(!int(now)||!Number.isFinite(new Date(now+jstOffset).getTime()))throw Error('widget clock');return new Date(now+jstOffset).toISOString().slice(0,10);}
const validCounts=x=>exact(x,COUNT_KEYS)&&COUNT_KEYS.every(k=>int(x[k],0,9999)&&x[k]<=x.open);
const validControl=x=>exact(x,CONTROL_KEYS)&&int(x.revSum)&&int(x.sourceUpdatedAt)&&int(x.recordCount)&&x.revSum>=x.recordCount&&/^[a-f0-9]{64}$/.test(x.fingerprint)&&(x.recordCount>0?x.sourceUpdatedAt>0:x.revSum===0&&x.sourceUpdatedAt===0);
const validStored=x=>exact(x,['current','control'])&&exact(x.current,['schemaVersion','generatedAt','day','counts'])&&x.current.schemaVersion===1&&int(x.current.generatedAt,1)&&dateKey(x.current.day)&&jstDay(x.current.generatedAt)>=x.current.day&&validCounts(x.current.counts)&&validControl(x.control)&&x.control.sourceUpdatedAt<=x.current.generatedAt;
export function cleanWidgetState(state){
 if(!state?.records||typeof state.records!=='object'||Array.isArray(state.records)||!state.pending||typeof state.pending!=='object'||Array.isArray(state.pending)||Object.keys(state.pending).length||Object.keys(state.categoryPending??{}).length)return false;
 try{const q=readPassQuarantine(state);return !Object.values(readLedger(state).items).some(x=>{if(!['queued','pending','unknown','conflict'].includes(x.state))return false;const isolated=q[x.passId+':'+x.itemIndex],r=state.records[x.taskId];return !(isolated&&x.state==='unknown'&&r?.id===x.taskId&&Number.isSafeInteger(r.rev)&&r.rev>=isolated.remote.rev);});}catch{return false;}
}
// Mismatch recovery is read-only at the server. Never discard a local record or
// draft, lower a revision, accept differing same-revision data, or reset controls.
const stable=x=>x!==null&&typeof x==='object'?(Array.isArray(x)?'['+x.map(stable).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}'):JSON.stringify(x);
export const WIDGET_RECOVERY_LIMIT=256;
export function reconcileWidgetRecords(state,remote){
 if(!cleanWidgetState(state))return 'pending';
 if(!remote||typeof remote!=='object'||Array.isArray(remote)||Object.keys(remote).length>WIDGET_RECOVERY_LIMIT)return 'limit';
 const entries=Object.entries(remote);
 if(entries.some(([id,t])=>!t||t.id!==id||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(id)||!int(t.rev,1)||!int(t.updatedAt,1)||typeof t.lastOp!=='string'||typeof t.deleted!=='boolean'||!STATUSES.includes(t.status)||typeof t.title!=='string'||typeof t.due!=='string'))return 'invalid';
 for(const [id,local] of Object.entries(state.records)){
  const r=Object.hasOwn(remote,id)?remote[id]:null;
  if(!r||r.rev<local.rev||r.rev===local.rev&&stable(r)!==stable(local))return 'diverged';
 }
 const changed=entries.filter(([id,t])=>!Object.hasOwn(state.records,id)||t.rev>state.records[id].rev);
 if(!changed.length)return 'matched';
 for(const [,t] of changed)mergeRecord(state,t,false); // keep delta cursor; no missed older records
 return 'merged';
}
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)))),b=>b.toString(16).padStart(2,'0')).join('');
export async function buildWidgetPublication(state,now=Date.now(),hash=digest){
 if(!cleanWidgetState(state))return null;
 const day=jstDay(now),jst=new Date(now+jstOffset),time=jst.toISOString().slice(11,16);
 // A one-shot visible-only boundary timer may update when an open due time or JST date changes.
 let nextAt=Date.parse(day+'T00:00:00+09:00')+86400000,revSum=0,sourceUpdatedAt=0;
 const counts={open:0,doing:0,today:0,overdue:0},vector=[];
 const entries=Object.entries(state.records).sort(([a],[b])=>a<b?-1:a>b?1:0);
 for(const [id,t] of entries){
  if(!t||t.id!==id||typeof id!=='string'||!id||!int(t.rev,1)||!int(t.updatedAt,1)||!int(revSum+t.rev)||typeof t.deleted!=='boolean'||!STATUSES.includes(t.status)||typeof t.due!=='string'||t.due&&!dateKey(t.due)||t.dueTime&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(t.dueTime)||t.dueTime&&!t.due)throw Error('widget source invalid');
  revSum+=t.rev;sourceUpdatedAt=Math.max(sourceUpdatedAt,t.updatedAt);
  vector.push([id,t.rev,t.updatedAt,t.deleted,t.archived===true,t.trashed===true,t.status,t.due,t.dueTime??'']);
  if(t.deleted||t.archived||t.trashed||t.status==='Done')continue;
  counts.open++;if(t.status==='Doing')counts.doing++;
  if(t.due===day)counts.today++;
  if(t.due&&(t.due<day||t.due===day&&t.dueTime&&t.dueTime<time))counts.overdue++;
  if(t.due===day&&t.dueTime){const crossing=Date.parse(day+'T'+t.dueTime+':00+09:00')+60000;if(crossing>now&&crossing<nextAt)nextAt=crossing;}
 }
 if(!validCounts(counts))throw Error('widget aggregate out of bounds');
 const control={revSum,sourceUpdatedAt,recordCount:entries.length,fingerprint:await hash(vector)};
 if(!validControl(control)||sourceUpdatedAt>now+300000)throw Error('widget source invalid');
 return {current:{schemaVersion:1,day,counts},control,nextAt};
}
const sameControl=(a,b)=>CONTROL_KEYS.every(k=>a[k]===b[k]);
const sameCounts=(a,b)=>COUNT_KEYS.every(k=>a[k]===b[k]);
export function chooseWidgetPublication(existing,candidate,stamp){
 const {current,control}=candidate;
 if(!validCounts(current?.counts)||!dateKey(current?.day)||current.schemaVersion!==1||!validControl(control))return {reason:'invalid'};
 if(existing!==null&&existing!==undefined){
  if(!validStored(existing))return {reason:'invalid-existing'};
  const old=existing.control,prior=existing.current;
  if(control.revSum<old.revSum||control.recordCount<old.recordCount||control.sourceUpdatedAt<old.sourceUpdatedAt||current.day<prior.day)return {reason:'older'};
  if(control.revSum===old.revSum){
   if(!sameControl(control,old))return {reason:'incomparable'};
   // A clock going backwards must not undo an overdue count for the same day.
   if(current.counts.open!==prior.counts.open||current.counts.doing!==prior.counts.doing||current.day===prior.day&&(current.counts.today!==prior.counts.today||current.counts.overdue<prior.counts.overdue))return {reason:'incomparable'};
   if(current.day===prior.day&&sameCounts(current.counts,prior.counts))return {reason:'same'};
  }
 }
 return {reason:'write',value:{current:{...current,generatedAt:stamp},control}};
}
const signature=x=>JSON.stringify([x.current,x.control]);
/**
 * Debounced, foreground-only best-effort publisher. All reads use existing local
 * Store, all network writes use a single rules-guarded derived-path transaction.
 * A sent transaction cannot be recalled, but stale callbacks/retries abort.
 */
export class WidgetPublisher {
 constructor({context,read,publish,status=()=>{},clock=()=>Date.now(),monotonic=null,prepareClock=async()=>0,checkAccess=async()=>'allowed',reconcile=async()=>'unavailable',build=buildWidgetPublication,midnightGuard=10000,delay=450,timer=(fn,ms)=>setTimeout(fn,ms),cancel=id=>clearTimeout(id),hash=digest}){
  Object.assign(this,{context,read,publish,status,clock,monotonic,prepareClock,checkAccess,reconcile,build,midnightGuard,delay,timer,cancel,hash});this.clockAnchor=null;this.accessDecision=null;this.session=null;this.key=null;this.epoch=0;this.debounce=null;this.boundary=null;this.flight=null;this.requested=false;this.blocked=false;this.last=null;
 }
 clearTimers(){if(this.debounce!==null)this.cancel(this.debounce);if(this.boundary!==null)this.cancel(this.boundary);this.debounce=this.boundary=null;}
 reset(){this.clearTimers();this.clockAnchor=null;this.accessDecision=null;++this.epoch;this.session=null;this.key=null;this.flight=null;this.requested=false;this.blocked=false;this.last=null;this.status('未接続');}
 pause(){this.clearTimers();++this.epoch;this.key=null;this.requested=false;}
 signal(){
  const c=this.context();
  if(!c){this.pause();if(!this.blocked)this.status('画面を表示し同期が完了すると集計を更新します。');return;}
  if(this.session!==c.session){this.reset();this.session=c.session;}
  if(this.key!==c.key){this.clearTimers();this.clockAnchor=null;this.accessDecision=null;this.blocked=false;++this.epoch;this.key=c.key;this.last=null;}
  if(this.blocked)return;
  if(this.flight&&this.flight.session===c.session){this.requested=true;++this.epoch;return;}
  if(this.debounce!==null)this.cancel(this.debounce);
  this.debounce=this.timer(()=>{this.debounce=null;void this.run();},this.delay);
 }
 now(){if(!this.clockAnchor)throw Error('widget clock unconfirmed');const {server,local,mono}=this.clockAnchor;return Math.round(server+(this.monotonic?this.monotonic()-mono:this.clock()-local));}
 async run(){
  const c=this.context();if(!c||this.blocked||this.key!==c.key||this.session!==c.session)return;
  if(this.flight&&this.flight.session===c.session){this.requested=true;return;}
  const flight={session:c.session,key:c.key,epoch:this.epoch};this.flight=flight;
  const alive=()=>{const now=this.context();return this.flight===flight&&this.epoch===flight.epoch&&!!now&&now.session===flight.session&&now.key===flight.key;};
  const boundary=x=>{if(!alive()||!Number.isFinite(x.nextAt))return;if(this.boundary!==null)this.cancel(this.boundary);this.boundary=this.timer(()=>{this.boundary=null;this.signal();},Math.max(25,x.nextAt-this.now()+25));};
  let attempted=null;
  try{
   if(this.accessDecision===null){let decision;try{decision=await this.checkAccess(c,alive);}catch{decision='unavailable';}if(!alive())return;this.accessDecision=decision;}
   if(this.accessDecision==='denied'){this.blocked=true;this.clearTimers();this.status('自動更新未許可または権限停止。手動更新は利用できます。');return;}
   if(this.accessDecision!=='allowed'){this.status('自動集計の利用可否を確認できません。次の再接続まで前回値を保持します。');return;}
   if(!this.clockAnchor){const offset=await this.prepareClock(c,alive);if(!alive())return;if(!Number.isFinite(offset)||!Number.isSafeInteger(Math.round(this.clock()+offset)))throw Error('widget clock unavailable');const local=this.clock();this.clockAnchor={server:local+offset,local,mono:this.monotonic?.()??0};}
   const state=await this.read(c);if(!alive())return;
   const at=this.now(),dayStart=Date.parse(jstDay(at)+'T00:00:00+09:00'),dayEnd=dayStart+86400000;
   if(this.midnightGuard>0&&(at-dayStart<this.midnightGuard||dayEnd-at<this.midnightGuard)){this.status('日付更新を確認中です。');boundary({nextAt:at-dayStart<this.midnightGuard?dayStart+this.midnightGuard:dayEnd+this.midnightGuard});return;}
   const candidate=await this.build(state,at,this.hash);if(!alive())return;
   if(!candidate){this.status('未送信・競合の解消を待っています。');return;}
   if(jstDay(this.now())!==candidate.current.day){this.requested=true;return;}
   const sig=signature(candidate);
   if(sig===this.last){boundary(candidate);return;}
   attempted=sig;
   const result=await this.publish(candidate,()=>alive()&&jstDay(this.now())===candidate.current.day);if(!alive())return;
   this.last=sig; // Even transient failure won't re-send identical data endlessly.
   if(result==='denied'){this.blocked=true;this.clearTimers();this.status('自動更新未許可または権限停止。手動更新は利用できます。');return;}
   if(result==='write'||result==='same'){this.status('同期済み集計を確認しました。ウィジェット表示の更新時刻はiOSに依存します。');}
   else if(result==='older'||result==='incomparable'){
    this.status('集計の版が不一致です。同期データを照合しています。');
    const repair=await this.reconcile(c,alive);if(!alive())return;
    if(repair==='merged'){this.last=null;this.requested=true;this.status('不足分を同期しました。集計を再確認します。');}
    else if(repair==='matched')this.status('取得した正本と端末は一致しましたが、過去の集計版と不一致です。自動上書きせず前回値を保持します。');
    else if(repair==='diverged')this.status('取得した正本と端末に不整合があります。データを削除せず前回値を保持します。');
    else if(repair==='pending')this.status('未送信・競合の解消を待っています。');
    else this.status('集計の版が不一致です。照合を完了できないため前回値を保持します。');
   }
   else this.status('自動集計を更新できません。次の変更・再接続まで前回値を保持します。');
   boundary(candidate);
  }catch{/* Publisher errors never stop task sync or expose network errors/token strings. */if(alive()){if(attempted!==null)this.last=attempted;this.status('自動集計を更新できません。次の変更・再接続まで前回値を保持します。');}}
  finally{if(this.flight===flight){this.flight=null;const retry=this.requested;this.requested=false;if(retry)this.signal();}}
 }
}
