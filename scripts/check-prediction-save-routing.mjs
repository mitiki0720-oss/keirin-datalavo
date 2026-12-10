import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
const bundle=await build({stdin:{contents:'export { classifyPredictionSaveRoute } from "./src/lib/predictionSaveRouting";',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"node",format:"esm",write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
// Synthetic format-only records. Never ingest into production.
const target={date:"2026-12-09",venue:"TEST_ONLY",raceNumber:1};
const before={timing:"BEFORE_CUTOFF",resultKnown:false,cancelled:false};
const after={...before,timing:"AT_OR_AFTER_CUTOFF"};
const base={projectRuleVersion:"v1.2",analysisStatus:"COMPLETE",analysisTimeClass:"PRE_START",evaluationEligibility:"PRE_ELIGIBLE",analysisGrade:"C",DB_ACCESS:"DB_READ_OK",oddsQuality:"VERIFIED_PRE",weatherApplicability:"OUTDOOR",predictionStatus:"READY",reasonCodes:"なし"};
const fixture=({meta={},grade="C",decision="SKIP",purchase=0,shadow=0,extra="",omit=[],count,legacy=false}={})=>{
 const m={...base,...meta,candidateCount:String(count??purchase+shadow)};
 const rows=Array.from({length:purchase+shadow},(_,i)=>[1+Math.floor(i/6),7,1+i%6].join("-")).map((s,i)=>i<6?s:[2,7,([1,3,4,5,6,8,9])[i-6]].join("-"));
 // Explicit synthetic distinct triples for A/B range fixtures.
 const combos=["1-2-3","1-2-4","1-2-5","1-2-6","1-2-7","1-3-2","1-3-4","1-3-5","1-3-6","1-3-7","1-4-2","1-4-3","1-4-5","1-4-6","1-4-7","2-1-3","2-1-4","2-1-5"];
 void rows;
 const ticket=(i,offset)=>String(i+1).padStart(2,"0")+" | 3連単 | "+combos[i+offset]+" | TEST_ONLY";
 return ["【2026-12-09 TEST_ONLY 1R】","date: 2026-12-09","venue: TEST_ONLY","race: 1R","raceSelectGrade: "+grade,"purchaseDecision: "+decision,"purchasePoints: "+purchase,"investmentYen: "+purchase*100,"【出走表】","TEST_ONLY","【並び】","TEST_ONLY","【展開】","■参考分析（購入・正式成績対象外）","TEST_ONLY reference prose","【買い目】",...(purchase?Array.from({length:purchase},(_,i)=>ticket(i,0)):["なし"]),"【影目】",...(shadow?Array.from({length:shadow},(_,i)=>ticket(i,purchase)):["なし"]),"【設計メモ】",...Object.entries(m).filter(([k])=>!omit.includes(k)&&(!legacy||!["projectRuleVersion","analysisStatus","analysisTimeClass","evaluationEligibility","analysisGrade"].includes(k))).map(([k,v])=>k+": "+v),extra].filter(Boolean).join("\n");
};
const ref={evaluationEligibility:"REFERENCE_ONLY",analysisStatus:"PARTIAL",predictionStatus:"HOLD",reasonCodes:"HOLD_DB_ACCESS",DB_ACCESS:"HOLD_DB_ACCESS"};
const classify=(raw,ctx=before,t=target)=>api.classifyPredictionSaveRoute(raw,t,ctx);
const scenarios=[
 ["normal A",fixture({grade:"A",decision:"BUY",purchase:8,meta:{analysisGrade:"A"}}),before,"FORMAL_SLOT"],
 ["normal B",fixture({grade:"B",decision:"VALUE_BUY",purchase:10,meta:{analysisGrade:"B"}}),before,"FORMAL_SLOT"],
 ["normal C shadow",fixture({shadow:2}),before,"FORMAL_SLOT"],
 ["ordinary C no ticket",fixture(),before,"FORMAL_SLOT"],
 ["weather gap local only",fixture({meta:{analysisStatus:"PARTIAL",weatherApplicability:"UNKNOWN"}}),before,"FORMAL_SLOT"],
 ["indoor",fixture({meta:{weatherApplicability:"INDOOR_NA"}}),before,"FORMAL_SLOT"],
 ["partial DB",fixture({meta:{analysisStatus:"PARTIAL",DB_ACCESS:"DB_PARTIAL"}}),before,"FORMAL_SLOT"],
 ["odds gap reference",fixture({meta:{evaluationEligibility:"REFERENCE_ONLY",analysisStatus:"PARTIAL",oddsQuality:"UNAVAILABLE",analysisGrade:"A"}}),before,"REFERENCE_ARCHIVE"],
 ["DB hold",fixture({meta:ref}),before,"REFERENCE_ARCHIVE"],
 ["post-start reference",fixture({meta:{evaluationEligibility:"REFERENCE_ONLY",analysisTimeClass:"POST_START_REFERENCE",predictionStatus:"HOLD"}}),after,"REFERENCE_ARCHIVE"],
 ["known result",fixture({meta:{evaluationEligibility:"REFERENCE_ONLY",analysisTimeClass:"RESULT_KNOWN",predictionStatus:"HOLD",analysisStatus:"INSUFFICIENT"}}),{...after,resultKnown:true},"REFERENCE_ARCHIVE"],
 ["unknown time",fixture({meta:{evaluationEligibility:"UNVERIFIED",analysisTimeClass:"TIME_UNKNOWN",predictionStatus:"HOLD"}}),{...before,timing:"UNKNOWN"},"REFERENCE_ARCHIVE"],
 ["confirmed cancellation",fixture({meta:{analysisStatus:"CANCELLED",evaluationEligibility:"EXCLUDED",analysisGrade:"未確定",predictionStatus:"HOLD"}}),{...before,cancelled:true},"EXCLUDED_ARCHIVE"],
 ["claimed cancellation unverified",fixture({meta:{analysisStatus:"CANCELLED",evaluationEligibility:"EXCLUDED"}}),before,"INVALID"],
 ["late formal claimed original",fixture({grade:"A",decision:"BUY",purchase:8,meta:{analysisGrade:"A"}}),after,"LATE_IMPORT_REVIEW"],
 ["result known at save",fixture(),{...before,resultKnown:true},"LATE_IMPORT_REVIEW"],
 ["cutoff unknown at save",fixture(),{...before,timing:"UNKNOWN"},"LATE_IMPORT_REVIEW"],
 ["legacy original",fixture({legacy:true}),before,"LEGACY_UNCHANGED"],
 ["hold shadow leakage",fixture({meta:ref,shadow:1}),before,"INVALID"],
 ["reference shadow leakage",fixture({meta:{evaluationEligibility:"REFERENCE_ONLY"},shadow:1}),before,"INVALID"],
 ["reference purchase leakage",fixture({grade:"A",decision:"BUY",purchase:8,meta:{evaluationEligibility:"REFERENCE_ONLY",analysisGrade:"A"}}),before,"INVALID"],
 ["declared HOLD on A",fixture({grade:"A",decision:"BUY",purchase:8,meta:{analysisGrade:"A",predictionStatus:"HOLD"}}),before,"INVALID"],
 ["DB hold claimed formal",fixture({meta:{...ref,evaluationEligibility:"PRE_ELIGIBLE"}}),before,"INVALID"],
 ["post start missing hold marker",fixture({meta:{analysisTimeClass:"POST_START_REFERENCE",evaluationEligibility:"REFERENCE_ONLY"}}),after,"INVALID"],
 ["missing metadata",fixture({omit:["analysisGrade"]}),before,"INVALID"],
 ["duplicate metadata",fixture({extra:"analysisStatus: COMPLETE"}),before,"INVALID"],
 ["missing version with v1.2 keys",fixture({omit:["projectRuleVersion"]}),before,"INVALID"],
 ["candidate count includes reference",fixture({count:2}),before,"INVALID"],
 ["wrong shadow count",fixture({shadow:1,extra:"shadowPoints: 2"}),before,"INVALID"],
 ["unverified odds and purchase",fixture({grade:"A",decision:"BUY",purchase:8,meta:{analysisGrade:"A",oddsQuality:"ASOF_UNVERIFIED"}}),before,"INVALID"],
 ["forbidden heading",fixture({extra:"影目の注記"}),before,"INVALID"],
];
for(const [label,raw,ctx,want] of scenarios) test(label,()=>{
 const result=classify(raw,ctx);
 assert.equal(result.route,want,JSON.stringify(result));
 assert(result.reasons.length>0);
});
test("wrong race target rejected",()=>assert.equal(classify(fixture(),before,{...target,raceNumber:2}).route,"INVALID"));
test("fenced CRLF accepted and original untouched",()=>{
 const raw="\x60\x60\x60text\r\n"+fixture().replaceAll("\n","\r\n")+"\r\n\x60\x60\x60";
 assert.equal(classify(raw).route,"FORMAL_SLOT");
 assert(raw.startsWith("\x60\x60\x60text\r\n"));
});

 // v1.2 §10-A / P22a,d: synthetic text only, never a real forecast.
 const malformedV12 = [
  ["duplicate grade in memo", fixture({extra:"raceSelectGrade: C"}), "v12-single-raceSelectGrade-required"],
  ["duplicate grade in entries", fixture().replace("【出走表】","【出走表】\nraceSelectGrade: C"), "v12-single-raceSelectGrade-required"],
  ["grade absent", fixture().replace("raceSelectGrade: C\n",""), "v12-single-raceSelectGrade-required"],
  ["swapped date and venue", fixture().replace("date: 2026-12-09\nvenue: TEST_ONLY","venue: TEST_ONLY\ndate: 2026-12-09"), "v12-fixed-metadata-order"],
  ["swapped grade and decision", fixture().replace("raceSelectGrade: C\npurchaseDecision: SKIP","purchaseDecision: SKIP\nraceSelectGrade: C"), "v12-fixed-metadata-order"],
  ["extra heading in entries", fixture().replace("【出走表】","【出走表】\n【追加見出し】"), "v12-unexpected-standalone-heading"],
  ["extra heading in development", fixture().replace("【展開】","【展開】\n【追加見出し】"), "v12-unexpected-standalone-heading"],
  ["extra heading in memo", fixture({extra:"【追加見出し】"}), "v12-unexpected-standalone-heading"],
  ["extra research ticket heading", fixture({extra:"【INDEX研究】"}), "v12-unexpected-standalone-heading"],
  ["new metadata without version still checked", fixture({omit:["projectRuleVersion"],extra:"raceSelectGrade: C"}), "v12-single-raceSelectGrade-required"],
 ];
 for (const [label,raw,reason] of malformedV12) test("v1.2 rejects "+label,()=>{
   const result=classify(raw);
   assert.equal(result.route,"INVALID");
   assert(result.reasons.includes(reason),JSON.stringify(result));
 });
 test("v1.2 accepts section-local prose heading and preserves candidate count",()=>{
   const raw=fixture({shadow:2,extra:"■補足（研究参照なし）"});
   const result=classify(raw);
   assert.equal(result.route,"FORMAL_SLOT");
   assert.equal(result.metadata.candidateCount,"2");
 });
 test("legacy structure remains a review route and is not migrated",()=>{
   const raw=fixture({legacy:true}).replace("date: 2026-12-09\nvenue: TEST_ONLY","venue: TEST_ONLY\ndate: 2026-12-09")+"\nraceSelectGrade: C\n【追加見出し】";
   assert.equal(classify(raw).route,"LEGACY_UNCHANGED");
 });

test("v1.3 identical weather echo in development is accepted; conflicting or repeated memo remains invalid",()=>{
 const base=fixture({meta:{projectRuleVersion:"v1.3"}});
 assert.equal(classify(base.replace("【展開】","【展開】\nweatherApplicability: OUTDOOR")).route,"FORMAL_SLOT");
 for(const bad of [base.replace("【展開】","【展開】\nweatherApplicability: UNKNOWN"),base+"\nweatherApplicability: OUTDOOR",base.replace("【出走表】","【出走表】\nweatherApplicability: OUTDOOR"),base.replace("【展開】","【展開】\nweatherApplicability: OUTDOOR\nweatherApplicability: OUTDOOR")])assert.equal(classify(bad).route,"INVALID");
});
test("v1.3 unverified candidate original never enters formal slot",()=>{
 const raw=fixture({grade:"B",decision:"VALUE_BUY",purchase:10,shadow:8,meta:{projectRuleVersion:"v1.3",analysisGrade:"B",evaluationEligibility:"UNVERIFIED",analysisStatus:"PARTIAL",DB_ACCESS:"DB_PARTIAL",oddsQuality:"PARTIAL_PRE"}});
 const result=classify(raw);assert.equal(result.route,"UNVERIFIED_ORIGINAL_REVIEW");assert(result.reasons.includes("DECLARED_UNVERIFIED_NOT_FORMAL"));
 assert.equal(classify(raw,after).route,"UNVERIFIED_ORIGINAL_REVIEW");
 assert.equal(classify(raw.replace("UNVERIFIED","REFERENCE_ONLY")).route,"INVALID");
});
