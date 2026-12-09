import assert from "node:assert/strict";
import { test } from "node:test";
import { applyPredictionStorageDelta, confirmPredictionBackup, getJstOperationalDate, makePredictionBackup,
  nextJstRetentionBoundary, PREDICTION_SLOT_STORAGE_KEY as sk, PREDICTION_RESULT_STORAGE_KEY as rk,
  PREDICTION_RETENTION_JOURNAL as jk, predictionRetentionBlocked, previewPredictionRetention,
  runPredictionRetention } from "../src/lib/predictionRetention.ts";

const source = "https://test-only.example", old = "2026-12-08", current = "2026-12-09";
const before = new Date("2026-12-09T01:59:59+09:00"), after = new Date("2026-12-09T02:00:00+09:00");
const key = "race:old";
const base = (raceKey,date,raceNumber=1) => ({raceKey,date,raceNumber,venue:"TEST_ONLY"});
function memory(failures = []) {
  const storage = new Map(), counts = {writes:0};
  const write = callback => {
    if (failures.includes(++counts.writes)) throw new Error("TEST_ONLY write failure");
    callback();
  };
  const slot = {...base(key,old), predictionText:"TEST_ONLY 原文", saveState:"validated"};
  const result = {...base(key,old), investment:800, investmentSource:"manual", manualHitStatus:"hit"};
  storage.set(sk,JSON.stringify({[key]:slot,today:{...base("today",current),predictionText:"TEST_ONLY today"}}));
  storage.set(rk,JSON.stringify({[key]:result,today:{...base("today",current),hitStatus:"pending"}}));
  const store = {
    getItem: key => storage.get(key) ?? null,
    setItem:(key,value)=>write(()=>storage.set(key,value)),
    removeItem:key=>write(()=>storage.delete(key)),
  };
  return {store,storage,counts};
}
function edit(ctx, mapKey, row, fn) {
  const map=JSON.parse(ctx.store.getItem(mapKey));
  fn(map[row],map);
  ctx.storage.set(mapKey,JSON.stringify(map));
}
const acknowledge = ctx => confirmPredictionBackup(ctx.store,makePredictionBackup(ctx.store,source),source,old);

test("01:59:59 / 02:00 JST and timestamp of next boundary", () => {
  assert.equal(getJstOperationalDate(before),old);
  assert.equal(getJstOperationalDate(after),current);
  assert.equal(nextJstRetentionBoundary(before),after.getTime());
  assert.equal(nextJstRetentionBoundary(after),after.getTime()+86_400_000);
});
for (const [at,expected] of [
  ["2027-01-01T01:59:59+09:00","2026-12-31"],["2027-01-01T02:00:00+09:00","2027-01-01"],
  ["2028-03-01T01:59:59+09:00","2028-02-29"],["2028-03-01T02:00:00+09:00","2028-03-01"],
]) test(`calendar boundary ${at}`,()=>assert.equal(getJstOperationalDate(new Date(at)),expected));
test("private-file confirmation is distinct from download and preview is read-only",async()=>{
  const ctx=memory(),raw=makePredictionBackup(ctx.store,source);
  assert.equal((await previewPredictionRetention(ctx.store,after)).selected.length,0);
  assert.equal(ctx.counts.writes,0);
  assert.equal(await confirmPredictionBackup(ctx.store,raw,source,old),1);
  assert.equal((await previewPredictionRetention(ctx.store,before)).selected.length,0);
  assert.equal((await previewPredictionRetention(ctx.store,after)).selected.length,1);
  assert.equal(ctx.counts.writes,1);
});
test("matching local keys cannot hide conflicting official race IDs",async()=>{
  const ctx=memory();
  edit(ctx,sk,key,r=>r.raceId="9920261208010001");
  edit(ctx,rk,key,r=>r.raceId="9920261208010002");
  assert.equal(await acknowledge(ctx),0);
  assert.equal((await previewPredictionRetention(ctx.store,after)).held,1);
  assert.equal(await runPredictionRetention(ctx.store,after),0);
});
test("acked pair is removed together, today and future keys remain, storage shrinks",async()=>{
  const ctx=memory();
  edit(ctx,sk,key,(_,map)=>map.future={...base("future","2026-12-10"),predictionText:"test future"});
  await acknowledge(ctx);const plan=await previewPredictionRetention(ctx.store,after);
  assert.equal(await runPredictionRetention(ctx.store,after),1);
  assert.deepEqual(Object.keys(JSON.parse(ctx.store.getItem(sk))),["today","future"]);
  assert.deepEqual(Object.keys(JSON.parse(ctx.store.getItem(rk))),["today"]);
  assert(plan.afterBytes<plan.beforeBytes);
  assert.equal((await previewPredictionRetention(ctx.store,after)).beforeBytes,plan.afterBytes);
});
for(const [label,mutate] of [
  ["revised raw",c=>edit(c,sk,key,r=>r.predictionText+=" changed")],
  ["revised stake",c=>edit(c,rk,key,r=>r.investment=900)],
  ["manual final changed",c=>edit(c,rk,key,r=>r.manualHitStatus="miss")],
  ["date unrecognized",c=>edit(c,sk,key,r=>r.date="unknown")],
  ["pending save",c=>edit(c,sk,key,r=>r.saveState="pending")],
  ["missing pair",c=>edit(c,rk,key,(_,map)=>delete map[key])],
  ["different race",c=>edit(c,rk,key,r=>r.raceNumber=2)],
  ["legacy alias",c=>edit(c,sk,key,(r,map)=>map.alias={...r,raceKey:"alias"})],
]) test(`hold ${label}`,async()=>{
  const ctx=memory();await acknowledge(ctx);mutate(ctx);
  const snapshot=[ctx.store.getItem(sk),ctx.store.getItem(rk)];
  assert.equal(await runPredictionRetention(ctx.store,after),0);
  assert.deepEqual([ctx.store.getItem(sk),ctx.store.getItem(rk)],snapshot);
});
for(const [title,raw] of [
  ["HOLD","predictionStatus: HOLD"],["SKIP","purchaseDecision: SKIP"],
  ["cancellation","レース中止"],["refund","全返還"],
]) test(`do not infer preservation from ${title}`,async()=>{
  const ctx=memory();edit(ctx,sk,key,r=>r.predictionText=raw);
  edit(ctx,rk,key,r=>r.memo=raw);
  assert.equal(await runPredictionRetention(ctx.store,after),0);
  await acknowledge(ctx);
  assert.equal(await runPredictionRetention(ctx.store,after),1);
});
test("source origin mismatch refuses confirmation",async()=>{
  const ctx=memory();await assert.rejects(confirmPredictionBackup(ctx.store,makePredictionBackup(ctx.store,source),"https://other.example",old));
  assert.equal(ctx.counts.writes,0);
});
test("failure after first removal restores exact strings",async()=>{
  const ctx=memory([4]);await acknowledge(ctx);
  const raw=[ctx.store.getItem(sk),ctx.store.getItem(rk)];
  await assert.rejects(runPredictionRetention(ctx.store,after));
  assert.deepEqual([ctx.store.getItem(sk),ctx.store.getItem(rk)],raw);
  assert(!predictionRetentionBlocked(ctx.store));
});
test("rollback failure blocks input until restart completes exact recovery",async()=>{
  const ctx=memory([4,5]);await acknowledge(ctx);
  await assert.rejects(runPredictionRetention(ctx.store,after));
  assert(predictionRetentionBlocked(ctx.store));
  assert.equal(ctx.store.getItem(jk)!==null,true);
  assert.throws(()=>makePredictionBackup(ctx.store,source));
  assert.equal(await runPredictionRetention(ctx.store,after),1);
  assert.equal(JSON.parse(ctx.store.getItem(rk))[key],undefined);
  assert(!predictionRetentionBlocked(ctx.store));
});
test("stale writer cannot revive an expired pair or clobber a different current slot",()=>{
  const removed={...base(key,old),predictionText:"TEST_ONLY"};
  const a={...base("a",current),predictionText:"initial"};
  const b={...base("b",current,2),predictionText:"live update in other tab"};
  assert.equal(applyPredictionStorageDelta({}, {}, {}, {[key]:removed},current),null);
  assert.equal(applyPredictionStorageDelta({a:{...a,predictionText:"new"}},{a:{...a,predictionText:"new"}},{a},{a:{...a,predictionText:"old edit"}},current),null);
  assert.deepEqual(applyPredictionStorageDelta({a,b},{a,b},{a},{a:{...a,predictionText:"updated"}},current),
    {a:{...a,predictionText:"updated"},b});
});
