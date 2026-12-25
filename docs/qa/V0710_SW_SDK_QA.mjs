import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import vm from 'node:vm';import {createHash,webcrypto} from 'node:crypto';
const root=path.resolve(process.argv[2]??'.'),sdkdir=path.resolve(process.argv[3]??'../sdk-fixtures'),code=fs.readFileSync(path.join(root,'sw.js'),'utf8'),scope='https://example.invalid/nova-task/',prefix='nova-task:scope:'+encodeURIComponent(scope)+':';
const hash=b=>createHash('sha256').update(b).digest('hex'),shell=JSON.parse(code.match(/const SHELL_HASHES=(\{[^\n]+\});/)[1]),sdk=JSON.parse(code.match(/const SDK_HASHES=(\{[^\n]+\});/)[1]);
let checks=0;const assets={};for(const [k,v] of Object.entries(shell)){const body=fs.readFileSync(path.join(root,k==='./'?'index.html':k.slice(2)));assert.equal(hash(body),v);assets[new URL(k,scope).href]=body;}for(const [k,v] of Object.entries(sdk)){const body=fs.readFileSync(path.join(sdkdir,k.split('/').at(-1)));assert.equal(hash(body),v);assets[k]=body;}assert.equal(Object.keys(sdk).length,3);assert.equal(Object.keys(shell).length,24);
function make({seed={},bad=null,offline=false}={}){
 const disk=new Map(Object.entries(seed)),hits=[],handlers={};
 const cacheOpen=async name=>{if(!disk.has(name))disk.set(name,new Map());const m=disk.get(name);return {match:async r=>m.get(r.url)?.clone(),put:async(r,v)=>m.set(r.url,v.clone())}};
 const caches={keys:async()=>[...disk.keys()],open:cacheOpen,delete:async k=>disk.delete(k)};
 const context={URL,Request,Response,TextEncoder,Uint8Array,crypto:webcrypto,caches,fetch:async r=>{hits.push(r.url);if(offline)throw Error('offline');assert(Object.hasOwn(assets,r.url),'must not fetch arbitrary URL');return new Response(r.url===bad?'wrong':assets[r.url]);},self:{registration:{scope},addEventListener:(n,f)=>handlers[n]=f}};
 vm.runInNewContext(code,context);const event=async(n,r)=>{let p;handlers[n](n==='fetch'?{request:r,respondWith:x=>{p=x}}:{waitUntil:x=>{p=x}});return p===undefined?null:await p};
 return {event,disk,hits,setOffline:()=>{offline=true}};
}
const a=make();await a.event('install');assert.equal([...a.disk.values()][0].size,27);assert.equal(a.hits.length,27);a.setOffline();for(const [k,v] of Object.entries(sdk)){const r=await a.event('fetch',{method:'GET',url:k,destination:'script',mode:'cors'});assert.equal(hash(Buffer.from(await r.arrayBuffer())),v);}for(const r of [{method:'GET',url:Object.keys(sdk)[0]+'?x',destination:'script'},{method:'GET',url:'https://www.gstatic.com/firebasejs/13.5.1/other.js',destination:'script'},{method:'GET',url:Object.keys(sdk)[0],destination:'fetch'},{method:'POST',url:Object.keys(sdk)[0],destination:'script'},{method:'GET',url:'https://example.invalid/private/data',destination:'script'}])assert.equal(await a.event('fetch',r),null);checks++;
const old=new Map(Object.entries(sdk).map(([u])=>[u,new Response(assets[u])]));const b=make({seed:{[prefix+'old']:old}});await b.event('install');assert.equal(b.hits.length,24);await b.event('activate');assert.equal(b.disk.size,1);checks++;
const c=make({bad:Object.keys(sdk)[1]});await assert.rejects(c.event('install'),/version mismatch/);assert.equal(c.disk.size,0);checks++;
const broken=new Map(Object.entries(sdk).map(([u])=>[u,new Response(assets[u])]));broken.set(Object.keys(sdk)[1],new Response('wrong'));const d=make({seed:{[prefix+'old']:broken}});await d.event('install');assert.equal(d.hits.length,25);assert(d.hits.includes(Object.keys(sdk)[1]));checks++;
console.log('PASS SDK pinned-byte cache and offline request isolation:',checks,'groups, 24+3 hashes');
