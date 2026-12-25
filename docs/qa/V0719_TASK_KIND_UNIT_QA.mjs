import assert from 'node:assert/strict';
import {taskKind,binaryTask,newTaskStatus,taskMoveStatuses,taskModeOverride,tagsWithTaskMode} from '../../js/ui-helpers.js';
import {blankState,stageV2,compareAndSet,mergeRecord} from '../../js/model.js';
import {toPortableRecord} from '../../js/adapter.js';
import {exportPass} from '../../js/pass.js';
import {makeBackup,makePassBackupAdapter,stringifyBackup,parseBackup} from '../../js/backup.js';
let n=0;function pass(m){n++;console.log('PASS',m)}
for(const [title,tags,kind] of [
 ['合成花見','','event'],['合成会議','','event'],['合成資料作成','予定','event'],['合成資料作成','用事','event'],['合成旅行','課題','progress'],['合成健康診断','開発, 予定','progress'],['合成会議資料作成','','progress'],['合成行事準備','','progress'],['不明な合成名','','progress'],['合成項目','無関係','progress'],['合成レポート','課題, 予定型','event'],['合成旅行','行事,進捗型','progress'],['合成花見','予定型,進捗型','progress']
]){assert.equal(taskKind({title,tags}),kind);assert.equal(newTaskStatus({title,tags}),kind==='event'?'To Do':'Backlog');pass(title+' / '+tags+' -> '+kind);}
for(const s of ['Backlog','To Do','Done']){assert.equal(binaryTask({title:'合成散策',status:s}),true);assert.deepEqual(taskMoveStatuses({title:'合成散策',status:s}),['To Do','Done']);}
for(const s of ['Doing','Waiting']){assert.equal(binaryTask({title:'合成散策',status:s}),false);assert.deepEqual(taskMoveStatuses({title:'合成散策',status:s}),['Backlog','To Do','Doing','Waiting','Done']);}
pass('legacy nonbinary statuses retained without automatic remapping');
assert.equal(tagsWithTaskMode('課題, 進捗型, テスト','event'),'課題, テスト, 予定型');assert.equal(tagsWithTaskMode('課題, 予定型, テスト','auto'),'課題, テスト');assert.equal(taskModeOverride('課題,予定型'),'event');assert.throws(()=>tagsWithTaskMode('x'.repeat(240),'event'),/タグは240文字/);pass('explicit override changes only mode tags, oversized update rejected');
const s=blankState(),id='12345678-1234-4123-8123-123456789abc';const meta={source:'TEST',externalId:'test-event',sourceVersion:1,fingerprint:'a'.repeat(64),lastPassId:'NOVA-PASS-123456789ABC'};
const op=stageV2(s,id,{title:'合成花見',status:'Backlog',category:'その他',tags:'予定型, 例示',passSource:meta,relatedUrls:'[]'},false,0);mergeRecord(s,compareAndSet(null,op,Date.now()));
assert.equal(s.records[id].status,'Backlog');assert(!Object.hasOwn(s.records[id],'taskKind'));const next=stageV2(s,id,{status:'Done'},false,1);mergeRecord(s,compareAndSet(s.records[id],next,Date.now()));assert.deepEqual(s.records[id].passSource,meta);assert.equal(s.records[id].tags,'予定型, 例示');
const exp=exportPass([toPortableRecord(s.records[id])]);assert.equal(exp.payload.items[0].task.status,'Done');assert.equal(exp.payload.items[0].task.tags,'予定型, 例示');assert(!Object.hasOwn(exp.payload.items[0].task,'taskKind'));pass('PASS export and model CAS preserve provenance, tags, statuses; no extra field');
const adapter=makePassBackupAdapter({relatedUrlsStorage:'json-string',allowProvenanceRestore:true}),backup=makeBackup(s,{adapter}),restored=parseBackup(stringifyBackup(backup,{adapter}),{adapter});assert.equal(restored.tasks[0].draft.tags,'予定型, 例示');assert.equal(restored.tasks[0].draft.status,'Done');assert(!Object.hasOwn(restored.tasks[0].draft,'taskKind'));pass('backup round trip retains ordinary mode tags and valid statuses');
console.log(n+'/'+n+' PASS');
