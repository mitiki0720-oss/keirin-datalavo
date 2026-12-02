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
 const impactPairs=new Set();let totalTarget=0,dupBefore=0,dupAfter=0;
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
    applied++;evidenceRows.push({...row,oldStatus:old.starters.find(x=>x.carNo===row.carNo).identityStatus,newStatus:st.identityStatus,rankVerifiedInArchive:row.rank!==null});
   }
   totalTarget+=r.starters.length;const ids=x=>x.starters.map(s=>s.registrationNo).filter(v=>/^\d{6}$/.test(v));
   dupBefore+=ids(old).length-new Set(ids(old)).size;dupAfter+=ids(r).length-new Set(ids(r)).size;
   const targetCars=new Set(rows.map(x=>x.carNo));
   for(const data of [old,r])for(let i=0;i<data.starters.length;i++)for(let j=i+1;j<data.starters.length;j++){
    const x=data.starters[i],y=data.starters[j];
    if((targetCars.has(x.carNo)||targetCars.has(y.carNo))&&x.registrationNo!==y.registrationNo)impactPairs.add([x.registrationNo,y.registrationNo].sort().join(":"));
   }
   for(const s of r.starters){const prior=old.starters.find(x=>x.carNo===s.carNo);if(!targetCars.has(s.carNo))assert.deepEqual(s,prior);else{const {registrationNo,identityStatus,...rest}=s;const {registrationNo:oldId,identityStatus:oldStatus,...oldRest}=prior;assert.deepEqual(rest,oldRest);}}
   const {starters:ignored,...rest}=r;const {starters:ignoredOld,...restOld}=old;assert.deepEqual(rest,restOld);
  }
  const dest=path.join(corrected,"daily",path.relative(path.join(src,"history/daily"),d.p));
  fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,JSON.stringify(copy)===JSON.stringify(original)?d.bytes:JSON.stringify(copy,null,2)+"\n");
 }
 hard("overlay_28",applied===28&&targetRaces.size===20&&totalTarget===151&&dupBefore===1&&dupAfter===0,{applied,races:targetRaces.size,totalTarget,dupBefore,dupAfter});
 save(path.join(out,"evidence-rows.json"),evidenceRows);
 const beforeR=path.join(root,"baseline-riders"),afterR=path.join(root,"candidate-riders"),beforeP=path.join(root,"baseline-matchups"),afterP=path.join(root,"candidate-matchups");
 const rider="scripts/generate-kurari-ex-rider-exact.mjs",pair="scripts/generate-kurari-ex-matchup-exact.mjs";
 // Unmodified historical generator on original and corrected cohort.
 run(rider,path.join(src,"history"),beforeR);run(pair,path.join(src,"history"),beforeP);
 const originalR=profileMap(path.join(src,"exact/riders"),"by-tail"),baseR=profileMap(beforeR,"by-tail");
 const originalP=profileMap(path.join(src,"exact/matchups"),"by-rider-tail"),baseP=profileMap(beforeP,"by-rider-tail");
 const baselineR=compare(originalR,baseR),baselineP=compare(originalP,baseP);
 report.baseline={riders:baseR.size,pairProfiles:baseP.size,riderChanges:baselineR,pairProfileChanges:baselineP,riderStatus:read(path.join(beforeR,"status.generated.json")),pairStatus:read(path.join(beforeP,"status.generated.json"))};
 check("baseline_riders_full_keys",baselineR.length===0,{count:baseR.size,differences:baselineR.length});
 check("baseline_matchups_full_keys",baselineP.length===0,{count:baseP.size,differences:baselineP.length});
 // Candidate A: isolate ID changes, retain legacy rank policy for parity comparison only.
 run(rider,corrected,afterR);run(pair,corrected,afterP);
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
 check("preserve_zero_observation_ids",["013911","014921"].every(id=>candidateR.has(id)&&candidateR.get(id).overall.starts===0),{ids:["013911","014921"].map(id=>({id,present:candidateR.has(id),starts:candidateR.get(id)?.overall?.starts??null}))});
 // Candidate C: strict rank quarantine for the ENTRY-only row (no rank promotion).
 // Copy generators next to original modules so imports remain identical. Exactly one replacement each.
 const patch=(file,from,to,tag)=>{const s=fs.readFileSync(file,"utf8");assert.equal(s.split(from).length,2);const dest=file.replace(".mjs","-ex41b-"+tag+".mjs");fs.writeFileSync(dest,s.replace(from,to));return dest;};
 const strictR=patch(rider,"const resultParsed = officialFinish","const resultParsed = race.raceKey === \"2026-06-25:ogaki:4\" && starter.carNo === 1 ? false : officialFinish","strict");
 const strictP=patch(pair,"const comparison =\n            comparePair({","const comparison = race.raceKey === \"2026-06-25:ogaki:4\" && (carNoA === 1 || carNoB === 1) ? \"unknown-order\" :\n            comparePair({","strict");
 const strictRDir=path.join(root,"strict-riders"),strictPDir=path.join(root,"strict-matchups");
 try{run(strictR,corrected,strictRDir);run(strictP,corrected,strictPDir);}finally{fs.unlinkSync(strictR);fs.unlinkSync(strictP);}
 const sr=profileMap(strictRDir,"by-tail"),sp=pairMap(profileMap(strictPDir,"by-rider-tail"));
 const strictDiff=compare(candidateR,sr),strictPairDiff=compare(c.map,sp.map);
 report.strict={totals:totals(sr),riderDiff:strictDiff,pairDiff:strictPairDiff,riderStatus:read(path.join(strictRDir,"status.generated.json")),pairStatus:read(path.join(strictPDir,"status.generated.json"))};
 check("strict_quarantine_one_rider",strictDiff.every(x=>x.key==="015054")&&same(totals(sr),[353,271,30,43,40]),{totals:totals(sr),changed:strictDiff});
 check("strict_quarantine_pair_scope",strictPairDiff.every(x=>x.key.split(":").includes("015054"))&&sp.errors===0,{changed:strictPairDiff.length,mirrorErrors:sp.errors});
 save(path.join(out,"strict-affected-28.json"),[...affectedIds].sort().map(id=>({id,profile:sr.get(id)??null})));
 check("source_files_preserved",docs.every(d=>fs.readFileSync(d.p).equals(d.bytes))&&blob(fs.readFileSync(oldOverride))==="5e3aecb04b6b69840df04e113db9ddb7d0a90134",{days:docs.length});
 // Any failure remains a blocker; even success does not certify the rest of the full identity cohort.
 report.status=report.checks.every(x=>x.ok)?"KNOWN_28_REGEN_QA_PASS_FULL_IDENTITY_HOLD":"REGEN_QA_HOLD";
}catch(error){report.error=String(error.stack??error);console.error(report.error);report.status="REGEN_QA_HOLD";}
finally{save(path.join(out,"summary.json"),report);console.log("EX41B_SUMMARY",JSON.stringify({status:report.status,checks:report.checks.map(x=>({key:x.key,ok:x.ok,detail:x.detail})),baseline:report.baseline&&{riders:report.baseline.riders,pairProfiles:report.baseline.pairProfiles,riderChanges:report.baseline.riderChanges.length,pairProfileChanges:report.baseline.pairProfileChanges.length},candidate:report.candidate&&{riderCount:report.candidate.riderCount,basePairCount:report.candidate.basePairCount,candidatePairCount:report.candidate.candidatePairCount,totalsBefore:report.candidate.totalsBefore,totalsAfter:report.candidate.totalsAfter,removedIds:report.candidate.removedIds,riderChanges:report.candidate.riderChanges.length,pairChanges:report.candidate.pairChanges.length},strict:report.strict&&{totals:report.strict.totals,riderDiff:report.strict.riderDiff,pairDiff:report.strict.pairDiff.length},error:report.error}));}
if(report.status!=="KNOWN_28_REGEN_QA_PASS_FULL_IDENTITY_HOLD")process.exitCode=1;
