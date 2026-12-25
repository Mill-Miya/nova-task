// Local-only data exchange UI. No direct Firebase, network, AI calls or implicit execution.
import * as pass from './pass.js';
import {ledgerSnapshot,readLedger,readPassQuarantine,quarantinePassPlan} from './pass-ledger.js';
import * as backup from './backup.js';
const $=id=>document.getElementById(id),node=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=text;return x;};
const list=x=>Array.isArray(x)?x:Object.values(x??{});
const messages={create:'新規',update:'更新',duplicate:'重複',conflict:'競合',pending:'送信待ち',stale:'旧版',unsupported:'未対応',deleted:'削除済み','deleted-record':'永久削除記録','duplicate-external':'外部ID重複','recover-copy':'別コピー検討',skip:'対象外'};
const summary=counts=>Object.entries(counts).map(([k,n])=>(messages[k]??k)+' '+n+'件').join(' / ');
function rowCheck(label,checked,disabled,onChange){const box=node('label','check-line'),check=node('input');check.type='checkbox';check.checked=checked;check.disabled=disabled;check.onchange=()=>onChange(check.checked);box.append(check,node('span','',label));return box;}
function details(label,value){const d=node('details'),s=node('summary','',label),p=node('pre','',JSON.stringify(value,null,2));d.append(s,p);return d;}
function download(text,name,type){const url=URL.createObjectURL(new Blob([text],{type}));const a=node('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function copy(text,output,status){try{await navigator.clipboard.writeText(text);status.textContent='コピーしました。送信はしていません。';}catch{output.focus();output.select();status.textContent='選択した内容を手動でコピーしてください。';}}
function options(select,values){const old=select.value;select.replaceChildren(...values.map(v=>{const o=node('option','',v);o.value=v;return o;}));if(values.includes(old))select.value=old;}
function portable(state){
 const snap=ledgerSnapshot(state);
 const names=new Map(list(state.categoryRecords).filter(x=>x&&!x.deleted).map(c=>[c.id,c.name]));
 for(const r of snap.tasks){const original=state.records[r.id];if(names.has(original?.categoryId))r.category=names.get(original.categoryId);if(snap.pendingIds.includes(r.id))r.pending=true;}
 return snap;
}
// Pending creations have no authoritative revision and do not appear among
// synced records. Broad/delta exports must not silently claim completeness.
export function pendingNewExportGuard(state,scope){
 const count=Object.values(state.pending??{}).filter(o=>o&&o.baseRev===0&&!state.records?.[o.id]).length;
 if(count&&scope!=='selected')throw Error('未同期の新規タスク '+count+' 件があります。同期完了後に出力してください（個別選択で同期済みタスクのみ出力可能）。');
 return count?' 未同期の新規タスク '+count+' 件は対象外です。':'';
}
// A slow File.text() must never replace a newer selection, manual edit or session.
export function createLatestBackupReader({session,clear,write,error,maxBytes}){
 let generation=0;
 function invalidate(){generation++;}
 async function read(file){
  const token=++generation,g=session(),current=()=>token===generation&&g===session();
  clear();
  if(!file)return;
  if(file.size>maxBytes){if(current())error('ファイルが大きすぎます。');return;}
  try{const text=await file.text();if(current())write(text);}
  catch(e){if(current())error(e instanceof Error?e.message:String(e));}
 }
 return {read,invalidate};
}
export function setupTransferUI({read,session,restore,applyPass=null,passReady=()=>false,previewPass=null,discardPass=null,quarantinePass=null}){
 let passReview=null,passChecked=new Set(),passBatches=[],restoreReview=null,restoreSelected=new Set(),restoreCategorySelected=new Set(),restoreIndex=0,pickIndex=0,pickTasks=[],pickSelected=new Set(),backupDocument='',backupName='',backupMime='',lastSession=session();
 const PAGE=50;let historyPage=0,historySeq=0;
 const resetPass=()=>{passReview=null;passChecked.clear();$('passRows').replaceChildren();$('passApply').disabled=true;$('passSelectAll').hidden=true;$('passStatus').textContent='';};
 const resetRestore=()=>{restoreReview=null;restoreSelected.clear();restoreCategorySelected.clear();restoreIndex=0;$('restoreRows').replaceChildren();$('restoreNav').hidden=true;$('restoreSelectAll').hidden=true;$('restoreApply').disabled=true;$('restoreStatus').textContent='';};
 const clear=()=>{historyPage=0;historySeq++;backupReader.invalidate();resetPass();resetRestore();passBatches=[];pickTasks=[];pickSelected.clear();pickIndex=0;backupDocument='';backupName='';backupMime='';for(const id of ['passInput','passOutput','backupOutput','restoreInput','backupFile'])$(id).value='';for(const id of ['passExportStatus','backupExportStatus','passPickPage','restorePage'])$(id).textContent='';$('passPickList').replaceChildren();$('passBatch').replaceChildren();$('passHistory').replaceChildren();$('passExportCat').replaceChildren();$('passBatchWrap').hidden=true;for(const id of ['passCopy','passDownload','backupDownload'])$(id).disabled=true;lastSession=session();};
 const checkSession=()=>{if(lastSession!==session())throw Error('セッションが変わりました。再度確認してください。');};
 const ready=()=>typeof applyPass==='function'&&passReady()===true;function refreshReady(){ $('passApplyInfo').textContent=ready()?'反映前に最新の状態を再確認し、承認された変更だけ送信待ちとして保存します。':'解析・差分プレビューのみ利用可能。PASS受領記録・本人限定データ規則の検証が完了するまで反映操作を停止しています。';updatePassButton();}refreshReady();
 function drawPass(){if(!passReview)return;$('passStatus').textContent=summary(passReview.counts)+' / 発行元 '+passReview.pass.issuer+' / '+passReview.pass.passId+'。現在端末にある記録による暫定判定です。';
 $('passRows').replaceChildren(...passReview.rows.map(r=>{const row=node('div','transfer-row');const title=r.command?.task?.title??r.externalId;row.append(rowCheck((messages[r.status]??r.status)+' · '+title,passChecked.has(r.index),!r.eligible,checked=>{checked?passChecked.add(r.index):passChecked.delete(r.index);updatePassButton();}));row.append(node('p','',r.source+' / '+r.externalId+(r.reason?' · '+r.reason:'')));if(r.changes)row.append(details('変更差分を表示',r.changes));return row;}));$('passSelectAll').hidden=!passReview.rows.some(r=>r.eligible);updatePassButton();}
 function updatePassButton(){$('passApply').disabled=!ready()||!passChecked.size;}
 $('passInput').oninput=resetPass;$('passPreview').onclick=async()=>{resetPass();const g=session(),input=$('passInput').value;
 try{checkSession();const review=previewPass?await previewPass(input):await pass.planImport(input,ledgerSnapshot(await read()));if(g!==session()||input!==$('passInput').value)return;passReview=review;drawPass();}
 catch(e){if(g===session())$('passStatus').textContent=e.message;}};
 $('passSelectAll').onclick=()=>{if(!passReview)return;passChecked=new Set(passReview.rows.filter(r=>r.eligible).map(r=>r.index));drawPass();};
 $('passApply').onclick=async()=>{if(!ready()||!passReview||!passChecked.size)return;const review=passReview,selection=[...passChecked],g=session();if(!confirm(selection.length+'件の選択済み変更を登録しますか？'))return;
 try{checkSession();$('passApply').disabled=true;const result=await applyPass(review,selection);if(g!==session())return;resetPass();$('passStatus').textContent='選択 '+result.count+' 件を送信待ちに保存しました。同期・競合の状態を確認してください。';history();}
 catch(e){if(g===session()){$('passStatus').textContent=e.message;updatePassButton();}}};
 function drawPicker(){const items=pickTasks.slice(pickIndex*PAGE,(pickIndex+1)*PAGE);$('passPickList').replaceChildren(...items.map(t=>{const row=rowCheck(t.title+' · '+t.category+(t.pending?'（未同期）':''),pickSelected.has(t.id),!!t.pending,checked=>{checked?pickSelected.add(t.id):pickSelected.delete(t.id);});row.classList.add('transfer-pick');return row;}));$('passPickPage').textContent=(pickIndex+1)+' / '+Math.max(1,Math.ceil(pickTasks.length/PAGE))+' ページ · 選択 '+pickSelected.size+' 件';$('passPickPrev').disabled=pickIndex===0;$('passPickNext').disabled=(pickIndex+1)*PAGE>=pickTasks.length;}
 async function prepareExportOptions(){const g=session();try{checkSession();const snap=portable(await read());if(g!==session())return;pickTasks=snap.tasks.filter(t=>!t.deleted&&!t.trashed);pickSelected=new Set([...pickSelected].filter(id=>pickTasks.some(t=>t.id===id&&!t.pending)));options($('passExportCat'),[...new Set(pickTasks.map(t=>t.category))].sort());pickIndex=Math.min(pickIndex,Math.max(0,Math.ceil(pickTasks.length/PAGE)-1));drawPicker();}catch(e){if(g===session())$('passExportStatus').textContent=e.message;}}
 const scopeControls=()=>{const s=$('passExportScope').value;for(const [id,visible] of [['passPickList',s==='selected'],['passPickNav',s==='selected'],['passExportCatWrap',s==='category'],['passDueFromWrap',s==='due'],['passDueToWrap',s==='due'],['passDeltaWrap',s==='delta']])$(id).hidden=!visible;if(s==='selected'||s==='category')prepareExportOptions();};
 $('passExportScope').onchange=scopeControls;$('passPickPrev').onclick=()=>{if(pickIndex>0){pickIndex--;drawPicker();}};$('passPickNext').onclick=()=>{if((pickIndex+1)*PAGE<pickTasks.length){pickIndex++;drawPicker();}};
 function exportFilter(){const scope=$('passExportScope').value,filter={includeArchived:$('passIncludeArchived').checked};if(scope==='incomplete')filter.incomplete=true;if(scope==='selected'){if(!pickSelected.size)throw Error('個別選択するタスクを選んでください。');filter.ids=[...pickSelected];}if(scope==='category'){if(!$('passExportCat').value)throw Error('カテゴリを選んでください。');filter.category=$('passExportCat').value;}if(scope==='due'){filter.dueFrom=$('passDueFrom').value;filter.dueTo=$('passDueTo').value;if(!filter.dueFrom&&!filter.dueTo||filter.dueFrom&&filter.dueTo&&filter.dueFrom>filter.dueTo)throw Error('期限範囲を確認してください。');}if(scope==='delta'){const dt=Date.parse($('passDeltaFrom').value);if(!Number.isFinite(dt))throw Error('更新日時を指定してください。');filter.updatedSince=dt;}return filter;}
 function displayBatch(){const index=Number($('passBatch').value)||0,p=passBatches[index];$('passOutput').value=p?pass.stringifyPass(p):'';$('passCopy').disabled=!p;$('passDownload').disabled=!p;}
 $('passExport').onclick=async()=>{const g=session();try{checkSession();const filter=exportFilter(),recipient=$('passRecipient').value,selectedScope=$('passExportScope').value,raw=await read();if(g!==session())return;const exclusion=pendingNewExportGuard(raw,selectedScope),snap=portable(raw);let meta;if(selectedScope==='progress'){const visible=snap.tasks.filter(t=>!t.deleted&&!t.trashed&&(!t.archived||filter.includeArchived));const counts=Object.fromEntries(['Backlog','To Do','Doing','Waiting','Done'].map(s=>[s,visible.filter(t=>t.status===s).length]));meta={summary:'全 '+visible.length+'件 / '+Object.entries(counts).map(([s,n])=>s+' '+n).join(' / ')};}passBatches=pass.exportPassBatches(snap.tasks,{recipient,filter,meta});$('passBatch').replaceChildren(...passBatches.map((p,i)=>{const o=node('option','',(i+1)+' / '+passBatches.length+' · '+p.payload.items.length+'件');o.value=String(i);return o;}));$('passBatchWrap').hidden=passBatches.length<2;displayBatch();$('passExportStatus').textContent=passBatches.length+'バッチを生成しました。各バッチを確認して個別にコピーまたは保存してください。'+exclusion;}catch(e){if(g===session()){passBatches=[];displayBatch();$('passBatchWrap').hidden=true;$('passExportStatus').textContent=e.message;}}};
 $('passBatch').onchange=displayBatch;$('passCopy').onclick=()=>{if($('passOutput').value)copy($('passOutput').value,$('passOutput'),$('passExportStatus'));};$('passDownload').onclick=()=>{const p=passBatches[Number($('passBatch').value)||0];if(p)download(pass.stringifyPass(p),p.passId+'.json','application/json');};
 function adapter(s){if(ready()||Object.values(s?.records??{}).some(t=>t.schemaVersion===3)||Object.values(s?.pending??{}).some(t=>t.draft?.schemaVersion===3))return backup.v3Adapter??backup.makePassBackupAdapter({relatedUrlsStorage:'json-string',allowProvenanceRestore:false});return backup.defaultAdapter;}
 $('backupPreview').onclick=async()=>{const g=session(),format=$('backupFormat').value;try{checkSession();const s=await read();if(g!==session())return;const a=adapter(s),data=backup.makeBackup(s,{adapter:a,includePending:format==='json'&&$('backupIncludePending').checked});backupDocument=format==='json'?backup.stringifyBackup(data,{adapter:a}):format==='csv'?backup.exportCSV(data,{adapter:a}):backup.exportMarkdown(data,{adapter:a});backupName='NOVA-Task-backup-'+new Date().toISOString().slice(0,10)+'.'+format;backupMime=format==='json'?'application/json':format==='csv'?'text/csv;charset=utf-8':'text/markdown;charset=utf-8';$('backupOutput').value=backupDocument;$('backupDownload').disabled=false;$('backupExportStatus').textContent='同期済み '+data.tasks.length+'件 / 未送信 '+data.pending.length+'件。PASS隔離証拠 '+(data.passQuarantine?.length??0)+'件（JSONで保全）。確認後に保存してください。';}
 catch(e){if(g===session()){backupDocument='';$('backupOutput').value='';$('backupDownload').disabled=true;$('backupExportStatus').textContent=e.message;}}};
 $('backupDownload').onclick=()=>{if(backupDocument)download(backupDocument,backupName,backupMime);};
 const backupReader=createLatestBackupReader({session,clear:()=>{resetRestore();$('restoreInput').value='';},write:text=>{$('restoreInput').value=text;},error:text=>{$('restoreStatus').textContent=text;},maxBytes:backup.LIMITS.bytes});
 $('restoreInput').oninput=()=>{backupReader.invalidate();resetRestore();};$('backupFile').onchange=()=>backupReader.read($('backupFile').files?.[0]);
 function drawRestore(){if(!restoreReview)return;const rows=[...restoreReview.entries,...restoreReview.categoryEntries],visible=rows.slice(restoreIndex*PAGE,(restoreIndex+1)*PAGE);
 $('restoreStatus').textContent='タスク: '+summary(restoreReview.counts)+' / カテゴリ: '+summary(restoreReview.categoryCounts)+'。PASS受領・隔離記録は監査用で復元しません。隔離証拠 '+(restoreReview.quarantineSnapshots?.length??0)+'件。';
 $('restoreRows').replaceChildren(...visible.map(r=>{const cat=r.kind.startsWith('category'),set=cat?restoreCategorySelected:restoreSelected,label=r.incoming.draft.title??r.incoming.draft.name??r.id;const row=node('div','transfer-row');row.append(rowCheck((cat?'カテゴリ · ':'')+(messages[r.action]??r.action)+' · '+label,set.has(r.key),!r.selectable,checked=>{checked?set.add(r.key):set.delete(r.key);updateRestoreButton();}));row.append(node('p','',r.reason+' / '+r.kind+' / 元版 '+r.sourceRev));row.append(details('現在と復元候補を比較',{current:r.current?.draft??null,incoming:r.incoming.draft}));return row;}));
 $('restorePage').textContent=(restoreIndex+1)+' / '+Math.max(1,Math.ceil(rows.length/PAGE))+' ページ';$('restoreNav').hidden=rows.length<=PAGE;$('restorePrev').disabled=restoreIndex===0;$('restoreNext').disabled=(restoreIndex+1)*PAGE>=rows.length;$('restoreSelectAll').hidden=!restoreReview.defaultSelected.length&&!restoreReview.defaultCategorySelected.length;updateRestoreButton();}
 function updateRestoreButton(){$('restoreApply').disabled=!restoreSelected.size&&!restoreCategorySelected.size;$('restoreApply').textContent='選択 '+(restoreSelected.size+restoreCategorySelected.size)+'件を承認・復元';}
 $('restorePrev').onclick=()=>{restoreIndex=Math.max(0,restoreIndex-1);drawRestore();};$('restoreNext').onclick=()=>{restoreIndex++;drawRestore();};$('restoreSelectAll').onclick=()=>{restoreSelected=new Set(restoreReview?.defaultSelected??[]);restoreCategorySelected=new Set(restoreReview?.defaultCategorySelected??[]);drawRestore();};
 $('restorePreview').onclick=async()=>{resetRestore();const g=session(),raw=$('restoreInput').value;try{checkSession();const s=await read();if(g!==session()||raw!==$('restoreInput').value)return;const restoreAdapter=backup.v3Adapter??backup.defaultAdapter;restoreReview=backup.planRestore(raw,s,{adapter:restoreAdapter});restoreReview.adapter=restoreAdapter;drawRestore();}catch(e){if(g===session())$('restoreStatus').textContent=e.message;}};
 $('restoreApply').onclick=async()=>{if(!restoreReview||!restoreSelected.size&&!restoreCategorySelected.size)return;const g=session(),plan=restoreReview,selection={taskKeys:[...restoreSelected],categoryKeys:[...restoreCategorySelected]};if(!confirm('選択された '+(selection.taskKeys.length+selection.categoryKeys.length)+' 件を復元しますか？ 最新データとの競合を再確認します。'))return;try{checkSession();$('restoreApply').disabled=true;const count=await restore(plan,selection,{adapter:plan.adapter??backup.defaultAdapter});if(g!==session())return;resetRestore();$('restoreStatus').textContent=count+'件の復元変更を端末内に反映しました。クラウド同期状態は別途確認してください。';}
 catch(e){if(g===session()){$('restoreStatus').textContent=e.message;updateRestoreButton();}}};
 async function history(){const g=session(),seq=++historySeq;try{
  const s=await read();if(g!==session()||seq!==historySeq)return;const ledger=readLedger(s),q=readPassQuarantine(s);
  const unresolved=r=>!q[r.passId+':'+r.itemIndex]&&['conflict','unknown','pending','queued','failed'].includes(r.state);
  const receipts=Object.values(ledger.items).reverse().sort((a,b)=>Number(unresolved(b))-Number(unresolved(a)));const pages=Math.max(1,Math.ceil(receipts.length/PAGE));historyPage=Math.min(historyPage,pages-1);
  const rows=receipts.slice(historyPage*PAGE,(historyPage+1)*PAGE).map(r=>{
   const isolated=q[r.passId+':'+r.itemIndex],row=node('div','transfer-row'),label=isolated?'隔離済み（元結果は未確定）':({queued:'送信待ち',pending:'送信待ち',applied:'適用済み',conflict:'競合',failed:'失敗',unknown:'結果未確定',skipped:'見送り'}[r.state]??r.state);
   row.append(node('strong','',r.passId+' / 項目 '+(r.itemIndex+1)+' · '+label),node('p','',r.source+' / '+r.externalId+(r.reason?' · '+r.reason:'')));
   if(isolated){row.append(node('p','','元PASSは再送せず証拠を保存しました。正本の通常操作は可能です。端末データ消去前にJSONバックアップを保存してください。'),details('隔離時の元案・正本・台帳（監査用）',isolated));}
   else if(r.state==='conflict'&&r.resolutionAllowed===true&&discardPass){const b=node('button','secondary','クラウド優先（この変更を見送る）');b.type='button';b.onclick=async()=>{if(g!==session()||!confirm('現在のクラウド内容を維持し、この端末の未適用案だけを見送りますか？'))return;try{await discardPass(r.passId,r.itemIndex);if(g===session())history();}catch(e){if(g===session())$('passStatus').textContent=e.message;}};row.append(b);}
   else if(r.state==='unknown'){
    row.append(node('p','','結果が確定できないため再送・破棄はできません。再接続で照合を試みます。'));
    if(quarantinePass)try{const plan=quarantinePassPlan(s,r.passId,r.itemIndex),b=node('button','secondary','証拠を保全して通常操作を復旧');b.type='button';b.onclick=async()=>{if(g!==session()||!confirm('「'+plan.title+'」の正本は元版より新しく、同じPASS出典を保持しています。ただし元の受領結果は未確定です。元案・版・受領記録を端末に隔離保存し、このPASSの再送を停止して正本の通常操作を復旧しますか？'))return;try{await quarantinePass(plan);if(g===session()){$('passStatus').textContent='元結果は未確定のまま隔離保存しました。現在の正本を操作できます。';history();}}catch(e){if(g===session())$('passStatus').textContent=e.message;}};row.append(b);}catch{row.append(node('p','','隔離条件未達：同じ出典を保持した後続の正本を確認できるまで保留。'));}
   }
   return row;
  });
  const nav=node('div','actions'),prev=node('button','secondary','前へ'),next=node('button','secondary','次へ');prev.type=next.type='button';prev.disabled=historyPage===0;next.disabled=historyPage+1>=pages;prev.onclick=()=>{historyPage=Math.max(0,historyPage-1);history();};next.onclick=()=>{historyPage++;history();};nav.append(prev,node('span','',String(historyPage+1)+' / '+pages+' ページ · '+receipts.length+'件（未解決を優先）'),next);
  $('passHistory').replaceChildren(...(receipts.length?[nav,...rows]:[node('p','','取込履歴なし')]));
  const past=ledger.history??[];if(past.length){const d=node('details'),head=node('summary','','過去の記録（監査用） '+past.length+'件');d.append(head);for(const r of past.slice(-30).reverse())d.append(node('p','',r.passId+' / 項目 '+(r.itemIndex+1)+' · '+r.state+' · '+(r.audit??'')));if(past.length>30)d.append(node('p','','最新30件のみ表示。JSONバックアップに全記録を保持します。'));$('passHistory').append(d);}
 }catch(e){if(g===session()&&seq===historySeq)$('passHistory').replaceChildren(node('p','',e.message));}}

 function open(){if(lastSession!==session())clear();scopeControls();prepareExportOptions();refreshReady();history();}
 return {clear,open,refreshReady,history};
}
