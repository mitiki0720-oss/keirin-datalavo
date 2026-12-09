import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
const bundle=await build({stdin:{contents:'export * from "./src/lib/predictionArchiveRouting";',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"node",format:"esm",write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
// Synthetic records, no writes to real browser storage.
const target={date:"2026-12-09",venue:"TEST_ONLY",raceNumber:1};
const before={timing:"BEFORE_CUTOFF",resultKnown:false,cancelled:false};
const unknown={...before,timing:"UNKNOWN"};
const safe={storageReadable:true,existingOriginal:false,exactOriginal:false,independentlyReviewed:true};
const base={projectRuleVersion:"v1.2",analysisStatus:"COMPLETE",analysisTimeClass:"PRE_START",evaluationEligibility:"PRE_ELIGIBLE",analysisGrade:"C",DB_ACCESS:"DB_READ_OK",oddsQuality:"VERIFIED_PRE",weatherApplicability:"OUTDOOR",predictionStatus:"READY",candidateCount:"0",reasonCodes:"なし"};
function fixture(overrides={},legacy=false) {
 const m={...base,...overrides};
 return ["【2026-12-09 TEST_ONLY 1R】","date: 2026-12-09","venue: TEST_ONLY","race: 1R","raceSelectGrade: C","purchaseDecision: SKIP","purchasePoints: 0","investmentYen: 0","【出走表】","TEST_ONLY","【並び】","TEST_ONLY","【展開】","■参考分析（購入・正式成績対象外）","TEST_ONLY","【買い目】","なし","【影目】","なし","【設計メモ】",...Object.entries(m).filter(([k])=>!legacy||!["projectRuleVersion","analysisStatus","analysisTimeClass","evaluationEligibility","analysisGrade"].includes(k)).map(([k,v])=>k+": "+v)].join("\n");
}
const ref=fixture({analysisStatus:"PARTIAL",evaluationEligibility:"REFERENCE_ONLY",predictionStatus:"HOLD",DB_ACCESS:"HOLD_DB_ACCESS"});
const cases=[
 ["future cutoff missing",fixture(),unknown,safe,"archive","late-review"],
 ["legacy new import",fixture({},true),before,safe,"archive","legacy-review"],
 ["reference on existing original",ref,before,{...safe,existingOriginal:true},"archive","reference"],
 ["reference on unreadable storage",ref,before,{...safe,storageReadable:false},"archive","reference"],
 ["post-start reference",fixture({analysisTimeClass:"POST_START_REFERENCE",evaluationEligibility:"REFERENCE_ONLY",predictionStatus:"HOLD"}),unknown,safe,"archive","reference"],
 ["cancellation confirmed",fixture({analysisStatus:"CANCELLED",evaluationEligibility:"EXCLUDED",predictionStatus:"HOLD"}),{...before,cancelled:true},safe,"archive","excluded"],
 ["cancellation unconfirmed",fixture({analysisStatus:"CANCELLED",evaluationEligibility:"EXCLUDED",predictionStatus:"HOLD"}),before,safe,"invalid"],
 ["formal route independent context",fixture(),before,safe,"formal"],
 ["missing quality review",fixture(),before,{...safe,independentlyReviewed:false},"archive","original-review"],
 ["existing different original",fixture(),before,{...safe,existingOriginal:true},"archive","original-review"],
 ["existing same original",fixture(),before,{...safe,existingOriginal:true,exactOriginal:true},"unchanged"],
 ["unreadable existing storage",fixture(),before,{...safe,storageReadable:false},"archive","original-review"],
 ["wrong candidate count",fixture({candidateCount:"1"}),before,safe,"invalid"],
 ["wrong race identity",fixture().replace("race: 1R","race: 2R"),before,safe,"invalid"],
 ["known result at import",fixture(),{...before,resultKnown:true},safe,"archive","late-review"],
 ["multi R paste",fixture()+"\n"+fixture(),before,safe,"invalid"],
];
for(const [label,raw,ctx,guard,action,kind] of cases)test(label,()=>{
 const original=raw, plan=api.planPredictionWrite(raw,target,ctx,guard);
 assert.equal(plan.action,action,JSON.stringify(plan));
 if(kind)assert.equal(plan.kind,kind);
 assert.equal(raw,original);
 assert(plan.reasons.length>0);
});
test("scheduled start is never treated as a verified sale cutoff",()=>{
 for(const [scheduledStart,nowMs,want] of [["12:00",Date.parse("2026-12-09T01:00:00Z"),"UNKNOWN"],["12:00",Date.parse("2026-12-09T03:00:00Z"),"AT_OR_AFTER_CUTOFF"],["24:00",Date.parse("2026-12-09T05:00:00Z"),"UNKNOWN"],[undefined,Date.now(),"UNKNOWN"]]){
  assert.equal(api.derivePredictionSaveContext({date:target.date,scheduledStart,nowMs,resultKnown:false,cancelled:false}).timing,want);
 }
});
test("archive preserves exact pasted text including CRLF and fences",()=>{
 const raw="\x60\x60\x60text\r\n"+ref.replaceAll("\n","\r\n")+"\r\n\x60\x60\x60\r\n";
 const a=api.makePredictionArchive(raw,target,"reference","2026-12-09T10:00:00.000Z","test-12345678");
 assert.equal(a.text,raw);assert(a.filename.includes("-reference-"));assert(a.filename.endsWith(".txt"));
 assert(a.filename!==api.makePredictionArchive(raw,target,"reference","2026-12-09T10:00:00.000Z","test-87654321").filename);
});
test("preview and export structural guards distinguish old and new",()=>{
 for(const [raw,want] of [[fixture(),false],[fixture({},true),false],[ref,true],[fixture({candidateCount:"1"}),true],[fixture({evaluationEligibility:"REFERENCE_ONLY"}),true],[fixture().replace("projectRuleVersion: v1.2\n",""),true]])assert.equal(api.isNonformalV12Text(raw),want);
});
