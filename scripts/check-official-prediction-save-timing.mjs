import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
const bundle=await build({stdin:{contents:'export * from "./src/lib/officialPredictionSaveTiming"; export {planPredictionWrite} from "./src/lib/predictionArchiveRouting";',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"node",format:"esm",write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
// Synthetic fixtures only; never imported into production.
const target={date:"2026-12-09",venue:"TEST_ONLY",venueCode:"99",raceNumber:1,scheduledStart:"12:00",nowMs:Date.parse("2026-12-09T02:00:00Z"),resultKnown:false,cancelled:false,operationBlocked:false};
const roster=Array.from({length:7},(_,i)=>({carNo:String(i+1),registrationNo:String(i+1).padStart(6,"0"),name:"TEST "+(i+1)}));
const feed=()=>({date:target.date,generatedAt:"2026-12-09T01:00:01Z",source:{provider:"KEIRIN.JP",entryType:"JSJ006",detailType:"JSJ001",expectedDate:target.date,fetchStartedAt:"2026-12-09T00:59:00Z",fetchCompletedAt:"2026-12-09T01:00:00Z",resolvedListUrl:"https://keirin.jp/pc/json?type=JSJ048"},venues:[{date:target.date,venueCode:"99",venueName:"TEST_ONLY競輪場",races:[{raceNumber:1,entryStatus:"available",operationStatus:"scheduled",raceEnded:false,raceMeta:{deadlineTime:"11:57",startTime:"12:00"},entries:roster.map(r=>({...r}))}]}]});
const row=f=>f.venues[0].races[0];
const check=(f=feed(),t=target)=>api.resolveOfficialSaveTiming(f,t);
test("source-backed deadline independent of start",()=>{
 const r=check();assert.equal(r.context.timing,"BEFORE_CUTOFF");assert.equal(r.evidence.deadlineJst,"2026-12-09T11:57:00+09:00");assert.equal(r.evidence.scheduledStartJst,"2026-12-09T12:00:00+09:00");assert.equal(r.evidence.sourceFetchedAt,feed().source.fetchCompletedAt);assert.equal(r.evidence.actualSaleStatus,"UNVERIFIED");assert.equal(r.evidence.independentSeal,false);
 const f=feed();row(f).raceMeta.deadlineTime="11:52";assert.equal(check(f).evidence.deadlineJst,"2026-12-09T11:52:00+09:00");
});
test("strict deadline boundary including window before start",()=>{
 for(const [clock,want] of [["02:56:59","BEFORE_CUTOFF"],["02:57:00","AT_OR_AFTER_CUTOFF"],["02:58:00","AT_OR_AFTER_CUTOFF"],["03:00:00","AT_OR_AFTER_CUTOFF"]]){
  const r=check(feed(),{...target,nowMs:Date.parse("2026-12-09T"+clock+"Z")});assert.equal(r.context.timing,want);assert.equal(Boolean(r.evidence),want==="BEFORE_CUTOFF");
 }
});
for(const [label,mutate,reason] of [
 ["missing cutoff",f=>delete row(f).raceMeta.deadlineTime,"DEADLINE_UNVERIFIED"],
 ["cutoff later than start",f=>row(f).raceMeta.deadlineTime="12:01","DEADLINE_UNVERIFIED"],
 ["start conflict",f=>row(f).raceMeta.startTime="12:05","START_TIME_CONFLICT"],
 ["wrong date",f=>f.date="2026-12-08","OFFICIAL_DATE_MISMATCH"],
 ["wrong venue",f=>f.venues[0].venueName="OTHER","OFFICIAL_VENUE_MISMATCH"],
 ["duplicate venue",f=>f.venues.push(f.venues[0]),"OFFICIAL_VENUE_MISMATCH"],
 ["wrong race",f=>row(f).raceNumber=2,"OFFICIAL_RACE_UNAVAILABLE"],
 ["duplicate race",f=>f.venues[0].races.push(row(f)),"OFFICIAL_RACE_UNAVAILABLE"],
 ["wrong provider",f=>f.source.provider="OTHER","OFFICIAL_SOURCE_UNVERIFIED"],
 ["future clock",f=>f.generatedAt="2026-12-09T02:01:00Z","OFFICIAL_FETCH_CLOCK_INVALID"],
 ["clock missing",f=>delete f.source.fetchStartedAt,"OFFICIAL_FETCH_CLOCK_INVALID"],
 ["source outside target day",f=>{f.source.fetchStartedAt="2026-12-08T12:59:00Z";f.source.fetchCompletedAt="2026-12-08T13:00:00Z";},"OFFICIAL_FETCH_CLOCK_INVALID"],
 ["finished",f=>row(f).raceEnded=true,"OPERATION_NOT_CONFIRMED_SCHEDULED"],
 ["unknown operation",f=>row(f).operationStatus="unknown","OPERATION_NOT_CONFIRMED_SCHEDULED"],
 ["duplicate car",f=>row(f).entries[1].carNo="1","OFFICIAL_ROSTER_INVALID"],
 ["numeric registration",f=>row(f).entries[1].registrationNo=2,"OFFICIAL_ROSTER_INVALID"],
])test(label,()=>{const f=feed();mutate(f);const r=check(f);assert.equal(r.context.timing,"UNKNOWN");assert.equal(r.evidence,null);assert(r.reasons.includes(reason));});
test("known result, cancellation or conflicting current feed blocks admission",()=>{
 for(const patch of [{resultKnown:true},{cancelled:true},{operationBlocked:true}]){const r=check(feed(),{...target,...patch});assert.equal(r.context.timing,"UNKNOWN");assert.equal(r.evidence,null);}
 assert.equal(check(null).context.timing,"UNKNOWN");
});
const combos=["1-2-3","1-2-4","1-2-5","1-2-6","1-2-7","1-3-2","1-3-4","1-3-5"];
const raw=(grade="C")=>{
 const purchase=grade==="A"?combos:[];
 return ["【2026-12-09 TEST_ONLY 1R】","date: 2026-12-09","venue: TEST_ONLY","race: 1R","raceSelectGrade: "+grade,"purchaseDecision: "+(grade==="A"?"BUY":"SKIP"),"purchasePoints: "+purchase.length,"investmentYen: "+purchase.length*100,"【出走表】",...roster.map(r=>[r.carNo,r.name,r.registrationNo,...Array.from({length:27},(_,i)=>i===6?"出走・欠場なし":"TEST_ONLY")].join(" | ")),"【並び】","TEST_ONLY","【展開】","TEST_ONLY","【買い目】",...(purchase.length?purchase.map((c,i)=>String(i+1).padStart(2,"0")+" | 3連単 | "+c+" | TEST_ONLY"):["なし"]),"【影目】","なし","【設計メモ】","projectRuleVersion: v1.2","analysisStatus: COMPLETE","analysisTimeClass: PRE_START","evaluationEligibility: PRE_ELIGIBLE","analysisGrade: "+grade,"DB_ACCESS: DB_READ_OK","DB_ID: 1n4iw7orNxBa9kZd-O4NzCw8U4tPkzjFj4HJNhT3hQis","INDEX: RESEARCH_ONLY_NOT_USED","oddsQuality: VERIFIED_PRE","weatherApplicability: OUTDOOR","predictionStatus: READY","candidateCount: "+purchase.length,"reasonCodes: なし","oddsSourceTime: 2026-12-09T01:30:00Z"].join("\n");
};
test("all 30-column roster rows exactly matched, missing and altered identities denied",()=>{
 const r=check();assert(api.verifyPredictionRoster(raw(),target,r.roster));
 for(const text of [raw().replace("000001","000010"),raw().replace("TEST 1","OTHER"),raw().replace("出走・欠場なし","欠場"),raw().replace("出走・欠場なし","出走表掲載・最終確認未了"),raw().replace("000001 | TEST_ONLY","000001"),raw().replace(/^1 \|.*\n/m,"")])assert.equal(api.verifyPredictionRoster(text,target,r.roster),false);
});
test("DB and research declaration checks do not certify actual DB usage",()=>{
 assert(api.verifyLocalPlanMetadata(raw()));
 for(const text of [raw().replace("DB_ID: 1n4","DB_ID: wrong"),raw().replace("RESEARCH_ONLY_NOT_USED","ADOPTED"),raw()+"\nDB_ID : duplicate"])assert.equal(api.verifyLocalPlanMetadata(text),false);
});
test("A planned tickets require matching observed odds clock and all combinations; C has no purchase prerequisite",()=>{
 const r=check();const odds={quality:"VERIFIED_PRE",observedAt:"2026-12-09T01:30:00Z",cutoffJst:r.evidence.deadlineJst,checkedAt:r.evidence.checkedAt,combinations:combos};
 assert(api.verifyLocalPlanOdds(raw("A"),target,odds));
 assert(api.verifyLocalPlanOdds(raw("A").replace("2026-12-09T01:30:00Z","2026-12-09 10:30:00 JST"),target,odds));
 for(const patch of [{quality:"ASOF_UNVERIFIED"},{observedAt:"2026-12-09T01:31:00Z"},{cutoffJst:"2026-12-09T10:30:00+09:00"},{combinations:combos.slice(1)},{checkedAt:"2026-12-09T01:29:00Z"}])assert.equal(api.verifyLocalPlanOdds(raw("A"),target,{...odds,...patch}),false);
 assert(api.verifyLocalPlanOdds(raw(),target,{quality:"UNAVAILABLE",combinations:[]}));
});
test("local plan route restored before cutoff; late or existing original remains archive",()=>{
 const r=check(),guard={storageReadable:true,existingOriginal:false,exactOriginal:false,independentlyReviewed:api.verifyPredictionRoster(raw(),target,r.roster)&&api.verifyLocalPlanMetadata(raw())};
 assert.equal(api.planPredictionWrite(raw(),target,r.context,guard).action,"formal");
 assert.equal(api.planPredictionWrite(raw(),target,{...r.context,timing:"AT_OR_AFTER_CUTOFF"},guard).kind,"late-review");
 assert.equal(api.planPredictionWrite(raw(),target,r.context,{...guard,existingOriginal:true}).kind,"original-review");
 assert.equal(api.planPredictionWrite(raw(),target,r.context,{...guard,independentlyReviewed:false}).kind,"original-review");
});

test("actual final-gate callback executes only eligible local paper save",()=>{
 const timing=check(),guard={storageReadable:true,existingOriginal:false,exactOriginal:false};
 const writes=[];
 const input={raw:raw(),target,timing,guard,rosterMatched:true,metadataMatched:true,oddsMatched:true,
   getWriteClock:()=>({savedAt:"2026-12-09T02:00:01Z",operationalDate:target.date}),
   write:(savedAt,evidence)=>{writes.push({savedAt,evidence});return {status:"saved"};}};
 const ok=api.commitOfficialPaperPlan(input);
 assert.equal(ok.action,"write-result");assert.equal(ok.result.status,"saved");assert.equal(writes.length,1);
 assert.equal(writes[0].evidence.checkedAt,writes[0].savedAt);assert.equal(writes[0].evidence.scope,"LOCAL_PAPER_PLAN");
 assert.equal(writes[0].evidence.independentSeal,false);assert.equal(writes[0].evidence.dbDeclarationOnly,true);
 for(const patch of [
   {guard:{...guard,existingOriginal:true}},{guard:{...guard,storageReadable:false}},
   {rosterMatched:false},{metadataMatched:false},{oddsMatched:false},
   {getWriteClock:()=>({savedAt:"2026-12-09T02:57:00Z",operationalDate:target.date})},
   {getWriteClock:()=>({savedAt:"2026-12-09T01:59:59Z",operationalDate:target.date})},
   {getWriteClock:()=>({savedAt:"2026-12-09T02:00:01Z",operationalDate:"2026-12-10"})},
   {timing:check(null)},{raw:raw().replace("candidateCount: 0","candidateCount: 1")},
   {raw:raw().replace("evaluationEligibility: PRE_ELIGIBLE","evaluationEligibility: REFERENCE_ONLY")},
 ]){
   const outcome=api.commitOfficialPaperPlan({...input,...patch});assert(outcome.action!=="write-result");
   assert.equal(writes.length,1);
 }
});

test("v1.3 primary roster table excludes annual tables but rejects malformed or duplicate primary identity",()=>{
 const original=raw().replace("projectRuleVersion: v1.2","projectRuleVersion: v1.3");
 const header=["車番","選手名","登録番号",...Array(27).fill("TEST_ONLY")].join(" | ");
 const sample=original.replace("【出走表】","【出走表】\n"+header).replace("【並び】","■年間・333m年間・当所5年\n車番｜年間｜333m年間｜当所5年\n1｜94,3,8,15,68｜25,1,2,5,17｜9,0,2,1,6\n2｜97,14,12,20,51｜26,4,2,4,16｜8,0,1,2,5\n【並び】");
 const r=check();assert(api.verifyPredictionRoster(sample,target,r.roster));
 const row=sample.split("\n").find(l=>l.startsWith("1 | "));
 for(const bad of [sample.replace("000001","999999"),sample.replace(row,row+"\n"+row),sample.replace(row,row.split("|").slice(0,29).join("|")),sample.replace(row+"\n",""),sample.replace("■年間","■年間\n"+row+"\n")])assert.equal(api.verifyPredictionRoster(bad,target,r.roster),false);
});
test("unverified v1.3 original is exported only, even with verified source and roster",()=>{
 const rawText=raw("A").replace("projectRuleVersion: v1.2","projectRuleVersion: v1.3").replace("evaluationEligibility: PRE_ELIGIBLE","evaluationEligibility: UNVERIFIED");
 const timing=check(),guard={storageReadable:true,existingOriginal:false,exactOriginal:false};
 const res=api.commitOfficialPaperPlan({raw:rawText,target,timing,guard,rosterMatched:true,metadataMatched:true,oddsMatched:true,getWriteClock:()=>{throw Error("must not write");},write:()=>{throw Error("must not write");}});
 assert.equal(res.action,"archive");assert.equal(res.kind,"original-review");
});
