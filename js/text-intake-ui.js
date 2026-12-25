import {parseTaskText} from './text-intake.js';
import {categoryEntries,cleanDraft,upgradeDraft,editorCategorySnapshot,resolveEditorCategory} from './model.js';
import {operationGate,newTaskStatus} from './ui-helpers.js';

// A memo is input data, never executable. Matching deliberately ignores category
// and time: the same title on the same date deserves review, not another task.
export function intakeKey(task){
 const title=String(task?.title??'').normalize('NFKC').replace(/\s+/gu,' ').trim().toLocaleLowerCase('ja');
 return title?JSON.stringify([title,String(task?.due??'')]):null;
}
export function intakeKnownKeys(state){
 const keys=new Set(),add=t=>{const k=intakeKey(t);if(k)keys.add(k);};
 for(const t of Object.values(state.records??{}))if(t&&!t.deleted)add(t);
 // Include in-flight AND conflicting proposals, not just the rendered task list.
 for(const op of Object.values(state.pending??{}))if(op?.draft&&!op.deleted)add(op.draft);
 return keys;
}
function canonicalDraft(data,allowRelatedUrls=false){
 const title=String(data.title??''),due=String(data.due??''),dueTime=String(data.dueTime??'');
 if(due&&(!/^\d{4}-\d{2}-\d{2}$/.test(due)||Number(due.slice(0,4))<1000))throw Error('期限日は有効な西暦4桁の日付にしてください。');
 // Match the normal editor's related-link limits and URL validator. Neither
 // extraction nor preview ever opens/fetches links.
 const urls=Array.isArray(data.urls)?data.urls.map(u=>String(u).trim()).filter(Boolean):[];
 if(urls.length>10||new Set(urls).size!==urls.length)throw Error('関連URLは重複のないURLを最大10件まで指定してください。');
 if(urls.length>1&&!allowRelatedUrls)throw Error('複数の関連URLにはPASS対応データ規則の確認が必要です。1件に絞るか、対応確認後に登録してください。');
 const source={title,due,dueTime,category:data.category,tags:data.tags,notes:data.notes,status:newTaskStatus({title,tags:data.tags}),url:urls[0]??''};
 if(urls.length>1)source.relatedUrls=JSON.stringify(urls);
 const d=cleanDraft(upgradeDraft(source));
 // Only the reviewed fields flow into the normal new-task path. No source memo,
 // warning, fabricated IDs, PASS metadata, or arbitrary properties.
 const draft={title:d.title,due:d.due,dueTime:d.dueTime,category:d.category,tags:d.tags,notes:d.notes,status:d.status,url:d.url};
 if(urls.length>1)draft.relatedUrls=d.relatedUrls;
 return draft;
}
export function prepareTextIntakeBatch(state,rows,{allowRelatedUrls=false}={}){
 if(!Array.isArray(rows)||!rows.length||rows.length>50)throw Error('登録する候補を1〜50件選んでください。');
 const keys=intakeKnownKeys(state),drafts=[];
 // Validate the whole batch against the current transaction state before staging.
 for(const row of rows){
  const draft=canonicalDraft(row.draft,allowRelatedUrls);
  const key=intakeKey(draft);
  if(keys.has(key))throw Error('同じタイトル・期限のタスクが既にあります。変更を確認して再解析してください。');
  keys.add(key);
  const selected=resolveEditorCategory(state,row.categorySnapshot,draft.category);
  drafts.push({...draft,...selected});
 }
 return drafts;
}
const $=id=>document.getElementById(id);
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
function labeled(label,node){const wrap=el('label','',label);wrap.append(node);return wrap;}
function field(type,value,max){
 const n=el('input');n.type=type;n.value=String(value??'');if(max)n.maxLength=max;return n;
}
function warningTexts(value){return Array.isArray(value)?value.map(v=>String(v??'')).filter(Boolean):value?[String(value)]:[];}
const requiresReview=w=>!/^(?:年の指定なし：|月の指定なし：|曜日指定：|各候補の注意事項をご確認ください。)/.test(w);
function categoryNames(state){return [...new Set(categoryEntries(state).map(c=>c.name))];}
// Quick registration is intentionally more conservative about finished/negated
// prose. A positive action such as 「中止連絡を送る」 is not a cancellation suffix.
function quickCandidate(item){
 const title=String(item.title??'').trim().replace(/[。．.!！]+$/,'');
 const uncertain=/(?:不要(?:です)?|必要(?:なし|ない|ありません)|やらなくて(?:も)?(?:いい|よい|大丈夫)|しなくて(?:も)?(?:いい|よい|大丈夫)|(?:提出|登録|連絡|確認|対応|支払|支払い|完了|作成|予約)?済み(?:です)?|済んだ|終わった|完了した|完了しました|中止(?:です|になった|になりました|された|されました|した|しました)?|キャンセル(?:済み|した|しました|された|されました)?|取り消した|取り消しました)$/u.test(title);
 return uncertain?{...item,warnings:[...warningTexts(item.warnings),'完了済み・不要・中止などの可能性があります。登録する必要があるか確認してください。']}:item;
}

export function setupTextIntakeUI({read,session,allowed,save,onSaved,allowRelatedUrls=()=>false}){
 const dialog=$('textIntakeDialog'),input=$('textIntakeInput'),list=$('textIntakeRows'),summary=$('textIntakeSummary'),error=$('textIntakeError'),global=$('textIntakeWarnings'),outcome=$('textIntakeOutcome'),quick=$('textIntakeQuick'),parse=$('textIntakeParse'),apply=$('textIntakeApply'),close=$('textIntakeClose');
 const flight=operationGate();
 let openedSession=null,generation=0,rows=[],snapshot=null,known=new Set(),origin=null,quickReview=false,quickRegistered=0,quickSkipped=0;
 const current=(g,t)=>generation===g&&openedSession===session()&&dialog.open&&allowed()&&flight.current(t);
 function clearPreview(){rows=[];snapshot=null;known=new Set();quickReview=false;quickRegistered=0;quickSkipped=0;list.replaceChildren();global.replaceChildren();global.hidden=true;outcome.hidden=true;outcome.textContent='';summary.textContent='';apply.disabled=true;}
 function erase(){clearPreview();input.value='';error.textContent='';}
 function reset(){generation++;flight.reset();openedSession=null;origin=null;erase();input.disabled=false;quick.disabled=false;parse.disabled=false;close.disabled=false;if(dialog.open)dialog.close();}
 function busy(value){
  input.disabled=value;quick.disabled=value||!!rows.length;parse.disabled=value;close.disabled=value;
  for(const r of rows)for(const n of r.fields)n.disabled=value;
  if(value)apply.disabled=true;else update();
 }
 function cancel(){if(flight.busy)return;if((input.value.trim()||rows.length)&&!confirm('未登録の文章・候補を破棄して閉じますか？'))return;dialog.close();}
 function open(){
  if(!allowed()||dialog.open)return false;
  generation++;flight.reset();erase();busy(false);openedSession=session();origin=document.activeElement;dialog.showModal();input.focus();return true;
 }
 function update(){
  const seen=new Set(known);
  let selected=0,duplicates=0,invalid=0;const ready=[],duplicateRows=[];
  for(const r of rows){
   let draft=null,issue='';
   try{draft=readRow(r);canonicalDraft(draft,allowRelatedUrls());if(snapshot)resolveEditorCategory(snapshot,editorCategorySnapshot(snapshot,null,draft.category),draft.category);}catch(e){issue=e.message;}
   const key=draft?intakeKey(draft):null;
   const dup=!!key&&seen.has(key);
   if(key)seen.add(key);
   r.error.textContent=dup?'同じタイトル・期限が既存または別候補にあります。登録対象外。':issue;
   r.error.hidden=!dup&&!issue;
   r.box.classList.toggle('intake-duplicate',dup);
   if(dup){duplicates++;duplicateRows.push(r);}
   if(issue)invalid++;
   if(dup||issue)r.pick.checked=false;
   r.pick.disabled=flight.busy||dup||!!issue;
   if(r.pick.checked){selected++;ready.push(r);}
  }
  summary.textContent=rows.length?(selected+' / '+rows.length+' 件を登録'+(duplicates?' · 重複 '+duplicates+'件':'')+(invalid?' · 入力確認 '+invalid+'件':'')):'';
  quick.disabled=flight.busy||!!rows.length;
  apply.disabled=flight.busy||!selected||!dialog.open;
  apply.textContent=selected?selected+'件を登録':'選択した候補を登録';
  return {ready,duplicates,duplicateRows,invalid};
 }
 function readRow(r){
  if([r.due,r.time].some(n=>n.validity.badInput||n.validity.rangeOverflow||n.validity.rangeUnderflow))throw Error('日付と時刻を確認してください。');
  if(!r.category.value)throw Error('カテゴリを選択してください。');
  return {title:r.title.value,due:r.due.value,dueTime:r.time.value,category:r.category.value,tags:r.tags.value,notes:r.notes.value,urls:r.urls.value.split(/\r?\n/).map(u=>u.trim()).filter(Boolean)};
 }
 function rowNode(item,index,names,globalUncertain){
  const box=el('section','intake-row');box.dataset.index=String(index);box.tabIndex=-1;box.setAttribute('aria-label',(index+1)+'件目の候補');
  const head=el('div','intake-row-head'),pick=field('checkbox','');pick.checked=!globalUncertain&&!warningTexts(item.warnings).some(requiresReview);pick.setAttribute('aria-label',(index+1)+'件目を登録');head.append(labeled((index+1)+'件目を登録',pick));box.append(head);
  const title=field('text',item.title,120);title.setAttribute('aria-label',(index+1)+'件目のタイトル');box.append(labeled('タイトル',title));
  const due=field('date',item.due),time=field('time',item.dueTime);due.min='1000-01-01';due.max='9999-12-31';due.setAttribute('aria-label',(index+1)+'件目の期限日');time.setAttribute('aria-label',(index+1)+'件目の時刻');
  const category=el('select');for(const name of names){const o=el('option','',name);o.value=name;category.append(o);}const chosen=String(item.category??'');category.value=names.includes(chosen)?chosen:names.includes('その他')?'その他':names.includes('未分類')?'未分類':'';if(!category.value){const placeholder=el('option','','選択してください');placeholder.value='';category.prepend(placeholder);category.value='';pick.checked=false;}
  category.setAttribute('aria-label',(index+1)+'件目のカテゴリ');
  const grid=el('div','intake-fields');grid.append(labeled('期限日（任意）',due),labeled('時刻（任意）',time),labeled('カテゴリ',category));box.append(grid);
  const warnings=warningTexts(item.warnings);if((item.due&&!due.value)||(item.dueTime&&!time.value)){warnings.push('日付・時刻の形式を確認してください。');pick.checked=false;}if(!names.includes(chosen)){warnings.push('カテゴリを確認してください。');pick.checked=false;}
  if(warnings.length){const warning=el('ul','intake-warnings');for(const w of warnings)warning.append(el('li','',w));box.append(warning);}
  const fields=el('details','intake-extra'),tags=field('text',Array.isArray(item.tags)?item.tags.join(', '):item.tags,240),notes=el('textarea'),urls=el('textarea');notes.maxLength=2000;notes.rows=2;notes.value=String(item.notes??'');tags.setAttribute('aria-label',(index+1)+'件目のタグ');notes.setAttribute('aria-label',(index+1)+'件目の詳細説明');
  urls.rows=2;urls.maxLength=24600;urls.value=Array.isArray(item.urls)?item.urls.map(u=>String(u)).join('\n'):'';urls.spellcheck=false;urls.setAttribute('aria-label',(index+1)+'件目の関連URL');urls.className='intake-urls';fields.open=!!(tags.value||notes.value||urls.value);
  fields.append(el('summary','','関連URL・タグ・詳細・原文'),labeled('関連URL（1行1件、最大10件）',urls),labeled('タグ（カンマ区切り）',tags),labeled('詳細説明',notes),el('p','foot','原文（登録しません）'),el('pre','intake-source',String(item.source??'')));box.append(fields);
  const rowError=el('p','form-error');rowError.setAttribute('role','status');rowError.hidden=true;box.append(rowError);
  const r={box,pick,title,due,time,category,tags,notes,urls,error:rowError,fields:[pick,title,due,time,category,tags,notes,urls]};
  for(const n of r.fields)n.addEventListener('input',()=>{if(!flight.busy){error.textContent='';update();}});
  return r;
 }
 input.addEventListener('input',()=>{if(flight.busy)return;clearPreview();error.textContent='';update();});
 function makeSelection(chosen){return chosen.map(r=>{const draft=readRow(r);canonicalDraft(draft,allowRelatedUrls());return {draft,categorySnapshot:editorCategorySnapshot(snapshot,null,draft.category)};});}
 function showOutcome(registered,skipped,review){outcome.textContent='登録 '+registered+'件 · 重複スキップ '+skipped+'件 · 要確認 '+review+'件';outcome.hidden=false;}
 async function analyze(quickMode=false){
  if(!allowed()||!dialog.open||!input.value.trim()||flight.busy){if(!flight.busy&&!input.value.trim())error.textContent='文章を貼り付けてください。';return;}
  if(rows.length&&(quickMode||!confirm('現在の候補の編集内容を破棄して再解析しますか？')))return;
  const t=flight.begin(),g=generation,raw=input.value;clearPreview();busy(true);error.textContent='';summary.textContent='端末内で解析中…';
  try{
   const latest=await read();if(!current(g,t))return;
   const names=categoryNames(latest);if(!names.length)names.push('未分類');
   const result=parseTaskText(raw,{now:new Date(),categories:names});
   if(!result||!Array.isArray(result.items)||result.items.length>50)throw Error('候補が多すぎます。50件以下に分けてください。');
   snapshot=latest;known=intakeKnownKeys(latest);
   const warnings=warningTexts(result.warnings);
   global.hidden=!warnings.length;
   for(const w of warnings)global.append(el('li','',w));
   rows=result.items.map((item,index)=>rowNode(quickMode?quickCandidate(item):item,index,names,warnings.some(requiresReview)));
   list.replaceChildren(...rows.map(r=>r.box));
   if(!rows.length){error.textContent='タスク候補が見つかりませんでした。1行につき1タスクで書いてみてください。';return;}
   if(quickMode){
    quickReview=true;
    // Explicit one-click registration uses exactly the same default eligibility
    // as the reviewed preview. update unchecks every invalid/duplicate row.
    busy(true);
    const {ready,duplicates,duplicateRows}=update(),review=rows.length-ready.length-duplicates;
    const selection=makeSelection(ready);
    let count=0;
    if(ready.length){
     try{count=await save(selection,()=>current(g,t));}
     catch(e){if(current(g,t)){error.textContent='一括登録を中断しました。候補と原文は残しています。'+e.message;showOutcome(0,duplicates,rows.length-duplicates);}return;}
     if(!current(g,t))return;
     if(count!==ready.length){error.textContent='登録結果の件数を確認してください。候補は再解析してください。';return;}
    }
    // Remove committed and explicitly skipped duplicate rows. Keep the original
    // memo and genuine unregistered review rows while any review is necessary.
    quickRegistered=count;quickSkipped=duplicates;
    const finishedRows=new Set([...ready,...duplicateRows]);
    for(const entry of selection)known.add(intakeKey(entry.draft));
    rows=rows.filter(r=>!finishedRows.has(r));list.replaceChildren(...rows.map(r=>r.box));
    if(!rows.length){flight.finish(t);erase();dialog.close();onSaved(count,{skipped:duplicates,review});return;}
    showOutcome(count,duplicates,review);if(count)onSaved(count,{skipped:duplicates,review});
   }
  }catch(e){if(current(g,t)){if(!rows.length)clearPreview();error.textContent=e.message;}}
  finally{if(flight.finish(t)&&generation===g){busy(false);if(rows.length)rows[0].box.focus();}}
 }
 quick.onclick=()=>analyze(true);
 parse.onclick=()=>analyze(false);
 apply.onclick=async()=>{
  if(!dialog.open||!allowed()||flight.busy||!snapshot)return;
  let selection;const chosen=rows.filter(r=>r.pick.checked&&!r.pick.disabled);
  try{selection=makeSelection(chosen);}
  catch(e){error.textContent=e.message;return;}
  if(!selection.length)return;
  const g=generation,t=flight.begin();busy(true);error.textContent='';
  try{
   const count=await save(selection,()=>current(g,t));
   if(!current(g,t))return;
   if(count!==chosen.length){error.textContent='登録結果の件数を確認してください。候補は再解析してください。';return;}
   if(quickReview){
    // Follow-up review must not discard other unregistered candidates.
    quickRegistered+=count;const committed=new Set(chosen);
    for(const entry of selection)known.add(intakeKey(entry.draft));
    rows=rows.filter(r=>!committed.has(r));list.replaceChildren(...rows.map(r=>r.box));
    if(rows.length){const {duplicates}=update();showOutcome(quickRegistered,quickSkipped+duplicates,rows.length-duplicates);onSaved(count,{skipped:quickSkipped+duplicates,review:rows.length-duplicates});return;}
   }
   // Local commit succeeded. Do not leave reusable preview around.
   flight.finish(t);erase();dialog.close();onSaved(count);
  }catch(e){if(current(g,t))error.textContent=e.message;}
  finally{if(flight.finish(t)&&generation===g)busy(false);}
 };
 close.onclick=cancel;
 dialog.addEventListener('cancel',e=>{e.preventDefault();cancel();});
 dialog.addEventListener('close',()=>{if(dialog.open)return;const previous=origin;reset();if(previous?.isConnected&&!previous.disabled&&previous.getClientRects().length)previous.focus({preventScroll:true});});
 return {open,reset};
}
