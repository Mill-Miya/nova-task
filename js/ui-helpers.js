// UI-only helpers: no network, persistence, identity or task-content diagnostics.
export function localDay(d=new Date()){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
export function overdue(t,now=new Date()){if(!t?.due||t.status==='Done')return false;const day=localDay(now),time=String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0');return t.due<day||t.due===day&&!!t.dueTime&&t.dueTime<time;}
export function dueFilter(tasks,mode,now=new Date()){const day=localDay(now),next=new Date(now);next.setDate(next.getDate()+7);const until=localDay(next);return tasks.filter(t=>{switch(mode){case 'today':return t.due===day;case 'overdue':return overdue(t,now);case 'soon':return t.status!=='Done'&&!!t.due&&t.due>=day&&t.due<=until;case 'none':return !t.due;default:return true;}});}
const bools=['active','visible','connected','ready'];
const numbers=['starts','stops','reconnects','ownerChecks','ownerCheckMs','initialSnapshots','initialRecords','deltaEvents','estimatedReceivedBytes','transactions','transactionMs','transactionMaxMs','acks','conflicts','writeErrors','passBatches','passErrors','pendingTasks','pendingCategories','pendingPass','observedMs'];
export function sanitizedDiagnostics(raw){if(!raw||typeof raw!=='object')return null;const out={};for(const k of bools)if(typeof raw[k]==='boolean')out[k]=raw[k];for(const k of numbers)if(Number.isFinite(raw[k])&&raw[k]>=0)out[k]=raw[k];return Object.keys(out).length?out:null;}
export function canReorderSnapshot(t,snapshot){return !!t&&!!snapshot&&t.id===snapshot.id&&t.rev===snapshot.rev&&!t.deleted&&!t.trashed&&!t.archived&&!t._pending;}
export function dragState(threshold=8){let current=null;return {start({pointerId,id,rev,x,y}){if(current)return false;current={pointerId,id,rev,startX:x,startY:y,x,y,active:false};return true;},move(pointerId,x,y){if(!current||current.pointerId!==pointerId)return null;current.x=x;current.y=y;if(!current.active&&Math.hypot(x-current.startX,y-current.startY)>=threshold)current.active=true;return {...current};},end(pointerId){if(!current||current.pointerId!==pointerId)return null;const done={...current};current=null;return done;},cancel(){current=null;},get value(){return current?{...current}:null;}};}
export function resolveDrop(element,allowed){if(!element?.closest)return null;const shortcut=element.closest('[data-drop-status]');if(shortcut&&allowed.includes(shortcut.dataset.dropStatus))return {status:shortcut.dataset.dropStatus,before:null,element:shortcut};const lane=element.closest('.lane[data-status]');if(!lane||!allowed.includes(lane.dataset.status))return null;const card=element.closest('.task-card[data-id]');return {status:lane.dataset.status,before:card&&lane.contains(card)?card.dataset.id:null,element:card??lane};}
// UI lifecycle gate. Old async completions cannot unlock a new modal session.
export function operationGate(){let active=null;return {get busy(){return active!==null;},begin(){if(active!==null)return null;active=Symbol('operation');return active;},current(token){return token!=null&&active===token;},finish(token){if(token==null||active!==token)return false;active=null;return true;},reset(){active=null;}};}
// Visual viewport can shrink without the layout viewport (iOS keyboard). Ignore
// zoomed/pinched state, which should not be misidentified as a keyboard.
export function dialogViewport({height,offsetTop,scale=1,layoutHeight}={}){if(![height,offsetTop,scale,layoutHeight].every(Number.isFinite)||height<80||height>layoutHeight+2||offsetTop<0||layoutHeight<80||Math.abs(scale-1)>.02)return null;return {height:Math.floor(height),top:Math.floor(offsetTop),keyboard:layoutHeight-height>120};}

// Resolve a local calendar day without allowing Date rollover. The reference
// day is held for the editor session so a midnight change cannot alter a preview.
export function resolveMMDD(text,choice,referenceDay,original=''){
 if(text==='')return {iso:'',error:''};
 if(!/^\d{4}$/.test(text))return {iso:'',error:'月日を4桁で入力してください（例：0105）。'};
 const y=Number(referenceDay.slice(0,4)),m=Number(text.slice(0,2)),d=Number(text.slice(2));
 const leap=n=>n%4===0&&(n%100!==0||n%400===0);
 const make=n=>{const days=[31,leap(n)?29:28,31,30,31,30,31,31,30,31,30,31];return m>=1&&m<=12&&d>=1&&d<=days[m-1]?String(n).padStart(4,'0')+'-'+text.slice(0,2)+'-'+text.slice(2):'';};
 let iso='';
 if(choice==='original'&&original.slice(5).replace('-','')===text)iso=original;
 else if(choice==='current')iso=make(y);
 else if(choice==='next')iso=make(y+1);
 else if(choice==='auto'){const thisYear=make(y);iso=thisYear&&thisYear>=referenceDay?thisYear:make(y+1);}
 return iso?{iso,error:''}:{iso:'',error:'選択した年に存在しない日付です。'};
}

// Calendar UI only. Navigation is bounded to the reference year and next year.
export function deadlineCalendarMonth(year,month){
 if(!Number.isInteger(year)||year<1000||year>9998||!Number.isInteger(month)||month<1||month>12)return {leading:0,days:[]};
 const leap=year%4===0&&(year%100!==0||year%400===0),n=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][month-1];
 const prefix=String(year)+'-'+String(month).padStart(2,'0')+'-';
 return {leading:new Date(year,month-1,1,12).getDay(),days:Array.from({length:n},(_,i)=>prefix+String(i+1).padStart(2,'0'))};
}
export function deadlineCalendarShift(year,month,delta,referenceYear){
 const pos=year*12+month-1+delta,min=referenceYear*12,max=(referenceYear+2)*12-1;
 return pos<min||pos>max?null:{year:Math.floor(pos/12),month:pos%12+1};
}

// Done history is presentation-only: the existing server updatedAt is a
// last-update timestamp, not a separately recorded completion timestamp.
const DONE_DISPLAY_MS=24*60*60*1000;
export function doneHistoryProtection(state){
 const ids=new Set(Object.keys(state?.pending??{}));
 for(const op of Object.values(state?.passLedger?.items??{})){
  if(op?.taskId&&['queued','pending','conflict','unknown'].includes(op.state))ids.add(op.taskId);
 }
 return ids;
}
function doneVisibilityBoundary(t,protectedIds){
 if(t?.status!=='Done'||t.deleted||t.trashed||t.archived||t._pending||protectedIds.has(t.id)||!Number.isSafeInteger(t.updatedAt)||t.updatedAt<=0)return null;
 return t.updatedAt+DONE_DISPLAY_MS;
}
export function agedDone(t,now=Date.now(),protectedIds=new Set()){
 const at=doneVisibilityBoundary(t,protectedIds);return at!==null&&at<=now;
}
// One local UI refresh at the next wall-clock day/overdue/completion transition.
export function nextDateBoundary(tasks,now=new Date(),protectedIds=new Set()){
 const day=localDay(now),midnight=new Date(now);midnight.setDate(midnight.getDate()+1);midnight.setHours(0,0,0,0);let next=midnight.getTime();
 for(const t of tasks){const hideAt=doneVisibilityBoundary(t,protectedIds);if(hideAt!==null&&hideAt>now.getTime()&&hideAt<next)next=hideAt;if(t.deleted||t.status==='Done'||t.due!==day||!/^([01]\d|2[0-3]):[0-5]\d$/.test(t.dueTime??''))continue;const [hour,minute]=t.dueTime.split(':').map(Number),due=new Date(now);due.setHours(hour,minute+1,0,0);const at=due.getTime();if(at>now.getTime()&&at<next)next=at;}
 return next;
}
