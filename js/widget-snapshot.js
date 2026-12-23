// Strict local-only interchange. Caller is responsible for owner/session authorization.
import {allTasks,dashboardStats} from './model.js';
export const WIDGET_FORMAT='NOVA-TASK-WIDGET-1';
const KEYS=['open','doing','today','overdue'];
const exact=(obj,keys)=>obj!==null&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
export function validateWidgetSnapshot(value){
 if(!exact(value,['format','asOf','counts'])||value.format!==WIDGET_FORMAT||typeof value.asOf!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value.asOf)||!Number.isFinite(Date.parse(value.asOf))||new Date(value.asOf).toISOString()!==value.asOf||!exact(value.counts,KEYS))throw Error('ウィジェット用データの形式が不正です。');
 const counts=Object.fromEntries(KEYS.map(k=>[k,value.counts[k]]));
 if(Object.values(counts).some(n=>!Number.isInteger(n)||n<0||n>9999)||counts.doing>counts.open||counts.today>counts.open||counts.overdue>counts.open)throw Error('ウィジェット用件数が不正です。');
 return {format:WIDGET_FORMAT,asOf:value.asOf,counts};
}
export function parseWidgetSnapshot(text){
 if(typeof text!=='string'||text.length>512)throw Error('ウィジェット用データが不正です。');
 let value;try{value=JSON.parse(text);}catch{throw Error('ウィジェット用データの形式が不正です。');}
 return validateWidgetSnapshot(value);
}
export function buildWidgetSnapshot(state,now=new Date()){
 if(!state||!state.records||!state.pending||!(now instanceof Date)||!Number.isFinite(now.getTime()))throw Error('表示データを確認できません。');
 const sum=dashboardStats(allTasks(state),now);
 // Reconstruct allowlisted aggregate only: the returned object never carries task records.
 return validateWidgetSnapshot({format:WIDGET_FORMAT,asOf:now.toISOString(),counts:{open:sum.open,doing:sum.doing.length,today:sum.today.length,overdue:sum.overdue.length}});
}
export function encodeWidgetSnapshot(state,now=new Date()){return JSON.stringify(buildWidgetSnapshot(state,now));}
