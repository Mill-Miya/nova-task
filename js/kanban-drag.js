import {dragState,resolveDrop} from './ui-helpers.js';
// Dedicated touch/pen handle. Normal card scrolling is untouched. Pointer move
// is only active between a user's pointer-down and pointer-up/cancel.
export function setupKanbanDrag({statuses,statusesForTask=()=>statuses,bar,ghost,onDrop,onTap,doc=document,win=window}){
 const state=dragState();let handle=null,title='',frame=0,currentTarget=null,suppressClickUntil=0,allowed=statuses;
 function unmark(){currentTarget?.element?.classList.remove('touch-drop-target');currentTarget=null;}
 function paint(p){ghost.hidden=false;ghost.textContent=title;ghost.style.left=Math.min(win.innerWidth-24,Math.max(8,p.x+12))+'px';ghost.style.top=Math.min(win.innerHeight-30,Math.max(8,p.y-30))+'px';for(const cell of bar.querySelectorAll('[data-drop-status]'))cell.hidden=!allowed.includes(cell.dataset.dropStatus);bar.style.setProperty('--touch-drop-columns',String(allowed.length));bar.hidden=false;unmark();currentTarget=resolveDrop(doc.elementFromPoint(p.x,p.y),allowed);currentTarget?.element?.classList.add('touch-drop-target');}
 function tick(){const p=state.value;if(!p?.active){frame=0;return;}const margin=64;const barTop=bar.getBoundingClientRect().top;if(p.y<margin)win.scrollBy({top:-12,behavior:'auto'});else if(p.y>Math.min(win.innerHeight,barTop)-margin&&p.y<barTop)win.scrollBy({top:12,behavior:'auto'});paint(p);frame=win.requestAnimationFrame(tick);}
 function cleanup(){state.cancel();unmark();if(frame)win.cancelAnimationFrame(frame);frame=0;ghost.hidden=true;ghost.textContent='';bar.hidden=true;for(const cell of bar.querySelectorAll('[data-drop-status]'))cell.hidden=false;bar.style.removeProperty('--touch-drop-columns');allowed=statuses;handle?.classList.remove('touch-drag-active');handle=null;}
 function cancel(){const p=state.value,button=handle;if(p){suppressClickUntil=Date.now()+500;}cleanup();try{if(p&&button?.hasPointerCapture(p.pointerId))button.releasePointerCapture(p.pointerId);}catch{}}
 function bind(button,task){
  button.onclick=e=>{if(e.detail!==0&&Date.now()<suppressClickUntil){e.preventDefault();return;}onTap(task);};
  button.onpointerdown=e=>{if(e.pointerType==='mouse'||e.isPrimary===false||e.button!==0)return;if(state.value)return;e.preventDefault();
   if(!state.start({pointerId:e.pointerId,id:task.id,rev:task.rev,x:e.clientX,y:e.clientY}))return;handle=button;title=task.title;allowed=statusesForTask(task);
   try{button.setPointerCapture(e.pointerId);}catch{cleanup();}
  };
  button.onpointermove=e=>{const p=state.move(e.pointerId,e.clientX,e.clientY);if(!p||!p.active)return;e.preventDefault();button.classList.add('touch-drag-active');paint(p);if(!frame)frame=win.requestAnimationFrame(tick);};
  button.onpointerup=e=>{const tracked=state.value;if(!tracked||tracked.pointerId!==e.pointerId)return;const p=state.move(e.pointerId,e.clientX,e.clientY);const target=p?.active?resolveDrop(doc.elementFromPoint(p.x,p.y),allowed):null;const done=state.end(e.pointerId);suppressClickUntil=Date.now()+500;e.preventDefault();cleanup();try{if(button.hasPointerCapture(e.pointerId))button.releasePointerCapture(e.pointerId);}catch{}
    if(!done?.active){onTap(task);return;}if(target)onDrop({id:done.id,rev:done.rev,status:target.status,before:target.before});
  };
  button.onpointercancel=e=>{if(state.value?.pointerId===e.pointerId){suppressClickUntil=Date.now()+500;cleanup();}};
  button.onlostpointercapture=e=>{if(state.value?.pointerId===e.pointerId)cleanup();};
 }
 return{bind,cancel};
}
