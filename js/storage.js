import {blankState} from './model.js';
export class Store{
 constructor(owner){this.owner=owner;this.channel=typeof BroadcastChannel!=='undefined'?new BroadcastChannel('nova-task-v001-state'):null;this.db=this.open();}
 open(){return new Promise((ok,bad)=>{const r=indexedDB.open('nova-task-v001',1);r.onupgradeneeded=()=>r.result.createObjectStore('accounts');r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error);r.onblocked=()=>bad(Error('別のタブを閉じてから再試行してください。'));});}
 async read(){const db=await this.db;return new Promise((ok,bad)=>{const r=db.transaction('accounts').objectStore('accounts').get(this.owner);r.onsuccess=()=>ok(r.result??blankState());r.onerror=()=>bad(r.error);});}
 async mutate(fn){const db=await this.db;return new Promise((ok,bad)=>{const tx=db.transaction('accounts','readwrite');const s=tx.objectStore('accounts');const r=s.get(this.owner);let next,result,failure;r.onsuccess=()=>{next=r.result??blankState();try{result=fn(next);s.put(next,this.owner);}catch(e){failure=e;tx.abort();}};tx.oncomplete=()=>{this.channel?.postMessage(this.owner);ok({state:next,result});};tx.onabort=()=>bad(failure??tx.error??Error('保存を中断しました'));tx.onerror=()=>bad(tx.error);});}
 async purge(){const db=await this.db;return new Promise((ok,bad)=>{const tx=db.transaction('accounts','readwrite');tx.objectStore('accounts').delete(this.owner);tx.oncomplete=()=>{this.channel?.postMessage(this.owner);ok();};tx.onerror=()=>bad(tx.error);});}
 subscribe(fn){if(this.channel)this.channel.onmessage=e=>{if(e.data===this.owner)fn();};}
 close(){this.channel?.close();this.db.then(db=>db.close()).catch(()=>{});}
}
