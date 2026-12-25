// Staged owner-scoped local PASS ledger + durable outbox orchestration.
// No network calls except injected cloud adapter. Existing Store.mutate MUST be
// atomic read/write transaction. Existing ordinary Sync.flush MUST skip op.pass.
import {PassError,planImport,prepareImportCommit} from './pass.js';
import {toPortableSnapshot,toStagingCommand} from './adapter.js';
import {discardConflict,stageV2,mergeRecord,compareAndSet} from './model.js';
const clone=x=>structuredClone(x);
const HEX=/^[0-9a-f]{64}$/, PASS=/^NOVA-PASS-[0-9A-F]{12}$/;
const equal=(a,b)=>canonical(a)===canonical(b);
const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':x&&typeof x==='object'?'{' + Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
const fail=(code,msg)=>{throw new PassError(code,msg)};
const key=(passId,index)=>passId+':'+index;
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const isObj=x=>x&&typeof x==='object'&&!Array.isArray(x);
export function readLedger(st){
 const l=st.passLedger;
 if(l===undefined)return {registry:{},items:{},history:[]};
 if(!isObj(l)||!isObj(l.registry)||!isObj(l.items)||(l.history!==undefined&&!Array.isArray(l.history)))fail('LEDGER_CORRUPT','PASS台帳が不正です。上書きしません。');
 return l;
}
function writableLedger(st){if(st.passLedger===undefined)st.passLedger={registry:{},items:{},history:[]};const l=readLedger(st);if(l.history===undefined)l.history=[];return l;}
export function ledgerSnapshot(state){
 const l=readLedger(state);
 const passRegistry=Object.entries(l.registry).map(([passId,envelopeFingerprint])=>({passId,envelopeFingerprint}));
 const receipts=Object.values(l.items).map(r=>({passId:r.passId,itemIndex:r.itemIndex,envelopeFingerprint:r.envelopeFingerprint,state:r.state==='unknown'?'pending':r.state,taskId:r.taskId}));
 const snapshot=toPortableSnapshot(state,{passRegistry,receipts});
 snapshot.pendingIds=[...new Set([...snapshot.pendingIds,...Object.values(readPassQuarantine(state)).map(q=>q.entry.taskId)])];
 return snapshot;
}
function requireSession(auth,expected){
 if(typeof auth?.isAuthorized!=='function'||auth.isAuthorized()!==true||typeof auth?.sessionKey!=='function')fail('OWNER_REQUIRED','本人認証済みの保存領域が必要です。');
 const k=auth.sessionKey();
 if(k===null||k===undefined||k===''||(expected!==undefined&&k!==expected))fail('SESSION_CHANGED','保存セッションが変更されました。');
 return k;
}
function setLocalReservation(l,passId,digest){
 if(!PASS.test(passId)||!HEX.test(digest))fail('LEDGER_CORRUPT','PASS認識情報が不正です。');
 if(own(l.registry,passId)&&l.registry[passId]!==digest)fail('PASS_ID_REUSED','同一PASS IDの内容が異なります。');
 l.registry[passId]=digest;
}
export async function previewImport(store,auth,text){
 const session=requireSession(auth);const st=await store.read();requireSession(auth,session);
 return planImport(text,ledgerSnapshot(st));
}
// Atomic local preparation: full state snapshot comparison protects every identity
// join and relevant revision/pending/receipt. Compare synchronously inside IDB,
// never await inside transaction. A concurrent unrelated change may force re-review,
// conservatively rather than silently applying a stale review.
export async function queueImport({store,auth,stageTask,capabilities},review,indices,{confirmed=false}={}){
 const session=requireSession(auth);
 if(capabilities?.passSchema!==true||typeof stageTask!=='function')fail('PASS_SCHEMA_REQUIRED','PASS対応データ規則と同期機能が必要です。');
 const fresh=await store.read();requireSession(auth,session);
 const snapshot=ledgerSnapshot(fresh), result=await prepareImportCommit(review,indices,snapshot,{confirmed});
 const expected=canonical(snapshot);
 const staged=result.commands.map(cmd=>toStagingCommand(cmd,{supportsPassSource:true,supportsRelatedUrls:capabilities.relatedUrls===true}));
 requireSession(auth,session);
 return store.mutate(st=>{
  requireSession(auth,session);
  if(canonical(ledgerSnapshot(st))!==expected)fail('REVIEW_STALE','プレビュー後に記録が変更されました。再確認してください。');
  const l=writableLedger(st);setLocalReservation(l,result.passId,result.envelopeFingerprint);
  const queued=[];
  for(let i=0;i<staged.length;i++){
   const cmd=result.commands[i], x=staged[i], rec=cmd.receipt, k=key(rec.passId,rec.itemIndex);
   if(st.pending[x.id]||Object.values(readPassQuarantine(st)).some(q=>q.entry.taskId===x.id))fail('REVIEW_STALE','未同期変更または隔離中のPASSが存在します。');
   if(own(l.items,k)&&!['conflict','failed','skipped'].includes(l.items[k].state))fail('PASS_ALREADY_QUEUED','反映・送信待ち記録が存在します。');
   if(own(l.items,k))l.history.push({...clone(l.items[k]),audit:'requeued'});
   const op=stageTask(st,x.id,x.draft,false,x.expectedRev);
   // Detect accidental use of old stageV2 which strips metadata.
   if(!op||typeof op.opId!=='string'||op.baseRev!==x.expectedRev||!st.pending[x.id]||!equal(op.draft?.passSource,x.draft.passSource))fail('PASS_SCHEMA_REQUIRED','保存処理がPASS出典情報に対応していません。');
   if(own(x.draft,'relatedUrls')&&!equal(op.draft?.relatedUrls,x.draft.relatedUrls))fail('PASS_SCHEMA_REQUIRED','保存処理が関連URL複数件に対応していません。');
   const next={...op,attempted:true,pass:{passId:rec.passId,itemIndex:rec.itemIndex,envelopeFingerprint:rec.envelopeFingerprint,sourceFingerprint:cmd.passSource.fingerprint,sourceVersion:cmd.passSource.sourceVersion}};
   st.pending[x.id]=next;
   l.items[k]={...rec,state:'queued',baseRev:x.expectedRev,opId:next.opId,sourceFingerprint:cmd.passSource.fingerprint,sourceVersion:cmd.passSource.sourceVersion,source:cmd.passSource.source,externalId:cmd.passSource.externalId};
   queued.push({taskId:x.id,opId:next.opId,itemIndex:rec.itemIndex});
  }
  return {passId:result.passId,queued};
 });
}
const compatible=(receipt,entry)=>!!receipt&&receipt.state==='applied'&&receipt.envelopeFingerprint===entry.envelopeFingerprint&&receipt.taskId===entry.taskId&&receipt.sourceFingerprint===entry.sourceFingerprint&&receipt.sourceVersion===entry.sourceVersion&&receipt.appliedRev===entry.baseRev+1&&typeof receipt.opId==='string';
const hasRemoteProof=(record,entry)=>!!record&&record.id===entry.taskId&&record.rev>=entry.baseRev+1&&record.passSource?.lastPassId===entry.passId&&record.passSource?.fingerprint===entry.sourceFingerprint&&record.passSource?.sourceVersion===entry.sourceVersion&&record.passSource?.source===entry.source&&record.passSource?.externalId===entry.externalId;
const exactSourceId=(r,e)=>r?.passSource&&r.passSource.source===e.source&&r.passSource.externalId===e.externalId;
function canAttempt(record,entry,pending){
 if(!pending||pending.opId!==entry.opId||!pending.pass||record?.deleted||record?.trashed||(record?.rev??0)!==entry.baseRev)return false;
 if(record?.passSource){if(!exactSourceId(record,entry)||record.passSource.sourceVersion>=entry.sourceVersion)return false}
 return true;
}
function canonicalAck(entry,record){return {state:'applied',envelopeFingerprint:entry.envelopeFingerprint,taskId:entry.taskId,sourceFingerprint:entry.sourceFingerprint,sourceVersion:entry.sourceVersion,appliedRev:entry.baseRev+1,opId:record.lastOp??entry.opId};}
// Durable worker, one event-driven call at a time; no scheduling/polling.
// Cloud API is injected; exact ack matching is checked independently. Never skip
// owner/session checks around each awaited operation. A remote completion while
// session changes is not assumed committed locally; the persisted item recovers.
export class PassWorker {
 constructor({store,auth,cloud,mergeRecord,capabilities}){
  Object.assign(this,{store,auth,cloud,mergeRecord,capabilities});this.running=false;
 }
 alive(session){
  try{requireSession(this.auth,session);return this.auth.canSync?.()===true&&this.capabilities?.passSchema===true}catch{return false}
 }
 guard(session){if(!this.alive(session))fail('SYNC_BLOCKED','本人・通信・画面条件を満たさないため保留します。')}
 async setState(session,e,state,reason,{resolutionAllowed=false,soleAttempt=false}={}){
  if(!this.alive(session))return;
  const changed=await this.store.mutate(st=>{
   this.guard(session);const l=writableLedger(st);const k=key(e.passId,e.itemIndex),cur=l.items[k];if(!cur||cur.opId!==e.opId||isPassQuarantined(st,cur)||['applied','skipped'].includes(cur.state))return cur?.state;
   // A second tab may have attempted the write since this worker read its snapshot.
   // Definitive no-write evidence is discardable only if no send ever occurred,
   // or the one and only durable send returned a definitive conflict.
   if(state==='conflict'&&resolutionAllowed&&cur.mayHaveWritten===true&&!(soleAttempt&&cur.attemptCount===1)){state='unknown';reason='複数の送信試行があるため結果を確定できません。';resolutionAllowed=false;}
   l.items[k]={...cur,state,reason,resolutionAllowed:state==='conflict'&&resolutionAllowed};const op=st.pending[e.taskId];if(state==='conflict'&&op?.opId===e.opId)st.pending[e.taskId]={...op,state:'conflict',reason:'PASS: '+reason};
   return state;
  });
  return changed.result;
 }
 async markAttempt(session,e){
  this.guard(session);
  return this.store.mutate(st=>{
   this.guard(session);const l=writableLedger(st),k=key(e.passId,e.itemIndex),cur=l.items[k];
   if(!cur||cur.opId!==e.opId||isPassQuarantined(st,cur)||!['queued','pending','unknown'].includes(cur.state)||st.pending[e.taskId]?.opId!==e.opId)fail('REVIEW_STALE','送信待ち記録が変更されました。');
   l.items[k]={...cur,state:'pending',mayHaveWritten:true,attemptCount:(cur.attemptCount??(cur.mayHaveWritten?1:0))+1,resolutionAllowed:false};
  });
 }
 async localAck(session,e,receipt,record){
  this.guard(session);
  await this.store.mutate(st=>{
   this.guard(session);const l=writableLedger(st),k=key(e.passId,e.itemIndex),cur=l.items[k];if(!cur||cur.opId!==e.opId||isPassQuarantined(st,cur))return;
   if(record&&typeof this.mergeRecord==='function')this.mergeRecord(st,record,false);
   const op=st.pending[e.taskId];if(op?.opId===e.opId)delete st.pending[e.taskId];
   l.items[k]={...cur,state:'applied',appliedRev:receipt.appliedRev,remoteOpId:receipt.opId,reason:''};
  });
 }
 async process(session,e){
  this.guard(session);
  // Durable immutable PASS-ID reservation must precede every task mutation.
  const reserved=await this.cloud.reservePass(e.passId,e.envelopeFingerprint,()=>this.alive(session));this.guard(session);
  if(reserved!==e.envelopeFingerprint){const uncertain=e.mayHaveWritten===true;return await this.setState(session,e,uncertain?'unknown':'conflict','同一PASS IDの内容が異なります。',{resolutionAllowed:!uncertain})??'unknown'}
  const existing=await this.cloud.readReceipt(e.passId,e.itemIndex,()=>this.alive(session));this.guard(session);
  if(existing!==null&&existing!==undefined){
   if(!compatible(existing,e)){const uncertain=e.mayHaveWritten===true;return await this.setState(session,e,uncertain?'unknown':'conflict','サーバー受領情報が一致しません。',{resolutionAllowed:!uncertain})??'unknown'}
   const record=await this.cloud.readTask(e.taskId,()=>this.alive(session));this.guard(session);
   if(!record||record.id!==e.taskId||record.rev<existing.appliedRev){await this.setState(session,e,'unknown','受領記録と現在のタスクが整合しません。');return 'unknown'}
   // Receipt is durable authoritative proof. Current task may have advanced.
   await this.localAck(session,e,existing,record);return 'applied';
  }
  let record=await this.cloud.readTask(e.taskId,()=>this.alive(session));this.guard(session);
  if(!hasRemoteProof(record,e)){
   const local=await this.store.read();this.guard(session);const pending=local.pending[e.taskId];
   if(!canAttempt(record,e,pending)){
    // If an earlier network action timed out and the target has subsequently
    // advanced, we cannot reconstruct history from current state only.
    const uncertain=e.state==='unknown'||e.mayHaveWritten===true||!pending;
    return await this.setState(session,e,uncertain?'unknown':'conflict',uncertain?'過去の結果が確定できません。再送せず確認を保留します。':'対象のリビジョン・出典が一致しません。',{resolutionAllowed:!uncertain})??'unknown';
   }
   await this.markAttempt(session,e);this.guard(session); // durable uncertainty marker before network
   const result=await this.cloud.writeTask(pending,()=>this.alive(session));this.guard(session);
   // A network ambiguity or stale compare result is never treated as success.
   record=result?.record??await this.cloud.readTask(e.taskId,()=>this.alive(session));this.guard(session);
   if(!hasRemoteProof(record,e)){
    const definite=result?.kind==='conflict'&&!e.mayHaveWritten&&e.state!=='unknown';
    const finalState=await this.setState(session,e,definite?'conflict':'unknown',definite?'サーバーの更新競合です。':'サーバー反映の確認が取れていません。',{resolutionAllowed:definite,soleAttempt:true});
    return ['conflict','unknown','applied'].includes(finalState)?finalState:'unknown';
   }
  }
  if(record.rev!==e.baseRev+1||typeof record.lastOp!=='string'){await this.setState(session,e,'unknown','タスクは反映済みの可能性がありますが、その後の更新により元の受領情報を確定できません。');return 'unknown'}
  const receipt=canonicalAck(e,record);
  const acknowledged=await this.cloud.ackReceipt(e.passId,e.itemIndex,receipt,()=>this.alive(session));this.guard(session);
  if(!compatible(acknowledged,e)){await this.setState(session,e,'unknown','受領記録を確認できません。');return 'unknown'}
  await this.localAck(session,e,acknowledged,record);return 'applied';
 }
 async flush(){
  if(this.running)return {busy:true};
  let session;try{session=requireSession(this.auth)}catch{return {blocked:true}}
  if(!this.alive(session))return {blocked:true};
  this.running=true;const counts={applied:0,conflict:0,unknown:0};
  try{
   const snapshot=await this.store.read();this.guard(session);
   const work=Object.values(readLedger(snapshot).items).filter(x=>['queued','pending','unknown'].includes(x.state)&&!isPassQuarantined(snapshot,x));
   for(const e of work){
    if(!this.alive(session))break;
    try{const result=await this.process(session,e);counts[['applied','conflict','unknown'].includes(result)?result:'unknown']++}
    catch(error){
     if(!this.alive(session))break;
     // Do not log raw provider error or clipboard contents.
     await this.setState(session,e,'unknown','通信または受領確認が未完了です。再接続時に照合します。');
     counts.unknown++;break;
    }
   }
   return counts;
  }finally{this.running=false}
 }
}

// Explicit keep-current choice only for a verified no-write conflict. This
// releases the local pending slot but retains an immutable registry and skipped
// audit record. Unknown/network result is never discardable here.
export async function discardPassConflict({store,auth},passId,itemIndex,{confirmed=false}={}){
 if(confirmed!==true)fail('APPROVAL_REQUIRED','現在値を保持する選択を承認してください。');
 const session=requireSession(auth);
 return store.mutate(st=>{
  requireSession(auth,session);const l=writableLedger(st),k=key(passId,itemIndex),entry=l.items[k];
  if(!entry||entry.state!=='conflict'||entry.resolutionAllowed!==true||isPassQuarantined(st,entry))fail('RESULT_UNKNOWN','確定した未反映競合のみ解除できます。');
  const op=st.pending[entry.taskId];
  if(op&&op.opId!==entry.opId)fail('REVIEW_STALE','別の送信待ち変更があります。');
  skipPassEntry(st,l,k,entry,'本人が現在の値を保持すると選択。');
  return {taskId:entry.taskId,passId,itemIndex,state:'skipped'};
 });
}

// Only a proven conflict may release its pending slot. Trash is a separate
// ordinary revision-checked edit, never a hard delete or a PASS replay.
function skipPassEntry(st,l,k,entry,reason){
 delete st.pending[entry.taskId];
 l.history.push({...clone(entry),audit:'keep-current'});
 l.items[k]={...entry,state:'skipped',resolutionAllowed:false,reason};
}
export function conflictTrashPlan(st,id,opId){
 const op=st.pending[id];
 if(!op||op.id!==id||op.opId!==opId||op.state!=='conflict')fail('REVIEW_STALE','確定した競合情報がありません。同期・再接続後に再確認してください。');
 const l=readLedger(st),p=op.pass;let k=null,entry=null;
 if(p){
  k=key(p.passId,p.itemIndex);entry=l.items[k];
  if(!entry||entry.state!=='conflict'||entry.resolutionAllowed!==true||entry.taskId!==id||entry.opId!==opId||entry.baseRev!==op.baseRev||entry.passId!==p.passId||entry.itemIndex!==p.itemIndex||!PASS.test(p.passId)||!Number.isInteger(p.itemIndex)||p.itemIndex<0||p.itemIndex>99||!HEX.test(p.envelopeFingerprint)||entry.envelopeFingerprint!==p.envelopeFingerprint||l.registry[p.passId]!==p.envelopeFingerprint||!HEX.test(p.sourceFingerprint)||entry.sourceFingerprint!==p.sourceFingerprint||!Number.isInteger(p.sourceVersion)||entry.sourceVersion!==p.sourceVersion)
   fail('RESULT_UNKNOWN','PASSの未反映を確定できません。PASS履歴で確認し、再接続後に照合してください。');
 }
 if(Object.entries(l.items).some(([other,e])=>other!==k&&e.taskId===id&&!isPassQuarantined(st,e)&&(!['applied','skipped'].includes(e.state))))fail('RESULT_UNKNOWN','このタスクに別の未解決PASSがあります。PASS履歴で確認してください。');
 const remote=st.records[id];
 if(!remote||remote.id!==id||!Number.isSafeInteger(remote.rev)||remote.rev<1||typeof remote.lastOp!=='string'||!remote.lastOp||typeof remote.title!=='string')fail('REVIEW_STALE','現在の正本タスクを確認できません。同期後に再確認してください。');
 return {id,opId,title:remote.title,clearOnly:remote.deleted===true||remote.trashed===true,needsPassSchema:remote.schemaVersion===3||op.draft?.schemaVersion===3,pass:!!p,proof:canonical({op,remote,entry})};
}
export async function resolveConflictTrash({store,auth,canStageV3,demo=false},plan,{confirmed=false}={}){
 if(confirmed!==true)fail('APPROVAL_REQUIRED','競合案の破棄とゴミ箱移動を承認してください。');
 const session=requireSession(auth);
 return store.mutate(st=>{
  requireSession(auth,session);
  if(auth.canResolve?.()!==true)fail('OWNER_REQUIRED','本人確認と初回同期・接続が必要です。');
  const fresh=conflictTrashPlan(st,plan.id,plan.opId);
  if(!equal(fresh,plan))fail('REVIEW_STALE','競合または正本が変更されました。再確認してください。');
  if(fresh.pass&&demo)fail('OWNER_REQUIRED','PASS競合の解除には本人認証が必要です。');
  if(!fresh.clearOnly&&fresh.needsPassSchema&&!demo&&canStageV3?.()!==true)fail('PASS_SCHEMA_REQUIRED','PASS対応データ規則を確認してから再試行してください。');
  const op=st.pending[fresh.id],remote=st.records[fresh.id];
  if(op.pass){const l=writableLedger(st),k=key(op.pass.passId,op.pass.itemIndex);skipPassEntry(st,l,k,l.items[k],fresh.clearOnly?'本人が未反映案のみ解除（正本はゴミ箱移動済みまたは削除済み）。':'本人が未反映案を解除し、現在の正本をゴミ箱へ移動する更新を選択。');}
  else discardConflict(st,fresh.id,fresh.opId);
  if(!fresh.clearOnly){
   const staged=stageV2(st,fresh.id,{trashed:true},false,remote.rev);
   if(!staged||staged.pass||staged.deleted||staged.draft.trashed!==true)fail('REVIEW_STALE','ゴミ箱への移動を保存できませんでした。');
   if(demo){const next=compareAndSet(remote,staged,Date.now());if(!next)fail('REVIEW_STALE','正本が変更されました。');mergeRecord(st,next);}
  }
  return {id:fresh.id,clearOnly:fresh.clearOnly};
 });
}

// Unknown is NOT a failed/no-write result. Preserve the original evidence and
// stop local automatic attempts only after a newer canonical revision proves
// that the exact original PASS's provenance survived later edits. Never ack.
export function readPassQuarantine(st){
 const q=st.passQuarantine;if(q===undefined)return {};
 if(!isObj(q))fail('LEDGER_CORRUPT','PASS隔離記録が不正です。');
 const l=readLedger(st);for(const [k,v] of Object.entries(q)){
  const e=v?.entry,o=v?.op,r=v?.remote,cur=l.items[k];
  if(!isObj(v)||!Number.isSafeInteger(v.at)||!e||!o||!r||!cur||k!==key(e.passId,e.itemIndex)||cur.opId!==e.opId||cur.taskId!==e.taskId||e.state!=='unknown'||o.opId!==e.opId||o.id!==e.taskId||r.id!==e.taskId||r.rev<=e.baseRev+1||!hasRemoteProof(r,e))fail('LEDGER_CORRUPT','PASS隔離証拠の対応が不正です。');
  const p=o.pass;
  if(e.resolutionAllowed===true||e.mayHaveWritten!==true||o.attempted!==true||o.state!=='pending'||o.baseRev!==e.baseRev||!p||p.passId!==e.passId||p.itemIndex!==e.itemIndex||p.envelopeFingerprint!==e.envelopeFingerprint||p.sourceFingerprint!==e.sourceFingerprint||p.sourceVersion!==e.sourceVersion||cur.baseRev!==e.baseRev||cur.passId!==e.passId||cur.itemIndex!==e.itemIndex||cur.envelopeFingerprint!==e.envelopeFingerprint||cur.sourceFingerprint!==e.sourceFingerprint||cur.sourceVersion!==e.sourceVersion||cur.source!==e.source||cur.externalId!==e.externalId||!['unknown','applied'].includes(cur.state)||l.registry[e.passId]!==e.envelopeFingerprint||!hasRemoteProof({...o.draft,id:e.taskId,rev:e.baseRev+1},e))fail('LEDGER_CORRUPT','PASS隔離証拠の照合に失敗しました。');
 }return q;
}
export function isPassQuarantined(st,e){return own(readPassQuarantine(st),key(e.passId,e.itemIndex));}
export function quarantinePassPlan(st,passId,itemIndex){
 const l=readLedger(st),k=key(passId,itemIndex),e=l.items[k];
 if(!e||e.state!=='unknown'||e.resolutionAllowed===true||e.mayHaveWritten!==true||isPassQuarantined(st,e))fail('RESULT_UNKNOWN','隔離対象は未確定の送信試行のみです。');
 const o=st.pending[e.taskId],p=o?.pass,r=st.records[e.taskId];
 if(!p||o.state!=='pending'||o.attempted!==true||o.id!==e.taskId||o.opId!==e.opId||o.baseRev!==e.baseRev||!Number.isSafeInteger(e.baseRev)||e.baseRev<0||!Number.isInteger(itemIndex)||itemIndex<0||itemIndex>99||!PASS.test(passId)||e.passId!==passId||e.itemIndex!==itemIndex||p.passId!==passId||p.itemIndex!==itemIndex||!HEX.test(p.envelopeFingerprint)||e.envelopeFingerprint!==p.envelopeFingerprint||l.registry[passId]!==p.envelopeFingerprint||!HEX.test(p.sourceFingerprint)||e.sourceFingerprint!==p.sourceFingerprint||!Number.isInteger(p.sourceVersion)||e.sourceVersion!==p.sourceVersion||!hasRemoteProof({...o.draft,id:e.taskId,rev:e.baseRev+1},e))fail('REVIEW_STALE','元の送信案とPASS台帳が一致しません。');
 if(!r||!Number.isSafeInteger(r.rev)||r.rev<=e.baseRev+1||typeof r.lastOp!=='string'||!r.lastOp||!hasRemoteProof(r,e))fail('RESULT_UNKNOWN','同じPASS出典を保持した新しい正本を確認できません。再接続による照合を継続してください。');
 return {passId,itemIndex,taskId:e.taskId,title:r.title,baseRev:e.baseRev,remoteRev:r.rev,proof:canonical({e,o,r})};
}
export async function quarantineUnknownPass({store,auth},plan,{confirmed=false}={}){
 if(confirmed!==true)fail('APPROVAL_REQUIRED','未確定PASSの隔離を本人が承認してください。');
 const session=requireSession(auth);
 return store.mutate(st=>{
  requireSession(auth,session);if(auth.canResolve?.()!==true)fail('OWNER_REQUIRED','本人確認と初回同期・接続が必要です。');
  const fresh=quarantinePassPlan(st,plan.passId,plan.itemIndex);if(!equal(fresh,plan))fail('REVIEW_STALE','PASSまたは正本が更新されました。再確認してください。');
  const k=key(fresh.passId,fresh.itemIndex),l=writableLedger(st),e=l.items[k];
  if(st.passQuarantine===undefined)st.passQuarantine={};
  st.passQuarantine[k]={at:Date.now(),entry:clone(e),op:clone(st.pending[e.taskId]),remote:clone(st.records[e.taskId])};
  delete st.pending[e.taskId];readPassQuarantine(st);
  // Keep receipt untouched in unknown; no cloud writes or new receipts here.
  return {taskId:e.taskId,state:'unknown',quarantined:true};
 });
}
