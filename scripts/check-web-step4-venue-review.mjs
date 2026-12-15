import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
import {readFile} from "node:fs/promises";
const source=await readFile("src/pages/ReviewPage.tsx","utf8");
const bundle=await build({stdin:{contents:'export * from "./src/lib/numericReviewMetrics";export * from "./src/lib/reviewPerformanceMetrics";export * from "./src/lib/reviewSimulationMetrics";',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"node",format:"esm",write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const groupA=[{hasPrediction:true,numericPerformance:{status:"hit"}},{hasPrediction:true,numericPerformance:{status:"miss"}},{hasPrediction:true,numericPerformance:{status:"pending"}},{hasPrediction:true,numericPerformance:{status:"not-recorded"}}];
const groupB=[{hasPrediction:true,numericPerformance:{status:"miss"}},{hasPrediction:true,numericPerformance:{status:"excluded"}},{hasPrediction:false,numericPerformance:{status:"hit"}}];
test("venue-local numerators and denominators",()=>{
 const a=api.aggregateNumericReview(groupA),b=api.aggregateNumericReview(groupB);
 assert.equal(a.hit,1);assert.equal(a.evaluated,2);assert.equal(a.hitRate,50);assert.equal(a.pending,1);assert.equal(a["not-recorded"],1);
 assert.equal(b.hit,0);assert.equal(b.evaluated,1);assert.equal(b.hitRate,0);assert.equal(b.excluded,1);
 const all=api.aggregateNumericReview([...groupA,...groupB]);assert.equal(all.evaluated,3);assert.equal(all.hit,1);
});
test("no evaluated numeric records is unknown, not zero percent",()=>{
 assert.equal(api.aggregateNumericReview([{hasPrediction:true,numericPerformance:{status:"not-recorded"}}]).hitRate,undefined);
 assert.equal(api.aggregateNumericReview([{hasPrediction:true,numericPerformance:{status:"pending"}}]).hitRate,undefined);
});
test("venue cards use one selected mode, group-local metrics and stable geometry",()=>{
 const start=source.indexOf('const numeric = aggregateNumericReview(group.races);');
 const stop=source.indexOf(': filteredReviewFileGroups.map',start);
 assert(start>=0&&stop>start);
 const block=source.slice(start,stop);
 assert.match(source,/useState<"purchase"\|"shadow"\|"numeric">\("purchase"\)/);
 assert.match(source,/name="review-venue-mode"/);
 assert.match(source,/name="review-venue-scope"/);
 assert.match(block,/venueCardMode==="purchase"\?<\/>|venueCardMode==="purchase"\?<\>/);
 assert.match(block,/referenceMode\?reference.simulation\[virtualMode\]:simulation\[virtualMode\]/);
 assert.match(block,/justifyContent:"flex-start"/);
 assert.match(block,/flexDirection:"column"/);
 assert.match(block,/repeat\(2,minmax\(0,1fr\)\)/);
 assert.doesNotMatch(block,/todaySummary\.numeric|<ReviewSimulationMetrics compact/);
});
test("financial card keeps all four purchase values and independent virtual values",()=>{
 const start=source.indexOf('aria-label="会場別予想収支"');
 const block=source.slice(start,source.indexOf("</button>",start));
 assert.match(block,/label="予想投資".*formatYen\(money\.investment\)/);
 assert.match(block,/label="予想払戻".*formatYen\(money\.payout\)/);
 assert.match(block,/label="予想収支".*formatProfit\(money\.profit\)/);
 assert.match(block,/label="予想回収率".*formatRate\(money\.roi\)/);
 assert.match(block,/virtualPrefix\+"仮想投資"/);
 assert.match(block,/virtualPrefix\+"仮想払戻"/);
 assert.match(block,/virtualPrefix\+"仮想収支"/);
 assert.match(block,/virtualPrefix\+"仮想回収率"/);
 assert.match(block,/実投票の証明ではありません/);
 assert.match(source,/const showPaperMoney=formalMoney\|\|refMoney\|\|allSkip/);
 assert.match(source,/const useReferenceMoney=!formalMoney&&refMoney/);
});
test("metric component wraps without truncation and keeps adaptive font",()=>{
 const block=source.slice(source.indexOf("function ReviewVenueMetric("),source.indexOf("export default function ReviewPage"));
 assert.match(block,/overflowWrap: "anywhere"/);
 assert.match(block,/whiteSpace: "normal"/);
 assert.match(block,/minWidth: 0/);
 assert.match(block,/boxSizing: "border-box"/);
 assert.doesNotMatch(block,/textOverflow|overflow: "hidden"|whiteSpace: "nowrap"/);
 assert.equal(api.getReviewMetricValueFontSize("+1,234,500円"),"11px");
});
test("removed research panels remain unmounted, new review card retained",()=>{
 assert.doesNotMatch(source,/Index08ResearchPanel|Index08ResearchBreakdown/);
 assert.match(source,/aria-label="数値予想成績"/);
 assert.match(source,/実購入成績/);
 assert.match(source,/影目の効果/);
});

test("independent paper money: distinct saved combinations, 100 yen, hits and misses",()=>{
 const official={state:"confirmed",combo:"1-2-3",payouts:{"3連単":{combination:"1-2-3",amount:4320},"2車単":{combination:"1-2",amount:510}}};
 const ticket=combination=>({betType:"3連単",combination});
 const a=api.simulateReviewTickets([ticket("1-2-3"),ticket("2-1-3"),ticket("1-2-3")],official);
 const b=api.simulateReviewTickets([ticket("3-2-1")],official);
 const c=api.simulateReviewTickets([ticket("1-2-3")],{state:"pending"});
 const d=api.simulateReviewTickets([ticket("1-2-3")],{state:"excluded"});
 const e=api.simulateReviewTickets([ticket("3-2-1")],{...official,payouts:{}});
 const f=api.simulateReviewTickets([ticket("1-2-3")],{...official,payouts:{"3連単":{combination:"2-1-3",amount:4320}}});
 const s=api.aggregateReviewSimulation([a,b,c,d,e,f,undefined]);
 assert.deepEqual(s,{predicted:6,settled:2,hit:1,investment:300,payout:4320,profit:4020,hitRate:50,roi:1440,pending:1,payoutPending:2,excluded:1});
 assert.equal(api.aggregateReviewSimulation([c,d]).roi,undefined);
 assert.equal(api.simulateReviewTickets([],official),undefined);
 const ten=Array.from({length:10},(_,i)=>({betType:"3連単",combination:["1-2-3","1-2-4","1-2-5","1-2-6","1-2-7","2-1-3","2-1-4","2-1-5","2-1-6","2-1-7"][i]}));
 assert.equal(api.simulateReviewTickets(ten,official).investment,1000);
});
test("three method UI keeps actual and reference separate",()=>{
 assert.match(source,/summary=\{todaySummary.simulation.shadow\}/);
 assert.match(source,/summary=\{todaySummary.simulation.numeric\}/);
 assert.match(source,/referenceMode\?reference.simulation\[virtualMode\]:simulation\[virtualMode\]/);
 assert.match(source,/参考原文・仮想比較（正式成績対象外）/);
 assert.match(source,/eligible\?official:\{state:"excluded"\}/);
 assert.match(source,/参考別展開候補は金額計算しません/);
});

test("purchase supplemental counts and scope reasons are displayed independently",()=>{
 assert.match(source,/aria-label="購入集計の内訳"/);
 for(const label of ["購入不的中","購入結果・精算待ち","見送り・確定","購入分類不明"])assert.ok(source.includes('label="'+label+'"'));
 assert.match(source,/通常予想なし・参考原文/);
 assert.match(source,/参考原文なし/);
 assert.match(source,/candidateOnly\?"参考照合のみ・正式成績外"/);
 assert.match(source,/候補照合のみ・仮想金額なし/);
 assert.match(source,/参考本線一致率・購入なし/);
 assert.match(source,/reference.paper.hitR\/reference.paper.paidR\*100/);
});

test("STEP01 current-format settlement fails closed without changing originals or legacy compatibility",()=>{
 const raw=["projectRuleVersion: v1.3","analysisTimeClass: PRE_START","evaluationEligibility: PRE_ELIGIBLE","purchaseDecision: BUY","purchasePoints: 1","investmentYen: 100","【買い目】","01 | 3連単 | 1-2-3 | TEST","【影目】","01 | 3連単 | 2-1-3 | TEST","【設計メモ】"].join("\n");
 const officialSettlement={state:"confirmed",combo:"1-2-3",payouts:{"3連単":{combination:"1-2-3",amount:4320}}};
 const base={predictionText:raw,validatedPrediction:true,settled:true,resultOrder:"1-2-3",payoutByBetType:{"3連単":4320},officialSettlement};
 const before=JSON.stringify(base), run=(change={})=>api.evaluateReviewRacePerformance({...base,...change});
 const hit=run();assert.equal(hit.status,"purchase-hit");assert.equal(hit.actualInvestment,100);assert.equal(hit.actualPayout,4320);
 const missOfficial={state:"confirmed",combo:"3-2-1",payouts:{"3連単":{combination:"3-2-1",amount:900}}};
 const miss=run({resultOrder:"3-2-1",officialSettlement:missOfficial,payoutByBetType:{"3連単":900}});
 assert.equal(miss.status,"miss");assert.equal(miss.actualProfit,-100);
 for(const [label,change] of [
  ["unvalidated",{validatedPrediction:false}],["reference",{predictionText:raw.replace("PRE_ELIGIBLE","REFERENCE_ONLY")}],
  ["post-start",{predictionText:raw.replace("PRE_START","POST_START_REFERENCE")}],
  ["duplicate metadata",{predictionText:raw+"\nevaluationEligibility: PRE_ELIGIBLE"}],
  ["no official",{officialSettlement:undefined}],["pending",{officialSettlement:{state:"pending"}}],
  ["excluded",{officialSettlement:{state:"excluded"}}],["wrong result",{resultOrder:"3-2-1"}],
  ["wrong payout",{officialSettlement:{...officialSettlement,payouts:{"3連単":{combination:"3-2-1",amount:4320}}}}],
  ["missing payout even on a miss",{resultOrder:"3-2-1",officialSettlement:{...missOfficial,payouts:{}},payoutByBetType:{}}],
  ["zero payout",{officialSettlement:{...officialSettlement,payouts:{"3連単":{combination:"1-2-3",amount:0}}},payoutByBetType:{"3連単":0}}],
  ["manual amount mismatch",{manualActualInvestment:200}],["manual zero",{manualActualInvestment:0}],
  ["duplicate purchase",{predictionText:raw.replace("purchasePoints: 1","purchasePoints: 2").replace("investmentYen: 100","investmentYen: 200").replace("【影目】","02 | 3連単 | 1-2-3 | TEST\n【影目】")}],
  ["overlap",{predictionText:raw.replace("2-1-3","1-2-3")}],
  ["raw structured disagreement",{predictionJson:{tickets:[{index:"01",betType:"3連単",combination:"3-2-1"},{index:"02",betType:"3連単",combination:"2-1-3"}],betPlan:{status:"structured",purchaseDecision:"BUY",purchaseTicketIndices:["01"],shadowTicketIndices:["02"],unitStakeYen:100}}}]
 ]){const r=run(change);assert.equal(r.status,"pending",label);assert.equal(r.actualInvestment,undefined,label);assert.equal(r.actualPayout,undefined,label);assert.equal(r.purchaseHit,false,label);}
 const manual=run({manualActualInvestment:100});assert.equal(manual.actualPayout,4320);
 const legacy=run({predictionText:raw.split("\n").slice(3).join("\n"),validatedPrediction:false,officialSettlement:undefined});
 assert.equal(legacy.status,"purchase-hit");assert.equal(JSON.stringify(base),before);
 const mixed=api.aggregateReviewPerformance([hit,miss,run({manualActualInvestment:200})].map(performance=>({hasPrediction:true,performance})));
 assert.equal(mixed.purchasedSettledRaceCount,2);assert.equal(mixed.actualInvestment,200);assert.equal(mixed.actualPayout,4320);assert.equal(mixed.pendingCount,1);
});

test("STEP04: HOLD, normal skip and reference-only comparison labels stay distinct",()=>{
 assert.match(source,/const holdCount=normalHeld.length\+reference.heldRaces.size/);
 assert.match(source,/const allSkip=predictionReadyCount>0&&holdCount===0/);
 assert.match(source,/reference.zeroSkip\].filter\(n=>!reference.heldRaces.has\(n\)\)/);
 assert.match(source,/purchaseCandidateOnly\?"参考本線一致"/);
 assert.match(source,/purchaseCandidateOnly\?"参考本線一致率"/);
 assert.match(source,/refMoney\?"参考券面的中"/);
 assert.match(source,/正式HOLD \$\{holdCount\}R・正式成績外/);
 assert.doesNotMatch(source,/全保存予想が見送り/);
});

test("STEP05-C: verified dead heat settles each distinct winning ticket and counts one race",()=>{
 const rows=["1","5","4","7","6","3","2"].map((carNo,i)=>({carNo,rank:String(i===3?3:i+1),registrationNo:carNo.padStart(6,"0"),status:""}));
 const payouts={"3連単":[{combination:"1-5-4",amount:3470},{combination:"1-5-7",amount:1230}],"2車単":[{combination:"1-5",amount:1420}]};
 const official=api.verifiedDeadHeat(rows,payouts);assert.ok(official);
 const ticket=c=>({betType:"3連単",combination:c});
 for(const [combinations,expected] of [[["1-5-4","1-5-7"],4700],[["1-5-4"],3470],[["1-5-7"],1230],[["1-4-7"],0]]){
  const sim=api.simulateReviewTickets(combinations.map(ticket),official);assert.equal(sim.status,"settled");assert.equal(sim.payout,expected);assert.equal(sim.investment,combinations.length*100);assert.equal(sim.hit,expected>0);
  const raw=["projectRuleVersion: v1.3","analysisTimeClass: PRE_START","evaluationEligibility: PRE_ELIGIBLE","purchaseDecision: BUY","purchasePoints: "+combinations.length,"investmentYen: "+combinations.length*100,"【買い目】",...combinations.map((c,i)=>String(i+1).padStart(2,"0")+" | 3連単 | "+c+" | TEST"),"【影目】","なし","【設計メモ】"].join("\n");
  const p=api.evaluateReviewRacePerformance({predictionText:raw,validatedPrediction:true,settled:true,resultOrder:"--",officialSettlement:official});assert.equal(p.actualPayout,expected);assert.equal(p.actualInvestment,combinations.length*100);assert.equal(p.matchedPurchaseTickets.length,expected?combinations.length:0);
  const a=api.aggregateReviewPerformance([{hasPrediction:true,performance:p}]);assert.equal(a.purchasedSettledRaceCount,1);assert.equal(a.purchaseHitCount,expected>0?1:0);
 }
 assert.equal(api.simulateReviewTickets([{betType:"2車単",combination:"1-5"}],official).payout,1420);
 for(const bad of [[payouts["3連単"][0]],[payouts["3連単"][0],payouts["3連単"][0]],[payouts["3連単"][0],{combination:"1-5-7",amount:0}],[payouts["3連単"][0],{combination:"1-4-7",amount:1230}]])assert.equal(api.verifiedDeadHeat(rows,{...payouts,"3連単":bad}),undefined);
 assert.equal(api.verifiedDeadHeat(rows,{...payouts,"2車単":[]}),undefined);
 assert.equal(api.verifiedDeadHeat(rows.map((r,i)=>i===3?{...r,registrationNo:rows[2].registrationNo}:r),payouts),undefined);
 assert.equal(api.simulateReviewTickets([ticket("1-5-4")],{state:"excluded"}).status,"excluded");
});

test("STEP05-C: first/second place dead heat enumerate rank permutations, not duplicate payout rows",()=>{
 const rows=(ranks)=>ranks.map((rank,i)=>({carNo:String(i+1),rank:String(rank),registrationNo:String(i+1).padStart(6,"0"),status:""}));
 assert.deepEqual(api.rankedWinningCombinations(rows([1,1,3,4])),["1-2-3","2-1-3"]);
 assert.deepEqual(api.rankedWinningCombinations(rows([1,2,2,4])),["1-2-3","1-3-2"]);
 assert.deepEqual(api.rankedWinningCombinations(rows([1,1,1,4])),["1-2-3","1-3-2","2-1-3","2-3-1","3-1-2","3-2-1"]);
 assert.equal(api.rankedWinningCombinations(rows([1,2,2,3])),undefined);
 assert.match(source,/indices.join\(" \/ "\)/);
});

test("STEP05-D: result export carries saved scope through preview, refresh, pending and conflict paths",()=>{
 assert.match(source,/referenceRecords: readonly PredictionReferenceRecord\[\] = \[\],\s*referenceReadError = false/);
 for(const label of ["正式HOLD・参考原本保存済み・正式成績外","参考原本保存済み・正式成績外","通常予想保存済み","参考保管領域読取不能・保存状態未確認"])assert.ok(source.includes(label));
 assert.match(source,/scopeLine,"結果確定ステータス: 公式結果資料あり/);
 assert.match(source,/scopeLine,"結果確定ステータス: "\+getReviewResultStatusLabel/);
 assert.match(source,/lines.push\(scopeLine\)/);
 assert.match(source,/参考原本照合（正式成績外・金額加算なし）/);
 assert.match(source,/buildResultCopy\(freshGroup,reviewWeatherActualMap,matchingLatestFeed,selectedReferenceRecords,referenceArchive.error\)/);
 assert.match(source,/buildResultCopy\(fresh,reviewWeatherActualMap,latest,selectedReferenceRecords,referenceArchive.error\)/);
 assert.match(source,/buildVenueGroups\(selectedDate,slotMap,resultMap,latest,raceResultSnapshotMap,reviewFileGroups,referenceArchive.records\)/);
});

test("STEP06: execute actual result export with mixed local archive, pending and absent records",async()=>{
 globalThis.__reviewScopeTestGlob=()=>({});
 const actual=await build({stdin:{contents:source+"\nexport { buildVenueGroups };",resolveDir:process.cwd()+"/src/pages",sourcefile:"ReviewPage.tsx",loader:"tsx"},bundle:true,platform:"node",format:"esm",write:false,define:{"import.meta.env.BASE_URL":'"/keirin-datalavo/"',"import.meta.env.DEV":"false","import.meta.glob":"__reviewScopeTestGlob"}});
 const {buildVenueGroups,buildResultCopy}=await import("data:text/javascript;base64,"+Buffer.from(actual.outputFiles[0].contents).toString("base64"));
 const date="2099-01-01",venue="TEST_SCOPE";
 const hold=["【"+date+" "+venue+" 1R】","date: "+date,"venue: "+venue,"race: 1R","raceSelectGrade: C","purchaseDecision: SKIP","purchasePoints: 0","investmentYen: 0","【出走表】","TEST_ONLY","【並び】","TEST_ONLY","【展開】","■参考分析（購入・正式成績対象外）","参考本線候補: 1-2-3","参考別展開候補: 2-1-3","【買い目】","なし","【影目】","なし","【設計メモ】","projectRuleVersion: v1.3","analysisTimeClass: POST_START_REFERENCE","evaluationEligibility: REFERENCE_ONLY","predictionStatus: HOLD"].join("\n");
 const record=(raceNumber,raw)=>({date,venue,raceNumber,raceKey:"ref:"+raceNumber,raw,kind:"reference",savedAt:date+"T01:00:00Z",reasons:[]});
 const refs=[record(1,hold),record(2,hold.replaceAll("1R","2R")),record(3,hold.replaceAll("1R","3R").replace("predictionStatus: HOLD","predictionStatus: READY")),{...record(4,hold),venue:"OTHER"}];
 const result={status:"confirmed",reviewSettlementEligible:true,officialResultSource:"KEIRIN.JP",sourceType:"OFFICIAL",finishOrder:["1","2","3"],payout3tan:{betType:"3連単",combination:"1-2-3",payout:"1000円"}};
 const feed={date,venues:[{venue,venueCode:"99",races:[1,2,3,4,5].map(raceNo=>({raceNo,resultStatus:raceNo===2?"pending":"confirmed",result:raceNo===2?{status:"pending"}:result}))}]};
 const normal={raceKey:"normal:5",date,venue,raceNumber:5,predictionText:"買い目: 1-2-3",savedAt:date+"T00:00:00Z"};
 const groups=buildVenueGroups(date,{"normal:5":normal},{},feed,{},[],refs);
 const group=groups.find(g=>g.venue===venue&&g.date===date);
 assert.ok(group,"explicit test venue/date must exist");
 assert.deepEqual(group.races.map(r=>r.raceNumber).sort((a,b)=>a-b),[1,2,3,4,5]);
 assert.ok(groups.some(g=>g.venue==="OTHER"),"cross-venue isolation fixture must exist");
 const output=buildResultCopy(group,{},feed,refs);
 assert.match(output,/^対象会場: TEST_SCOPE$/m);
 assert.doesNotMatch(output,/^会場: OTHER$/m);
 console.log("STEP06_DIRECT_SCOPE",JSON.stringify(output.split("\n").filter(x=>x.startsWith("予想保存区分:"))));
 assert.equal(output.split("\n").filter(x=>x==="予想保存区分: 正式HOLD・参考原本保存済み・正式成績外").length,2,output);
 assert.equal(output.split("\n").filter(x=>x==="予想保存区分: 参考原本保存済み・正式成績外").length,1,output);
 assert.equal(output.split("\n").filter(x=>x==="予想保存区分: 予想未保存").length,1,output);
 assert.equal(output.split("\n").filter(x=>x==="予想保存区分: 通常予想保存済み").length,1,output);
 assert.match(output,/予想保存区分: 正式HOLD・参考原本保存済み・正式成績外\n結果確定ステータス: pending/);
 assert.match(buildResultCopy(group,{},feed,refs,true),/予想保存区分: 参考保管領域読取不能・保存状態未確認/);
});


test("STEP06-C: restored actual December 14 historical official snapshot, seven venues and all 72 result TXT sections",async()=>{
 const {createHash}=await import("node:crypto");
 const raw=await readFile("public/data/review-page/official-results/2026-12-14.generated.json");
 const hash=createHash("sha1").update("blob "+raw.length+"\0").update(raw).digest("hex");
 assert.equal(hash,"aa8ab749865f66d48bb1ca4a763510634b777fac");
 const snapshot=JSON.parse(raw.toString("utf8")),date="2026-12-14",before=JSON.stringify(snapshot);
 assert.equal(snapshot.date,date);assert.equal(snapshot.source.provider,"KEIRIN.JP");
 assert.equal(snapshot.raceCount,72);assert.equal(snapshot.confirmedRaceCount,71);assert.equal(snapshot.cancelledRaceCount,1);
 assert.equal(snapshot.errorCount,0);
 globalThis.__reviewHistoryTestGlob=()=>({});
 const actual=await build({stdin:{contents:source+'\nexport {buildVenueGroups,attachReviewOfficialRefundEvidence,buildReviewOfficialResultsFeed,simulationOfficial};',resolveDir:process.cwd()+"/src/pages",sourcefile:"ReviewPage.tsx",loader:"tsx"},bundle:true,platform:"node",format:"esm",write:false,define:{"import.meta.env.BASE_URL":'"/keirin-datalavo/"',"import.meta.env.DEV":"false","import.meta.glob":"__reviewHistoryTestGlob"}});
 const review=await import("data:text/javascript;base64,"+Buffer.from(actual.outputFiles[0].contents).toString("base64"));
 const feed=review.attachReviewOfficialRefundEvidence(review.buildReviewOfficialResultsFeed(snapshot,date),snapshot);
 const groups=review.buildVenueGroups(date,{},{},feed,{},[],[]);
 assert.equal(groups.length,7);
 const expected={"28":7,"31":11,"36":12,"38":9,"53":12,"61":9,"62":12};
 const seen=[];
 for(const group of groups){
  const venue=feed.venues.find(v=>v.venue.replace(/競輪場|競輪/g,"")===group.venue.replace(/競輪場|競輪/g,""));
  assert.ok(venue);
  const count=expected[venue.venueCode];assert.equal(group.races.length,count);
  assert.equal(group.races.filter(r=>review.isReviewResultMaterialReady(r)).length,count);
  const txt=review.buildResultCopy(group,{},feed,[]);
  assert.match(txt,new RegExp("結果資料収録R: "+count+"/"+count));
  assert.deepEqual([...txt.matchAll(/^【(\d+)R】$/gm)].map(m=>Number(m[1])),Array.from({length:count},(_,i)=>i+1));
  if(venue.venueCode==="31"){
   assert.match(txt,/同着（公式成立組: 1-5-4 \/ 1-5-7）/);
   assert.match(txt,/全返還/);
   const tie=review.simulationOfficial(group.races.find(r=>r.raceNumber===7).feedRace);
   assert.deepEqual(tie.winningCombinations,["1-5-4","1-5-7"]);
   assert.equal(api.simulateReviewTickets([{betType:"3連単",combination:"1-5-4"},{betType:"3連単",combination:"1-5-7"}],tie).payout,4700);
   assert.equal(review.simulationOfficial(group.races.find(r=>r.raceNumber===4).feedRace).state,"excluded");
  }
  seen.push([venue.venueCode,count]);
 }
 assert.equal(seen.reduce((n,v)=>n+v[1],0),72);
 assert.equal(JSON.stringify(snapshot),before);
 console.log("STEP06_C_HISTORICAL_72R_PASS",JSON.stringify({date,venues:seen,originalBlob:hash}));
});


test("STEP06-C correction: daily Review excludes prior dates across 02:00 JST without deleting originals",async()=>{
 globalThis.__reviewDayTestGlob=()=>({});
 const actual=await build({stdin:{contents:source+'\nexport {buildVenueGroups}; export {getJstOperationalDate,nextJstRetentionBoundary} from "../lib/predictionRetention";',resolveDir:process.cwd()+"/src/pages",sourcefile:"ReviewPage.tsx",loader:"tsx"},bundle:true,platform:"node",format:"esm",write:false,define:{"import.meta.env.BASE_URL":'"/keirin-datalavo/"',"import.meta.env.DEV":"false","import.meta.glob":"__reviewDayTestGlob"}});
 const review=await import("data:text/javascript;base64,"+Buffer.from(actual.outputFiles[0].contents).toString("base64"));
 const old="2099-01-01",day="2099-01-02",venue="TEST_DAY";
 const before=new Date(day+"T01:59:59.999+09:00"),after=new Date(day+"T02:00:00+09:00");
 assert.equal(review.getJstOperationalDate(before),old);assert.equal(review.getJstOperationalDate(after),day);
 assert.equal(review.nextJstRetentionBoundary(before),after.getTime());
 const slots={old:{raceKey:"old",date:old,venue,raceNumber:1,predictionText:"買い目: 1-2-3",savedAt:old+"T12:00:00Z"}};
 const refs=[{date:old,venue,raceNumber:2,raceKey:"ref:2",raw:"TEST_ONLY",kind:"reference",savedAt:old+"T12:00:00Z",reasons:[]}];
 const feed={date:old,venues:[{venue,venueCode:"99",races:[{raceNo:1,resultStatus:"pending"}]}]};
 const files=[{date:old,venue,predictionText:"【"+old+" "+venue+" 3R】\n買い目: 1-2-3",resultText:"",summaryText:""}];
 const unchanged=JSON.stringify({slots,refs,feed,files});
 assert.ok(review.buildVenueGroups(old,slots,{},feed,{},files,refs).length);
 assert.deepEqual(review.buildVenueGroups(day,slots,{},feed,{},files,refs),[]);
 assert.equal(JSON.stringify({slots,refs,feed,files}),unchanged);
 assert.match(source,/const selectedDate = operationalToday;/);
 assert.doesNotMatch(source,/setSelectedDate\(|aria-label="レビュー対象日"/);
 assert.match(source,/nextJstRetentionBoundary\(now\) - now.getTime\(\)/);
 assert.match(source,/referenceArchiveState.date === selectedDate/);
 assert.match(source,/reviewSourceFileGroups.filter\(group=>group.date===selectedDate\)/);
 assert.match(source,/selectedDate === getJstOperationalDate\(\)/);
});


test("STEP06-D: daily saved coverage equals venue coverage, without inflating formal statistics",async()=>{
 globalThis.__reviewCoverageTestGlob=()=>({});
 const actual=await build({stdin:{contents:source+'\nexport {buildVenueGroups,getVenuePredictionCoverage};',resolveDir:process.cwd()+"/src/pages",sourcefile:"ReviewPage.tsx",loader:"tsx"},bundle:true,platform:"node",format:"esm",write:false,define:{"import.meta.env.BASE_URL":'"/keirin-datalavo/"',"import.meta.env.DEV":"false","import.meta.glob":"__reviewCoverageTestGlob"}});
 const review=await import("data:text/javascript;base64,"+Buffer.from(actual.outputFiles[0].contents).toString("base64"));
 const date="2099-01-02",venue="TEST_COVERAGE";
 const record=(d,v,n)=>({date:d,venue:v,raceNumber:n,raceKey:v+":"+n,raw:"TEST_ONLY",kind:"reference",savedAt:d+"T01:00:00Z",reasons:[]});
 const refs=[record(date,venue,1),record(date,venue,2),record(date,venue,2),record("2099-01-01",venue,3),record(date,"OTHER",4)];
 const normal={raceKey:"normal:1",date,venue,raceNumber:1,predictionText:"買い目: 1-2-3",savedAt:date+"T00:00:00Z"};
 const feed={date,venues:[{venue,venueCode:"99",races:[1,2,3].map(raceNo=>({raceNo,resultStatus:"pending"}))}]};
 const groups=review.buildVenueGroups(date,{"normal:1":normal},{},feed,{},[],refs);
 const group=groups.find(g=>g.venue===venue);
 assert.ok(group);
 const coverage=review.getVenuePredictionCoverage(group,undefined,refs);
 assert.deepEqual(coverage.normalRaceNumbers,[1]);
 assert.deepEqual(coverage.referenceOnlyRaceNumbers,[2]);
 assert.deepEqual(coverage.savedRaceNumbers,[1,2]);
 assert.deepEqual(coverage.missingRaceNumbers,[3]);
 assert.equal(group.performance.predictionRaceCount,1);
 const wrongFile={date:"2099-01-01",venue,predictionText:"【3R】\nTEST_ONLY"};
 assert.deepEqual(review.getVenuePredictionCoverage(group,wrongFile,refs).savedRaceNumbers,[1,2]);
 const file={...wrongFile,date};
 assert.deepEqual(review.getVenuePredictionCoverage(group,file,refs).savedRaceNumbers,[1,2,3]);
 assert.match(source,/const coverage = groups.map\(group=>getVenuePredictionCoverage/);
 assert.match(source,/const coverage=getVenuePredictionCoverage\(group,fileGroup,referenceArchive.records\)/);
 assert.match(source,/予想\$\{todaySummary.savedPredictionRaceCount\}R/);
 assert.match(source,/label: "予想R（全保存）", value: `\$\{todaySummary.savedPredictionRaceCount\}R`/);
 assert.match(source,/label="通常予想R" value=\{\`\$\{todaySummary.predictionRaceCount\}R\`\}/);
});
