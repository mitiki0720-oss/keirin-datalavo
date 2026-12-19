import assert from "node:assert/strict";
import { test} from "node:test";
import { build} from "esbuild";

const bundle = await build({
stdin: {
contents: [
'export * from "./src/lib/reviewPerformanceMetrics";',
'export * from "./src/lib/numericReviewMetrics";',
'export * from "./src/lib/numericPrediction";',
].join("\n"),
resolveDir: process.cwd(),
loader: "ts",
},
bundle: true,
platform: "node",
format: "esm",
write: false,
});
const api = await import(
"data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"),
);

const raceId = "9920990101010001";
const riders = Array.from({ length: 7}, (_, i) => ({
carNo: String(i + 1),
registrationNo: String(i + 1).padStart(6, "000000"),
score: 80 + i,
sourceFetchedAt: "2099-01-01T01:00:00Z",
sourceUrl: `https://keirin.kdreams.jp/test/racedetail/${raceId}/`,
}));
const comparison = api.numericFromMaterial({
date: "2099-01-01",
start: "12:00",
raceId,
riders: riders.map((r) => ({
carNo: r.carNo,
registrationNo: r.registrationNo,
score: String(r.score),
supplementarySource: { name: "kdreams:racedetail", fetchedAt: r.sourceFetchedAt, url: r.sourceUrl},
})),
});
assert.equal(comparison.status, "AVAILABLE");
assert.equal(comparison.sourceStatus, "MATERIAL_DECLARED");

// Public JSON shape produced outside the browser: betPlan omits
// purchaseDecision/declared totals and predictionJson omits numericComparison.
const predictionJson = {
preRaceSnapshot: {
ticketSnapshot: {
purchaseClassification: "structured",
tickets: [
{ index: "P01", betType: "3連単", combination: "3-2-1"},
{ index: "P02", betType: "3連単", combination: "3-1-2"},
{ index: "S01", betType: "3連単", combination: "2-3-1"},
],
betPlan: {
status: "structured",
purchaseTicketIndices: ["P01", "P02"],
shadowTicketIndices: ["S01"],
unitStakeYen: 100,
},
},
},
};
const raw = [
  "【2099-01-01 TEST_ONLY 1R】",
  "date: 2099-01-01",
  "venue: TEST_ONLY",
  "race: 1R",
  "raceSelectGrade: B",
  "purchaseDecision: VALUE_BUY",
  "purchasePoints: 2",
  "investmentYen: 200",
  "KEIRIN.JP掲載締切JST: 2099-01-01T11:57:00+09:00",
  "【出走表】",
  "TEST_ONLY",
  "【買い目】",
  "01 | 3連単 | 3-2-1 | 厚め",
  "02 | 3連単 | 3-1-2 | 本線",
  "【影目】",
  "01 | 3連単 | 2-3-1 | 影",
  "【設計メモ】",
  "projectRuleVersion: v1.3",
  "analysisStatus: COMPLETE",
  "analysisTimeClass: PRE_START",
  "evaluationEligibility: PRE_ELIGIBLE",
  "analysisGrade: B",
  ...api.numericMemoLines(comparison),
].join("\n");
const savedAt = "2099-01-01T02:00:00+09:00";

test("structured plan falls back to text decision and declared totals", () => {
const classification = api.classifyReviewTickets(predictionJson, raw);
assert.equal(classification.status, "classified");
assert.equal(classification.purchaseDecision, "value-buy");
assert.equal(classification.declaredPurchasePoints, 2);
assert.equal(classification.declaredInvestmentYen, 200);
assert.deepEqual(classification.warnings, []);
});

test("explicit plan decision still wins over text", () => {
const conflict = structuredClone(predictionJson);
conflict.preRaceSnapshot.ticketSnapshot.betPlan.purchaseDecision = "BUY";
assert.equal(api.classifyReviewTickets(conflict, raw).purchaseDecision, "buy");
assert.equal(api.hasPublicPredictionEvidence({ predictionText: raw, predictionJson: conflict, savedAt}), false);
});

test("public evidence requires pre-deadline publication and matching tickets", () => {
assert.equal(api.hasPublicPredictionEvidence({ predictionText: raw, predictionJson, savedAt}), true);
assert.equal(
api.hasPublicPredictionEvidence({ predictionText: raw, predictionJson, savedAt: "2099-01-01T11:57:00+09:00"}),
false,
);
assert.equal(
api.hasPublicPredictionEvidence({
predictionText: raw.replace("PRE_ELIGIBLE", "REFERENCE_ONLY"),
predictionJson,
savedAt,
}),
false,
);
const altered = structuredClone(predictionJson);
altered.preRaceSnapshot.ticketSnapshot.tickets[0].combination = "1-2-3";
assert.equal(api.hasPublicPredictionEvidence({ predictionText: raw, predictionJson: altered, savedAt}), false);
});

test("public evidence settles purchase and shadow with official result", () => {
const performance = api.evaluateReviewRacePerformance({
predictionJson,
predictionText: raw,
settled: true,
resultOrder: "3-2-1",
payoutByBetType: { "3連単": 1230},
validatedPrediction: api.hasPublicPredictionEvidence({ predictionText: raw, predictionJson, savedAt}),
officialSettlement: {
state: "confirmed",
combo: "3-2-1",
payouts: { "3連単": { combination: "3-2-1", amount: 1230}},
},
});
assert.equal(performance.status, "purchase-hit");
assert.equal(performance.actualInvestment, 200);
assert.equal(performance.actualPayout, 1230);
assert.equal(performance.actualProfit, 1030);
});

test("declared numeric comparison is accepted only with public evidence flag", () => {
const parsed = api.parseNumericComparison(raw);
assert.equal(parsed.comparison.sourceStatus, "MATERIAL_DECLARED");
const finish = comparison.top[0].combination.split("-")
.concat(riders.map((r) => r.carNo).filter((c) =>!comparison.top[0].combination.split("-").includes(c)))
.map((carNo, i) => ({
rank: String(i + 1),
carNo,
registrationNo: riders.find((r) => r.carNo === carNo).registrationNo,
status: "",
}));
const base = {
comparison: parsed.comparison,
predictionText: raw,
validated: true,
blocked: false,
cancelled: false,
official: true,
confirmed: true,
settlementEligible: true,
finish,
resultCombination: comparison.top[0].combination,
};
assert.equal(api.evaluateNumericReview(base).status, "unavailable");
assert.equal(api.evaluateNumericReview({...base, declaredComparisonAccepted: true}).status, "hit");
});
