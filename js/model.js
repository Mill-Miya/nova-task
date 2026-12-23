export const STATUSES=['Backlog','To Do','Doing','Waiting','Done'];
export const PRIORITIES=['P0','P1','P2','P3'];
export const uid=()=>crypto.randomUUID();
export function cleanDraft(d) {
 const x={title:String(d.title??'').trim(),notes:String(d.notes??'').trim(),status:d.status??'Backlog',priority:d.priority??'P2',due:String(d.due??''),category:String(d.category??'未分類').trim()||'未分類',tags:[...new Set(String(d.tags??'').split(/[、,]/).map(x=>x.trim()).filter(Boolean))].join(', ')};
 if(!x.title||x.title.length>120||x.notes.length>2000||x.category.length>60||x.tags.length>240||!STATUSES.includes(x.status)||!PRIORITIES.includes(x.priority)||!validDue(x.due)) throw Error('入力を確認してください（タイトル必須、各文字数・日付の制限あり）');
 return x;
}
function validDue(s){if(!s)return true;if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+'T00:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===s;}
export const blankState=()=>({records:{},pending:{},cursor:0});
// Never silently replace corrupt persisted data with an empty account.
export function checkedState(value){if(value===undefined)return blankState();if(!value||typeof value!=='object'||!value.records||typeof value.records!=='object'||Array.isArray(value.records)||!value.pending||typeof value.pending!=='object'||Array.isArray(value.pending)||!Number.isFinite(value.cursor)||value.cursor<0)throw Error('保存データの形式が不正です。上書きは行いません。');return value;}
export function activeTasks(state){
 const merged={...state.records};for(const [id,op] of Object.entries(state.pending))if(op.state==='pending')merged[id]={...op.draft,id,rev:op.baseRev,deleted:op.deleted,_pending:true};
 return Object.values(merged).filter(t=>!t.deleted).sort((a,b)=>a.priority.localeCompare(b.priority)||(a.due||'9999').localeCompare(b.due||'9999')||a.title.localeCompare(b.title));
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
 if(state.pending[t.id]?.opId===t.lastOp)delete state.pending[t.id];
 if(advance)state.cursor=Math.max(state.cursor,t.updatedAt);
}
export function markConflict(state,op,remote,reason) {
 if(remote)mergeRecord(state,remote,false);
 if(state.pending[op.id]?.opId!==op.opId)return;
 state.pending[op.id]={...op,state:'conflict',reason};
}
export function discardConflict(state,id,opId){const op=state.pending[id];if(op?.state==='conflict'&&op.opId===opId)delete state.pending[id];else throw Error('競合情報が更新されました。');}
export function retryConflict(state,id,opId,duplicate=false) {
 const op=state.pending[id];if(op?.state!=='conflict'||op.opId!==opId)throw Error('競合情報が更新されました。');
 const old=state.records[id];
 if(duplicate){delete state.pending[id];return stage(state,uid(),op.draft,false,0);}
 if(!old||old.deleted)throw Error('対象は削除済みです。コピーとして保存してください。');
 delete state.pending[id];return stage(state,id,op.draft,op.deleted,old.rev);
}
export function stats(tasks,today){
 const open=tasks.filter(t=>t.status!=='Done');
 return {open:open.length,doing:open.filter(t=>t.status==='Doing').length,urgent:open.filter(t=>t.priority==='P0'||t.priority==='P1').length,overdue:open.filter(t=>t.due&&t.due<today).length,done:tasks.length-open.length};
}
