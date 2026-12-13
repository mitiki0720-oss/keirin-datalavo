import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
const bundle=await build({stdin:{contents:'export * from "./src/lib/predictionSlotSave"; export * from "./src/lib/predictionReferenceArchive";',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"node",format:"esm",write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const slot={date:"2099-01-01",venue:"TEST_ONLY",raceNumber:1,predictionText:"synthetic"};
const ref={...slot,raceKey:"race",raw:"synthetic",kind:"reference",savedAt:"2099-01-01T00:00:00Z",reasons:[]};
const S=api.PREDICTION_SLOT_STORAGE_KEY,R=api.PREDICTION_RESULT_STORAGE_KEY,A=api.PREDICTION_REFERENCE_ARCHIVE_KEY;
const quota=()=>Object.assign(new Error("private value"),{name:"QuotaExceededError"});
function mock(seed={},write=(key,value,map)=>map.set(key,value)){
 const map=new Map(Object.entries(seed));return {getItem:k=>map.get(k)??null,setItem:(k,v)=>write(k,v,map),removeItem:k=>map.delete(k)};
}
function attempt(storage,update=()=>undefined){const issues=[];const outcome=api.writePredictionSlotAndResult(storage,"race",slot,update,i=>issues.push(i));return {outcome,issues};}
test("formal quota reports code and keeps originals",()=>{const original=JSON.stringify({old:{...slot,raceNumber:2}});const store=mock({[S]:original},()=>{throw quota()});const r=attempt(store);assert.equal(r.outcome,"unchanged");assert.equal(r.issues[0].code,"STORAGE_QUOTA_EXCEEDED");assert.equal(store.getItem(S),original);assert.equal(store.getItem(R),null);});
test("formal malformed JSON remains untouched",()=>{const store=mock({[S]:"{bad"});const r=attempt(store);assert.equal(r.issues[0].code,"STORAGE_INVALID_JSON");assert.equal(store.getItem(S),"{bad");});
test("identity collision and result aliases are diagnosed without writes",()=>{let store=mock({[S]:JSON.stringify({race:{...slot,raceNumber:2}})});assert.equal(attempt(store).issues[0].code,"RACE_KEY_CONFLICT");const raw=JSON.stringify({a:{...slot,investment:100},b:{...slot,investment:200}});store=mock({[R]:raw});assert.equal(attempt(store).issues[0].code,"RESULT_ALIAS_CONFLICT");assert.equal(store.getItem(R),raw);});
test("silent formal write failure never reports saved",()=>{const store=mock({},()=>{});const r=attempt(store);assert.equal(r.outcome,"blocked");assert.equal(r.issues[0].code,"READBACK_MISMATCH");assert.equal(store.getItem(S),null);});
test("result-write quota rolls back and preserves existing unrelated records",()=>{const original=JSON.stringify({old:{...slot,raceNumber:2}});const store=mock({[S]:original},(k,v,m)=>{if(k===R)throw quota();m.set(k,v)});const r=attempt(store,()=>({...slot,investment:100}));assert.equal(r.outcome,"rolled-back");assert.equal(r.issues[0].code,"STORAGE_QUOTA_EXCEEDED");assert.equal(store.getItem(S),original);assert.equal(store.getItem(R),null);});
test("formal and reference verified writes succeed and preserve unrelated keys",()=>{const store=mock({unrelated:"sentinel"});assert.equal(attempt(store).outcome,"saved");assert.equal(api.appendPredictionReferenceArchive(store,ref),"saved");assert.equal(store.getItem("unrelated"),"sentinel");assert.equal(api.readPredictionReferenceArchive(store)[0].raw,ref.raw);});
test("reference quota, malformed JSON and silent write report distinct issues",()=>{for(const [store,code] of [[mock({},()=>{throw quota()}),"STORAGE_QUOTA_EXCEEDED"],[mock({[A]:"{bad"}),"STORAGE_INVALID_JSON"],[mock({},()=>{}),"READBACK_MISMATCH"]]){const issues=[];const before=store.getItem(A);assert.equal(api.appendPredictionReferenceArchive(store,ref,i=>issues.push(i)),"blocked");assert.equal(issues[0].code,code);assert.equal(store.getItem(A),before);assert.equal(store.getItem(S),null);assert.equal(store.getItem(R),null);}});
