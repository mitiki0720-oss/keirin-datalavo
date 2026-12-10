import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const BASE='8c744d2b01ca711dd2dc0865c3fcd2d5f303e59a', root='.tmp/ex41d', hist='public/data/analytics/kurari-ex/history/daily';
fs.mkdirSync(root,{recursive:true});
const save=(n,x)=>fs.writeFileSync(path.join(root,n),JSON.stringify(x,null,2)+'\n');
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const all=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(x=>x.isDirectory()?all(path.join(d,x.name)):[path.join(d,x.name)]).sort();
const git=(...a)=>execFileSync('git',a,{maxBuffer:128*1024*1024,timeout:90000});
const hash=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const valid=x=>typeof x==='string'&&/^\d{6}$/.test(x);
const n=s=>String(s??'').normalize('NFKC').replace(/[\s\u3000]/gu,'');
const clean=s=>n(String(s??'').normalize('NFKC').split('/')[0].split('登録番号')[0]);
const vn=s=>n(s).replace(/競輪場$/u,'');
const checks=[],failures=[],manifest=[],target=new Map(),events=new Map(),allRaces=new Map(),venueAliases=new Map(),historyManifest=[],counts={};
const check=(key,ok,detail={})=>{checks.push({key,ok,detail});console.log(key,ok?'PASS':'FAIL',JSON.stringify(detail));};
const car=x=>/^[1-9]$/.test(String(x??''))?Number(x):null;
const eventKey=(date,venue,r,carNo)=>[date,vn(venue),Number(r),Number(carNo)].join('|');
const raceEventKey=(date,venue,r)=>[date,vn(venue),Number(r)].join('|');
const rawDocuments=all(hist).filter(f=>f.endsWith('.generated.json'));
let starters=0,withEntries=0,validCount=0,invalidCount=0;
for(const p of rawDocuments){
 const b=fs.readFileSync(p),j=JSON.parse(b);const expected=git('rev-parse',BASE+':'+p).toString().trim();assert.equal(blob(b),expected);
 historyManifest.push({path:p,date:j.date,blob:expected,sha256:hash(b),raceCount:j.items.length});
 for(const r of j.items){
  assert.equal(r.date,j.date);assert(!allRaces.has(r.raceKey));allRaces.set(r.raceKey,r);
  const s=r.starters??[];if(s.length)withEntries++;
  const v=vn(r.venueName);const aliases=venueAliases.get(v)??new Set();aliases.add(r.venueKey);venueAliases.set(v,aliases);
  for(let i=0;i<s.length;i++){
   const x=s[i];starters++;
   if(valid(x.registrationNo)){validCount++;continue;}
   invalidCount++;
   const k=r.raceKey+'#'+i;
   const explicit=[...String(x.name??'').normalize('NFKC').matchAll(/登録番号\s*[:：]?\s*([0-9]{5,6})(?!\d)/gu)].map(m=>m[1]);
   const t={key:k,raceKey:r.raceKey,date:r.date,venueKey:r.venueKey,venueName:r.venueName,raceNumber:r.raceNumber,carNo:car(x.carNo),rawCarNo:x.carNo,starterIndex:i,rawName:x.name??'',rawRegistrationNo:x.registrationNo??null,rawRegistrationType:x.registrationNo===undefined?'undefined':x.registrationNo===null?'null':typeof x.registrationNo,oldIdentityStatus:x.identityStatus??null,embeddedRegistrationNos:[...new Set(explicit)],evidence:[],status:'HOLD_NO_ARCHIVE_CAR',operationStatus:r.operationStatus??'',raceClass:r.raceClass??''};
   target.set(k,t);
   const ek=eventKey(r.date,r.venueName,r.raceNumber,t.carNo);
   const list=events.get(ek)??[];list.push(t);events.set(ek,list);
  }
 }
}
check('history_scope',rawDocuments.length===149&&allRaces.size===11280&&withEntries===5732&&starters===40919&&validCount===29381&&invalidCount===11538,{days:rawDocuments.length,races:allRaces.size,withEntries,starters,validCount,invalidCount});
assert.equal(invalidCount,11538);assert.equal(allRaces.size,11280);
const prior=read('.tmp/ex41c-prior/source-manifest.json');
const oldIndex=read('public/data/analytics/kurari-ex/exact/riders/index.generated.json').items;
const knownIDs=new Set(oldIndex.map(r=>r.registrationNo));assert.equal(knownIDs.size,2415);
const prevB=read('.tmp/ex41b-manifest.json');assert.equal(prevB.rows.length,28);
const priorCorrections=new Map(prevB.rows.map(r=>[r.raceKey+'#'+r.carNo,r]));
const sourcePaths=['public/data/races/keirin-jp-entries.generated.json','public/data/races/keirin-jp-results.generated.json'];
const inputSources=prior.filter(x=>sourcePaths.includes(x.path));
for(const x of prevB.sources){const p='public/data/races/keirin-jp-'+x.type+'.generated.json';if(!inputSources.some(m=>m.path===p&&m.blob===x.blob))inputSources.push({path:p,commit:x.commit,blob:x.blob,date:x.date,fromEX41B:true});}
const seen=new Set(),seenRace=new Set(),unmapped=new Map(),sourceDates=new Map();
function collect(m){
 const sk=m.path+'|'+m.blob;if(seen.has(sk))return;seen.add(sk);
 try{
  const b=git('show',m.commit+':'+m.path);assert.equal(blob(b),m.blob);if(m.sha256)assert.equal(hash(b),m.sha256);
  const j=JSON.parse(b);assert.equal(j.source?.provider,'KEIRIN.JP');assert(/^\d{4}-\d\d-\d\d$/.test(j.date));if(m.date)assert.equal(j.date,m.date);
  const kind=m.path.includes('entries')?'ENTRY':'RESULT';
  const d={...m,sha256:hash(b),payloadDate:j.date,generatedAt:j.generatedAt??null,kind,matchedRows:0,usableRaces:0};
  const dates=sourceDates.get(kind)??new Set();dates.add(j.date);sourceDates.set(kind,dates);
  for(const v of j.venues??[]){
   if(v.date!==j.date)continue;
   const venue=vn(v.venueName);const alias=venueAliases.get(venue);
   if(!alias||alias.size!==1){const k=v.venueName;unmapped.set(k,(unmapped.get(k)??0)+1);continue;}
   for(const r of v.races??[]){
    if(kind==='ENTRY'?r.entryStatus!=='available':r.resultStatus!=='confirmed'||r.operationStatus!=='finished')continue;
    if(!Number.isInteger(Number(r.raceNumber))||Number(r.raceNumber)<1||Number(r.raceNumber)>12)continue;
    const rows=kind==='ENTRY'?r.entries:r.finishOrder;if(!Array.isArray(rows)||!rows.length)continue;
    const raceKey=raceEventKey(j.date,v.venueName,r.raceNumber);
    seenRace.add(raceKey);d.usableRaces++;
    const carCount=new Map();for(const x of rows){const c=car(x.carNo);carCount.set(c,(carCount.get(c)??0)+1);}
    for(const x of rows){
     const c=car(x.carNo);if(c===null)continue;
     const list=events.get(eventKey(j.date,v.venueName,r.raceNumber,c));if(!list)continue;
     for(const t of list){
      const proof={kind,commit:m.commit,blob:m.blob,path:m.path,payloadDate:j.date,generatedAt:j.generatedAt??null,venueName:v.venueName,venueCode:v.venueCode,raceNumber:Number(r.raceNumber),carNo:c,id:x.registrationNo??null,name:x.name??null,source:x.source??j.source.provider,rank:kind==='RESULT'?x.rank??null:null,term:x.graduationTerm??null,prefecture:x.prefecture??null,duplicateCar:carCount.get(c)!==1};
      t.evidence.push(proof);d.matchedRows++;
     }
    }
   }
  }
  manifest.push(d);
 }catch(e){failures.push({...m,error:String(e).slice(0,300)});}
}
for(const m of inputSources)collect(m);
// Recover missing date coverage and gaps within captured days using bounded extra snapshots.
// Pick up to two distinct non-selected blobs per JST day per feed (oldest and median modified commit).
// Do not claim exhaustive intraday history. Only inspect unresolved event dates.
const pendingDates=new Set([...target.values()].filter(t=>!t.evidence.some(e=>valid(e.id))).map(t=>t.date));
for(const p of sourcePaths){
 const raw=git('log','--format=%H%x09%cI',BASE,'--',p).toString().trim().split('\n').filter(Boolean);
 const groups=new Map();
 for(const l of raw){const [c,t]=l.split('\t');const jst=new Date(Date.parse(t)+9*3600000).toISOString().slice(0,10);if(!pendingDates.has(jst))continue;const a=groups.get(jst)??[];a.push([c,t]);groups.set(jst,a);}
 let extra=0;
 for(const [date,a] of groups){
  for(const [commit,commitTime] of [a.at(-1),a[Math.floor(a.length/2)]]){
   try{const b=git('rev-parse',commit+':'+p).toString().trim();if(seen.has(p+'|'+b))continue;collect({path:p,commit,commitTime,blob:b,extraSnapshot:true,commitJstDate:date});extra++;}catch(e){failures.push({path:p,commit,error:String(e)});}
  }
 }
 console.log('EXTRA_SNAPSHOTS',p,extra);
}
const aliasNames={
 '130127':['ジョセフトゥルーマン','トゥルーマン'],'130129':['マチルドグロ','グロ'],'130133':['マシューリチャードソン','リチャードソ'],'130134':['エレセアンドルーズ','アンドルーズ'],'130135':['ヘティファンデルワウ','ファンデルワ']
};
const aliasNorm=s=>clean(s).replace(/[・･]/gu,'');
function nameMatch(t,e){
 if(clean(t.rawName)&&clean(t.rawName)===clean(e.name))return true;
 const a=aliasNames[e.id];return !!a&&a.includes(aliasNorm(t.rawName))&&a.includes(aliasNorm(e.name));
}
for(const t of target.values()){
 const r=allRaces.get(t.raceKey);const sameCar=(r.starters??[]).filter(x=>car(x.carNo)===t.carNo);
 if(t.carNo===null||sameCar.length!==1){t.status='HOLD_OLD_CAR_INVALID_OR_DUPLICATE';continue;}
 if((venueAliases.get(vn(t.venueName))?.size??0)!==1){t.status='HOLD_VENUE_AMBIGUOUS';continue;}
 const proofs=t.evidence;const usable=proofs.filter(e=>valid(e.id)&&!e.duplicateCar&&clean(e.name));
 const ids=[...new Set(usable.map(e=>e.id))];t.officialIds=ids;
 if(proofs.some(e=>e.duplicateCar)){t.status='HOLD_OFFICIAL_DUPLICATE_CAR';continue;}
 if(ids.length>1){t.status='HOLD_OFFICIAL_ID_CONFLICT';continue;}
 if(!ids.length){t.status=proofs.length?'HOLD_OFFICIAL_ID_OR_NAME_MISSING':seenRace.has(raceEventKey(t.date,t.venueName,t.raceNumber))?'HOLD_OFFICIAL_CAR_NOT_FOUND':'HOLD_NO_ARCHIVE_RACE';continue;}
 const id=ids[0];
 if(!usable.every(e=>nameMatch(t,e))){t.status='HOLD_NAME_CONFLICT';continue;}
 if(t.embeddedRegistrationNos.some(x=>x!==id)){t.status='HOLD_EMBEDDED_ID_CONFLICT';continue;}
 if(t.rawRegistrationNo!==null&&String(t.rawRegistrationNo).trim()&&String(t.rawRegistrationNo).replace(/\D/g,'')&&String(t.rawRegistrationNo).replace(/\D/g,'')!==id){t.status='HOLD_RAW_INVALID_ID_CONFLICT';continue;}
 const peerIds=r.starters.filter((s,i)=>i!==t.starterIndex).map(s=>priorCorrections.get(r.raceKey+'#'+s.carNo)?.newId??s.registrationNo);
 if(peerIds.includes(id)){t.status='HOLD_PEER_ID_COLLISION';continue;}
 t.candidateId=id;t.candidateName=usable[0].name;t.inExisting2415=knownIDs.has(id);
 t.sourceKinds=[...new Set(usable.map(e=>e.kind))];
 t.status=knownIDs.has(id)?'PASS_EVENT_ID_CANDIDATE':'HOLD_NEW_MASTER_ID';
}
const byRace=new Map();for(const t of target.values())if(t.status==='PASS_EVENT_ID_CANDIDATE'){const k=t.raceKey+'#'+t.candidateId;const a=byRace.get(k)??[];a.push(t);byRace.set(k,a);}
for(const a of byRace.values())if(a.length>1)for(const t of a)t.status='HOLD_CANDIDATE_ID_COLLISION';
for(const t of target.values())counts[t.status]=(counts[t.status]??0)+1;
const resolved=[...target.values()].filter(t=>t.status==='PASS_EVENT_ID_CANDIDATE');
check('full_11538_disposition',target.size===11538&&Object.values(counts).reduce((a,b)=>a+b,0)===11538,{counts});
check('archived_source_hashes',failures.length===0,{verified:manifest.length,failures:failures.length});
check('no_name_only_fill',resolved.every(t=>t.evidence.some(e=>e.id===t.candidateId&&nameMatch(t,e))&&valid(t.candidateId)&&t.carNo!==null));
check('candidate_keys_unique',new Set(resolved.map(t=>t.raceKey+'#'+t.carNo)).size===resolved.length);
check('source_unchanged',historyManifest.every(m=>blob(fs.readFileSync(m.path))===m.blob));
const summary={step:'EX41D',base:BASE,status:'HOLD_FULL_IDENTITY',scope:{days:rawDocuments.length,races:allRaces.size,withEntries,starters,validCount,invalidCount},counts,checks,sourceCount:manifest.length,sourceFailures:failures.length,sourceDates:Object.fromEntries([...sourceDates].map(([k,v])=>[k,v.size])),unmappedVenues:[...unmapped],pendingDates:[...pendingDates].sort(),candidateCount:resolved.length,candidateIds:new Set(resolved.map(t=>t.candidateId)).size,candidateRaces:new Set(resolved.map(t=>t.raceKey)).size,proofBreakdown:resolved.reduce((a,t)=>(a[t.sourceKinds.sort().join('+')]=(a[t.sourceKinds.sort().join('+')]??0)+1,a),{}),rawTypes:[...target.values()].reduce((a,t)=>(a[t.rawRegistrationType]=(a[t.rawRegistrationType]??0)+1,a),{}),embeddedIdCount:[...target.values()].filter(t=>t.embeddedRegistrationNos.length).length,limits:['Saved official-derived archives, not independent live result pages.','Selected archive snapshots plus bounded supplemental oldest/median snapshots, not all intraday commits.','ID matching only on exact race date, venue, number, car and normalized name.','Candidate status not production adoption. Master crosscheck in local audit.','Missing races EX41E, valid-but-wrong IDs EX41F separate.']};
save('summary.json',summary);save('missing-id-ledger.json',[...target.values()]);save('source-manifest.json',manifest);save('history-manifest.json',historyManifest);save('archive-failures.json',failures);
console.log('EX41D_SUMMARY',JSON.stringify(summary));
if(checks.some(x=>!x.ok))process.exitCode=1;
