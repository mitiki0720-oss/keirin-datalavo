import assert from "node:assert/strict";
import {test} from "node:test";
import {readFile} from "node:fs/promises";
import {build} from "esbuild";
globalThis.__TEST_ONLY_GLOB__=()=>({});
const bundle=await build({stdin:{contents:`export {saveStoredDailyMetrics,loadStoredDailyMetrics,saveHitNotifications,loadHitNotifications,
  saveHitNotificationKeys,loadHitNotificationKeys,saveCachedFavoriteRiderFeed,saveStoredPredictionSlots,saveStoredPredictionResults,
  saveValidatedPredictionSlot,mergeGeneratedResultsIntoSavedPredictionResults,resolvePredictionRaceGeneratedResult,TODAY}
  from "./src/pages/PageImplementations"; export * from "./src/lib/predictionRetention";
  export {buildKeirinPredictionExport} from "./src/lib/keirinPredictionExport";`,resolveDir:process.cwd(),loader:"ts"},
  bundle:true,platform:"node",format:"esm",write:false,
  define:{"import.meta.env.BASE_URL":'"/"',"import.meta.env.DEV":"false","import.meta.glob":"__TEST_ONLY_GLOB__"}});
const api=await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text+"\n//# sourceURL=TEST_ONLY-expiry-integration.js").toString("base64")}`);
const day=api.getJstOperationalDate(),old=new Date(Date.parse(day)-86400000).toISOString().slice(0,10);
const sk=api.PREDICTION_SLOT_STORAGE_KEY,rk=api.PREDICTION_RESULT_STORAGE_KEY;
function memory(extra={}) {
  const values=new Map([[sk,"{}"],[rk,"{}"],...Object.entries(extra).map(([k,v])=>[k,JSON.stringify(v)])]);let writes=0;
  const store={getItem:k=>values.get(k)??null,setItem:(k,v)=>{writes++;values.set(k,v);},removeItem:k=>{writes++;values.delete(k);}};
  globalThis.window={localStorage:store};
  Object.defineProperty(globalThis,"navigator",{configurable:true,value:{locks:{request:async(_name,_options,fn)=>fn()}}});
  return {values,store,writes:()=>writes};
}
const drain=()=>new Promise(resolve=>setImmediate(resolve));
test("all app date transitions use JST 02:00, not device midnight",async()=>{
  const app=await readFile("src/App.tsx","utf8"),page=await readFile("src/pages/PageImplementations.tsx","utf8");
  assert(app.includes("nextJstRetentionBoundary()"));assert(!app.includes("setHours(24"));
  assert(app.includes("const getDateKey = () => getJstOperationalDate()"));assert.equal(api.TODAY,day);
  assert(page.includes("const requestDay=getJstOperationalDate();"));
  assert(page.includes("const cacheableRequest=options.isoDate==null||options.isoDate===requestDay;"));
  assert(page.includes("if (!cacheableRequest || getJstOperationalDate()!==requestDay || predictionWeatherCacheDayMatch(cacheKey,cacheEntry.fetchedAt,requestDay)!==true) return data;"));
  assert(page.includes("prunePredictionWeatherCaches(nextDate);"));
  assert(page.includes("prunePredictionWeatherSessionCache(window.sessionStorage,day)"));
  assert(page.includes("PREDICTION_SLOT_DRAFT_SESSION_KEY"));assert(page.includes('window.addEventListener("beforeunload", preserveDraft)'));
});
test("ordinary read does not delete history; daily writer rejects expired reintroduction",async()=>{
  const key=api.DAILY_WORK_METRICS_KEY,c=memory({[key]:{[old]:{date:old,note:"TEST_ONLY"},unknown:{note:"unknown"}}});
  assert.equal(api.loadStoredDailyMetrics()[old].note,"TEST_ONLY");assert.equal(c.writes(),0);
  c.values.set(key,JSON.stringify({unknown:{note:"unknown"}}));
  api.saveStoredDailyMetrics({[old]:{date:old},[day]:{date:day,profitLoss:123}});await drain();
  assert.deepEqual(JSON.parse(c.store.getItem(key)),{unknown:{note:"unknown"},[day]:{date:day,profitLoss:123}});
});
test("hit display cleanup never resets dedupe ledger and old display cannot be restored",async()=>{
  const key=api.DAILY_WORK_HITS_KEY,ledger="kurari-data-labo-hit-notified-keys";
  const prior={id:"old",date:old,venue:"TEST_ONLY",raceNumber:1,raceKey:"old",createdAt:"TEST_ONLY"};
  const current={...prior,id:"today",date:day,raceKey:"today"};
  const c=memory({[key]:[prior,{id:"unknown"}],[ledger]:["old"]});
  const raw=c.store.getItem(ledger);api.loadHitNotifications();assert.equal(c.writes(),0);assert.equal(c.store.getItem(ledger),raw);
  c.values.set(key,JSON.stringify([{id:"unknown"}]));
  api.saveHitNotifications([prior,current]);await drain();
  assert.deepEqual(JSON.parse(c.store.getItem(key)),[{id:"unknown"},current]);
  api.saveHitNotificationKeys(["today"]);await drain();assert.deepEqual(api.loadHitNotificationKeys(),["old","today"]);
});
test("favorite feed cache keeps future entries and unknown existing items, rejects old async responses",async()=>{
  const key=api.DAILY_WORK_FAVORITE_CACHE_KEY,c=memory({[key]:{cachedDate:old,items:[{rider:"unknown"}]}});
  const past={rider:"TEST_ONLY",venue:"TEST_ONLY",startDate:old,endDate:old};
  const future={...past,startDate:day,endDate:new Date(Date.parse(day)+86400000).toISOString().slice(0,10)};
  api.saveCachedFavoriteRiderFeed({items:[past,future]});await drain();
  assert.deepEqual(JSON.parse(c.store.getItem(key)).items,[{rider:"unknown"},future]);
});
test("journal blocks auxiliary writers instead of silently bypassing the lock",async()=>{
  const c=memory();c.values.set(api.PREDICTION_RETENTION_JOURNAL,"TEST_ONLY pending journal");
  api.saveStoredDailyMetrics({[day]:{date:day}});api.saveHitNotifications([]);api.saveCachedFavoriteRiderFeed({items:[]});await drain();
  assert.equal(c.writes(),0);
});
test("old snapshots cannot restore expired prediction or result rows",()=>{
  const c=memory(),key=`prediction-slot:${old}:test_only:1`,record={raceKey:key,date:old,venue:"TEST_ONLY",raceNumber:1};
  assert.equal(api.saveStoredPredictionResults({[key]:record}),false);
  assert.equal(api.saveStoredPredictionSlots({[key]:{...record,predictionText:"TEST_ONLY"}}),false);assert.equal(c.writes(),0);
});
const id="9920261209010001",raceKey=`prediction-slot:${id}`,venue="TEST_ONLY";
const feed={date:day,venues:[{venue,venueCode:"99",raceIds:[id],races:[{raceNo:1,resultStatus:"confirmed",
  resultTop3:[{carNo:"1"},{carNo:"2"},{carNo:"3"}],result:{status:"confirmed",payout3tan:{combination:"1-2-3",payout:"1230"}}}]}]};
const combinations=[..."12345"].flatMap(a=>[..."12345"].flatMap(b=>[..."12345"].filter(c=>new Set([a,b,c]).size===3).map(c=>`${a}-${b}-${c}`))).slice(0,18);
const text=(decision,count,hold=false)=>[`【${day} ${venue} 1R】`,`date: ${day}`,`venue: ${venue}`,"race: 1R",`raceSelectGrade: ${count?"A":"C"}`,
  `purchaseDecision: ${decision}`,`purchasePoints: ${count}`,`investmentYen: ${count*100}`,"【出走表】","TEST_ONLY","【並び】","TEST_ONLY","【展開】","TEST_ONLY",
  "【買い目】",...(count?combinations.slice(0,count).map((v,i)=>`${String(i+1).padStart(2,"0")} | 3連単 | ${v} | 本線`):["なし"]),
  "【影目】",...(hold?["なし"]:combinations.slice(count).map((v,i)=>`${String(i+1).padStart(2,"0")} | 3連単 | ${v} | 影`)),"【設計メモ】",...(hold?["predictionStatus: HOLD","DB_ACCESS: HOLD_DB_ACCESS"]:["TEST_ONLY"])].join("\n");
for(const [name,decision,count,hold,exported] of [["BUY","BUY",8,false,1],["SKIP","SKIP",0,false,1],["HOLD","SKIP",0,true,0]])
  test(`${name} original save and formal export contract remain intact`,()=>{
    const c=memory(),raw=text(decision,count,hold);
    const outcome=api.saveValidatedPredictionSlot(c.store,{raceKey,raceId:id,date:day,venue,raceNumber:1,predictionText:raw,savedAt:new Date().toISOString()});
    assert.equal(outcome.status,"saved",JSON.stringify(outcome.errors));
    const slots=JSON.parse(c.store.getItem(sk));assert.equal(slots[raceKey].predictionText,raw);
    assert.equal(api.buildKeirinPredictionExport(feed,slots).payload.items.length,exported);
  });
test("official results remain visible without creating unrelated browser records",()=>{
  assert.equal(api.resolvePredictionRaceGeneratedResult(day,feed.venues[0],feed.venues[0].races[0],"").resultOrder,"1-2-3");
  const result=api.mergeGeneratedResultsIntoSavedPredictionResults({},feed,{});assert.equal(result.updatedCount,0);assert.deepEqual(result.nextMap,{});
});
test("routine panel only offers safe stop; startup cannot replay legacy expiry",async()=>{
  const panel=await readFile("src/pages/PredictionRetentionPanel.tsx","utf8");
  assert(panel.includes("安全停止中"));assert(panel.includes("旧自動整理のON設定を解除"));
  assert(!panel.includes('type="file"'));assert(!panel.includes("runPredictionRetention"));assert(!panel.includes("日次の自動整理を有効にする"));
  const page=await readFile("src/pages/PageImplementations.tsx","utf8");
  assert(page.includes("pauseLegacyPredictionRetention(window.localStorage)"));assert(!page.includes("runPredictionRetention("));
  assert(!page.includes("pruneExpiredSessionWorkData("));
});
