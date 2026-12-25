// Firebase adapter with injected SDK functions; no requests outside current owner/session.
const PASS=/^NOVA-PASS-[A-F0-9]{12}$/,DIGEST=/^[a-f0-9]{64}$/,UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function createPassTransport({db,ownerUid,ref,get,runTransaction,withTarget,serverTimestamp,compareAndSet,canSync,onDenied}){
 const guard=alive=>{if(!ownerUid||canSync()!==true||alive()!==true)throw Error('PASS同期条件を満たしません。');};
 const path=(...parts)=>ref(db,['users',ownerUid,...parts].join('/'));const passId=v=>{if(!PASS.test(v))throw Error('PASS ID不正');return v;};const taskId=v=>{if(!UUID.test(v))throw Error('タスクID不正');return v;};const index=v=>{if(!Number.isInteger(v)||v<0||v>99)throw Error('項目番号不正');return String(v);};
 async function io(alive,fn){guard(alive);try{const x=await fn();guard(alive);return x;}catch(e){if(/permission.denied|permission_denied|permission-denied/i.test(String(e.code??e.message)))onDenied?.(e);throw e;}}
 const read=(p,alive)=>io(alive,async()=>{const v=await get(p);return v.val();});
 const txn=(p,alive,fn,scoped=false)=>io(alive,()=>{const run=()=>runTransaction(p,current=>{if(canSync()!==true||alive()!==true)return undefined;return fn(current);},{applyLocally:false});return scoped&&withTarget?withTarget(p,alive,run):run();});
 return {
  async reservePass(id,fp,alive){if(!DIGEST.test(fp))throw Error('PASSダイジェスト不正');const p=path('passReceipts',passId(id),'envelopeFingerprint');const existing=await read(p,alive);if(existing!==null)return existing;await txn(p,alive,cur=>cur===null?fp:undefined);return read(p,alive);},
  readReceipt(id,i,alive){return read(path('passReceipts',passId(id),'items',index(i)),alive);},
  readTask(id,alive){return read(path('tasks',taskId(id)),alive);},
  async writeTask(op,alive){if(!op?.pass||op.draft?.schemaVersion!==3)throw Error('PASSタスク保存規格不正');const p=path('tasks',taskId(op.id));if(!withTarget)await read(p,alive);const result=await txn(p,alive,cur=>cur?.lastOp===op.opId?undefined:compareAndSet(cur,op,serverTimestamp()),true);const record=await read(p,alive);if(!result.committed&&record?.lastOp!==op.opId&&(record?.rev??0)===op.baseRev&&!record?.deleted)throw Error('PASSタスクの送信結果未確定。クラウドの版は一致しています。');return {kind:result.committed||record?.lastOp===op.opId?'ack':'conflict',record};},
  async ackReceipt(id,i,receipt,alive){const p=path('passReceipts',passId(id),'items',index(i));const existing=await read(p,alive);if(existing!==null)return existing;await txn(p,alive,cur=>cur===null?receipt:undefined);return read(p,alive);}
 };
}
