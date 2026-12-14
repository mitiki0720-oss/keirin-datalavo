import assert from "node:assert/strict";
import {test} from "node:test";
import {getJstOperationalDate,nextJstRetentionBoundary,previewPredictionRetention,runPredictionRetention,
  predictionRetentionEnabled,predictionRetentionBlocked,pauseLegacyPredictionRetention,pruneExpiredSessionWorkData,applyPredictionStorageDelta,
  canApplyPredictionSnapshot,withPredictionWriteLock,prunePredictionWeatherSessionCache,predictionWeatherCacheDayMatch,PREDICTION_SLOT_STORAGE_KEY as sk,PREDICTION_RESULT_STORAGE_KEY as rk,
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
test("00:00 and 01:59:59 keep previous operational day; 02:00 advances",()=>{
  assert.equal(getJstOperationalDate(new Date("2026-12-09T00:00:00+09:00")),old);
  assert.equal(getJstOperationalDate(before),old);assert.equal(getJstOperationalDate(after),day);
  assert.equal(nextJstRetentionBoundary(before),after.getTime());assert.equal(nextJstRetentionBoundary(after),after.getTime()+86400000);
});
for(const [at,expected] of [["2027-01-01T01:59:59+09:00","2026-12-31"],["2027-01-01T02:00:00+09:00","2027-01-01"],
  ["2028-03-01T01:59:59+09:00","2028-02-29"],["2028-03-01T02:00:00+09:00","2028-03-01"]])
  test(`calendar boundary ${at}`,()=>assert.equal(getJstOperationalDate(new Date(at)),expected));
test("preview is read-only; legacy candidates protected; no expiry eligibility",async()=>{
  const c=memory({[key(1)]:slot(1)},{[key(1)]:row(1)}),original=c.snapshot();
  const p=await previewPredictionRetention(c.store,after);assert.equal(p.selected.length,0);
  assert.equal(p.legacyCandidates,1);assert.equal(p.held,1);assert.equal(p.beforeBytes,p.afterBytes);
  assert.equal(c.snapshot(),original);assert.equal(c.writes(),0);assert(!predictionRetentionEnabled(c.store));
});
test("paired, slot-only and result-only remain intact across operational boundary",async()=>{
  const c=memory({[key(1)]:slot(1),[key(2)]:slot(2)},{[key(1)]:row(1),[key(3)]:row(3)}),original=c.snapshot();
  assert.equal((await previewPredictionRetention(c.store,before)).legacyCandidates,0);
  const p=await previewPredictionRetention(c.store,after);
  assert.equal(p.legacyCandidates,3);assert.equal(p.selected.length,0);
  assert.equal(await runPredictionRetention(c.store,after),0);assert.equal(c.snapshot(),original);assert.equal(c.writes(),0);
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
  test(`old content ${state} remains protected independent of classification`,async()=>{
    const c=memory({[key(1)]:{...slot(1),predictionText:`TEST_ONLY ${state}`}},{[key(1)]:{...row(1),memo:state}});
    const original=c.snapshot();assert.equal(await runPredictionRetention(c.store,after),0);assert.equal(c.snapshot(),original);
  });
test("legacy ON: work areas, reference, drafts, boat and settings remain untouched",async()=>{
  const enabled="kurari-data-labo-prediction-retention-enabled-v1";
  const c=memory({[key(1)]:slot(1)},{[key(1)]:row(1)},{[mk]:{[old]:{date:old}},[hk]:[{id:"h",date:old,venue:"TEST_ONLY",raceNumber:1}],[fk]:{cachedDate:old,items:[]},"kurari:prediction-reference-archive:v1":[{date:old,raw:"original"}],"kurari-data-labo-unsaved-prediction-draft":{date:old,text:"draft"},"kurari-boat-data-labo-prediction-records":"boat","settings":"sentinel"});
  c.values.set(enabled,"true");const original=c.snapshot();
  assert.equal(await runPredictionRetention(c.store,after),0);assert.equal(c.snapshot(),original);assert.equal(c.writes(),0);
  const expected=new Map(c.values);expected.delete(enabled);
  assert.equal(pauseLegacyPredictionRetention(c.store),true);assert.deepEqual(c.values,expected);
  assert.equal(pauseLegacyPredictionRetention(c.store),false);assert.equal(c.writes(),1);
});
test("legacy journal, partial expiry and corrupt journal are never replayed or cleared",async()=>{
  for(const journal of [JSON.stringify({version:1,selected:[{key:key(1),date:old,slot:"a".repeat(64),result:"b".repeat(64)}]}),"{bad",JSON.stringify({version:999})]){
    const c=memory({},{[key(1)]:row(1)});c.values.set(jk,journal);c.values.set("kurari-data-labo-prediction-retention-enabled-v1","true");
    const original=c.snapshot();await assert.rejects(runPredictionRetention(c.store,after));assert.equal(c.snapshot(),original);
    assert(predictionRetentionBlocked(c.store));assert.equal(pauseLegacyPredictionRetention(c.store),true);
    assert.equal(c.store.getItem(jk),journal);assert.equal(c.store.getItem(rk),JSON.stringify({[key(1)]:row(1)}));
  }
});
test("flag failure and silent failure never indicate success or change originals",()=>{
  const flag="kurari-data-labo-prediction-retention-enabled-v1",c=memory({[key(1)]:slot(1)});
  c.values.set(flag,"true");const original=c.snapshot();c.faults.add(1);
  assert.throws(()=>pauseLegacyPredictionRetention(c.store));assert.equal(c.snapshot(),original);
  assert.throws(()=>pauseLegacyPredictionRetention({...c.store,removeItem:()=>{}}));assert.equal(c.snapshot(),original);
});
test("invalid flag and invalid JSON are not repaired by expiry",async()=>{
  const c=memory();c.values.set(sk,"{bad");c.values.set("kurari-data-labo-prediction-retention-enabled-v1","unknown");
  const original=c.snapshot();assert.equal(await runPredictionRetention(c.store,after),0);
  await assert.rejects(previewPredictionRetention(c.store,after));assert.equal(pauseLegacyPredictionRetention(c.store),false);
  assert.equal(c.snapshot(),original);assert.equal(c.writes(),0);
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

test("v2 weather cache only keeps the operational day; 02:00 boundary, all other keys untouched",()=>{
  const c=memory();
  const key=(d,time="10:00")=>"kurari-weather-v2:TEST_ONLY::"+d+"::"+time;
  const fixture=at=>JSON.stringify({fetchedAt:at.getTime(),data:{weather:"TEST_ONLY"}});
  const oldValue=fixture(before),newValue=fixture(after);
  const oldKey=key(old),today=key(day),future=key("2026-12-10"),current=key("current","current"),bad=key(old,"11:00");
  const draft="kurari-data-labo-unsaved-prediction-draft",memo="kq_venue_memo_iwakitaira",boat="kurari-boat-data-labo-prediction-records";
  for(const [k,v] of [[oldKey,oldValue],[today,newValue],[future,newValue],[current,oldValue],[bad,"broken"],[draft,"draft"],[memo,"memo"],[boat,"boat"]])c.values.set(k,v);
  const protectedKeys=[sk,rk,bad,draft,memo,boat],protectedValues=protectedKeys.map(k=>c.store.getItem(k));
  assert.equal(predictionWeatherCacheDayMatch("TEST_ONLY::"+old+"::10:00",before.getTime(),getJstOperationalDate(before)),true);
  assert.equal(predictionWeatherCacheDayMatch("TEST_ONLY::"+old+"::9:00",before.getTime(),getJstOperationalDate(before)),true);
  assert.equal(predictionWeatherCacheDayMatch("TEST_ONLY::"+old+"::10:00",before.getTime(),getJstOperationalDate(after)),false);
  assert.equal(prunePredictionWeatherSessionCache(c.store,day),3);
  assert.equal(c.store.getItem(oldKey),null);assert.equal(c.store.getItem(future),null);assert.equal(c.store.getItem(current),null);assert.equal(c.store.getItem(today),newValue);
  c.values.set(current,newValue);assert.equal(prunePredictionWeatherSessionCache(c.store,day),0);assert.equal(c.store.getItem(current),newValue);
  assert.deepEqual(protectedKeys.map(k=>c.store.getItem(k)),protectedValues);
  assert.equal(predictionWeatherCacheDayMatch("TEST_ONLY::2026-02-30::10:00",after.getTime(),day),null);
});
