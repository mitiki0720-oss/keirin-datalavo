import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const manifest=JSON.parse(fs.readFileSync("scripts/kurari-ex/ex41b-audit-manifest.json","utf8"));
const root=path.resolve(".tmp/ex41b");
const src="public/data/analytics/kurari-ex";
const out=path.join(root,"report");
fs.mkdirSync(out,{recursive:true});
const report={step:"EX-41B",base:manifest.base,checks:[],sourceEvidence:[],status:"HOLD_INCOMPLETE"};
const check=(key,ok,detail={})=>{report.checks.push({key,ok,detail});console.log(key,ok?"PASS":"FAIL",JSON.stringify(detail));return ok};
const hard=(key,ok,detail)=>{if(!check(key,ok,detail))throw Error(key)};
const read=f=>JSON.parse(fs.readFileSync(f,"utf8"));
const save=(f,v)=>{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,JSON.stringify(v,null,2)+"\n")};
const hash=(b)=>createHash("sha256").update(b).digest("hex");
const blob=(b)=>createHash("sha1").update("blob "+b.length+"\0").update(b).digest("hex");
const git=(...args)=>execFileSync("git",args,{maxBuffer:128*1024*1024});
const all=(d)=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?all(path.join(d,e.name)):[path.join(d,e.name)]).sort();
const sem=(v,ignore=new Set(["generatedAt"]))=>Array.isArray(v)?v.map(x=>sem(x,ignore)):v&&typeof v==="object"?Object.fromEntries(Object.keys(v).sort().filter(k=>!ignore.has(k)).map(k=>[k,sem(v[k],ignore)])):v;
const same=(a,b,ignore)=>JSON.stringify(sem(a,ignore))===JSON.stringify(sem(b,ignore));
// Only keyed grouping arrays are unordered aggregates; preserve all other array orders.
const groupKeys=["raceClass","venueKey","timeslot","carNo","raceStage","weatherCondition","bankLength"];
function canonicalGroups(v){
 if(Array.isArray(v)){
  const a=v.map(canonicalGroups);
  const key=groupKeys.find(k=>a.length&&a.every(x=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.hasOwn(x,k))&&new Set(a.map(x=>JSON.stringify(x[k]))).size===a.length);
  return key?a.sort((a,b)=>JSON.stringify(a[key])<JSON.stringify(b[key])?-1:JSON.stringify(a[key])>JSON.stringify(b[key])?1:0):a;
 }
 return v&&typeof v==="object"?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,canonicalGroups(x)])):v;
}
const groupedSame=(a,b)=>same(canonicalGroups(a),canonicalGroups(b));
const nameKey=s=>String(s??"").normalize("NFKC").split("/")[0].replace(/\s+/gu,"");
const rid=(p)=>path.basename(p).split(".")[0];
const profileMap=(dir,sub)=>new Map(all(path.join(dir,sub)).filter(p=>p.endsWith(".generated.json")).map(p=>[rid(p),read(p)]));
function run(script,history,output){
 const log=path.join(out,path.basename(output)+".log");
 const fd=fs.openSync(log,"w");
 try{execFileSync(process.execPath,[script,"--history-root="+history,"--output-root="+output,"--source=history","--generated-at=2000-01-01T00:00:00.000Z"],{stdio:["ignore",fd,fd],maxBuffer:32*1024*1024});}
 finally{fs.closeSync(fd)}
}
function pairMap(profiles){
 const map=new Map();let mirrored=0,errors=0;
 for(const [id,p] of profiles)for(const pair of p.matchups??[]){
  const other=pair.opponentRegistrationNo;const key=[id,other].sort().join(":");
  if(id===other||!/^\d{6}$/.test(other))errors++;
  if(id<other){if(map.has(key))errors++;map.set(key,pair);}
  else{mirrored++;const reverse=profiles.get(other)?.matchups?.find(x=>x.opponentRegistrationNo===id);if(!reverse||reverse.sharedRaceCount!==pair.sharedRaceCount||reverse.safeComparableRaceCount!==pair.safeComparableRaceCount||reverse.selfAheadCount!==pair.opponentAheadCount||reverse.opponentAheadCount!==pair.selfAheadCount)errors++;}
 }
 return {map,mirrored,errors};
}
function compare(a,b,ignore){
 const keys=new Set([...a.keys(),...b.keys()]);const changes=[];
 for(const key of [...keys].sort()){
  if(!a.has(key)||!b.has(key)||!same(a.get(key),b.get(key),ignore))changes.push({key,type:!a.has(key)?"added":!b.has(key)?"removed":"changed"});
 }
 return changes;
}
try{
 hard("manifest_28_unique",manifest.rows.length===28&&new Set(manifest.rows.map(r=>r.raceKey+"#"+r.carNo)).size===28&&manifest.rows.every(r=>/^\d{6}$/.test(r.oldId)&&/^\d{6}$/.test(r.newId)&&r.oldId!==r.newId));
 hard("base_ancestor",git("merge-base","--is-ancestor",manifest.base,"HEAD").length===0);
 const originals=all(path.join(src,"history/daily")).filter(p=>p.endsWith(".generated.json"));
 const docs=originals.map(p=>({p,bytes:fs.readFileSync(p),data:read(p)}));
 const allKeys=docs.flatMap(d=>d.data.items.map(r=>r.raceKey));
 hard("history_scope",docs.length===149&&allKeys.length===11280&&new Set(allKeys).size===11280,{days:docs.length,races:allKeys.length});
 const affectedIds=new Set(manifest.rows.flatMap(r=>[r.oldId,r.newId]));
 const archive=new Map();
 for(const s of manifest.sources){
  const d=docs.find(x=>x.data.date===s.date);hard("history_blob_"+s.date,!!d&&blob(d.bytes)===s.historyBlob,{sha:d&&blob(d.bytes)});
  const file="public/data/races/keirin-jp-"+s.type+".generated.json";
  const bytes=git("show",s.commit+":"+file);const data=JSON.parse(bytes);
  hard("archive_blob_"+s.date,blob(bytes)===s.blob&&data.date===s.date&&data.source?.provider==="KEIRIN.JP",{blob:blob(bytes),sha256:hash(bytes),generatedAt:data.generatedAt});
  archive.set(s.date,{...s,data});
  report.sourceEvidence.push({...s,sha256:hash(bytes),generatedAt:data.generatedAt});
 }
 const oldOverride="scripts/kurari-ex-rider-race-overrides.json";
 hard("existing_override_unchanged",blob(fs.readFileSync(oldOverride))==="5e3aecb04b6b69840df04e113db9ddb7d0a90134");
 const oldEvidence="scripts/kurari-ex/legacy-official-evidence.generated.json";
 hard("legacy_evidence_unchanged",blob(fs.readFileSync(oldEvidence))==="49d3c528135b371030236a596cfce40a1569c7cb");
 const corrected=path.join(root,"history-corrected");let applied=0;const evidenceRows=[];const targetRaces=new Set(manifest.rows.map(r=>r.raceKey));
 const impactPairs=new Set(), allTargetPairKeys=new Set();let totalTarget=0,dupBefore=0,dupAfter=0;
 const verifiedPeerRanks={};const peerAudit=[];
 const identityOnlySupplement=[
 {registrationNo:"013911",currentName:"遠藤 貴人",currentPrefecture:"福島",status:"retired",retiredDate:"2015-07-02",evidence:"https://keirin.jp/pc/racerprofile?snum=013911",retrieval:"2026-12-02 JST indexed official profile"},
 {registrationNo:"014921",currentName:"戸田 みよ子",currentPrefecture:"広島",status:"unknown",evidence:"https://keirin-marche.jp/girlskeirin/players/014921/",additionalEvidence:"https://hiroshima-keirin.com/player/",retrieval:"2026-12-02 JST indexed official profile"}
 ];
 for(const d of docs){
  const original=JSON.parse(d.bytes);const copy=structuredClone(original);
  for(const r of copy.items){
   if(!targetRaces.has(r.raceKey))continue;
   const old=original.items.find(x=>x.raceKey===r.raceKey);const rows=manifest.rows.filter(x=>x.raceKey===r.raceKey);
   const ar=archive.get(r.date);
   const venues=ar.data.venues.filter(x=>nameKey(x.venueName).replace(/競輪場$/u,"")===nameKey(r.venueName));
   assert.equal(venues.length,1);const rr=venues[0].races.filter(x=>Number(x.raceNumber)===r.raceNumber);assert.equal(rr.length,1);
   const result=rr[0];assert.equal(venues[0].date,r.date);
   for(const row of rows){
    const starters=r.starters.filter(x=>Number(x.carNo)===row.carNo);
    const matches=(ar.type==="entries"?result.entries:result.finishOrder).filter(x=>Number(x.carNo)===row.carNo);
    assert.equal(starters.length,1);assert.equal(matches.length,1);
    const st=starters[0],official=matches[0];
    assert.equal(st.registrationNo,row.oldId);assert.equal(nameKey(st.name),row.name);assert.equal(official.registrationNo,row.newId);assert.equal(nameKey(official.name),row.name);
    if(ar.type==="entries"){assert.equal(result.entryStatus,"available");assert.equal(row.rank,null);}
    else{assert.equal(result.resultStatus,"confirmed");assert.equal(result.operationStatus,"finished");assert.equal(Number(official.rank),row.rank);}
    st.registrationNo=row.newId;
    // Evidence-backed identity status, not a name-only match. Applied before both generators read starters.
    st.identityStatus="registration-no";
    applied++;evidenceRows.push({...row,oldStatus:old.starters.find(x=>x.carNo===row.carNo).identityStatus,newStatus:st.identityStatus,rankVerifiedInArchive:row.rank!==null,winningMethod:row.rank===1?String(official.kimarite??"").normalize("NFKC").match(/^[逃捲差]/u)?.[0]??"":""});
   }
   const rankMap={};
   for(const st of r.starters){
    const matches=(ar.type==="entries"?result.entries:result.finishOrder).filter(x=>Number(x.carNo)===Number(st.carNo));
    const exact=matches.length===1&&matches[0].registrationNo===st.registrationNo&&nameKey(matches[0].name)===nameKey(st.name);
    const rank=exact&&ar.type==="results"&&/^[1-9]\d*$/.test(String(matches[0].rank))?Number(matches[0].rank):null;
    peerAudit.push({raceKey:r.raceKey,carNo:st.carNo,id:st.registrationNo,source:ar.type,exact,rank,officialId:matches.length===1?matches[0].registrationNo:null,officialName:matches.length===1?matches[0].name:null});
    if(exact)rankMap[String(st.carNo)]={id:st.registrationNo,rank,name:matches[0].name};
   }
   verifiedPeerRanks[r.raceKey]=rankMap;
   totalTarget+=r.starters.length;const ids=x=>x.starters.map(s=>s.registrationNo).filter(v=>/^\d{6}$/.test(v));
   dupBefore+=ids(old).length-new Set(ids(old)).size;dupAfter+=ids(r).length-new Set(ids(r)).size;
   const targetCars=new Set(rows.map(x=>x.carNo));
   for(const data of [old,r])for(let i=0;i<data.starters.length;i++)for(let j=i+1;j<data.starters.length;j++){
    const x=data.starters[i],y=data.starters[j];
    if(x.registrationNo!==y.registrationNo){const key=[x.registrationNo,y.registrationNo].sort().join(":");allTargetPairKeys.add(key);if(targetCars.has(x.carNo)||targetCars.has(y.carNo))impactPairs.add(key);}
   }
   for(const s of r.starters){const prior=old.starters.find(x=>x.carNo===s.carNo);if(!targetCars.has(s.carNo))assert.deepEqual(s,prior);else{const {registrationNo,identityStatus,...rest}=s;const {registrationNo:oldId,identityStatus:oldStatus,...oldRest}=prior;assert.deepEqual(rest,oldRest);}}
   const {starters:ignored,...rest}=r;const {starters:ignoredOld,...restOld}=old;assert.deepEqual(rest,restOld);
  }
  const dest=path.join(corrected,"daily",path.relative(path.join(src,"history/daily"),d.p));
  fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,JSON.stringify(copy)===JSON.stringify(original)?d.bytes:JSON.stringify(copy,null,2)+"\n");
 }
 hard("overlay_28",applied===28&&targetRaces.size===20&&totalTarget===151&&dupBefore===1&&dupAfter===0,{applied,races:targetRaces.size,totalTarget,dupBefore,dupAfter});
 save(path.join(out,"evidence-rows.json"),evidenceRows);
 save(path.join(out,"peer-evidence-151.json"),peerAudit);
 report.peerEvidence={total:peerAudit.length,exact:peerAudit.filter(x=>x.exact).length,rankKnown:peerAudit.filter(x=>x.rank!==null).length,unmatched:peerAudit.filter(x=>!x.exact)};
 report.identityOnlySupplement=identityOnlySupplement;
 const patch=(file,from,to,tag)=>{const s=fs.readFileSync(file,"utf8");assert.equal(s.split(from).length,2);const dest=file.replace(".mjs","-ex41b-"+tag+".mjs");fs.writeFileSync(dest,s.replace(from,to));return dest;};
 const beforeR=path.join(root,"baseline-riders"),afterR=path.join(root,"candidate-riders"),beforeP=path.join(root,"baseline-matchups"),afterP=path.join(root,"candidate-matchups");
 const rider="scripts/generate-kurari-ex-rider-exact.mjs",pair="scripts/generate-kurari-ex-matchup-exact.mjs";
 // Unmodified historical generator on original and corrected cohort.
 run(rider,path.join(src,"history"),beforeR);run(pair,path.join(src,"history"),beforeP);
 const originalR=profileMap(path.join(src,"exact/riders"),"by-tail"),baseR=profileMap(beforeR,"by-tail");
 const originalP=profileMap(path.join(src,"exact/matchups"),"by-rider-tail"),baseP=profileMap(beforeP,"by-rider-tail");
 const baselineRawR=compare(originalR,baseR),baselineP=compare(originalP,baseP);
 const baselineR=baselineRawR.filter(x=>x.type!=="changed"||!groupedSame(originalR.get(x.key),baseR.get(x.key)));
 const fieldCounts={};const residualFields={};
 for(const x of baselineRawR){for(const k of new Set([...Object.keys(originalR.get(x.key)??{}),...Object.keys(baseR.get(x.key)??{})])){
  if(k!=="generatedAt"&&!same(originalR.get(x.key)?.[k],baseR.get(x.key)?.[k]))fieldCounts[k]=(fieldCounts[k]??0)+1;
  if(k!=="generatedAt"&&!groupedSame(originalR.get(x.key)?.[k],baseR.get(x.key)?.[k]))residualFields[k]=(residualFields[k]??0)+1;
 }}
 report.baselineOrdering={rawDiff:baselineRawR.length,groupOrderOnly:baselineRawR.length-baselineR.length,fieldCounts,residualFields};
 save(path.join(out,"baseline-raw-order-diff.json"),{changes:baselineRawR,residual:baselineR,fieldCounts,residualFields});
 report.baseline={riders:baseR.size,pairProfiles:baseP.size,riderChanges:baselineR,pairProfileChanges:baselineP,riderStatus:read(path.join(beforeR,"status.generated.json")),pairStatus:read(path.join(beforeP,"status.generated.json"))};
 check("baseline_riders_full_keys",baselineR.length===0,{count:baseR.size,differences:baselineR.length,ordering:report.baselineOrdering});
 check("baseline_matchups_full_keys",baselineP.length===0,{count:baseP.size,differences:baselineP.length});
 // Candidate A: isolate ID changes, retain legacy rank policy for parity comparison only.
 const candidateRider=patch(rider,"  const identityOnlyRiderCount = addRiderMasterIdentityOnlyEntries(","  for (const item of "+JSON.stringify(identityOnlySupplement)+") { if (observationsByRider.has(item.registrationNo)) throw new Error('unexpected retained observation '+item.registrationNo); if (!riderMasterItems.some(x=>x.registrationNo===item.registrationNo)) riderMasterItems.push(item); }\n  const identityOnlyRiderCount = addRiderMasterIdentityOnlyEntries(","identity-only");
 run(candidateRider,corrected,afterR);run(pair,corrected,afterP);
 const candidateR=profileMap(afterR,"by-tail"),candidateP=profileMap(afterP,"by-rider-tail");
 const riderDiff=compare(baseR,candidateR);
 const outsideR=riderDiff.filter(x=>!affectedIds.has(x.key));
 check("unaffected_individuals",outsideR.length===0,{outside:outsideR});
 const b=pairMap(baseP),c=pairMap(candidateP);
 const pairDiff=compare(b.map,c.map);const numericPairDiff=compare(b.map,c.map,new Set(["generatedAt","name","opponentName","nameA","nameB"]));
 const outsideP=numericPairDiff.filter(x=>!impactPairs.has(x.key));
 check("pair_symmetry",b.errors===0&&c.errors===0,{before:b.errors,after:c.errors,mirrorBefore:b.mirrored,mirrorAfter:c.mirrored});
 check("unaffected_pair_metrics",outsideP.length===0,{count:outsideP.length,sample:outsideP.slice(0,30)});
 const totals=map=>[...affectedIds].reduce((acc,id)=>{const x=map.get(id)?.overall;return acc.map((v,i)=>v+(x?.[["starts","evaluableStarts","wins","seconds","thirds"][i]]??0))},[0,0,0,0,0]);
 const changes=[...affectedIds].sort().map(id=>({id,before:baseR.get(id)??null,after:candidateR.get(id)??null,changedKeys:[...new Set([...Object.keys(baseR.get(id)??{}),...Object.keys(candidateR.get(id)??{})])].filter(k=>k!=="generatedAt"&&!same(baseR.get(id)?.[k],candidateR.get(id)?.[k]))}));
 report.candidate={riderStatus:read(path.join(afterR,"status.generated.json")),pairStatus:read(path.join(afterP,"status.generated.json")),riderCount: candidateR.size,riderChanges:riderDiff,pairChanges:pairDiff,pairMetricChanges:numericPairDiff,outsidePairMetrics:outsideP,basePairCount:b.map.size,candidatePairCount:c.map.size,totalsBefore:totals(baseR),totalsAfter:totals(candidateR),removedIds:riderDiff.filter(x=>x.type==="removed"),impactPairCount:impactPairs.size};
 save(path.join(out,"affected-28-full-json-diff.json"),changes);
 save(path.join(out,"all-rider-and-pair-diff.json"),{riderDiff,pairDiff,numericPairDiff,outsideR,outsideP});
 check("affected_28_totals_A",same(totals(baseR),[352,271,30,43,40])&&same(totals(candidateR),[353,272,30,43,41]),{before:totals(baseR),after:totals(candidateR)});
 check("preserve_zero_observation_ids",identityOnlySupplement.every(item=>{const p=candidateR.get(item.registrationNo);return p&&p.overall.starts===0&&p.overall.evaluableStarts===0&&p.overall.winRate.rate===null&&p.quality==="identity-only"&&nameKey(p.name)===nameKey(item.currentName)}),{ids:identityOnlySupplement.map(item=>{const p=candidateR.get(item.registrationNo);return {id:item.registrationNo,present:!!p,name:p?.name,quality:p?.quality,starts:p?.overall?.starts??null,winRate:p?.overall?.winRate?.rate??null}})});
 // Candidate B: evaluate only verified archived results for the 27 corrected starts; ENTRY-only rank is quarantined.
 // No rank inference from name-only matches, and no changes to other starters' rider metrics.
 const strictByKey=Object.fromEntries(evidenceRows.map(r=>[r.raceKey+"#"+r.carNo,{id:r.newId,rank:r.rank,winningMethod:r.winningMethod}]));
 const rankPrelude="      const approved = "+JSON.stringify(strictByKey)+"[race.raceKey + '#' + starter.carNo];\n      if (approved && starter.registrationNo !== approved.id) throw Error('approved ID mismatch');\n";
 const strictR1=patch(candidateRider,"      const officialFinish = officialFinishForStarter(verifiedResult, starter);",rankPrelude+"      const officialFinish = approved ? {observed:true, rank:approved.rank, winningMethod:approved.winningMethod} : officialFinishForStarter(verifiedResult, starter);","rank-evidence");
 const strictR=patch(strictR1,"const resultParsed = officialFinish","const resultParsed = approved ? approved.rank !== null : officialFinish","strict");
 const pairPrelude="          const verifiedPeerRanks = "+JSON.stringify(verifiedPeerRanks)+"[race.raceKey];\n          const approvedKeys = "+JSON.stringify(Object.keys(strictByKey))+";\n          const affected = approvedKeys.includes(race.raceKey+'#'+carNoA)||approvedKeys.includes(race.raceKey+'#'+carNoB);\n          const aRank = verifiedPeerRanks?.[String(carNoA)], bRank = verifiedPeerRanks?.[String(carNoB)];\n";
 const strictP=patch(pair,"          const comparison =\n            comparePair({",pairPrelude+"          const comparison = affected ? (aRank?.id===registrationNoA && bRank?.id===registrationNoB && aRank.rank!==null && bRank.rank!==null && aRank.rank!==bRank.rank ? (aRank.rank<bRank.rank ? 'a-ahead' : 'b-ahead') : 'unknown-order') :\n            comparePair({","strict");
 const strictRDir=path.join(root,"strict-riders"),strictPDir=path.join(root,"strict-matchups");
 try{run(strictR,corrected,strictRDir);run(strictP,corrected,strictPDir);}finally{for(const f of [candidateRider,strictR1,strictR])fs.unlinkSync(f);}
 const sr=profileMap(strictRDir,"by-tail"),sp=pairMap(profileMap(strictPDir,"by-rider-tail"));
 const strictDiff=compare(candidateR,sr),strictPairDiff=compare(c.map,sp.map);
 report.strict={totals:totals(sr),riderDiff:strictDiff,pairDiff:strictPairDiff,riderStatus:read(path.join(strictRDir,"status.generated.json")),pairStatus:read(path.join(strictPDir,"status.generated.json"))};
 check("strict_verified_rank_scope",strictDiff.every(x=>["015054","015733","014772"].includes(x.key))&&same(totals(sr),[353,274,31,43,40]),{totals:totals(sr),changed:strictDiff});
 check("strict_verified_pair_scope",strictPairDiff.every(x=>impactPairs.has(x.key))&&sp.errors===0,{changed:strictPairDiff.length,mirrorErrors:sp.errors});
 check("strict_unaffected_individuals",compare(baseR,sr).every(x=>affectedIds.has(x.key)),{count:sr.size});
 check("strict_unaffected_pair_metrics",compare(b.map,sp.map,new Set(["generatedAt","name","opponentName","nameA","nameB"])).every(x=>impactPairs.has(x.key)),{count:sp.map.size});
 save(path.join(out,"strict-affected-28.json"),[...affectedIds].sort().map(id=>({id,profile:sr.get(id)??null,changedKeys:[...new Set([...Object.keys(baseR.get(id)??{}),...Object.keys(sr.get(id)??{})])].filter(k=>k!=="generatedAt"&&!same(baseR.get(id)?.[k],sr.get(id)?.[k]))})));

 // Peer-verified pair coverage variant: all 151 starters in the same 20 races have race-car-ID-name proof.
 // This deliberately changes coverage policy only for the 20 fully evidenced races, never globally.
 hard("peer_151_exact",peerAudit.length===151&&peerAudit.every(x=>x.exact)&&Object.keys(verifiedPeerRanks).length===20,report.peerEvidence);
 const peerHistory=path.join(root,"history-peer-pairs");
 fs.cpSync(corrected,peerHistory,{recursive:true});
 let peerPromoted=0;
 for(const file of all(path.join(peerHistory,"daily")).filter(f=>f.endsWith(".generated.json"))){
   const data=read(file);let changed=false;
   for(const race of data.items){const proof=verifiedPeerRanks[race.raceKey];if(!proof)continue;
     for(const st of race.starters){const row=proof[String(st.carNo)];
       assert(row&&st.registrationNo===row.id&&nameKey(st.name)===nameKey(row.name));
       st.identityStatus="registration-no";st.name=row.name;peerPromoted++;changed=true;
     }
   }
   if(changed)save(file,data);
 }
 hard("peer_promoted_151_workcopy",peerPromoted===151,{peerPromoted});
 // Make every pair in a verified target race use two independently evidenced numerical ranks;
 // no entry-only or nonnumeric rank is promoted. Outside these races, untouched legacy rules apply.
 const peer1=patch(strictP,"const affected = approvedKeys.includes(race.raceKey+'#'+carNoA)||approvedKeys.includes(race.raceKey+'#'+carNoB);","const affected = !!verifiedPeerRanks;","peer-all");
 const peerProofJSON=JSON.stringify(verifiedPeerRanks);
 const peerLogPath=path.join(out,"peer-verified-pair-observations.json");
 const peer2=patch(peer1,"  const pairs = new Map();","  const verifiedTargetProof = "+peerProofJSON+";\n  const peerObserved = [];\n  const pairs = new Map();","peer-track");
 const peer3=patch(peer2,"      for (\n        const starter of resolvedStarters\n      ) {","      if (verifiedTargetProof[race.raceKey]) { const proof=verifiedTargetProof[race.raceKey]; if (resolvedStarters.length!==Object.keys(proof).length||resolvedStarters.some(st=>proof[String(st.carNo)]?.id!==st.registrationNo)) throw Error('verified target starter coverage mismatch '+race.raceKey); }\n      for (\n        const starter of resolvedStarters\n      ) {","peer-guard");
 const peer4=patch(peer3,"          if (\n            comparison === \"a-ahead\"\n          ) {","          if (verifiedTargetProof[race.raceKey]) peerObserved.push({raceKey:race.raceKey,carNoA,carNoB,registrationNoA,registrationNoB,comparison});\n          if (\n            comparison === \"a-ahead\"\n          ) {","peer-observe");
 const peerFinal=patch(peer4,"  status.distinctResolvedRiderCount =","  await fs.writeFile("+JSON.stringify(peerLogPath)+",JSON.stringify(peerObserved,null,2)+'\\n','utf8');\n  status.distinctResolvedRiderCount =","peer-save");
 const narrowDir=path.join(root,"narrow-matchups");fs.renameSync(strictPDir,narrowDir);
 try{run(peerFinal,peerHistory,strictPDir);}finally{for(const f of [strictP,peer1,peer2,peer3,peer4,peerFinal])fs.unlinkSync(f);}
 const peerObs=read(peerLogPath), expected=new Map();
 for(const [raceKey,proof] of Object.entries(verifiedPeerRanks)){
  const cars=Object.keys(proof).sort((a,b)=>Number(a)-Number(b));
  for(let i=0;i<cars.length;i++)for(let j=i+1;j<cars.length;j++){
   const x=proof[cars[i]],y=proof[cars[j]];
   const [a,b]=x.id<y.id?[x,y]:[y,x];
   expected.set(raceKey+"#"+[a.id,b.id].join(":"),a.rank===null||b.rank===null||a.rank===b.rank?"unknown-order":a.rank<b.rank?"a-ahead":"b-ahead");
  }
 }
 const actual=new Map(peerObs.map(x=>[x.raceKey+"#"+x.registrationNoA+":"+x.registrationNoB,x.comparison]));
 const actualComparable=peerObs.filter(x=>x.comparison!=="unknown-order").length;
 check("peer_pair_observations_exact",expected.size===502&&peerObs.length===502&&actual.size===502&&[...expected].every(([k,v])=>actual.get(k)===v)&&actualComparable===475,{expected:expected.size,actual:actual.size,comparables:actualComparable,unknown:peerObs.length-actualComparable});
 const peerMap=pairMap(profileMap(strictPDir,"by-rider-tail"));
 const peerChanges=compare(b.map,peerMap.map);
 const peerNumeric=compare(b.map,peerMap.map,new Set(["generatedAt","name","opponentName","nameA","nameB"]));
 const outsidePeer=peerNumeric.filter(x=>!allTargetPairKeys.has(x.key));
 check("peer_pair_symmetry",peerMap.errors===0&&peerMap.map.size===peerMap.mirrored,{pairs:peerMap.map.size,mirrored:peerMap.mirrored,errors:peerMap.errors});
 check("peer_pair_outside_20r_unchanged",outsidePeer.length===0,{targetPairKeyUnion:allTargetPairKeys.size,outside:outsidePeer});
 const peerStatus=read(path.join(strictPDir,"status.generated.json"));
 report.peerExpanded={status:peerStatus,basePairCount:b.map.size,narrowStrictPairCount:sp.map.size,expandedPairCount:peerMap.map.size,changedKeys:peerChanges.length,numericChangedKeys:peerNumeric.length,added:peerNumeric.filter(x=>x.type==="added").length,removed:peerNumeric.filter(x=>x.type==="removed").length,changed:peerNumeric.filter(x=>x.type==="changed").length,metadataOnlyChanges:peerChanges.length-peerNumeric.length,exactStarterCount:peerPromoted,targetPairObservationCount:peerObs.length,targetComparableCount:actualComparable,targetUnknownCount:peerObs.length-actualComparable,targetPairDistinctCount:new Set(peerObs.map(x=>x.registrationNoA+":"+x.registrationNoB)).size,targetPairKeyUnion:allTargetPairKeys.size};
 save(path.join(out,"peer-expanded-pair-diff.json"),{all:peerChanges,numeric:peerNumeric,outside:outsidePeer});
 console.log("EX41B_PEER_EXPANDED",JSON.stringify(report.peerExpanded));
 check("source_files_preserved",docs.every(d=>fs.readFileSync(d.p).equals(d.bytes))&&blob(fs.readFileSync(oldOverride))==="5e3aecb04b6b69840df04e113db9ddb7d0a90134",{days:docs.length});
 // Any failure remains a blocker; even success does not certify the rest of the full identity cohort.
 report.status=report.checks.every(x=>x.ok)?"KNOWN_28_REGEN_QA_PASS_FULL_IDENTITY_HOLD":"REGEN_QA_HOLD";
}catch(error){report.error=String(error.stack??error);console.error(report.error);report.status="REGEN_QA_HOLD";}
finally{save(path.join(out,"summary.json"),report);console.log("EX41B_SUMMARY",JSON.stringify({status:report.status,checks:report.checks.map(x=>({key:x.key,ok:x.ok,detail:x.detail})),baseline:report.baseline&&{riders:report.baseline.riders,pairProfiles:report.baseline.pairProfiles,riderChanges:report.baseline.riderChanges.length,pairProfileChanges:report.baseline.pairProfileChanges.length},candidate:report.candidate&&{riderCount:report.candidate.riderCount,basePairCount:report.candidate.basePairCount,candidatePairCount:report.candidate.candidatePairCount,totalsBefore:report.candidate.totalsBefore,totalsAfter:report.candidate.totalsAfter,removedIds:report.candidate.removedIds,riderChanges:report.candidate.riderChanges.length,pairChanges:report.candidate.pairChanges.length},strict:report.strict&&{totals:report.strict.totals,riderDiff:report.strict.riderDiff,pairDiff:report.strict.pairDiff.length},error:report.error}));}
if(report.status!=="KNOWN_28_REGEN_QA_PASS_FULL_IDENTITY_HOLD")process.exitCode=1;
