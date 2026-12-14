import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
import {readFile} from "node:fs/promises";
const bundle=await build({stdin:{contents:'export * from "./src/lib/numericReviewMetrics";export * from "./src/lib/numericPrediction";export {evaluateReviewRacePerformance,aggregateReviewPerformance} from "./src/lib/reviewPerformanceMetrics";',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"node",format:"esm",write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const raceId="9920990101010001",date="2099-01-01";
const riders=Array.from({length:7},(_,i)=>({carNo:String(i+1),registrationNo:String(i+1).padStart(6,"0"),score:String(80+i),supplementarySource:{name:"kdreams:racedetail",fetchedAt:"2099-01-01T01:00:00Z",url:"https://keirin.kdreams.jp/test/racedetail/"+raceId+"/"}}));
const comparison=api.numericFromMaterial({date,start:"12:00",raceId,riders});
assert.equal(comparison.status,"AVAILABLE");
const raw=["【2099-01-01 TEST_ONLY 1R】","date: 2099-01-01","venue: TEST_ONLY","race: 1R","raceSelectGrade: C","purchaseDecision: SKIP","purchasePoints: 0","investmentYen: 0","【出走表】","TEST_ONLY","【並び】","TEST_ONLY","【展開】","TEST_ONLY","【買い目】","なし","【影目】","なし","【設計メモ】","projectRuleVersion: v1.2","analysisStatus: COMPLETE","analysisTimeClass: PRE_START","evaluationEligibility: PRE_ELIGIBLE","analysisGrade: C","DB_ACCESS: DB_READ_OK","oddsQuality: UNAVAILABLE","weatherApplicability: UNKNOWN","predictionStatus: READY","candidateCount: 0","reasonCodes: TEST_ONLY",...api.numericMemoLines(comparison)].join("\n");
const matched=api.matchNumericComparison(raw,comparison,"2099-01-01T02:55:00Z");
assert.equal(matched.sourceStatus,"MATERIAL_MATCHED");
const finishFor=combo=>[...combo.split("-"),...riders.map(r=>r.carNo).filter(c=>!combo.split("-").includes(c))].map((c,i)=>({rank:String(i+1),carNo:c,registrationNo:riders.find(r=>r.carNo===c).registrationNo,status:""}));
const hit=matched.top[0].combination,miss=api.calculateNumericDistribution(matched.input).at(-1).combination;
const base={comparison:matched,predictionText:raw,validated:true,blocked:false,cancelled:false,official:true,confirmed:true,settlementEligible:true,finish:finishFor(hit),resultCombination:hit};
for(const [label,patch,status] of [
 ["hit",{},"hit"],["miss",{finish:finishFor(miss),resultCombination:miss},"miss"],
 ["old",{comparison:undefined},"not-recorded"],["unavailable",{comparison:{status:"UNAVAILABLE"}},"unavailable"],
 ["unmatched",{comparison},"unavailable"],["not validated",{validated:false},"unavailable"],
 ["pending",{confirmed:false},"pending"],["nonofficial",{official:false},"pending"],["conflict",{blocked:true},"pending"],
 ["cancelled",{cancelled:true},"excluded"],["settlement ineligible",{settlementEligible:false},"excluded"],
 ["wrong combo",{resultCombination:miss},"excluded"],["missing finish",{finish:base.finish.slice(0,6)},"excluded"],
 ["accident",{finish:base.finish.map((r,i)=>i? r:{...r,status:"事故入"})},"excluded"],
 ["wrong registration",{finish:base.finish.map((r,i)=>i?r:{...r,registrationNo:"999999"})},"excluded"],
 ["tie",{finish:base.finish.map((r,i)=>i?r:{...r,rank:"2"})},"excluded"],
 ["reference",{predictionText:raw.replace("PRE_ELIGIBLE","REFERENCE_ONLY")},"excluded"],
 ["altered probabilities",{comparison:{...matched,top:matched.top.map((r,i)=>i?r:{...r,probability:.99})}},"unavailable"]
])test(label,()=>assert.equal(api.evaluateNumericReview({...base,...patch}).status,status));
test("aggregate uses evaluated denominator, ignores no-prediction rows",()=>{
 const rows=["hit","miss","pending","excluded","unavailable","not-recorded"].map(status=>({hasPrediction:true,numericPerformance:{status}}));
 rows.push({hasPrediction:false,numericPerformance:{status:"hit"}});
 const s=api.aggregateNumericReview(rows);assert.equal(s.evaluated,2);assert.equal(s.hitRate,50);assert.equal(s.recorded,5);assert.equal(s["not-recorded"],1);assert.equal(api.aggregateNumericReview([]).hitRate,undefined);
});
test("numeric never changes existing purchase and shadow totals",()=>{
 const baseJson={tickets:[],betPlan:{status:"structured",purchaseTicketIndices:[],shadowTicketIndices:[],purchaseDecision:"SKIP",declaredPurchasePoints:0,declaredInvestmentYen:0,unitStakeYen:100}};
 const p={predictionText:raw,settled:true,resultOrder:hit,payoutByBetType:{"3連単":10000}};
 const a=api.evaluateReviewRacePerformance({...p,predictionJson:baseJson});
 const b=api.evaluateReviewRacePerformance({...p,predictionJson:{...baseJson,numericComparison:matched}});
 assert.deepEqual(a,b);
 assert.deepEqual(api.aggregateReviewPerformance([{hasPrediction:true,performance:a}]),api.aggregateReviewPerformance([{hasPrediction:true,performance:b,numericPerformance:{status:"hit"}}]));
});
test("preview is below input; third review card wired to independent summary",async()=>{
 const p=await readFile("src/pages/PageImplementations.tsx","utf8"),r=await readFile("src/pages/ReviewPage.tsx","utf8");
 const i=p.indexOf("value={predictionSlotDraft}"),j=p.indexOf('aria-label="3方式の予想プレビュー"'),k=p.indexOf("onClick={handlePredictionSlotSave}",j);
 assert(i>=0&&i<j&&j<k);
 assert.match(p,/parsed\.purchaseTickets\.map/);assert.match(p,/parsed\.shadowTickets\.map/);
 assert.match(r,/numericPerformance: evaluateNumericReview/);assert.match(r,/aggregateNumericReview\(groups\.flatMap/);
 assert.match(r,/aria-label="数値予想成績"/);assert.match(r,/todaySummary\.numeric\.hitRate/);
});

test("STEP05-C: numeric comparison checks every verified dead-heat combination once",()=>{
 const c=hit.split("-"),other=riders.find(r=>!c.includes(r.carNo)).carNo;
 const combos=[hit,c.slice(0,2).concat(other).join("-")].sort();
 const rows=finishFor(hit);const otherIndex=rows.findIndex(r=>r.carNo===other);const moved=rows.splice(otherIndex,1)[0];rows.splice(3,0,moved);rows.forEach((r,i)=>r.rank=String(i===3?3:i+1));
 assert.equal(api.evaluateNumericReview({...base,finish:rows,resultCombination:undefined,resultCombinations:combos}).status,"hit");
 assert.equal(api.evaluateNumericReview({...base,finish:rows,resultCombination:undefined,resultCombinations:[hit]}).status,"excluded");
 assert.equal(api.evaluateNumericReview({...base,finish:rows,resultCombinations:combos,cancelled:true}).status,"excluded");
});
