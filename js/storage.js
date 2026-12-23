import {checkedState} from './model.js';
const SIGNAL='nova-task-v001-state-signal';
export class Store{
 constructor(owner){this.owner=owner;this.closed=false;this.fn=null;try{this.channel=typeof BroadcastChannel!=='undefined'?new BroadcastChannel('nova-task-v001-state'):null;}catch{this.channel=null;}this.handler=e=>{if(e.key===SIGNAL&&!this.closed)this.fn?.();};if(!this.channel&&typeof window!=='undefined')window.addEventListener('storage',this.handler);this.db=this.open();}
 open(){return new Promise((ok,bad)=>{const r=indexedDB.open('nova-task-v001',1);r.onupgradeneeded=()=>r.result.createObjectStore('accounts');r.onsuccess=()=>{if(this.closed){r.result.close();bad(Error('保存セッション終了'));return;}r.result.onversionchange=()=>r.result.close();ok(r.result);};r.onerror=()=>bad(r.error);r.onblocked=()=>bad(Error('別のタブを閉じてから再試行してください。'));});}
 async connection(){if(this.closed)throw Error('保存セッション終了');const db=await this.db;if(this.closed)throw Error('保存セッション終了');return db;}
 signal(){if(this.closed)return;try{if(this.channel)this.channel.postMessage(this.owner);else if(typeof localStorage!=='undefined')localStorage.setItem(SIGNAL,crypto.randomUUID());}catch{/* commit already succeeded; refresh on focus */}}
 async read(){const db=await this.connection();return new Promise((ok,bad)=>{const r=db.transaction('accounts').objectStore('accounts').get(this.owner);r.onsuccess=()=>{try{ok(checkedState(r.result));}catch(e){bad(e);}};r.onerror=()=>bad(r.error);});}
 async mutate(fn){const db=await this.connection();return new Promise((ok,bad)=>{const tx=db.transaction('accounts','readwrite');const s=tx.objectStore('accounts');const r=s.get(this.owner);let next,result,failure;r.onsuccess=()=>{try{next=checkedState(r.result);result=fn(next);s.put(next,this.owner);}catch(e){failure=e;tx.abort();}};tx.oncomplete=()=>{this.signal();ok({state:next,result});};tx.onabort=()=>bad(failure??tx.error??Error('保存を中断しました'));tx.onerror=()=>bad(tx.error);});}
 async purge(){const db=await this.connection();return new Promise((ok,bad)=>{const tx=db.transaction('accounts','readwrite');tx.objectStore('accounts').delete(this.owner);tx.oncomplete=()=>{this.signal();ok();};tx.onabort=()=>bad(tx.error??Error('削除を中断しました'));tx.onerror=()=>bad(tx.error);});}
 subscribe(fn){this.fn=fn;if(this.channel)this.channel.onmessage=e=>{if(!this.closed&&e.data===this.owner)this.fn?.();};}
 close(){if(this.closed)return;this.closed=true;this.fn=null;this.channel?.close();if(typeof window!=='undefined')window.removeEventListener('storage',this.handler);this.db.then(db=>db.close()).catch(()=>{});}
}
