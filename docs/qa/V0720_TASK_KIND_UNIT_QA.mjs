import assert from 'node:assert/strict';
import {taskKind,newTaskStatus,binaryTask,taskMoveStatuses} from '../../js/ui-helpers.js';
import {parseTaskText} from '../../js/text-intake.js';
const now=new Date(2026,11,25,12),categories=['大学','天文部','開発','就職活動','資格','生活','その他'];
let n=0;const pass=m=>{n++;console.log('PASS',m)};
const examples=[
 ['合成資格受験','event'],['合成TOEIC受験','event'],['合成期末試験','event'],
 ['合成中間試験当日','event'],['合成試験を受ける','event'],['合成TOEIC','event'],
 ['合成説明会に参加','event'],['合成会議参加','event'],['合成面接予定','event'],
 ['合成説明会へ参加する予定','event'],['合成見学会への参加','event'],
 ['合成会議に出席','event'],
 ['合成試験対策','progress'],['合成受験勉強','progress'],['合成試験準備','progress'],
 ['合成説明会の資料作成','progress'],['合成説明会参加申し込み','progress'],
 ['合成面接予定調整','progress'],['合成動作試験','progress'],['合成回帰テスト','progress'],
 ['合成不明項目','progress']
];
for(const [title,kind] of examples){
 for(const tags of ['', '試験']){
  assert.equal(taskKind({title,tags}),kind,title+' / '+tags);
  assert.equal(newTaskStatus({title,tags}),kind==='event'?'To Do':'Backlog');
 }
 const parsed=parseTaskText('2027年1月8日 '+title,{now,categories});
 assert.equal(parsed.items.length,1,title);const item=parsed.items[0];
 assert.equal(item.title,title);
 assert.equal(taskKind(item),kind,title+' / '+item.tags);
 assert.equal(newTaskStatus(item),kind==='event'?'To Do':'Backlog');
 pass('same classification on title, neutral 試験 tag and parsed memo: '+title);
}
for(const [title,tags,kind] of [
 ['合成受験','課題,試験','progress'],['合成受験','試験対策','progress'],
 ['合成受験','試験,進捗型','progress'],['合成試験対策','試験,予定型','event'],
 ['合成試験対策','予定','event'],['合成会議','課題,予定型,進捗型','progress'],
 ['合成受験','不明タグ','event'],['合成不明項目','試験','progress']
]){assert.equal(taskKind({title,tags}),kind);pass('explicit and strong tags preserved: '+tags+' / '+kind);}
for(const status of ['Backlog','To Do','Done','Doing','Waiting']){
 const item={title:'合成期末試験',tags:'試験',status},binary=['Backlog','To Do','Done'].includes(status);
 assert.equal(binaryTask(item),binary);assert.deepEqual(taskMoveStatuses(item),binary?['To Do','Done']:['Backlog','To Do','Doing','Waiting','Done']);
 assert.equal(item.status,status);pass('legacy actual status retained: '+status);
}
console.log(n+'/'+n+' PASS');
