import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { validateDailyPredictionExport, toLegacyPredictionRecord } from "./keirin-daily-predictions-common.mjs";

globalThis.__TEST_ONLY_GLOB__ = () => ({});
const bundle = await build({
  stdin: { contents: `
    export * from "./src/lib/predictionSlotSave";
    export * from "./src/lib/keirinPredictionCanonicalFormat";
    export * from "./src/lib/officialPredictionSaveTiming";
    export { saveValidatedPredictionSlot, extractPredictionBetEntriesWithFallback,
      loadStoredPredictionSlots, loadStoredPredictionResults, saveStoredPredictionSlots,
      saveStoredPredictionResults, mergeGeneratedResultsIntoSavedPredictionResults, getJstOperationalDate }
      from "./src/pages/PageImplementations";
    export { buildKeirinPredictionExport } from "./src/lib/keirinPredictionExport";
    export { buildLocalPaperPlanSidecar } from "./src/lib/localPaperPlanSidecar";
    export { evaluateReviewRacePerformance, aggregateReviewPerformance } from "./src/lib/reviewPerformanceMetrics";
    export { __testReview } from "./src/pages/ReviewPage";
    export { getMobilePredictionPresentation } from "./src/lib/mobilePredictionPresentation";
  `, resolveDir: process.cwd(), loader: "ts" },
  bundle: true, platform: "node", format: "esm", write: false,
  define: { "import.meta.env.BASE_URL": '"/keirin-datalavo/"', "import.meta.env.DEV": "false", "import.meta.glob": "__TEST_ONLY_GLOB__" },
  plugins: [{ name: "review-test-exports", setup(build) {
    build.onLoad({ filter: /ReviewPage\.tsx$/ }, async ({ path }) => {
      const { readFile } = await import("node:fs/promises");
      return { loader: "tsx", contents: (await readFile(path, "utf8")) +
        "\nexport const __testReview = { loadPredictionSlots, loadPredictionResults, buildPredictionCopy, buildResultCopy, resolveReviewRacePerformance };\n" };
    });
  } }],
});
const api = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString("base64")}`);
const { PREDICTION_SLOT_STORAGE_KEY: slots, PREDICTION_RESULT_STORAGE_KEY: results, __testReview: review } = api;
const date = api.getJstOperationalDate(), venue = "TEST_ONLY", raceNumber = 1, raceId = "9920261208010001";
const raceKey = `prediction-slot:${raceId}`, savedAt = new Date().toISOString();
const feed = { date, venues: [{ venue, venueCode: "99", slug: "test-only", raceIds: [raceId], races: [{ raceNo: 1 }] }] };
const combinations = [..."12345"].flatMap(a => [..."12345"].flatMap(b => [..."12345"].filter(c =>
  new Set([a,b,c]).size === 3).map(c => [a,b,c].join("-")))).slice(0, 18);
function fixture(grade, decision, count, shadow, override = {}) {
  const target = { date, venue, raceNumber, ...override };
  const rows = (values, role) => values.length ? values.map((value, i) =>
    `${String(i + 1).padStart(2, "0")} | 3連単 | ${value} | ${role}`) : ["なし"];
  return [`【${target.date} ${target.venue} ${target.raceNumber}R】`, `date: ${target.date}`,
    `venue: ${target.venue}`, `race: ${target.raceNumber}R`, ...(grade ? [`raceSelectGrade: ${grade}`] : []),
    `purchaseDecision: ${decision}`, `purchasePoints: ${count}`, `investmentYen: ${count * 100}`,
    "【出走表】", "TEST_ONLY", "【並び】", "TEST_ONLY", "【展開】", "TEST_ONLY",
    "【買い目】", ...rows(combinations.slice(0, count), "本線"), "【影目】",
    ...rows(combinations.slice(count, count + shadow), "影"), "【設計メモ】", "TEST_ONLY"].join("\n");
}
const buy = fixture("A", "BUY", 8, 10), value = fixture("B", "VALUE_BUY", 12, 6),
  skip = fixture("C", "SKIP", 0, 18), hold = fixture("", "HOLD_DB_ACCESS", 0, 0);
function memory(fail = () => false) {
  const map = new Map();
  let writes = 0;
  const io = (key, fn) => { if (fail(++writes, key)) throw Error("TEST_ONLY storage failure"); fn(); };
  const storage = { getItem: key => map.get(key) ?? null,
    setItem: (key, value) => io(key, () => map.set(key, value)), removeItem: key => io(key, () => map.delete(key)) };
  globalThis.window = { localStorage: storage };
  return { storage, seed: (key, value) => map.set(key, JSON.stringify(value)), snapshot: () => [map.get(slots), map.get(results)] };
}
const record = text => ({ raceKey, raceId, date, venue, raceNumber, predictionText: text, savedAt });
const save = (m, text) => api.saveValidatedPredictionSlot(m.storage, record(text));
const oldSlot = record("TEST_ONLY legacy original\r\n【買い目】\r\n01 3連単 1-2-3");
const oldResult = { ...record("TEST_ONLY"), resultOrder: "1-2-3", hitStatus: "hit",
  autoHitStatus: "hit", payout: 800, investment: 800, investmentSource: "auto", memo: "TEST_ONLY" };
const seedLegacy = (m) => { m.seed(slots, { [raceKey]: oldSlot }); m.seed(results, { [raceKey]: oldResult }); };

for (const [name, text, p, s] of [["BUY", buy, 8, 10], ["VALUE_BUY", value, 12, 6], ["SKIP", skip, 0, 18], ["HOLD_DB_ACCESS", hold, 0, 0]]) {
  test(`${name}: original, purchase/shadow, review and PC agree`, () => {
    const m = memory();
    assert.equal(save(m, text).status, "saved");
    assert.equal(api.loadStoredPredictionSlots()[raceKey].predictionText, text);
    const slot = review.loadPredictionSlots()[raceKey], { betPlan, tickets } = slot.predictionJson;
    assert.equal(betPlan.purchaseDecision, name);
    assert.equal(betPlan.purchaseTicketIndices.length, p);
    assert.equal(betPlan.shadowTicketIndices.length, s);
    assert.equal(betPlan.declaredPurchasePoints, p);
    assert.equal(betPlan.declaredInvestmentYen, p * 100);
    assert.equal(tickets.length, p + s);
    assert.equal(api.loadStoredPredictionResults()[raceKey]?.investment ?? 0, p * 100);
    const performance = api.evaluateReviewRacePerformance({ predictionJson: slot.predictionJson, predictionText: text,
      settled: true, resultOrder: combinations[0], payoutByBetType: { "3連単": 1230 } });
    assert.equal(performance.status, p ? "purchase-hit" : s ? "shadow-hit" : "pending");
    assert.equal(performance.actualInvestment, name.startsWith("HOLD") ? undefined : p * 100);
    const group = { venue, date, races: [{ venue, date, raceNumber, hasPrediction: true, ...slot, performance }] };
    assert(review.buildPredictionCopy(group).includes(text));
    const resultsCopy = review.buildResultCopy({ ...group, races: [{
      ...group.races[0], feedRace: { raceNo: 1, resultStatus: "confirmed" },
    }] });
    assert(resultsCopy.includes(name.startsWith("HOLD") ? "予想保留・通常精算対象外" : p ? "実購入的中" : "影目のみHIT"));
    const exported = api.buildKeirinPredictionExport(feed, api.loadStoredPredictionSlots()).payload;
    if (name.startsWith("HOLD")) {
      assert.equal(exported.items.length, 0);
      assert.equal(api.getMobilePredictionPresentation(slot).decisionLabel, "保留");
      assert.equal(api.aggregateReviewPerformance([{ hasPrediction: true, performance }]).settledRaceCount, 0);
    } else {
      assert.equal(exported.items.length, 1);
      const imported = validateDailyPredictionExport(exported);
      assert.equal(imported.errors.length, 0, JSON.stringify(imported.errors));
      const legacy = toLegacyPredictionRecord(imported.payload.items[0], savedAt);
      const settled = api.evaluateReviewRacePerformance({ predictionJson: legacy.predictionJson, settled: true,
        resultOrder: combinations[0], payoutByBetType: { "3連単": 1230 } });
      assert.equal(settled.actualInvestment, p * 100);
      assert.equal(settled.classification.purchaseTickets.length, p);
      assert.equal(settled.classification.shadowTickets.length, s);
      assert.equal(exported.items[0].preRaceSnapshot.stake.actualStakeYen, null);
    }
  });
}

for (const [name, text] of [
  ["missing purchase heading", skip.replace("【買い目】\n", "")],
  ["malformed purchase heading", skip.replace("【買い目】", "【買い目（予定）】")],
  ["duplicate purchase heading", buy.replace("【影目】", "【買い目】\n【影目】")],
  ["duplicate shadow heading", buy.replace("【設計メモ】", "【影目】\n【設計メモ】")],
  ["hidden extra heading inside purchase", buy.replace("【影目】", "【予想メモ】\nTEST_ONLY\n【影目】")],
  ["out-of-order headings", skip.replace("【買い目】", "【影目】").replace(/【影目】(?![\s\S]*【影目】)/u, "【買い目】")],
  ["shadow disguised as purchase", buy.replace(" | 本線", " | 影")],
  ["wrong purchase points", buy.replace("purchasePoints: 8", "purchasePoints: 9")],
  ["wrong investment", buy.replace("investmentYen: 800", "investmentYen: 900")],
  ["HOLD with purchases", buy.replace("purchaseDecision: BUY", "purchaseDecision: HOLD")],
  ["body and metadata contradict", buy.replace("race: 1R", "race: 2R")],
  ["different date", fixture("A", "BUY", 8, 10, { date: "2026-01-01" })],
  ["different venue", fixture("A", "BUY", 8, 10, { venue: "TEST_OTHER" })],
  ["different race", fixture("A", "BUY", 8, 10, { raceNumber: 2 })],
  ["two complete race blocks", buy + "\n\n" + fixture("A", "BUY", 8, 10, { raceNumber: 2 })],
  ["second race metadata without header", buy + "\nrace: 2R"],
  ["legacy new paste has insufficient identity", oldSlot.predictionText],
]) test(`reject ${name} without a write`, () => {
  const m = memory(() => { throw Error("Unexpected write"); }); seedLegacy(m);
  const original = m.snapshot();
  assert.equal(save(m, text).status, "invalid");
  assert.deepEqual(m.snapshot(), original);
});

test("broken legacy purchase heading does not fall back to shadow", () => {
  assert.deepEqual(api.extractPredictionBetEntriesWithFallback("【買い目（予定）】\nなし\n【影目】\n01 | 3連単 | 1-2-3 | 影"), []);
});
test("single fenced block preserves exact original bytes", () => {
  const m = memory(), raw = "```text\r\n" + buy.replaceAll("\n", "\r\n") + "\r\n```\r\n";
  assert.equal(save(m, raw).status, "saved");
  assert.equal(api.loadStoredPredictionSlots()[raceKey].predictionText, raw);
});
for (const correction of [skip, hold]) test(`BUY correction to ${correction.includes("HOLD") ? "HOLD" : "SKIP"} clears stale auto investment`, () => {
  const m = memory(); seedLegacy(m);
  assert.equal(save(m, correction).status, "saved");
  const updated = api.loadStoredPredictionResults()[raceKey];
  assert.equal(updated.investment, 0);
  assert.equal(updated.hitStatus, "pending");
  assert.equal(updated.payout, undefined);
  assert.equal(updated.resultOrder, oldResult.resultOrder);
  assert.equal(api.mergeGeneratedResultsIntoSavedPredictionResults({ [raceKey]: updated }, feed, api.loadStoredPredictionSlots()).hitCount, 0);
});
for (const fields of [{ investmentSource: "manual", hitStatus: "pending" }, { manualHitStatus: "hit" },
  { hitStatus: "hit", investmentSource: undefined }, { refundConfirmation: { status: "confirmed" } }]) {
  test(`manual/ambiguous evidence preserved: ${Object.keys(fields).join(",")}`, () => {
    const m = memory(); seedLegacy(m); m.seed(results, { [raceKey]: { ...oldResult, ...fields } });
    const resultBefore = m.snapshot()[1];
    assert.equal(save(m, skip).status, "saved");
    assert.equal(m.snapshot()[1], resultBefore);
    const s = review.loadPredictionSlots()[raceKey];
    const performance = api.evaluateReviewRacePerformance({ predictionJson: s.predictionJson, settled: true,
      manualActualInvestment: 800, validatedPrediction: s.saveState === "validated" });
    assert.equal(performance.status, "pending");
    assert.equal(performance.actualInvestment, undefined);
  });
}
for (const [name, failures, expected] of [
  ["first write", [1], "unchanged"], ["second write", [2], "rolled-back"], ["finalize write", [3], "rolled-back"],
  ["second write and failed slot rollback", [2,3], "blocked"], ["finalize and failed result rollback", [3,4], "blocked"],
]) test(`${name}: fail closed or exact rollback`, () => {
  const m = memory(write => failures.includes(write)); seedLegacy(m);
  const original = m.snapshot();
  assert.equal(save(m, value).status, expected);
  if (expected !== "blocked") return assert.deepEqual(m.snapshot(), original);
  assert.equal(JSON.parse(m.snapshot()[0])[raceKey].predictionText, oldSlot.predictionText);
  for (const read of [api.loadStoredPredictionSlots, api.loadStoredPredictionResults, review.loadPredictionSlots, review.loadPredictionResults]) {
    assert.equal(read()[raceKey], undefined);
  }
  assert.equal(api.visiblePredictionRecords({ oldAlias: oldSlot }, m.storage).oldAlias, undefined);
  assert.equal(api.buildKeirinPredictionExport(feed, JSON.parse(m.snapshot()[0])).payload.items.length, 0);
  api.saveStoredPredictionSlots({});
  api.saveStoredPredictionResults({});
  assert.equal(JSON.parse(m.snapshot()[0])[raceKey].saveState, "pending");
  assert.equal(save(m, value).status, "blocked");
});
test("old records remain readable and byte identical", () => {
  const m = memory(); seedLegacy(m); const original = m.snapshot();
  assert.equal(review.loadPredictionSlots()[raceKey].predictionText, oldSlot.predictionText);
  assert.equal(api.loadStoredPredictionSlots()[raceKey].predictionText, oldSlot.predictionText);
  assert.deepEqual(m.snapshot(), original);
});
test("retained equivalent legacy aliases stay unchanged and out of new export", () => {
  const m = memory();
  const alias = `prediction-slot:${date}:${venue}:1`;
  m.seed(slots, { [raceKey]: oldSlot, [alias]: { ...oldSlot, raceKey: alias } });
  m.seed(results, { [raceKey]: oldResult, [alias]: { ...oldResult, raceKey: alias } });
  assert.equal(save(m, skip).status, "saved");
  assert.equal(api.loadStoredPredictionResults()[alias], undefined);
  assert.equal(JSON.parse(m.snapshot()[1])[alias].investment, 800);
  assert.equal(save(m, hold).status, "saved");
});
test("a corrupt existing map is not overwritten", () => {
  const m = memory(); m.seed(results, "not a map");
  const original = m.snapshot();
  assert.equal(save(m, buy).status, "unchanged");
  assert.deepEqual(m.snapshot(), original);
});

const v11HoldBase = fixture("C", "SKIP", 0, 0);
const v11Hold = v11HoldBase + "\npredictionStatus: HOLD";
const v11DbHold = v11HoldBase + "\nDB_ACCESS: HOLD_DB_ACCESS";
for (const [name, text] of [["HOLD", v11Hold], ["HOLD_DB_ACCESS", v11DbHold]]) {
  test(`v1.1 ${name}: keep SKIP plan and raw source; hold Review, Mobile and PC`, () => {
    const m = memory(), raw = text.replaceAll("\n", "\r\n") + "\r\n";
    const parsed = api.validateKeirinPredictionSave(raw, { date, venue, raceNumber });
    assert.equal(parsed.isValid, true, JSON.stringify(parsed.errors));
    assert.equal(parsed.purchaseDecision, "SKIP");
    assert.equal(parsed.holdStatus, name);
    assert.equal(save(m, raw).status, "saved");
    const slot = review.loadPredictionSlots()[raceKey];
    assert.equal(slot.predictionText, raw);
    assert.equal(slot.predictionJson.betPlan.purchaseDecision, "SKIP");
    assert.equal(slot.predictionJson.betPlan.holdStatus, name);
    assert.deepEqual(slot.predictionJson.tickets, []);
    const performance = api.evaluateReviewRacePerformance({
      predictionText: raw, predictionJson: slot.predictionJson, settled: true, resultOrder: combinations[0],
    });
    assert.equal(performance.status, "pending");
    assert.equal(performance.classification.purchaseDecision, "hold");
    assert.equal(performance.actualInvestment, undefined);
    const summary = api.aggregateReviewPerformance([{ hasPrediction: true, performance }]);
    assert.equal(summary.settledRaceCount, 0);
    const resolved = review.resolveReviewRacePerformance(slot, oldResult, {
      raceNo: 1, resultStatus: "confirmed",
      result: { status: "confirmed", payout3tan: { combination: combinations[0], payout: "1230" } },
    });
    assert.equal(resolved.status, "pending");
    assert.equal(resolved.classification.purchaseDecision, "hold");
    const mobile = api.getMobilePredictionPresentation(slot);
    assert.equal(mobile.decision, "SKIP");
    assert.equal(mobile.decisionLabel, "保留");
    assert.equal(mobile.shadowCount, 0);
    assert.equal(api.buildKeirinPredictionExport(feed, { [raceKey]: slot }).payload.items.length, 0);
    const group = { venue, date, races: [{ ...slot, hasPrediction: true, performance,
      feedRace: { raceNo: 1, resultStatus: "confirmed" } }] };
    assert(review.buildPredictionCopy(group).includes(raw.trim()));
    assert(review.buildResultCopy(group).includes("予想保留・通常精算対象外"));
  });
}

test("ordinary v1.1 SKIP retains 18 shadow entries and paper classification", () => {
  const m = memory();
  assert.equal(save(m, skip).status, "saved");
  const slot = api.loadStoredPredictionSlots()[raceKey];
  assert.equal(slot.predictionJson.betPlan.holdStatus, undefined);
  const mobile = api.getMobilePredictionPresentation(slot);
  assert.equal(mobile.decisionLabel, "見送り");
  assert.equal(mobile.shadowCount, 18);
  assert.equal(api.evaluateReviewRacePerformance({
    predictionText: skip, predictionJson: slot.predictionJson, settled: true, resultOrder: combinations[0],
    payoutByBetType: { "3連単": 1230 },
  }).status, "shadow-hit");
  assert.equal(api.buildKeirinPredictionExport(feed, { [raceKey]: slot }).payload.items.length, 1);
});

for (const [decision, text] of [["BUY", buy], ["VALUE_BUY", value]]) {
  test(`v1.1 ${decision} with DB_PARTIAL remains an ordinary plan`, () => {
    const m = memory(), raw = text + "\nDB_ACCESS: DB_PARTIAL";
    assert.equal(save(m, raw).status, "saved");
    const slot = api.loadStoredPredictionSlots()[raceKey];
    assert.equal(slot.predictionJson.betPlan.purchaseDecision, decision);
    assert.equal(api.isKeirinPredictionHeld(raw, slot.predictionJson.betPlan), false);
    assert.equal(api.buildKeirinPredictionExport(feed, { [raceKey]: slot }).payload.items.length, 1);
  });
}

test("HOLD_ASOF, prose, outside-memo markers and duplicated fields do not invent a hold", () => {
  for (const text of [
    skip + "\npredictionStatus: HOLD_ASOF\nDB_ACCESS: DB_PARTIAL",
    skip + "\nTEST_ONLY would say predictionStatus: HOLD if blocked.",
    skip.replace("【並び】", "predictionStatus: HOLD\n【並び】"),
    skip + "\npredictionStatus: HOLD\npredictionStatus: READY",
    buy + "\npredictionStatus: HOLD",
  ]) assert.equal(api.isKeirinPredictionHeld(text), false);
  assert.equal(api.validateKeirinPredictionSave(skip + "\npredictionStatus: HOLD", { date, venue, raceNumber }).isValid, false);
});

test("BUY correction to formal v1.1 hold clears auto result but preserves manual facts", () => {
  for (const manual of [false, true]) {
    const m = memory();
    assert.equal(save(m, buy).status, "saved");
    m.seed(results, { [raceKey]: { ...oldResult, ...(manual ? { investmentSource: "manual", manualHitStatus: "hit" } : {}) } });
    const before = m.snapshot()[1];
    assert.equal(save(m, v11Hold).status, "saved");
    const slot = api.loadStoredPredictionSlots()[raceKey];
    assert.equal(slot.predictionJson.betPlan.holdStatus, "HOLD");
    if (manual) {
      assert.equal(m.snapshot()[1], before);
      assert.equal(api.loadStoredPredictionResults()[raceKey], undefined);
    } else {
      const updated = api.loadStoredPredictionResults()[raceKey];
      assert.equal(updated.investment, 0);
      assert.equal(updated.hitStatus, "pending");
      assert.equal(updated.resultOrder, oldResult.resultOrder);
      assert.equal(updated.payout, undefined);
      const officialFeed = { ...feed, venues: [{ ...feed.venues[0], races: [{
        raceNo: 1, resultStatus: "confirmed", result: { status: "confirmed", resultOrder: oldResult.resultOrder },
      }] }] };
      const auto = api.mergeGeneratedResultsIntoSavedPredictionResults({ [raceKey]: updated }, officialFeed, { [raceKey]: slot });
      assert.equal(auto.updatedCount, 0);
    }
  }
});

test("existing untagged v1.1 hold original excludes stale manual and auto data without rewriting it", () => {
  const m = memory();
  assert.equal(save(m, buy).status, "saved");
  const buySlot = api.loadStoredPredictionSlots()[raceKey];
  const storedHold = { ...buySlot, predictionText: v11Hold, saveState: undefined };
  const alias = `prediction-slot:${date}:${venue}:1`;
  m.seed(slots, { [raceKey]: storedHold });
  m.seed(results, { [alias]: { ...oldResult, raceKey: alias, hitStatus: "miss" } });
  const before = m.snapshot();
  assert.equal(api.loadStoredPredictionSlots()[raceKey].predictionText, v11Hold);
  assert.deepEqual(api.loadStoredPredictionResults(), {});
  assert.deepEqual(api.withoutHeldPredictionResults({ [alias]: oldResult }, { [raceKey]: storedHold }), {});
  assert.equal(api.getMobilePredictionPresentation(storedHold).purchaseCount, 0);
  assert.equal(api.buildKeirinPredictionExport(feed, { [raceKey]: storedHold }).payload.items.length, 0);
  assert.equal(api.evaluateReviewRacePerformance({ predictionJson: storedHold.predictionJson,
    predictionText: v11Hold, settled: true, manualActualInvestment: 800 }).status, "pending");
  assert.deepEqual(m.snapshot(), before);
  assert.equal(api.saveStoredPredictionResults({}), true);
  assert.deepEqual(m.snapshot(), before);
});

test("STEP2-06A gated writer preserves original, legacy JSON and evidence in real slot writer",()=>{
  const m=memory();
  const target={date,venue,raceNumber,venueCode:"99",scheduledStart:"12:00",nowMs:Date.parse(date+"T11:00:00+09:00"),resultKnown:false,cancelled:false,operationBlocked:false};
  const roster=Array.from({length:5},(_,i)=>({carNo:String(i+1),registrationNo:String(i+1).padStart(6,"0"),name:"TEST "+(i+1)}));
  const official={date,generatedAt:date+"T10:00:01+09:00",source:{provider:"KEIRIN.JP",entryType:"JSJ006",detailType:"JSJ001",expectedDate:date,fetchStartedAt:date+"T09:59:00+09:00",fetchCompletedAt:date+"T10:00:00+09:00",resolvedListUrl:"https://keirin.jp/pc/json?type=JSJ048"},venues:[{date,venueCode:"99",venueName:venue,races:[{raceNumber,entryStatus:"available",operationStatus:"scheduled",raceEnded:false,raceMeta:{deadlineTime:"11:57",startTime:"12:00"},entries:roster}]}]};
  const raw=buy.replace("【出走表】\nTEST_ONLY",["【出走表】",...roster.map(r=>[r.carNo,r.name,r.registrationNo,...Array.from({length:27},(_,i)=>i===6?"出走・欠場なし":"TEST_ONLY")].join(" | "))].join("\n"))+
    "\nprojectRuleVersion: v1.2\nanalysisStatus: COMPLETE\nanalysisTimeClass: PRE_START\nevaluationEligibility: PRE_ELIGIBLE\nanalysisGrade: A\nDB_ACCESS: DB_READ_OK\nDB_ID: 1n4iw7orNxBa9kZd-O4NzCw8U4tPkzjFj4HJNhT3hQis\nINDEX: RESEARCH_ONLY_NOT_USED\noddsQuality: VERIFIED_PRE\nweatherApplicability: OUTDOOR\npredictionStatus: READY\ncandidateCount: 18\nreasonCodes: なし\noddsSourceTime: "+date+"T10:30:00+09:00";
  const timing=api.resolveOfficialSaveTiming(official,target);
  const guard={storageReadable:true,existingOriginal:false,exactOriginal:false};
  const input={raw,target,timing,guard,rosterMatched:api.verifyPredictionRoster(raw,target,timing.roster),metadataMatched:api.verifyLocalPlanMetadata(raw),
    oddsMatched:api.verifyLocalPlanOdds(raw,target,{quality:"VERIFIED_PRE",observedAt:date+"T10:30:00+09:00",cutoffJst:timing.evidence.deadlineJst,checkedAt:timing.evidence.checkedAt,combinations:combinations.slice(0,8)}),
    getWriteClock:()=>({savedAt:date+"T11:00:01+09:00",operationalDate:date}),
    write:(clock,saveEvidence)=>api.saveValidatedPredictionSlot(m.storage,{...record(raw),savedAt:clock,saveEvidence})};
  const outcome=api.commitOfficialPaperPlan(input);
  assert.equal(outcome.action,"write-result");assert.equal(outcome.result.status,"saved");
  const slot=api.loadStoredPredictionSlots()[raceKey];
  assert.equal(slot.predictionText,raw);assert.equal(slot.saveEvidence.independentSeal,false);
  assert.equal(slot.saveEvidence.scope,"LOCAL_PAPER_PLAN");
  assert.equal(slot.predictionJson.betPlan.purchaseTicketIndices.length,8);
  assert.equal(slot.predictionJson.betPlan.shadowTicketIndices.length,10);
  const exported=api.buildKeirinPredictionExport(feed,api.loadStoredPredictionSlots()).payload;
  assert.equal(exported.items.length,1);assert.equal(validateDailyPredictionExport(exported).errors.length,0);
  const before=m.snapshot();
  assert.equal(api.commitOfficialPaperPlan({...input,guard:{...guard,existingOriginal:true}}).kind,"original-review");
  assert.equal(api.commitOfficialPaperPlan({...input,getWriteClock:()=>({savedAt:date+"T11:57:00+09:00",operationalDate:date})}).kind,"late-review");
  assert.deepEqual(m.snapshot(),before);
});

test("STEP2-07B actual gated writer -> evidence sidecar without changing daily schema",()=>{
  const rid="99"+date.replaceAll("-","")+"010001", key="prediction-slot:"+rid;
  const evidenceFeed={date,venues:[{venue,venueCode:"99",raceIds:[rid],races:[{raceNo:1}]}]};
  const target={date,venue,raceNumber,venueCode:"99",scheduledStart:"12:00",nowMs:Date.parse(date+"T11:00:00+09:00"),resultKnown:false,cancelled:false,operationBlocked:false};
  const roster=Array.from({length:5},(_,i)=>({carNo:String(i+1),registrationNo:String(i+1).padStart(6,"0"),name:"TEST "+(i+1)}));
  const official={date,generatedAt:date+"T10:00:01+09:00",source:{provider:"KEIRIN.JP",entryType:"JSJ006",detailType:"JSJ001",expectedDate:date,fetchStartedAt:date+"T09:59:00+09:00",fetchCompletedAt:date+"T10:00:00+09:00",resolvedListUrl:"https://keirin.jp/pc/json?type=JSJ048"},venues:[{date,venueCode:"99",venueName:venue,races:[{raceNumber,entryStatus:"available",operationStatus:"scheduled",raceEnded:false,raceMeta:{deadlineTime:"11:57",startTime:"12:00"},entries:roster}]}]};
  for (const [grade,decision,n,h] of [["A","BUY",8,10],["B","VALUE_BUY",14,4],["C","SKIP",0,18],["C","SKIP",0,0]]) {
    const m=memory();
    const raw=fixture(grade,decision,n,h).replace("【出走表】\nTEST_ONLY",["【出走表】",...roster.map(r=>[r.carNo,r.name,r.registrationNo,...Array.from({length:27},(_,i)=>i===6?"出走・欠場なし":"TEST_ONLY")].join(" | "))].join("\n"))+
      "\nprojectRuleVersion: v1.2\nanalysisStatus: COMPLETE\nanalysisTimeClass: PRE_START\nevaluationEligibility: PRE_ELIGIBLE\nanalysisGrade: "+grade+"\nDB_ACCESS: DB_READ_OK\nDB_ID: 1n4iw7orNxBa9kZd-O4NzCw8U4tPkzjFj4HJNhT3hQis\nINDEX: RESEARCH_ONLY_NOT_USED\noddsQuality: "+(n?"VERIFIED_PRE":"UNAVAILABLE")+"\nweatherApplicability: OUTDOOR\npredictionStatus: READY\ncandidateCount: "+(n+h)+"\nreasonCodes: TEST_ONLY\noddsSourceTime: "+date+"T10:30:00+09:00";
    const timing=api.resolveOfficialSaveTiming(official,target);
    const out=api.commitOfficialPaperPlan({raw,target,timing,guard:{storageReadable:true,existingOriginal:false,exactOriginal:false},
      rosterMatched:api.verifyPredictionRoster(raw,target,timing.roster),metadataMatched:api.verifyLocalPlanMetadata(raw),
      oddsMatched:api.verifyLocalPlanOdds(raw,target,{quality:n?"VERIFIED_PRE":"UNAVAILABLE",observedAt:date+"T10:30:00+09:00",cutoffJst:timing.evidence.deadlineJst,checkedAt:timing.evidence.checkedAt,combinations:combinations.slice(0,n)}),
      getWriteClock:()=>({savedAt:date+"T11:00:01+09:00",operationalDate:date}),
      write:(clock,saveEvidence)=>api.saveValidatedPredictionSlot(m.storage,{...record(raw),raceKey:key,raceId:rid,savedAt:clock,saveEvidence})});
    assert.equal(out.action,"write-result");assert.equal(out.result.status,"saved");
    const map=JSON.parse(m.storage.getItem(slots)),before=m.snapshot();
    const sidecar=api.buildLocalPaperPlanSidecar(evidenceFeed,map,date+"T13:00:00+09:00");
    assert.equal(sidecar.recordCount,1);assert.equal(sidecar.records[0].predictionText,raw);
    assert.deepEqual(sidecar.records[0].saveEvidence,map[key].saveEvidence);
    assert.equal(sidecar.records[0].purchasePoints,n);assert.equal(sidecar.records[0].shadowPoints,h);
    assert.equal(sidecar.records[0].actualStakeYen,null);assert.equal(sidecar.records[0].formalStatisticsAuthorized,false);
    assert.equal(validateDailyPredictionExport(sidecar).valid,false);
    const daily=api.buildKeirinPredictionExport(evidenceFeed,map).payload;
    assert.equal(daily.items.length,n+h?1:0);assert.equal(validateDailyPredictionExport(daily).valid,true);
    assert.deepEqual(m.snapshot(),before);
  }
});
