import assert from "node:assert/strict";
import {chromium} from "playwright";
import {build} from "esbuild";
const bundle=await build({stdin:{contents:'import * as a from "./src/lib/predictionIndexedDbRepository"; import * as g from "./src/lib/predictionSlotSave"; Object.assign(window,{qa:{...a,...g}});',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"browser",format:"iife",write:false});
const browser=await chromium.launch({headless:true}),ctx=await browser.newContext(),page=await ctx.newPage();
const url=new URL("idb-prepared-write-test-only.html",process.env.WEB_TEST_ROOT??"http://127.0.0.1:4173/keirin-datalavo/").href;
try{
 await page.route(url,r=>r.fulfill({contentType:"text/html",body:"<html>TEST_ONLY</html>"}));await page.goto(url);await page.addScriptTag({content:bundle.outputFiles[0].text});
 const report=await page.evaluate(async()=>{
  const a=window.qa,assert=(ok,msg)=>{if(!ok)throw Error(msg);};
  const date=new Date(Date.now()+7*3600000).toISOString().slice(0,10),venue="TEST_ONLY";
  const target=n=>({date,venue,raceNumber:n,raceKey:"race:"+n,raceId:"TEST_ONLY-"+n});
  const raw="TEST_ONLY 原文\r\n登録番号: 000123\nNC1: [] 🚲";
  const slot=n=>({...target(n),predictionText:raw,predictionJson:{unknown:[n,null]},savedAt:new Date().toISOString()});
  const result=n=>({...target(n),investment:100,hitStatus:"pending"});
  const prepare=n=>store=>({status:a.writePredictionSlotAndResult(store,target(n).raceKey,slot(n),()=>result(n))});
  const input=(n,rev,authorize=()=>true)=>({target:target(n),expectedRevision:rev,deadlineMs:Date.now()+60000,authorize,prepare:prepare(n)});
  const sk=a.PREDICTION_SLOT_STORAGE_KEY,rk=a.PREDICTION_RESULT_STORAGE_KEY;
  localStorage.setItem(sk,"TEST_ONLY legacy");localStorage.setItem("kurari-boat-data-labo-private","sentinel");
  const legacy=JSON.stringify(Object.entries(localStorage).sort());
  let out=await a.saveRepositoryPreparedFormal(input(1,0));assert(out.status==="saved"&&out.revision===3,"publish");
  let s=await a.readRepositorySnapshot();assert(s.slots["race:1"].saveState==="validated"&&s.slots["race:1"].predictionText===raw&&s.results["race:1"].investment===100&&s.slots["race:1"].idbQaDurableAt&&s.slots["race:1"].idbQaFinalPairReadbackAt,"durable");
  let gates=0;out=await a.saveRepositoryPreparedFormal(input(2,3,()=>++gates<3));assert(out.status==="committed-needs-review"&&out.revision===4,"late stage");
  s=await a.readRepositorySnapshot();assert(s.slots["race:2"].saveState==="pending"&&s.slots["race:2"].idbQaPendingPair.result.investment===100&&!s.results["race:2"],"pending candidate retained");
  const reader={getItem:k=>k===sk?JSON.stringify(s.slots):k===rk?JSON.stringify(s.results):null};
  assert(!Object.hasOwn(a.visiblePredictionRecords(s.slots,reader),"race:2"),"pending invisible");
  assert((await a.saveRepositoryPreparedFormal(input(2,4))).status==="blocked","no auto promotion");
  out=await a.applyRepositoryWorkDelta(4,store=>{const map=JSON.parse(store.getItem(rk));map["race:1"].investment=200;store.setItem(rk,JSON.stringify(map));return true;},()=>true);
  assert(out.status==="saved"&&out.revision===5,"delta");
  out=await a.clearRepositorySlot(5,target(1),true);assert(out.status==="saved"&&out.revision===6,"clear");
  s=await a.readRepositorySnapshot();assert(s.slots["race:1"].predictionText===""&&s.results["race:1"].investment===200&&s.slots["race:2"].saveState==="pending","preserve");
  // Gate closes after the actual pair transaction/readback. Both rows remain hidden, no promotion on retry.
  let pairGates=0;out=await a.saveRepositoryPreparedFormal(input(3,6,()=>++pairGates<5));
  assert(out.status==="committed-needs-review"&&out.reason==="PAIR_AFTER_CUTOFF"&&out.revision===8,"pair crossed cutoff");
  s=await a.readRepositorySnapshot();const pairSource={getItem:k=>k===sk?JSON.stringify(s.slots):k===rk?JSON.stringify(s.results):null};
  assert(s.slots["race:3"].predictionText===raw&&s.slots["race:3"].saveState==="pending"&&s.results["race:3"].investment===100,"pair retained");
  assert(!Object.hasOwn(a.visiblePredictionRecords(s.slots,pairSource),"race:3")&&!Object.hasOwn(a.visiblePredictionResults(s.results,pairSource),"race:3"),"both invisible");
  assert((await a.saveRepositoryPreparedFormal(input(3,8))).status==="blocked","no pair promotion");
  // A partial automatic settlement must not alter either durable result or revision.
  const beforePartial=JSON.stringify(s);
  out=await a.applyRepositoryWorkDelta(8,store=>{
    const map=JSON.parse(store.getItem(rk));map["race:1"]={...map["race:1"],investmentSource:"auto",autoHitStatus:"hit",hitStatus:"hit",resultOrder:""};
    store.setItem(rk,JSON.stringify(map));return true;
  },()=>true);
  assert(out.status==="blocked"&&out.reason==="AUTO_SETTLEMENT_INCOMPLETE","incomplete settlement blocked");
  assert(JSON.stringify(await a.readRepositorySnapshot())===beforePartial,"partial settlement unchanged");
  assert(JSON.stringify(Object.entries(localStorage).sort())===legacy,"legacy unchanged");
  return {revision:s.revision,pendingProtected:true,formalPublished:true,deltaAndClear:true};
 });
 assert.equal(report.revision,8);console.log("STEP05_D03B2_PREPARED_WRITE_PASS",JSON.stringify(report));
}finally{await ctx.close();await browser.close();}
