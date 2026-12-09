import {test} from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
globalThis.__TEST_ONLY_GLOB__=()=>({});
const bundle=await build({stdin:{contents:'export { getJstOperationalDate, loadStoredPredictionSlots, loadStoredPredictionResults, saveStoredPredictionSlots, saveStoredPredictionResults, prunePredictionResultsMap } from "./src/pages/PageImplementations"; export * from "./src/lib/predictionRetention";',resolveDir:process.cwd(),loader:"ts"},
 bundle:true,format:"esm",platform:"node",write:false,define:{"import.meta.env.BASE_URL":'"/keirin-datalavo/"',"import.meta.env.DEV":"false","import.meta.glob":"__TEST_ONLY_GLOB__"}});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
function memory(){
 const map=new Map();let writes=0;
 const store={getItem:key=>map.get(key)??null,setItem:(key,value)=>{writes++;map.set(key,value);},removeItem:key=>{writes++;map.delete(key);}};
 globalThis.window={localStorage:store};
 return {map,store,writes:()=>writes};
}
const rk=api.PREDICTION_RESULT_STORAGE_KEY,sk=api.PREDICTION_SLOT_STORAGE_KEY;
const old={raceKey:"old",date:"2026-01-01",venue:"TEST_ONLY",raceNumber:1,investment:800,manualHitStatus:"hit"};
for(const [name,key,save] of [["result",rk,api.saveStoredPredictionResults],["slot",sk,api.saveStoredPredictionSlots]]){
 test("legacy "+name+" bulk path never deletes old/future/unknown/orphan",()=>{
  const c=memory(),raw=JSON.stringify({old:{...old,predictionText:"TEST_ONLY",savedAt:"2026-01-01T00:00:00Z"},
   future:{...old,raceKey:"future",date:"2099-01-01",predictionText:"TEST_ONLY",savedAt:"2026-01-01T00:00:00Z"},
   active:{...old,raceKey:"active",date:api.getJstOperationalDate(),predictionText:"TEST_ONLY",savedAt:"2026-01-01T00:00:00Z"},unknown:null});
  c.map.set(key,raw);assert(save({}));assert.deepEqual(JSON.parse(c.store.getItem(key)),JSON.parse(raw));
 });
}
test("old prune is a read projection and cannot persist a deletion",()=>{
 const c=memory(),raw=JSON.stringify({old,unknown:null});c.map.set(rk,raw);
 api.loadStoredPredictionResults();api.prunePredictionResultsMap(JSON.parse(raw));
 assert.equal(c.store.getItem(rk),raw);assert.equal(c.writes(),0);
});
test("02 JST is shared by integrated page",()=>{
 assert.equal(api.getJstOperationalDate(new Date("2026-12-09T01:59:59+09:00")),"2026-12-08");
 assert.equal(api.getJstOperationalDate(new Date("2026-12-09T02:00:00+09:00")),"2026-12-09");
});
