// Deterministic, on-device Japanese memo helper. No network, execution, or AI model.
export const TEXT_INTAKE_LIMITS=Object.freeze({characters:12000,items:50});
const digit=s=>s.replace(/[０-９]/g,c=>String(c.charCodeAt(0)-0xff10)).replace(/[／：－]/g,c=>({'／':'/','：':':','－':'-'}[c]));
const pad=n=>String(n).padStart(2,'0');
const iso=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const day=(y,m,d)=>{if(!Number.isInteger(y)||y<1000||y>9999||m<1||m>12||d<1||d>31)return null;const x=new Date(y,m-1,d,12);return x.getFullYear()===y&&x.getMonth()===m-1&&x.getDate()===d?x:null;};
const offset=(d,n)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n,12);
const urls=s=>[...s.matchAll(/https?:\/\/[^\s、。！？！，；]+/gi)].map(m=>({start:m.index,end:m.index+m[0].length}));
const inside=(ranges,i)=>ranges.some(r=>i>=r.start&&i<r.end);
const masked=(s,ranges)=>s.split('').map((c,i)=>inside(ranges,i)?' ':c).join('');
const bullet=s=>s.replace(/^\s*(?:[-*•●○■□▪◦・]\s*|[①②③④⑤⑥⑦⑧⑨⑩]\s*|\d{1,2}[.)．）]\s+)/u,'').trim();
const taskLike=s=>/(?:提出|受験|作成|実施|確認|対応|登録|予約|連絡|返信|購入|参加|準備|修正|申請|申し込|申し込み|応募|提出物|レポート|課題|試験|テスト|会議|打合せ|打ち合わせ|説明会|面接|勉強|練習|買い物|支払|振込|返却|更新|提出する|やる|する|行く|読む|書く|調べる|送る|終わらせる|まとめる|受ける|TOEIC|TOEFL|英検|CSWA|CSWP|インターン)/iu.test(s);
const metadataLead=s=>/^(?:提出期限|受付期限|応募期限|期限|締切|〆切|期日|提出日|予定日|日時|時間|場所|詳細|備考|メモ|カテゴリ|分類)\s*[:：]/u.test(s.trim());
const dateLead=s=>/^(?:(?:提出期限|受付期限|応募期限|期限|締切|〆切|期日|提出日)\s*[:：]?\s*)?(?:(?:\d{4}[-/年])?\d{1,2}(?:[-/]\d{1,2}|月\d{1,2}日|日(?!間|分))|今日|本日|明日|明後日|あさって|(?:今週|来週|再来週)[月火水木金土日])/u.test(digit(s.trim()));
function dateHasTitle(raw){
 const s=digit(raw.trim()),safe=masked(s,urls(s));if(!dateLead(s))return false;
 const dates=parseDates(safe),times=parseTimes(safe);if(dates.length!==1)return false;
 const remainder=stripRanges(safe,[...dates,...times]).replace(/[(（][月火水木金土日](?:曜(?:日)?)?[）)]/gu,'').replace(/(?:提出期限|受付期限|応募期限|締切|〆切|期限|期日|提出日|予定日|までに|まで|から|以降|以内|頃|中に|予定|日時|時間|に)/gu,'').replace(/[\s:：〜～ー\-~、。;]/gu,'');
 return /[\p{L}\p{N}]/u.test(remainder);
}
function segments(raw){
 const lines=[];
 for(const line of raw.replace(/\r\n?/g,'\n').split('\n')){
  const protectedRanges=urls(line);let start=0;const cut=i=>{const part=line.slice(start,i).trim();if(part)lines.push(part);start=i+1;};
  for(let i=0;i<line.length;i++){
   if(inside(protectedRanges,i))continue;
   const c=line[i];if(c===';'||c==='；'){cut(i);continue;}
   if(c==='、'||c==='。'||c==='，'||c===','){
    const before=line.slice(start,i).trim(),after=line.slice(i+1).trim();if(!before||!after)continue;
    // Time/date fragments after punctuation are not necessarily a new task.
    const nextPart=after.split(/[、。，,；;]/)[0];const dateStarts=dateLead(after);const nextHasTask=taskLike(nextPart);const leftHasTask=taskLike(before)||dateHasTitle(before);
    if(!metadataLead(after)&&((dateStarts&&leftHasTask&&dateHasTitle(nextPart))||(leftHasTask&&nextHasTask&&!dateStarts&&c!=='。')))cut(i);
   }
  }
  const end=line.slice(start).trim();if(end){if(metadataLead(end)&&lines.length)lines[lines.length-1]+='\n'+end;else lines.push(end);}
 }
 return lines;
}
function parseDates(s,base){
 const found=[];const occupy=(m,type,parts)=>{const start=m.index,end=start+m[0].length;if(found.some(x=>start<x.end&&end>x.start))return;found.push({start,end,type,parts,raw:m[0]});};
 const read=(re,type,fn)=>{for(const m of s.matchAll(re))occupy(m,type,fn(m));};
 // Longer formats are scanned first so a day/month in a full date is never counted twice.
 read(/(?<!\d)(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日(?!間)/gu,'full',m=>[+m[1],+m[2],+m[3]]);
 read(/(?<![\d/])(\d{4})([-/])(\d{1,2})\2(\d{1,2})(?![\d/])/gu,'full',m=>[+m[1],+m[3],+m[4]]);
 read(/(?<![\d/])(\d{1,2})\/(\d{1,2})\/(\d{4})(?![\d/])/gu,'full',m=>[+m[3],+m[1],+m[2]]);
 read(/(?<!\d)(\d{1,2})月\s*(\d{1,2})日(?!間)/gu,'month',m=>[+m[1],+m[2]]);
 read(/(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/gu,'month',m=>[+m[1],+m[2]]);
 read(/(?:明後日|あさって|明日|あした|今日|本日)(?![々])/gu,'relative',m=>[(['明後日','あさって'].includes(m[0])?2:['明日','あした'].includes(m[0])?1:0)]);
 read(/(?:(再来週|来週|今週)\s*(?:の)?\s*)([月火水木金土日])曜(?:日)?/gu,'weekday',m=>[m[1],m[2]]);
 read(/(?<![\d月])(\d{1,2})日(?!間|分|程|ごと|おき|目|前|後|以降|以上|以内|連続|進)/gu,'day',m=>[+m[1]]);
 return found.sort((a,b)=>a.start-b.start);
}
function resolveDate(token,base,warnings){
 const y=base.getFullYear(),m=base.getMonth()+1;const today=iso(base);let d=null;
 if(token.type==='full')d=day(...token.parts);
 if(token.type==='month'){
  const [mm,dd]=token.parts;d=day(y,mm,dd);if(!d||iso(d)<today)d=day(y+1,mm,dd);
  // An implicit leap day in a non-leap year is not guessed several years ahead.
  if(d)warnings.push(`年の指定なし：${iso(d)}（今年または翌年）として候補化しました。`);
 }
 if(token.type==='relative')d=offset(base,token.parts[0]);
 if(token.type==='weekday'){
  const weekday='日月火水木金土'.indexOf(token.parts[1]);const monday=offset(base,-((base.getDay()+6)%7));const w={'今週':0,'来週':1,'再来週':2}[token.parts[0]];
  d=offset(monday,w*7+(weekday+6)%7);warnings.push(`曜日指定：${iso(d)}として候補化しました。`);
 }
 if(token.type==='day'){
  const [dd]=token.parts;for(let i=0;i<12&&!d;i++){const next=new Date(y,m-1+i,1,12);const v=day(next.getFullYear(),next.getMonth()+1,dd);if(v&&iso(v)>=today)d=v;}
  if(d)warnings.push(`月の指定なし：直近の${iso(d)}として候補化しました。`);
 }
 if(!d){warnings.push(`存在しない日付「${token.raw}」です。期限を確認してください。`);return '';}
 if(iso(d)<today)warnings.push(`期限候補 ${iso(d)} は過去の日付です。確認してください。`);
 return iso(d);
}
function parseTimes(s){
 const found=[];const add=(m,parts)=>{const start=m.index,end=start+m[0].length;if(found.some(x=>start<x.end&&end>x.start))return;found.push({start,end,raw:m[0],parts});};
 for(const m of s.matchAll(/(?<!\d)(午前|午後)?\s*(\d{1,2}):(\d{1,2})(?!\d)/gu))add(m,[+m[2],+m[3],m[1]||'']);
 for(const m of s.matchAll(/(?<!\d)(午前|午後)?\s*(\d{1,2})時(?:\s*(\d{1,2})分|\s*(半))?(?!間|限)/gu))add(m,[+m[2],m[4]?30:+(m[3]||0),m[1]||'']);
 for(const m of s.matchAll(/正午/gu))add(m,[12,0,'']);
 return found.sort((a,b)=>a.start-b.start);
}
function resolveTime(t,warnings){let [h,m,period]=t.parts;if(period&&h>=1&&h<=12)h=(h%12)+(period==='午後'?12:0);else if(period){warnings.push(`時刻「${t.raw}」が不正です。`);return '';}if(h>23||h<0||m>59||m<0){warnings.push(`時刻「${t.raw}」が不正です。`);return '';}return `${pad(h)}:${pad(m)}`;}
const categoryRules=[['就職活動',/(?:就活|インターン|早期選考|エントリーシート|企業説明会|会社説明会|面接|応募|採用|ES提出)/i],['天文部',/(?:天文部|部会|観望会|部室|部活動)/],['資格',/(?:TOEIC|TOEFL|英検|ITパスポート|基本情報技術者|応用情報技術者|資格試験|資格取得|CSWA|CSWP)/i],['大学',/(?:授業|講義|実験|レポート|課題|大学|履修|ゼミ|提出物|期末試験|中間試験|演習)/],['開発',/(?:開発|実装|デバッグ|バグ|GitHub|リポジトリ|コード|プログラム|設計|CAD|アプリ改修)/i],['生活',/(?:買い物|洗濯|掃除|ごみ出し|ゴミ出し|家賃|電気代|水道代|支払い|病院|通院)/]];
function categoryFor(s,categories,warnings){const hits=categoryRules.filter(([name,re])=>categories.includes(name)&&re.test(s)).map(x=>x[0]);if(hits.length===1)return hits[0];if(hits.length>1)warnings.push(`カテゴリ候補が複数（${hits.join('、')}）あります。選び直してください。`);return categories.includes('その他')?'その他':'';}
function stripRanges(s,ranges){return s.split('').map((c,i)=>inside(ranges,i)?' ':c).join('');}
function titleFrom(s){return s.replace(/\s+/g,' ').replace(/^(?:課題名|タスク名|タイトル|提出期限|受付期限|応募期限|期限|締切|〆切|期日|提出日)\s*[:：]\s*/u,'').replace(/^(?:までに|まで|締切|〆切|期限|日付|の予定|に)\s*[:：]?\s*/u,'').replace(/\s*(?:までに|まで|が期限|が締切|期限|締切|〆切|予定日)\s*$/u,'').replace(/^[、。,:：;；\s]+|[、。,:：;；\s]+$/gu,'').trim();}
export function parseTaskText(input,{now=new Date(),categories=[]}={}){
 if(typeof input!=='string')throw Error('文章を入力してください。');if(input.length>TEXT_INTAKE_LIMITS.characters)throw Error(`文章は${TEXT_INTAKE_LIMITS.characters.toLocaleString('ja-JP')}文字以内で入力してください。分割して登録できます。`);
 const base=now instanceof Date?now:new Date(now);if(!Number.isFinite(base.getTime()))throw Error('現在日時を確認できません。');
 const names=[...new Set((Array.isArray(categories)?categories:[]).map(c=>typeof c==='string'?c:c?.name).filter(x=>typeof x==='string'&&x))];
 const parts=segments(input);if(parts.length>TEXT_INTAKE_LIMITS.items)throw Error(`一度に確認できるタスクは${TEXT_INTAKE_LIMITS.items}件までです。分割してください。`);
 const items=[];const warnings=[];if(!parts.length)return {items,warnings:['文章が空です。登録するタスクを入力してください。']};
 for(const source of parts){
  const s=bullet(digit(source));if(!s)continue;const safe=masked(s,urls(s));const ws=[];const strips=[];let due='',dueTime='';
  const dates=parseDates(safe,base),times=parseTimes(safe);const recurring=/(?:毎日|毎週|毎月|毎年|隔週|曜日ごと|日おき|日ごと|繰り返し)/u.test(safe);
  if(recurring)ws.push('繰り返し予定の可能性があります。今回の登録日を手動で指定してください。');
  if(dates.length>1)ws.push('日付が複数あります。期限を1つ選んでください。');
  else if(dates.length===1&&!recurring){const date=dates[0];due=resolveDate(date,base,ws);if(due){strips.push(date);const weekday=s.slice(date.end).match(/^\s*[(（]([月火水木金土日])(?:曜(?:日)?)?[）)]/u);if(weekday){strips.push({start:date.end,end:date.end+weekday[0].length});const dateDay=new Date(due+'T12:00:00').getDay();if('日月火水木金土'[dateDay]!==weekday[1])ws.push(`日付と曜日（${weekday[1]}）が一致しません。期限を確認してください。`);}}}
  else if(dates.length===0&&/(?:来週|再来週|今週|来月|再来月|今月|\d{1,2}曜|[月火水木金土日]曜|\d{1,2}日後|\d{1,2}日以内|期限未定|近日|今度|次回)/u.test(safe))ws.push('日付が曖昧です。期限を確認してください。');
  if(times.length>1)ws.push('時刻が複数あります。期限時刻を1つ選んでください。');
  else if(times.length===1){const time=resolveTime(times[0],ws);if(time&&due){dueTime=time;strips.push(times[0]);}else if(time)ws.push('時刻の指定に対応する期限日を確認してください。');}
  let category='';const catMatch=[...safe.matchAll(/(?:\[|【)([^\]】]{1,60})(?:\]|】)|(?:カテゴリ|分類)\s*[:：]\s*([^\s、。;；,]{1,60})/gu)].filter(m=>names.includes(m[1]||m[2]));
  if(catMatch.length===1){category=catMatch[0][1]||catMatch[0][2];strips.push({start:catMatch[0].index,end:catMatch[0].index+catMatch[0][0].length});}
  else if(catMatch.length>1)ws.push('カテゴリ指定が複数あります。確認してください。');
  if(!category)category=categoryFor(safe,names,ws);
  const tags=[];for(const t of safe.matchAll(/(?<![\p{L}\p{N}])(?:#|＃)([^\s#,＃、。;；]{1,60})/gu)){if(!tags.includes(t[1]))tags.push(t[1]);strips.push({start:t.index,end:t.index+t[0].length});}
  // Add only obvious common tags; these are suggestions, not assertions.
  if(/課題|レポート/u.test(safe)&&!tags.includes('課題'))tags.push('課題');
  if(/提出/u.test(safe)&&!tags.includes('提出'))tags.push('提出');
  if(/(?:試験|受験)/u.test(safe)&&!tags.includes('試験'))tags.push('試験');
  const tagText=tags.join(', ');if(tagText.length>240)ws.push('タグが長すぎます。240文字以内に修正してください。');
  // Also strip deadline suffixes immediately adjacent to consumed date/time tokens.
  for(const r of [...strips]){const m=s.slice(r.end).match(/^\s*(?:までに|まで|締切|〆切|期限)(?:\s*[:：])?/u);if(m)strips.push({start:r.end,end:r.end+m[0].length});const p=s.slice(0,r.start).match(/(?:提出期限|受付期限|応募期限|期限|締切|〆切|期日|提出日)\s*[:：]?\s*$/u);if(p)strips.push({start:r.start-p[0].length,end:r.start});}
  let title=titleFrom(stripRanges(s,strips));if(!title){title=s;ws.push('タイトルを抽出できませんでした。内容を修正してください。');}
  if(title.length>120)ws.push('タイトルが120文字を超えています。短く修正してください。');
  if(!taskLike(title))ws.push('タスク名が明確ではない可能性があります。内容を確認してください。');
  if(urls(s).length)ws.push('URLは元の文に残しています。必要なら詳細を編集してください。');
  items.push({title,due,dueTime,category,tags:tagText,notes:'',source,warnings:ws});
 }
 if(!items.length)warnings.push('登録できる候補がありません。');
 if(items.length>1&&items.some(x=>x.warnings.length))warnings.push('各候補の注意事項をご確認ください。');
 return {items,warnings};
}
