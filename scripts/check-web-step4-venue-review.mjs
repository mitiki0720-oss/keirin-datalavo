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
