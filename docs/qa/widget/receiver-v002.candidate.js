// Manual local aggregate receiver v002 (test candidate). No Firebase/auth/network.
// Only imports when initiated in Scriptable or via Share Sheet; never in widget refresh.
// Spec NOVA-TASK-WIDGET-1; never paste full backup, PASS, task text or credentials.
const TASK_URL="https://mill-miya.github.io/nova-task/";
const FORMAT="NOVA-TASK-WIDGET-1",KEYS=["open","doing","today","overdue"],MAX=512;
const fm=FileManager.local(),path=fm.joinPath(fm.libraryDirectory(),"nova-task-widget-snapshot-v1.json");
const backupPath=path+".bak";
const exact=(o,k)=>!!o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.prototype.hasOwnProperty.call(o,x));
// Exact JSON grammar with duplicate keys (including escaped spellings) rejected.
function strictJSON(text){
 let i=0;const ws=()=>{while(i<text.length&&/[ \t\r\n]/.test(text[i]))i++;};
 const bad=()=>{throw Error("Invalid JSON");};
 const token=/(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/y;
 function string(){if(text[i]!=='"')bad();const start=i++;while(i<text.length){const c=text[i++];if(c==='"'){try{return JSON.parse(text.slice(start,i));}catch{bad();}}if(c==='\\')i++;}bad();}
 function value(depth){if(depth>8)bad();ws();const c=text[i];
  if(c==='{'){i++;ws();const seen=new Set();if(text[i]==='}'){i++;return;}while(i<text.length){ws();const k=string();if(seen.has(k)||["__proto__","constructor","prototype"].includes(k))bad();seen.add(k);ws();if(text[i++]!==':')bad();value(depth+1);ws();if(text[i]==='}'){i++;return;}if(text[i++]!==',')bad();}bad();}
  else if(c==='['){i++;ws();if(text[i]===']'){i++;return;}while(i<text.length){value(depth+1);ws();if(text[i]===']'){i++;return;}if(text[i++]!==',')bad();}bad();}
  else if(c==='"')string();else{token.lastIndex=i;const m=token.exec(text);if(!m)bad();i=token.lastIndex;}
 }
 value(0);ws();if(i!==text.length)bad();return JSON.parse(text);
}
function parseSnapshot(text){
 if(typeof text!=="string"||text.length>MAX)throw Error("Invalid snapshot");
 let s;try{s=strictJSON(text);}catch{throw Error("Invalid snapshot");}
 if(!exact(s,["format","asOf","counts"])||s.format!==FORMAT||typeof s.asOf!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s.asOf)||!Number.isFinite(Date.parse(s.asOf))||new Date(s.asOf).toISOString()!==s.asOf||!exact(s.counts,KEYS))throw Error("Invalid snapshot");
 const counts=Object.fromEntries(KEYS.map(k=>[k,s.counts[k]]));
 if(Object.values(counts).some(n=>!Number.isInteger(n)||n<0||n>9999)||counts.doing>counts.open||counts.today>counts.open||counts.overdue>counts.open||Date.parse(s.asOf)>Date.now()+5*60*1000)throw Error("Invalid counts or time");
 return {format:FORMAT,asOf:s.asOf,counts};
}
async function notify(title,message){const a=new Alert();a.title=title;a.message=message;a.addAction("OK");await a.presentAlert();}

const equal=(a,b)=>!!a&&!!b&&JSON.stringify(a)===JSON.stringify(b);
function readAt(p){try{return fm.fileExists(p)?parseSnapshot(fm.readString(p)):null;}catch{return null;}}
function readState(){
 const primary=readAt(path),backup=readAt(backupPath);
 if(backup&&(!primary||Date.parse(backup.asOf)>Date.parse(primary.asOf)))return {snapshot:backup,recovered:true};
 return {snapshot:primary,recovered:false};
}
function readLocal(){return readState().snapshot;}
function order(incoming,old){if(!old)return "new";const a=Date.parse(incoming.asOf),b=Date.parse(old.asOf);return a>b?"new":a<b?"older":equal(incoming,old)?"same":"conflict";}
function tempPath(){return path+".tmp-"+UUID.string();}
function safeRemove(p){try{if(p&&fm.fileExists(p))fm.remove(p);}catch{/* temporary file may be retained; never remove the canonical backup */}}
function writeVerified(p,s){fm.writeString(p,JSON.stringify(s));if(!equal(readAt(p),s))throw Error("save verification failed");}
async function explainOrder(result){
 if(result==="same"){await notify("変更なし","保存済みの集計と一致します。再保存しません。");return;}
 await notify("取込中止",result==="older"?"端末の保存値より古い集計です。":"同じ集計時刻で件数が異なります。Taskから新しい集計を作成してください。");
}
async function importManual(text){
 let incoming;try{incoming=parseSnapshot(text);}catch{await notify("取込中止","Taskの専用集計データだけを読み込めます。");return;}
 let relation=order(incoming,readLocal());if(relation!=="new"){await explainOrder(relation);return;}
 const a=new Alert();a.title="集計を端末内に保存";a.message="未完了 "+incoming.counts.open+" 件・今日 "+incoming.counts.today+" 件・超過 "+incoming.counts.overdue+" 件。ホーム画面に表示されます。";a.addAction("保存");a.addCancelAction("キャンセル");
 if(await a.presentAlert()!==0)return;
 let incomingTemp=null,backupTemp=null;
 try{
  relation=order(incoming,readLocal());if(relation!=="new"){await explainOrder(relation);return;}
  incomingTemp=tempPath();writeVerified(incomingTemp,incoming);
  const previous=readLocal();relation=order(incoming,previous);if(relation!=="new"){await explainOrder(relation);return;}
  // Keep a validated previous aggregate in a separate backup; never replace the
  // sole valid backup when it already matches the previous value.
  if(previous&&!equal(readAt(backupPath),previous)){
   backupTemp=tempPath();writeVerified(backupTemp,previous);
   if(!equal(readLocal(),previous))throw Error("storage changed while saving");
   fm.move(backupTemp,backupPath);if(!equal(readAt(backupPath),previous))throw Error("backup verification failed");
  }
  // Re-read after confirmation and immediately before replacement. Scriptable
  // documents synchronous move/replace, but no inter-process CAS/lock; separate
  // processes can still theoretically race and are not guaranteed atomic.
  const latest=readLocal();if(previous?!equal(latest,previous):!!latest)throw Error("storage changed while saving");
  fm.move(incomingTemp,path);if(!equal(readAt(path),incoming))throw Error("save verification failed");
  await notify("保存完了","ウィジェットの反映時刻はiOSが制御します。");
 }catch{await notify("保存失敗","前の有効な集計があれば表示します。再度Taskから新しい集計を共有してください。");}
 finally{safeRemove(incomingTemp);safeRemove(backupTemp);}
}
function widget(s,recovered=false){
 const w=new ListWidget();w.backgroundColor=new Color("#101722");w.setPadding(13,13,11,13);w.url=TASK_URL;
 function text(target,label,size,color,bold=false){const t=target.addText(label);t.font=bold?Font.semiboldSystemFont(size):Font.systemFont(size);t.textColor=new Color(color);t.lineLimit=1;t.minimumScaleFactor=.8;return t;}
 text(w,"N.O.V.A.  TASK",11,"#70CFFF",true);w.addSpacer(6);
 if(!s){text(w,"未設定",23,"#F5F5F5",true);w.addSpacer(6);text(w,"Taskで集計を共有",11,"#ADB9C8");return w;}
 const age=Date.now()-Date.parse(s.asOf),stale=age>24*60*60*1000;
 text(w,"未完了",10,"#ADB9C8");text(w,String(s.counts.open),31,"#F5F5F5",true);w.addSpacer(5);
 const row=w.addStack();row.layoutHorizontally();text(row,"今日 "+s.counts.today,11,"#F5F5F5",true);row.addSpacer(8);text(row,"超過 "+s.counts.overdue,11,s.counts.overdue?"#F29D50":"#ADB9C8",true);
 w.addSpacer();const asof=new Date(s.asOf).toLocaleString("ja-JP",{month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",timeZone:"Asia/Tokyo",hour12:false});
 text(w,(stale?(recovered?"古い復旧集計 ":"古い集計 "):(recovered?"復旧集計 ":"集計 "))+asof,9,stale?"#F29D50":"#ADB9C8");w.refreshAfterDate=new Date(Date.now()+60*60*1000);return w;
}
if(!config.runsInWidget){
 const plain=args.plainTexts??[];
 if(plain.length===1){await importManual(plain[0]);}
 else if(plain.length>1){await notify("取込中止","集計データを1件だけ共有してください。");}
 else if(config.runsInApp){
  const a=new Alert();a.title="N.O.V.A. Task 集計";a.addAction("クリップボードから集計を取り込む");a.addAction("表示を確認");a.addDestructiveAction("端末内の集計を消去");a.addCancelAction("キャンセル");
  const choice=await a.presentAlert();
  if(choice===0)await importManual(Pasteboard.pasteString());
  if(choice===2){const c=new Alert();c.title="保存済み集計を消去しますか？";c.message="Task本体のデータには影響しません。";c.addDestructiveAction("消去");c.addCancelAction("キャンセル");if(await c.presentAlert()===0){try{for(const p of [path,backupPath])if(fm.fileExists(p))fm.remove(p);}catch{await notify("消去失敗","保存済み集計が残る場合があります。再度確認してください。");}}}
 }
}
const local=readState();const w=widget(local.snapshot,local.recovered);Script.setWidget(w);
if(config.runsInApp&&!config.runsInWidget)await w.presentSmall();
Script.complete();
