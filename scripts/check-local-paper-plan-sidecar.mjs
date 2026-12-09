import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { validateDailyPredictionExport } from "./keirin-daily-predictions-common.mjs";
const bundle=await build({stdin:{contents:'export * from "./src/lib/localPaperPlanSidecar";',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"node",format:"esm",write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
// Synthetic transport fixtures only; no actual prediction or persistent storage.
const date="2026-12-09", venue="TEST_ONLY", raceId="9920261209010001", key="prediction-slot:"+raceId;
const exportedAt=date+"T10:00:00Z", savedAt=date+"T02:00:00Z";
const feed={date,venues:[{venue,venueCode:"99",raceIds:[raceId],races:[{raceNo:1}]}]};
const evidence={source:"KEIRIN.JP:JSJ001/JSJ006",sourceUrl:"https://keirin.jp/pc/json?type=JSJ048",sourceFetchedAt:date+"T01:00:00Z",
 scheduledStartJst:date+"T12:00:00+09:00",deadlineJst:date+"T11:57:00+09:00",checkedAt:savedAt,
 actualStart:"UNVERIFIED",actualSaleStatus:"UNVERIFIED",independentSeal:false,rosterMatched:true,oddsSnapshotMatched:true,dbDeclarationOnly:true,scope:"LOCAL_PAPER_PLAN",finalWithdrawalStatus:"UNVERIFIED"};
const combos=["1-2-3","1-2-4","1-2-5","1-2-6","1-2-7","1-3-2","1-3-4","1-3-5","1-3-6","1-3-7","1-4-2","1-4-3","1-4-5","1-4-6","1-4-7","1-5-2","1-5-3","1-5-4"];
function fixture(grade="C",n=0,h=0,over={}) {
 const decision=grade==="A"?"BUY":grade==="B"?"VALUE_BUY":"SKIP";
 const p=combos.slice(0,n),s=combos.slice(n,n+h);
 const rows=(arr,role)=>arr.length?arr.map((c,i)=>String(i+1).padStart(2,"0")+" | 3連単 | "+c+" | "+role):["なし"];
 const metadata={projectRuleVersion:"v1.2",analysisStatus:"COMPLETE",analysisTimeClass:"PRE_START",evaluationEligibility:"PRE_ELIGIBLE",analysisGrade:grade,DB_ACCESS:"DB_READ_OK",oddsQuality:n?"VERIFIED_PRE":"UNAVAILABLE",weatherApplicability:"OUTDOOR",predictionStatus:"READY",candidateCount:n+h,reasonCodes:"なし",DB_ID:"1n4iw7orNxBa9kZd-O4NzCw8U4tPkzjFj4HJNhT3hQis",INDEX:"RESEARCH_ONLY_NOT_USED",...over};
 const raw=["【"+date+" "+venue+" 1R】","date: "+date,"venue: "+venue,"race: 1R","raceSelectGrade: "+grade,"purchaseDecision: "+decision,"purchasePoints: "+n,"investmentYen: "+n*100,"【出走表】","TEST_ONLY","【並び】","TEST_ONLY","【展開】","TEST_ONLY","【買い目】",...rows(p,"本線"),"【影目】",...rows(s,"影"),"【設計メモ】",...Object.entries(metadata).map(([k,v])=>k+": "+v)].join("\r\n");
 const ticket=(a,prefix,role)=>a.map((combination,i)=>({index:prefix+String(i+1).padStart(2,"0"),betType:"3連単",combination,note:role}));
 const pt=ticket(p,"P","本線"),st=ticket(s,"S","影");
 return {raceKey:key,raceId,date,venue,raceNumber:1,saveState:"validated",predictionText:raw,savedAt,saveEvidence:{...evidence},
 predictionJson:{version:1,tickets:[...pt,...st],betPlan:{version:1,status:"structured",source:"manual-jsonize-explicit-bet-plan",actualStakeYen:null,unitStakeYen:100,purchaseDecision:decision,declaredPurchasePoints:n,declaredInvestmentYen:n*100,purchaseTicketIndices:pt.map(t=>t.index),shadowTicketIndices:st.map(t=>t.index)},raceMetadata:{date,venue,raceNumber:1,raceSelectGrade:grade,purchaseDecision:decision,purchasePoints:n,investmentYen:n*100}}};
}
const run=(slot=fixture(),f=feed,clock=exportedAt)=>api.buildLocalPaperPlanSidecar(f,{[key]:slot},clock);
for(const [g,n,h,kind] of [["C",0,0,"C_SKIP_NO_TICKET"],["C",0,18,"C_SKIP_WITH_SHADOW"],["A",8,10,"PAPER_PLAN"],["B",14,4,"PAPER_PLAN"]]) test("transport "+g+"/"+n+"/"+h,()=>{
 const slot=fixture(g,n,h),before=JSON.stringify(slot),payload=run(slot),record=payload.records[0];
 assert.equal(payload.recordCount,1);assert.equal(payload.zeroTicketSkipCount,h===0&&n===0?1:0);
 assert.equal(record.classification,kind);assert.equal(record.predictionText,slot.predictionText);
 assert.deepEqual(record.saveEvidence,slot.saveEvidence);assert.equal(record.purchasePoints,n);assert.equal(record.shadowPoints,h);
 assert.equal(record.candidateCount,n+h);assert.equal(record.plannedStakeYen,n*100);assert.equal(record.actualStakeYen,null);
 assert.equal(record.oddsGateApplicability,n?"PURCHASE_COMBINATIONS_CHECKED":"NOT_REQUIRED_NO_PURCHASE");
 assert.equal(record.independentSeal,false);assert.equal(record.formalStatisticsAuthorized,false);
 assert.equal(JSON.stringify(slot),before);
 assert.deepEqual(JSON.parse(JSON.stringify(payload)),payload);
 assert.equal(validateDailyPredictionExport(payload).valid,false);
});
for(const [label,mutate,reason] of [
 ["pending",s=>s.saveState="pending","NOT_VALIDATED"],
 ["legacy unvalidated",s=>delete s.saveState,"NOT_VALIDATED"],
 ["legacy text",s=>s.predictionText=s.predictionText.split("\r\nprojectRuleVersion")[0],"NONFORMAL_OR_INVALID_TEXT"],
 ["HOLD",s=>s.predictionText=s.predictionText.replace("predictionStatus: READY","predictionStatus: HOLD"),"NONFORMAL_OR_INVALID_TEXT"],
 ["reference",s=>s.predictionText=s.predictionText.replace("PRE_ELIGIBLE","REFERENCE_ONLY"),"NONFORMAL_OR_INVALID_TEXT"],
 ["DB HOLD",s=>s.predictionText=s.predictionText.replace("DB_READ_OK","HOLD_DB_ACCESS"),"NONFORMAL_OR_INVALID_TEXT"],
 ["result known",s=>s.predictionText=s.predictionText.replace("PRE_START","RESULT_KNOWN"),"NONFORMAL_OR_INVALID_TEXT"],
 ["cancelled",s=>s.predictionText=s.predictionText.replace("COMPLETE","CANCELLED"),"NONFORMAL_OR_INVALID_TEXT"],
 ["wrong DB",s=>s.predictionText=s.predictionText.replace("DB_ID: 1n","DB_ID: 2n"),"NONFORMAL_OR_INVALID_TEXT"],
 ["INDEX used",s=>s.predictionText=s.predictionText.replace("RESEARCH_ONLY_NOT_USED","USED"),"NONFORMAL_OR_INVALID_TEXT"],
 ["missing evidence",s=>delete s.saveEvidence,"SAVE_EVIDENCE_INVALID_OR_MISSING"],
 ["independent seal claimed",s=>s.saveEvidence.independentSeal=true,"SAVE_EVIDENCE_INVALID_OR_MISSING"],
 ["actual sale claimed",s=>s.saveEvidence.actualSaleStatus="OPEN","SAVE_EVIDENCE_INVALID_OR_MISSING"],
 ["actual start claimed",s=>s.saveEvidence.actualStart=s.savedAt,"SAVE_EVIDENCE_INVALID_OR_MISSING"],
 ["withdrawal claimed",s=>s.saveEvidence.finalWithdrawalStatus="CONFIRMED","SAVE_EVIDENCE_INVALID_OR_MISSING"],
 ["fake source",s=>s.saveEvidence.sourceUrl="https://example.com/","SAVE_EVIDENCE_INVALID_OR_MISSING"],
 ["missing evidence field",s=>delete s.saveEvidence.rosterMatched,"SAVE_EVIDENCE_INVALID_OR_MISSING"],
 ["unknown evidence extension",s=>s.saveEvidence.newField=true,"SAVE_EVIDENCE_INVALID_OR_MISSING"],
 ["wrong timestamp",s=>s.saveEvidence.checkedAt=date+"T02:00:01Z","SAVE_EVIDENCE_INVALID_OR_MISSING"],
 ["cutoff equality",s=>s.saveEvidence.deadlineJst=date+"T11:00:00+09:00","SAVE_EVIDENCE_INVALID_OR_MISSING"],
 ["fetch after write",s=>s.saveEvidence.sourceFetchedAt=date+"T02:00:01Z","SAVE_EVIDENCE_INVALID_OR_MISSING"],
 ["wrong saved day",s=>{s.savedAt="2026-12-08T02:00:00Z";s.saveEvidence.checkedAt=s.savedAt},"SAVE_EVIDENCE_INVALID_OR_MISSING"],
 ["wrong scope",s=>s.saveEvidence.scope="OFFICIAL","SAVE_EVIDENCE_INVALID_OR_MISSING"],
 ["actual wager",s=>s.predictionJson.betPlan.actualStakeYen=100,"STRUCTURED_PLAN_MISMATCH"],
 ["wrong points",s=>s.predictionJson.betPlan.declaredPurchasePoints=1,"STRUCTURED_PLAN_MISMATCH"],
 ["shadow injected",s=>s.predictionJson.tickets.push({index:"S01",betType:"3連単",combination:"1-2-3"}),"STRUCTURED_PLAN_MISMATCH"],
 ["race meta conflict",s=>s.predictionJson.raceMetadata.raceNumber=2,"STRUCTURED_PLAN_MISMATCH"],
 ["wrong key",s=>s.raceKey="wrong","RACE_IDENTITY_INVALID"],
 ["wrong venue",s=>s.venue="OTHER","FEED_IDENTITY_MISMATCH"],
]) test(label,()=>{const s=fixture();mutate(s);const before=JSON.stringify(s),p=run(s);assert.equal(p.recordCount,0);assert.equal(p.excluded[reason],1);assert.equal(JSON.stringify(s),before);});
test("duplicate alias rejected even when pending",()=>{const s=fixture(),p=api.buildLocalPaperPlanSidecar(feed,{[key]:s,alias:{...s,saveState:"pending"}},exportedAt);assert.equal(p.recordCount,0);assert.equal(p.excluded.DUPLICATE_OR_ALIAS,2)});
test("duplicate feed race rejected",()=>{const p=run(fixture(),{...feed,venues:[...feed.venues,...feed.venues]});assert.equal(p.recordCount,0);assert.equal(p.excluded.FEED_IDENTITY_MISMATCH,1)});
test("other date not exported",()=>{const p=run({...fixture(),date:"2026-12-08"});assert.equal(p.recordCount,0)});
test("export before saved time rejected",()=>{assert.equal(run(fixture(),feed,date+"T01:59:59Z").recordCount,0)});
test("invalid storage and export clock fail closed",()=>{assert.throws(()=>api.buildLocalPaperPlanSidecar(feed,[],exportedAt));assert.throws(()=>run(fixture(),feed,"invalid"))});
test("A purchase ordering and shadow separation",()=>{const s=fixture("A",8,10);const r=run(s).records[0];assert.deepEqual(r.purchaseTickets.map(t=>t.combination),combos.slice(0,8));assert.deepEqual(r.shadowTickets.map(t=>t.combination),combos.slice(8,18));s.predictionJson.tickets.reverse();assert.equal(run(s).recordCount,0)});
test("fenced exact text preserved",()=>{const s=fixture();s.predictionText="\x60\x60\x60text\r\n"+s.predictionText+"\r\n\x60\x60\x60";assert.equal(run(s).records[0].predictionText,s.predictionText)});
test("malformed timestamp day and 24:00 rejected",()=>{
 const s=fixture();s.saveEvidence.sourceFetchedAt="2026-11-39T01:00:00Z";assert.equal(run(s).recordCount,0);
 s.saveEvidence.sourceFetchedAt=date+"T24:00:00+09:00";assert.equal(run(s).recordCount,0);
});
test("same race malformed alias cannot hide behind string race number",()=>{
 const s=fixture(),p=api.buildLocalPaperPlanSidecar(feed,{[key]:s,alias:{...s,raceId:"bad",raceNumber:"1"}},exportedAt);
 assert.equal(p.recordCount,0);assert.equal(p.excluded.DUPLICATE_OR_ALIAS,2);
});
test("duplicate feed identity with different raceId rejected",()=>{
 const p=run(fixture(),{...feed,venues:[...feed.venues,{...feed.venues[0],raceIds:["9920261208010001"]}]});
 assert.equal(p.recordCount,0);assert.equal(p.excluded.FEED_IDENTITY_MISMATCH,1);
});
