import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
import {readFile} from "node:fs/promises";
const source=await readFile("src/pages/ReviewPage.tsx","utf8");
const bundle=await build({stdin:{contents:'export * from "./src/lib/numericReviewMetrics";export * from "./src/lib/reviewPerformanceMetrics";',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"node",format:"esm",write:false});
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
test("venue cards use group-specific metrics and separate three modes",()=>{
 const start=source.indexOf('const numeric = aggregateNumericReview(group.races);');
 const stop=source.indexOf(': filteredReviewFileGroups.map',start);
 assert(start>=0&&stop>start);
 const block=source.slice(start,stop);
 assert.match(block,/aria-label="会場別3方式成績"/);
 assert.match(block,/tone="purchase" label="買い目"/);
 assert.match(block,/tone="shadow" label="影目"/);
 assert.match(block,/tone="numeric" label="数値予想"/);
 assert.match(block,/numeric\.evaluated \?/);
 assert.match(block,/numeric\.hitRate/);
 assert.match(block,/numeric\["not-recorded"\]/);
 assert.doesNotMatch(block,/todaySummary\.numeric/);
});
test("financial cards display all four paper values independently and distinguish actual purchases",()=>{
 const start=source.indexOf('aria-label="会場別予想収支"');
 const block=source.slice(start,source.indexOf("</button>",start));
 assert.match(block,/label="予想投資".*formatYen\(money\.investment\)/);
 assert.match(block,/label="予想払戻".*formatYen\(money\.payout\)/);
 assert.match(block,/label="予想収支".*formatProfit\(money\.profit\)/);
 assert.match(block,/label="予想回収率".*formatRate\(money\.roi\)/);
 assert.doesNotMatch(block,/numeric\./);
 assert.match(block,/実投票の証明ではありません/);
 assert.match(source,/const showPaperMoney=formalMoney\|\|refMoney\|\|allSkip/);
 assert.match(source,/const useReferenceMoney=!formalMoney&&refMoney/);
 assert.match(block,/auto-fit,minmax\(min\(100%, 125px\),1fr\)/);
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
