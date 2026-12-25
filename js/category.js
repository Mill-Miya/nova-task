import {uid,mergeRecord,claimPending,compareAndSet,markConflict,discardConflict,assertConflictRemote} from './model.js';
// Backward-compatible local extensions: absence means not yet initialized; malformed metadata is not discarded.
export function categoryState(state){
 for(const key of ['categoryRecords','categoryPending']){if(state[key]===undefined)state[key]={};if(!state[key]||typeof state[key]!=='object'||Array.isArray(state[key]))throw Error('カテゴリ保存データの形式が不正です。');}
 if(state.categoryCursor===undefined)state.categoryCursor=0;if(!Number.isFinite(state.categoryCursor)||state.categoryCursor<0)throw Error('カテゴリ同期位置が不正です。');
 return {get records(){return state.categoryRecords;},get pending(){return state.categoryPending;},get cursor(){return state.categoryCursor;},set cursor(v){state.categoryCursor=v;}};
}
export function cleanCategory(d){const name=String(d.name??'').trim(),color=String(d.color??'#70cfff'),order=Number(d.order??0);if(!name||name.length>60||!/^#[0-9a-fA-F]{6}$/.test(color)||!Number.isSafeInteger(order)||order<0)throw Error('カテゴリの名前・色・順序が不正です。');return {name,color,order};}
export function activeCategories(state){const c=categoryState(state),merged={...c.records};for(const [id,op] of Object.entries(c.pending))if(op.state==='pending')merged[id]={...op.draft,id,rev:op.baseRev,deleted:op.deleted,_pending:true,_pendingOpId:op.opId,_pendingEditable:op.attempted===false};return Object.values(merged).filter(v=>!v.deleted).sort((a,b)=>a.order-b.order||a.name.localeCompare(b.name)||a.id.localeCompare(b.id));}
export function stageCategory(state,id,draft,deleted=false,baseRev=0,expectedPendingOpId=null){
 if(['__proto__','constructor','prototype'].includes(id)||!/^[a-zA-Z0-9_-]{1,80}$/.test(id)||!Number.isSafeInteger(baseRev)||baseRev<0)throw Error('カテゴリIDまたは版が不正です。');const c=categoryState(state),old=c.records[id],prior=c.pending[id],next=cleanCategory(draft);
 if(prior){if(prior.opId!==expectedPendingOpId||prior.attempted!==false||prior.state!=='pending'||prior.deleted||prior.baseRev!==baseRev)throw Error('カテゴリの変更が送信中、または別画面で更新されました。');if(deleted&&baseRev===0&&!old){delete c.pending[id];return null;}const op={...prior,opId:uid(),draft:next,deleted:!!deleted};c.pending[id]=op;return op;}
 if(expectedPendingOpId||(old?.rev??0)!==baseRev||old?.deleted)throw Error('カテゴリが別画面で更新されました。');const op={id,opId:uid(),baseRev,draft:next,deleted:!!deleted,state:'pending',attempted:false};c.pending[id]=op;return op;
}
export const compareAndSetCategory=compareAndSet;
export function claimCategoryPending(state,id,opId){return claimPending(categoryState(state),id,opId);}
export function mergeCategoryRecord(state,t,advance=false){if(!t||typeof t.name!=='string'||!/^#[0-9a-fA-F]{6}$/.test(t.color??'')||!Number.isSafeInteger(t.order)||t.order<0)throw Error('カテゴリの受信データが不正です。');mergeRecord(categoryState(state),t,advance);}
export function markCategoryConflict(state,op,remote,reason){markConflict(categoryState(state),op,remote,reason);}
export function discardCategoryConflict(state,id,opId){discardConflict(categoryState(state),id,opId);}
export function retryCategoryConflict(state,id,opId,duplicate=false,expectedRemote=null){const c=categoryState(state),op=c.pending[id],old=c.records[id];if(!op||op.opId!==opId||op.state!=='conflict')throw Error('競合情報が更新されました。');if(!duplicate&&(!old||old.deleted))throw Error('削除済みカテゴリはコピーしてください。');if(!duplicate)assertConflictRemote(old,expectedRemote);delete c.pending[id];return stageCategory(state,duplicate?uid():id,op.draft,duplicate?false:op.deleted,duplicate?0:old.rev);}
