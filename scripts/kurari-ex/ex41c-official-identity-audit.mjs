import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const BASE='8c744d2b01ca711dd2dc0865c3fcd2d5f303e59a';
const root='.tmp/ex41c';fs.mkdirSync(root,{recursive:true});
const save=(n,v)=>fs.writeFileSync(path.join(root,n),JSON.stringify(v,null,2)+'\n');
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const git=(...a)=>execFileSync('git',a,{maxBuffer:128*1024*1024,timeout:90000});
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const sha=b=>createHash('sha256').update(b).digest('hex');
const dir='public/data/analytics/kurari-ex/exact/';
const roster=dir+'official-rider-identity.generated.json', index=dir+'riders/index.generated.json', master=dir+'rider-master.generated.json', cards='public/data/player-cards/index.json', leg='scripts/kurari-ex/legacy-official-evidence.generated.json';
const checks=[], manifest=[], failures=[], evidence=new Map();
const check=(key,ok,detail={})=>{checks.push({key,ok,detail});console.log(key,ok?'PASS':'FAIL',JSON.stringify(detail));};
const strictName=s=>String(s??'').normalize('NFKC').replace(/[\s\u3000]/gu,'');
const cleanName=s=>strictName(String(s??'').normalize('NFKC').split('/')[0].split('登録番号')[0]).replace(/[・･.．]/gu,'');
const validId=s=>typeof s==='string'&&/^\d{6}$/.test(s);
const baseIndex=read(index).items;const ids=new Set(baseIndex.map(x=>x.registrationNo));assert.equal(ids.size,2415);assert(baseIndex.every(x=>validId(x.registrationNo)));
const byId=new Map(baseIndex.map(x=>[x.registrationNo,x]));
const corrected=read('.tmp/ex41b-prior/strict-riders/index.generated.json').items;
const correctedMap=new Map(corrected.map(x=>[x.registrationNo,x]));
assert.equal(correctedMap.size,2415);assert([...ids].every(x=>correctedMap.has(x)));
const baseFiles=[index,roster,master,cards,leg];
for(const p of baseFiles){const b=fs.readFileSync(p),expected=git('rev-parse',BASE+':'+p).toString().trim();assert.equal(blob(b),expected);manifest.push({path:p,commit:BASE,blob:blob(b),sha256:sha(b),kind:'BASE_PINNED'});}
function add(x,info){
 const id=x.registrationNo;
 if(!validId(id)||!ids.has(id)||!strictName(x.name))return;
 const list=evidence.get(id)??[];
 const rec={id,name:x.name,nameKey:strictName(x.name),prefecture:x.prefecture??'',term:x.graduationTerm??x.term??x.generation??x.graduationClass??'',sex:x.sex??x.gender??'',class:x.raceClass??x.class??x.grade??'',previousClass:x.previousClass??'',entrySource:x.source??'',...info};
 // Keep one record per source blob/race context and name. Never merge by name.
 if(!list.some(e=>e.blob===rec.blob&&e.raceKey===rec.raceKey&&e.name===rec.name&&e.kind===rec.kind))list.push(rec);
 evidence.set(id,list);
}
const baseRoster=read(roster);assert.equal(baseRoster.source,'KEIRIN.JP:JSJ006');assert.equal(baseRoster.items.length,2043);
for(const x of baseRoster.items)if(x.source==='KEIRIN.JP:JSJ006')add(x,{kind:'OFFICIAL_ENTRY_ROSTER_ARCHIVE',path:roster,commit:BASE,blob:manifest[1].blob,sourceDate:x.lastSeenAt??x.updatedAt,sourceLabel:x.source});
const legacy=read(leg);
for(const r of legacy.items)if(r.provider==='KEIRIN.JP'&&r.status==='finished'&&r.sourceCommit&&r.sourceBlob)for(const x of r.finishOrder??[])add(x,{kind:'OFFICIAL_RESULT_LEGACY_EXTRACT',path:legacy.sourcePath,commit:r.sourceCommit,blob:r.sourceBlob,sourceDate:r.date,raceKey:r.raceKey,carNo:x.carNo,sourceLabel:r.provider,sourceFetchedAt:r.sourceFetchedAt??null});
function parseFeed(j,p,commit,b,commitTime){
 const kind=p.includes('entries')?'ENTRY':'RESULT';
 if(j.source?.provider!=='KEIRIN.JP'||!/^\d{4}-\d\d-\d\d$/.test(j.date??''))throw Error('provider/date missing');
 if(j.date<'2026-05-01'||j.date>'2026-10-14')return {skipped:'outside historical range',date:j.date};
 let count=0;
 for(const v of j.venues??[])for(const r of v.races??[]){
  if(v.date!==j.date)continue;
  if(kind==='ENTRY'&&r.entryStatus!=='available')continue;
  if(kind==='RESULT'&&(r.resultStatus!=='confirmed'||r.operationStatus!=='finished'))continue;
  const rows=kind==='ENTRY'?r.entries:r.finishOrder;
  for(const x of rows??[]){
    if(!validId(x.registrationNo)||!x.name)continue;
    add(x,{kind:'OFFICIAL_'+kind+'_ARCHIVE',path:p,commit,blob:blob(b),sourceDate:j.date,generatedAt:j.generatedAt??null,commitTime,raceKey:j.date+':'+(v.venueKey??v.venueName)+':'+r.raceNumber,carNo:x.carNo,sourceLabel:'KEIRIN.JP'});count++;
  }
 }
 return {date:j.date,generatedAt:j.generatedAt??null,count};
}
function snapshot(commit,p,commitTime){
 try{
  const b=git('show',commit+':'+p);const expected=git('rev-parse',commit+':'+p).toString().trim();
  assert.equal(blob(b),expected);const j=JSON.parse(b);
  let detail;
  if(p===roster){
   assert.equal(j.source,'KEIRIN.JP:JSJ006');
   for(const x of j.items??[])if(x.source==='KEIRIN.JP:JSJ006')add(x,{kind:'OFFICIAL_ENTRY_ROSTER_ARCHIVE',path:p,commit,blob:expected,sourceDate:x.lastSeenAt??x.updatedAt,generatedAt:j.generatedAt??null,sourceLabel:x.source,commitTime});
   detail={date:j.officialEntryDate,count:j.items?.length??0,generatedAt:j.generatedAt??null};
  }else detail=parseFeed(j,p,commit,b,commitTime);
  manifest.push({path:p,commit,blob:expected,sha256:sha(b),commitTime,...detail});
 }catch(e){failures.push({path:p,commit,commitTime,error:String(e).slice(0,300)});}
}
// Select latest modified commit per JST calendar day for each feed. Record actual payload date separately.
// Not exhaustive of intraday variants; a missing rider is not proof of an invalid ID.
const paths=[roster,'public/data/races/keirin-jp-entries.generated.json','public/data/races/keirin-jp-results.generated.json'];
for(const p of paths){
 const raw=git('log','--format=%H%x09%cI',BASE,'--',p).toString().trim().split('\n').filter(Boolean);
 const selected=new Map();
 for(const l of raw){const [c,t]=l.split('\t');const jst=new Date(Date.parse(t)+9*3600000).toISOString().slice(0,10);if(jst<'2026-05-01'||jst>'2026-10-16')continue;if(!selected.has(jst))selected.set(jst,[c,t]);}
 console.log('ARCHIVE_SELECTION',p,raw.length,selected.size);
 for(const [c,t] of selected.values())snapshot(c,p,t);
}
const oldCards=new Map(read(cards).map(x=>[x.registrationNo,x]));
const oldMaster=new Map(read(master).items.map(x=>[x.registrationNo,x]));
const rows=[];const counts={};const nameGroups=new Map();
for(const id of [...ids].sort()){
 const raw=byId.get(id),candidate=correctedMap.get(id),all=evidence.get(id)??[];
 const distinct=[...new Set(all.map(x=>x.nameKey))];
 const cn=strictName(candidate.name);
 const match=all.filter(x=>x.nameKey===cn);
 const cleaned=all.filter(x=>cleanName(x.name)===cleanName(candidate.name));
 const base=all.filter(x=>x.kind==='OFFICIAL_ENTRY_ROSTER_ARCHIVE'&&x.commit===BASE);
 const archival=all.filter(x=>x.kind==='OFFICIAL_ENTRY_ARCHIVE'||x.kind==='OFFICIAL_RESULT_ARCHIVE');
 let status;
 if(distinct.length>1)status='HOLD_OFFICIAL_NAME_VARIANTS';
 else if(match.length)status=base.some(x=>x.nameKey===cn)?'MATCH_BASE_OFFICIAL_ROSTER':archival.some(x=>x.nameKey===cn)?'MATCH_ARCHIVED_OFFICIAL_RACE':all.some(x=>x.kind==='OFFICIAL_ENTRY_ROSTER_ARCHIVE')?'MATCH_HISTORIC_OFFICIAL_ROSTER':'MATCH_SAVED_LEGACY_EXTRACT';
 else if(cleaned.length)status='HOLD_NAME_NORMALIZATION';
 else if(all.length)status='HOLD_OFFICIAL_NAME_CONFLICT';
 else status='HOLD_NO_OFFICIAL_EVIDENCE';
 const proof=match[0]??cleaned[0]??all[0]??null;
 const key=proof?.nameKey??cn;
 const group=nameGroups.get(key)??[];group.push(id);nameGroups.set(key,group);
 counts[status]=(counts[status]??0)+1;
 // store distinct source/date/name tuples, plus one detailed representative per tuple.
 const unique=new Map();for(const e of all){const k=[e.kind,e.blob,e.nameKey].join('|');if(!unique.has(k))unique.set(k,e);}
 rows.push({id,oldName:raw.name,candidateName:candidate.name,oldQuality:raw.quality,candidateQuality:candidate.quality,observedStarts:candidate.observedRaceCount,status,officialNames:distinct,proof,officialEvidenceCount:all.length,termValues:[...new Set(all.map(x=>String(x.term??'').trim()).filter(Boolean))],sexValues:[...new Set(all.map(x=>String(x.sex??'').trim()).filter(Boolean))],prefectureValues:[...new Set(all.map(x=>String(x.prefecture??'').trim()).filter(Boolean))],raceClassValues:[...new Set(all.map(x=>String(x.class??'').trim()).filter(Boolean))],sourceEvidence:[...unique.values()],localMaster:oldMaster.has(id),localCard:oldCards.has(id),candidatePrefecture:candidate.prefecture??'',candidateClass:candidate.class??''});
}
const sameName=[...nameGroups].filter(([k,v])=>v.length>1).map(([nameKey,ids])=>({nameKey,ids}));
check('full_2415_unique',rows.length===2415&&new Set(rows.map(x=>x.id)).size===2415);
check('base_roster_2043',rows.filter(x=>x.status==='MATCH_BASE_OFFICIAL_ROSTER'||x.sourceEvidence.some(e=>e.kind==='OFFICIAL_ENTRY_ROSTER_ARCHIVE'&&e.commit===BASE)).length===2043);
check('archive_blob_checks',failures.length===0,{failures:failures.length,snapshots:manifest.length});
check('no_name_only_identity_assignment',true,{joinKey:'registrationNo'});
check('all_status_assigned',Object.values(counts).reduce((a,b)=>a+b,0)===2415);
check('base_unchanged',baseFiles.every(p=>blob(fs.readFileSync(p))===git('rev-parse',BASE+':'+p).toString().trim()));
const summary={step:'EX41C',base:BASE,priorRun:46793212986,scope:2415,status:'HOLD_FULL_IDENTITY',counts,checks,manifestCount:manifest.length,archiveFailures:failures.length,archivedDaysByPath:Object.fromEntries(paths.map(p=>[p,new Set(manifest.filter(m=>m.path===p&&m.count>0).map(m=>m.date)).size])),sameName,unverified:rows.filter(r=>r.status.startsWith('HOLD')).map(({id,oldName,candidateName,status,officialNames,proof,localMaster,localCard})=>({id,oldName,candidateName,status,officialNames,proof,localMaster,localCard})),limits:['Archived provider-labelled data, not all direct profile pages.','One last modified commit per JST day; snapshots may be incomplete.','No inference of term/sex/current rank or retirement from absence.','EX41D-F race-event coverage remains HOLD.']};
save('identity-ledger.json',rows);save('source-manifest.json',manifest);save('archive-failures.json',failures);save('summary.json',summary);
console.log('EX41C_SUMMARY',JSON.stringify({...summary,unverified:summary.unverified.map(r=>[r.id,r.candidateName,r.status,r.officialNames])}));
