import assert from "node:assert/strict";
import {test} from "node:test";
import {getJstOperationalDate,nextJstRetentionBoundary,previewPredictionRetention,runPredictionRetention,
  predictionRetentionEnabled,predictionRetentionBlocked,pruneExpiredSessionWorkData,applyPredictionStorageDelta,
  canApplyPredictionSnapshot,withPredictionWriteLock,PREDICTION_SLOT_STORAGE_KEY as sk,PREDICTION_RESULT_STORAGE_KEY as rk,
  PREDICTION_RETENTION_JOURNAL as jk,DAILY_WORK_METRICS_KEY as mk,DAILY_WORK_HITS_KEY as hk,
  DAILY_WORK_FAVORITE_CACHE_KEY as fk} from "../src/lib/predictionRetention.ts";

const old="2026-12-08",day="2026-12-09",before=new Date("2026-12-09T01:59:59+09:00"),after=new Date("2026-12-09T02:00:00+09:00");
const key=n=>`prediction-slot:${old}:test_only:${n}`;
const row=(n,date=old)=>({raceKey:key(n),date,venue:"TEST_ONLY",raceNumber:n,saveState:"validated",investment:800,manualHitStatus:"hit",payout:1230,memo:"TEST_ONLY"});
const slot=(n,date=old)=>({...row(n,date),predictionText:"TEST_ONLY original"});
function memory(slots={},results={},extra={}) {
  const values=new Map([[sk,JSON.stringify(slots)],[rk,JSON.stringify(results)],...Object.entries(extra).map(([k,v])=>[k,JSON.stringify(v)])]);
  const faults=new Set();let writes=0;
  const write=fn=>{if(faults.has(++writes)) throw Error("TEST_ONLY quota");fn();};
  const store={getItem:k=>values.get(k)??null,setItem:(k,v)=>write(()=>values.set(k,v)),removeItem:k=>write(()=>values.delete(k)),
    key:i=>[...values.keys()][i]??null,get length(){return values.size;}};
  return {values,store,faults,writes:()=>writes,snapshot:()=>JSON.stringify([...values])};
}
test("01:59:59 keeps previous operational day; 02:00 advances",()=>{
  assert.equal(getJstOperationalDate(before),old);assert.equal(getJstOperationalDate(after),day);
  assert.equal(nextJstRetentionBoundary(before),after.getTime());assert.equal(nextJstRetentionBoundary(after),after.getTime()+86400000);
});
for(const [at,expected] of [["2027-01-01T01:59:59+09:00","2026-12-31"],["2027-01-01T02:00:00+09:00","2027-01-01"],
  ["2028-03-01T01:59:59+09:00","2028-02-29"],["2028-03-01T02:00:00+09:00","2028-03-01"]])
  test(`calendar boundary ${at}`,()=>assert.equal(getJstOperationalDate(new Date(at)),expected));
test("preview is read-only; expiry does not need daily receipts; default remains OFF",async()=>{
  const c=memory({[key(1)]:slot(1)},{[key(1)]:row(1)}),original=c.snapshot();
  const p=await previewPredictionRetention(c.store,after);assert.equal(p.selected.length,1);
  assert.equal(c.snapshot(),original);assert.equal(c.writes(),0);assert(!predictionRetentionEnabled(c.store));
});
test("paired, slot-only and result-only expire without fabricated records or backup",async()=>{
  const c=memory({[key(1)]:slot(1),[key(2)]:slot(2)},{[key(1)]:row(1),[key(3)]:row(3)});
  assert.equal((await previewPredictionRetention(c.store,before)).selected.length,0);
  const p=await previewPredictionRetention(c.store,after);
  assert.equal(p.pairCount,1);assert.equal(p.slotOnlyCount,1);assert.equal(p.resultOnlyCount,1);
  assert.equal(await runPredictionRetention(c.store,after),3);assert.equal(c.store.getItem(sk),"{}");assert.equal(c.store.getItem(rk),"{}");
  assert(p.afterBytes<p.beforeBytes);
});
test("current/future dates remain even with no receipt",async()=>{
  const a={...row(1),date:day},b={...row(2),date:"2026-12-10"};
  const c=memory({},a.raceKey?{[key(1)]:a,[key(2)]:b}:{}),original=c.snapshot();
  assert.equal(await runPredictionRetention(c.store,after),0);assert.equal(c.snapshot(),original);
});
for(const [name,mutate] of [
  ["unknown date",r=>r.date="unknown"],["invalid date",r=>r.date="2026-02-30"],
  ["pending save",r=>r.saveState="pending"],["race key mismatch",r=>r.raceKey="wrong"],
  ["wrong race number",r=>r.raceNumber=2],
]) test(`protect ${name}`,async()=>{
  const r=row(1);mutate(r);const c=memory({},{[key(1)]:r}),original=c.snapshot();
  assert.equal(await runPredictionRetention(c.store,after),0);assert.equal(c.snapshot(),original);
});
test("conflicting pair and duplicate aliases remain protected",async()=>{
  const c=memory({[key(1)]:slot(1)},{[key(1)]:{...row(1),raceNumber:2},alias:{...row(1),raceKey:"alias"}}),original=c.snapshot();
  assert.equal(await runPredictionRetention(c.store,after),0);assert.equal(c.snapshot(),original);
});
for(const state of ["HOLD","SKIP","cancelled","all-refund"])
  test(`old preserved content ${state} follows approved expiry, not performance classification`,async()=>{
    const c=memory({[key(1)]:{...slot(1),predictionText:`TEST_ONLY ${state}`}},{[key(1)]:{...row(1),memo:state}});
    assert.equal(await runPredictionRetention(c.store,after),1);
  });
test("daily metrics, hit display and past favorite lineup expire; future/unknown data and ledgers remain",async()=>{
  const hit={id:"TEST_ONLY old",date:old,venue:"TEST_ONLY",raceNumber:1},futureHit={...hit,id:"future",date:"2026-12-10"};
  const past={rider:"TEST_ONLY",venue:"TEST_ONLY",startDate:old,endDate:old};
  const future={...past,startDate:day,endDate:"2026-12-10"};
  const ledger="kurari-data-labo-hit-notified-keys",favorite="kurari-data-labo-favorite-riders";
  const c=memory({}, {}, {[mk]:{[old]:{date:old,profitLoss:-800},[day]:{date:day},unknown:{note:"TEST_ONLY"}},
    [hk]:[hit,futureHit,{id:"unknown"}],[fk]:{cachedDate:old,items:[past,future,{rider:"unknown"}]},[ledger]:["old-hit"],[favorite]:{TEST_ONLY:["favorite"]},"private-original":"TEST_ONLY"});
  const originalLedger=c.store.getItem(ledger),originalFavorite=c.store.getItem(favorite);
  assert.equal(await runPredictionRetention(c.store,after),3);
  assert.deepEqual(JSON.parse(c.store.getItem(mk)),{[day]:{date:day},unknown:{note:"TEST_ONLY"}});
  assert.deepEqual(JSON.parse(c.store.getItem(hk)),[futureHit,{id:"unknown"}]);
  assert.deepEqual(JSON.parse(c.store.getItem(fk)).items,[future,{rider:"unknown"}]);
  assert.equal(c.store.getItem(ledger),originalLedger);assert.equal(c.store.getItem(favorite),originalFavorite);
  assert.equal(c.store.getItem("private-original"),'"TEST_ONLY"');
});
test("corrupt auxiliary cache is held without blocking valid independent race expiry",async()=>{
  const c=memory({},{[key(1)]:row(1)});c.values.set(mk,"broken JSON");
  assert.equal(await runPredictionRetention(c.store,after),1);assert.equal(c.store.getItem(mk),"broken JSON");
});
test("journal write quota failure does not delete anything",async()=>{
  const c=memory({[key(1)]:slot(1)},{[key(1)]:row(1)}),original=c.snapshot();c.faults.add(1);
  await assert.rejects(runPredictionRetention(c.store,after));assert.equal(c.snapshot(),original);
});
test("middle write failure restores exact strings",async()=>{
  const c=memory({[key(1)]:slot(1)},{[key(1)]:row(1)}),original=c.snapshot();c.faults.add(3);
  await assert.rejects(runPredictionRetention(c.store,after));assert.equal(c.snapshot(),original);assert(!predictionRetentionBlocked(c.store));
});
test("rollback failure retains existing journal contract; startup finishes exact pending expiry",async()=>{
  const c=memory({[key(1)]:slot(1)},{[key(1)]:row(1)},{[mk]:{[old]:{date:old}}});c.faults.add(3);c.faults.add(4);
  await assert.rejects(runPredictionRetention(c.store,after));assert(predictionRetentionBlocked(c.store));
  assert.equal(await runPredictionRetention({...c.store},after),2);assert.equal(c.store.getItem(sk),"{}");assert.equal(c.store.getItem(rk),"{}");
  assert.equal(c.store.getItem(mk),"{}");assert.equal(c.store.getItem(jk),null);
});
test("unknown journal is never silently discarded",async()=>{
  const c=memory();c.values.set(jk,JSON.stringify({version:999}));await assert.rejects(runPredictionRetention(c.store,after));assert(predictionRetentionBlocked(c.store));
});
test("session cleanup only removes known old cache; draft, future cache and settings are preserved",()=>{
  const c=memory(),cached=JSON.stringify({fetchedAt:1,data:{weather:"TEST_ONLY"}});
  const expired=`kurari-weather-v1:TEST_ONLY::${old}::10:00`,future=`kurari-weather-v1:TEST_ONLY::2026-12-10::10:00`;
  c.values.set(expired,cached);c.values.set(future,cached);c.values.set("kurari-weather-v1:unknown::current::current",cached);
  c.values.set(`kurari-weather-v1:broken::${old}::10:00`,"broken");
  c.values.set("kurari-data-labo-unsaved-prediction-draft",JSON.stringify({date:old,predictionText:"TEST_ONLY unsaved"}));
  assert.equal(pruneExpiredSessionWorkData(c.store,day),1);assert.equal(c.store.getItem(expired),null);
  assert.equal(c.store.getItem(future),cached);assert(c.store.getItem("kurari-data-labo-unsaved-prediction-draft"));
  assert.equal(c.store.getItem(`kurari-weather-v1:broken::${old}::10:00`),"broken");
});
test("old tab snapshots cannot restore expired rows or overwrite current revisions",()=>{
  const oldRows={[key(1)]:row(1)};assert(!canApplyPredictionSnapshot({},oldRows,day));
  assert.equal(applyPredictionStorageDelta({}, {}, {},oldRows,day),null);
  const a={date:day,value:1},b={date:day,value:2};assert.equal(applyPredictionStorageDelta({a:b},{a:b},{a},{a:{...a,value:3}},day),null);
});
test("Web Lock is still used and cannot be bypassed after enabling cleanup",async()=>{
  const c=memory();globalThis.window={localStorage:c.store};const descriptor=Object.getOwnPropertyDescriptor(globalThis,"navigator");let locked=0;
  try {
    Object.defineProperty(globalThis,"navigator",{configurable:true,value:{locks:{request:async(name,options,fn)=>{locked++;assert.equal(options.mode,"exclusive");return fn();}}}});
    assert.equal(await withPredictionWriteLock(()=>123),123);assert.equal(locked,1);
    Object.defineProperty(globalThis,"navigator",{configurable:true,value:{}});c.values.set("kurari-data-labo-prediction-retention-enabled-v1","true");
    await assert.rejects(withPredictionWriteLock(()=>456));
  } finally {if(descriptor) Object.defineProperty(globalThis,"navigator",descriptor);else delete globalThis.navigator;delete globalThis.window;}
});
