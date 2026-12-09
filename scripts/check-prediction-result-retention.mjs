import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { applyPredictionStorageDelta, canApplyPredictionSnapshot, confirmPredictionBackup,
  getJstOperationalDate, makePredictionBackup, predictionRetentionBlocked, predictionRetentionEnabled,
  previewPredictionRetention, runPredictionRetention,
  PREDICTION_SLOT_STORAGE_KEY as sk, PREDICTION_RESULT_STORAGE_KEY as rk,
  PREDICTION_RETENTION_KEY as ackKey, PREDICTION_RETENTION_JOURNAL as journalKey,
} from "../src/lib/predictionRetention.ts";

const origin = "https://test-only.example", old = "2026-12-08", today = "2026-12-09";
const before = new Date("2026-12-09T01:59:59+09:00"), after = new Date("2026-12-09T02:00:00+09:00");
const id = "9920261208010001", key = `prediction-slot:${id}`;
const record = (date = old, raceNumber = 1) => ({
  raceKey: raceNumber === 1 ? key : `prediction-slot:${date}:TEST_ONLY:${raceNumber}`,
  ...(raceNumber === 1 ? { raceId: id } : {}), date, venue: "TEST_ONLY", raceNumber,
  hitStatus: "pending", autoHitStatus: "pending", investment: 800, investmentSource: "manual",
  manualHitStatus: "hit", payout: 1200, memo: "TEST_ONLY private result", savedAt: `${date}T12:00:00Z`,
});
function memory(slots = {}, results = { [key]: record() }) {
  const values = new Map([[sk, JSON.stringify(slots)], [rk, JSON.stringify(results)]]);
  const faults = new Set(); let writes = 0;
  const write = action => { if (faults.has(++writes)) throw Error("TEST_ONLY write failure"); action(); };
  const store = { getItem: key => values.get(key) ?? null,
    setItem: (key, value) => write(() => values.set(key, value)), removeItem: key => write(() => values.delete(key)) };
  return { values, store, faults, writes: () => writes,
    snapshot: () => [store.getItem(sk), store.getItem(rk)],
    edit: (mapKey, fn) => { const map = JSON.parse(store.getItem(mapKey) ?? "{}"); fn(map); values.set(mapKey, JSON.stringify(map)); } };
}
const acknowledge = (ctx, day = old) => confirmPredictionBackup(ctx.store, makePredictionBackup(ctx.store, origin), origin, day);

test("result-only preview is read-only and download does not grant preservation", async () => {
  const c = memory(), snapshot = c.snapshot(); makePredictionBackup(c.store, origin);
  const plan = await previewPredictionRetention(c.store, after);
  assert.equal(plan.selected.length, 0); assert.equal(plan.held, 1);
  assert.deepEqual(c.snapshot(), snapshot); assert.equal(c.writes(), 0);
  assert.equal(predictionRetentionEnabled(c.store), false);
});
test("result-only receipt records exact financial/manual version without fabricating a slot", async () => {
  const c = memory(), original = c.snapshot(); assert.equal(await acknowledge(c), 1);
  const receipt = JSON.parse(c.store.getItem(ackKey)).receipts[0];
  assert.equal(receipt.kind, "result-only"); assert.equal(Object.hasOwn(receipt, "slot"), false);
  assert.match(receipt.result, /^[a-f0-9]{64}$/); assert.deepEqual(c.snapshot(), original);
  assert.equal(predictionRetentionEnabled(c.store), false);
});
test("02:00 deletes only acknowledged old result; today/future remain and bytes shrink", async () => {
  const a = record(today, 2), b = record("2026-12-10", 3);
  const c = memory({}, { [key]: record(), [a.raceKey]: a, [b.raceKey]: b }); await acknowledge(c);
  assert.equal((await previewPredictionRetention(c.store, before)).selected.length, 0);
  const plan = await previewPredictionRetention(c.store, after);
  assert.equal(plan.resultOnlyCount, 1); assert.equal(plan.pairCount, 0); assert.equal(plan.retained, 2);
  assert.equal(await runPredictionRetention(c.store, after), 1);
  assert.deepEqual(JSON.parse(c.store.getItem(rk)), { [a.raceKey]: a, [b.raceKey]: b });
  assert.equal(c.store.getItem(sk), "{}"); assert(plan.afterBytes < plan.beforeBytes);
  assert.equal((await previewPredictionRetention(c.store, after)).beforeBytes, plan.afterBytes);
});
test("missing slot storage key remains absent after result-only cleanup", async () => {
  const c = memory(); c.values.delete(sk); await acknowledge(c); await runPredictionRetention(c.store, after);
  assert.equal(c.store.getItem(sk), null);
});
test("one explicit all-date acknowledgement handles mixed pairs and result-only dates", async () => {
  const pair = record("2026-12-07", 2), slot = { ...pair, predictionText: "TEST_ONLY original", saveState: "validated" };
  const c = memory({ [pair.raceKey]: slot }, { [pair.raceKey]: pair, [key]: record() });
  assert.equal(await confirmPredictionBackup(c.store, makePredictionBackup(c.store, origin), origin), 2);
  const plan = await previewPredictionRetention(c.store, after);
  assert.equal(plan.resultOnlyCount, 1); assert.equal(plan.pairCount, 1);
  assert.equal(await runPredictionRetention(c.store, after), 2);
  assert.equal(c.store.getItem(sk), "{}"); assert.equal(c.store.getItem(rk), "{}");
});
test("single-date confirmation does not approve another day", async () => {
  const another = record("2026-12-07", 2), c = memory({}, { [key]: record(), [another.raceKey]: another });
  assert.equal(await acknowledge(c), 1); const p = await previewPredictionRetention(c.store, after);
  assert.equal(p.selected.length, 1); assert.equal(p.held, 1);
});
for (const [name, change] of [
  ["investment", r => r.investment = 900], ["manual final", r => r.manualHitStatus = "miss"],
  ["payout", r => r.payout = 0], ["memo", r => r.memo += " corrected"],
  ["result order", r => r.resultOrder = "2-1-3"], ["saved version", r => r.savedAt += ".changed"],
  ["unknown date", r => r.date = "unknown"], ["pending write", r => r.saveState = "pending"],
]) test(`protect result-only after ${name} changes`, async () => {
  const c = memory(); await acknowledge(c); c.edit(rk, map => change(map[key])); const original = c.snapshot();
  assert.equal(await runPredictionRetention(c.store, after), 0); assert.deepEqual(c.snapshot(), original);
});
test("old backup cannot authorize corrected result", async () => {
  const c = memory(), backup = makePredictionBackup(c.store, origin);
  c.edit(rk, map => map[key].investment = 900);
  assert.equal(await confirmPredictionBackup(c.store, backup, origin, old), 0);
});
for (const [name, mutate] of [
  ["race key", c => c.edit(rk, m => m[key].raceKey = "wrong")],
  ["official ID", c => c.edit(rk, m => m[key].raceId = "9920261208010002")],
  ["race number", c => c.edit(rk, m => m[key].raceNumber = 2)],
  ["unknown date", c => c.edit(rk, m => m[key].date = "2026-02-30")],
  ["duplicate identity", c => c.edit(rk, m => m[`prediction-slot:${old}:TEST_ONLY:1`] = { ...m[key], raceKey: `prediction-slot:${old}:TEST_ONLY:1` })],
  ["invalid slot entry", c => c.edit(sk, m => m[key] = null)],
]) test(`reject invalid orphan ${name}`, async () => {
  const c = memory(); mutate(c); assert.equal(await acknowledge(c), 0);
  assert.equal((await previewPredictionRetention(c.store, after)).selected.length, 0);
});
test("a slot appearing after result-only confirmation holds the result and original", async () => {
  const c = memory(); await acknowledge(c);
  c.edit(sk, map => map[key] = { ...record(), predictionText: "TEST_ONLY newly saved original" });
  const original = c.snapshot(); assert.equal(await runPredictionRetention(c.store, after), 0);
  assert.deepEqual(c.snapshot(), original);
});
test("a backup containing a now-missing slot is not result-only preservation evidence", async () => {
  const slot = { ...record(), predictionText: "TEST_ONLY original" }, c = memory({ [key]: slot });
  const backup = makePredictionBackup(c.store, origin); c.values.set(sk, "{}");
  assert.equal(await confirmPredictionBackup(c.store, backup, origin, old), 0);
});
test("wrong origin and unknown receipt kind are rejected", async () => {
  const c = memory(); await assert.rejects(confirmPredictionBackup(c.store, makePredictionBackup(c.store, origin), "https://other.example", old));
  c.values.set(ackKey, JSON.stringify({ version: 1, receipts: [{ key, date: old, kind: "unknown", result: "a".repeat(64) }] }));
  await assert.rejects(previewPredictionRetention(c.store, after));
});
test("result deletion failure rolls back exact strings including all manual fields", async () => {
  const c = memory(); await acknowledge(c); const original = c.snapshot(); c.faults.add(4);
  await assert.rejects(runPredictionRetention(c.store, after));
  assert.deepEqual(c.snapshot(), original); assert.equal(predictionRetentionBlocked(c.store), false);
});
test("failed rollback keeps journal, restart finishes only acknowledged result", async () => {
  const c = memory(); await acknowledge(c); c.faults.add(4); c.faults.add(5);
  await assert.rejects(runPredictionRetention(c.store, after)); assert(predictionRetentionBlocked(c.store));
  const restarted = { ...c.store }; assert.equal(await runPredictionRetention(restarted, after), 1);
  assert.equal(c.store.getItem(rk), "{}"); assert.equal(c.store.getItem(journalKey), null);
});
test("a newly saved original prevents journal completion from deleting its result", async () => {
  const c = memory(); await acknowledge(c); c.faults.add(4); c.faults.add(5);
  await assert.rejects(runPredictionRetention(c.store, after));
  c.edit(sk, map => map[key] = { ...record(), predictionText: "TEST_ONLY original" });
  await assert.rejects(runPredictionRetention(c.store, after)); assert(predictionRetentionBlocked(c.store));
});
test("stale delta and legacy snapshot cannot reintroduce removed past/unknown rows", () => {
  const stale = { [key]: record() };
  assert.equal(canApplyPredictionSnapshot({}, stale, today), false);
  assert.equal(applyPredictionStorageDelta({}, {}, {}, stale, today), null);
  assert.equal(canApplyPredictionSnapshot({}, { unknown: {} }, today), false);
  assert.equal(canApplyPredictionSnapshot(stale, stale, today), true);
});

globalThis.__TEST_ONLY_GLOB__ = () => ({});
const bundled = await build({ stdin: { contents: `export {saveStoredPredictionSlots,saveStoredPredictionResults,
  mergeGeneratedResultsIntoSavedPredictionResults,resolvePredictionRaceGeneratedResult,findPredictionResultRecord,buildLegacyPredictionSlotRaceKey}
  from "./src/pages/PageImplementations";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true, platform: "node", format: "esm", write: false,
  define: { "import.meta.env.BASE_URL": '"/"', "import.meta.env.DEV": "false", "import.meta.glob": "__TEST_ONLY_GLOB__" } });
const api = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString("base64")}`);
test("actual legacy bulk result and slot writers reject stale reintroduction", () => {
  const c = memory(); globalThis.window = { localStorage: c.store };
  c.values.set(rk, "{}"); const original = c.snapshot();
  assert.equal(api.saveStoredPredictionResults({ [key]: record() }), false);
  assert.equal(api.saveStoredPredictionSlots({ [key]: { ...record(), predictionText: "TEST_ONLY" } }), false);
  assert.deepEqual(c.snapshot(), original); assert.equal(c.writes(), 0);
});
test("bulk result writer retains old manual records and allows today's explicit input", () => {
  const c = memory(); globalThis.window = { localStorage: c.store };
  const day = getJstOperationalDate(), current = record(day, 2);
  assert.equal(api.saveStoredPredictionResults({ [current.raceKey]: current }), true);
  assert.deepEqual(JSON.parse(c.store.getItem(rk))[key], record());
  assert.deepEqual(JSON.parse(c.store.getItem(rk))[current.raceKey], current);
});
const feedFor = date => ({ date, venues: [{ venue: "TEST_ONLY", venueCode: "99", raceIds: [id], races: [{
  raceNo: 1, resultStatus: "confirmed", resultTop3: [{ carNo: "1" }, { carNo: "2" }, { carNo: "3" }],
  result: { status: "confirmed", payout3tan: { combination: "1-2-3", payout: "1200" } },
}] }] });
test("official feed remains displayable but no prediction/input means no new browser result", () => {
  const feed = feedFor(today), result = api.mergeGeneratedResultsIntoSavedPredictionResults({}, feed, {});
  assert.deepEqual(result.nextMap, {}); assert.equal(result.updatedCount, 0);
  assert.equal(api.resolvePredictionRaceGeneratedResult(today, feed.venues[0], feed.venues[0].races[0], "").resultOrder, "1-2-3");
});
test("generated feed does not mutate existing orphan manual values or expand its memo", () => {
  const current = { [key]: record(today) }, before = JSON.stringify(current);
  const merged = api.mergeGeneratedResultsIntoSavedPredictionResults(current, feedFor(today), {});
  assert.equal(merged.updatedCount, 0); assert.equal(merged.nextMap, current); assert.equal(JSON.stringify(current), before);
});
test("legacy result remains readable without generating a duplicate canonical browser row", () => {
  const feed = feedFor(today), alias = api.buildLegacyPredictionSlotRaceKey(today, feed.venues[0], feed.venues[0].races[0]);
  const value = { ...record(today), raceKey: alias }, current = { [alias]: value };
  assert.equal(api.findPredictionResultRecord(current, today, feed.venues[0], feed.venues[0].races[0]).record, value);
  assert.equal(api.mergeGeneratedResultsIntoSavedPredictionResults(current, feed, {}).nextMap, current);
});
test("normal prediction continues automatic settlement from the official feed", () => {
  const current = { [key]: { ...record(today), investmentSource: "auto", investment: 100,
    manualHitStatus: undefined, payout: undefined, resultOrder: "" } };
  const slot = { ...record(today), predictionText: "TEST_ONLY\n【買い目】\n01 | 3連単 | 1-2-3 | 本線\n【影目】\nなし" };
  const merged = api.mergeGeneratedResultsIntoSavedPredictionResults(current, feedFor(today), { [key]: slot });
  assert.equal(merged.updatedCount, 1); assert.equal(merged.nextMap[key].resultOrder, "1-2-3");
  assert.equal(merged.nextMap[key].hitStatus, "hit"); assert.equal(merged.nextMap[key].investment, 100);
});
test("all-date controls and existing 02:00/default-OFF gate remain explicit", async () => {
  const { readFile } = await import("node:fs/promises");
  const panel = await readFile("src/pages/PredictionRetentionPanel.tsx", "utf8");
  const page = await readFile("src/pages/PageImplementations.tsx", "utf8");
  assert(panel.includes("ファイル内の全日付をまとめて確認"));
  assert(panel.includes("allDates ? undefined : date")); assert(panel.includes("resultOnlyCount"));
  assert(page.includes("nextResults[legacyKey] && nextSlots[currentKey]?.predictionText?.trim()"));
  assert(page.includes("if (!selectedPredictionSlotLookup.record?.predictionText?.trim()) return;"));
  assert(page.includes("(!predictionRetentionEnabled(window.localStorage) && !predictionRetentionBlocked(window.localStorage))"));
  assert.equal(getJstOperationalDate(before), old); assert.equal(getJstOperationalDate(after), today);
});
