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
  let out=await a.saveRepositoryPreparedFormal(input(1,0));assert(out.status==="saved"&&out.revision===4,"publish");
  let s=await a.readRepositorySnapshot();assert(s.slots["race:1"].saveState==="validated"&&s.slots["race:1"].predictionText===raw&&s.results["race:1"].investment===100&&s.slots["race:1"].idbQaDurableAt&&s.slots["race:1"].idbQaFinalPairReadbackAt&&s.slots["race:1"].idbPublicationEvidence.timing==="READBACK_BEFORE_CUTOFF","durable");
  let gates=0;out=await a.saveRepositoryPreparedFormal(input(2,4,()=>++gates<3));assert(out.status==="committed-needs-review"&&out.revision===5,"late stage");
  s=await a.readRepositorySnapshot();assert(s.slots["race:2"].saveState==="pending"&&s.slots["race:2"].idbQaPendingPair.result.investment===100&&!s.results["race:2"],"pending candidate retained");
  const reader={getItem:k=>k===sk?JSON.stringify(s.slots):k===rk?JSON.stringify(s.results):null};
  assert(!Object.hasOwn(a.visiblePredictionRecords(s.slots,reader),"race:2"),"pending invisible");
  assert((await a.saveRepositoryPreparedFormal(input(2,5))).status==="blocked","no auto promotion");
  out=await a.applyRepositoryWorkDelta(5,store=>{const map=JSON.parse(store.getItem(rk));map["race:1"].investment=200;store.setItem(rk,JSON.stringify(map));return true;},()=>true);
  assert(out.status==="saved"&&out.revision===6,"delta");
  out=await a.clearRepositorySlot(6,target(1),true);assert(out.status==="saved"&&out.revision===7,"clear");
  s=await a.readRepositorySnapshot();assert(s.slots["race:1"].predictionText===""&&s.results["race:1"].investment===200&&s.slots["race:2"].saveState==="pending","preserve");
  // Gate closes after the actual pair transaction/readback. Both rows remain hidden, no promotion on retry.
  let pairGates=0;out=await a.saveRepositoryPreparedFormal(input(3,7,()=>++pairGates<5));
  assert(out.status==="committed-needs-review"&&out.reason==="PAIR_AFTER_CUTOFF"&&out.revision===9,"pair crossed cutoff");
  s=await a.readRepositorySnapshot();const pairSource={getItem:k=>k===sk?JSON.stringify(s.slots):k===rk?JSON.stringify(s.results):null};
  assert(s.slots["race:3"].predictionText===raw&&s.slots["race:3"].saveState==="pending"&&s.results["race:3"].investment===100,"pair retained");
  assert(!Object.hasOwn(a.visiblePredictionRecords(s.slots,pairSource),"race:3")&&!Object.hasOwn(a.visiblePredictionResults(s.results,pairSource),"race:3"),"both invisible");
  assert((await a.saveRepositoryPreparedFormal(input(3,9))).status==="blocked","no pair promotion");
  // A partial automatic settlement must not alter either durable result or revision.
  const beforePartial=JSON.stringify(s);
  out=await a.applyRepositoryWorkDelta(9,store=>{
    const map=JSON.parse(store.getItem(rk));map["race:1"]={...map["race:1"],investmentSource:"auto",autoHitStatus:"hit",hitStatus:"hit",resultOrder:""};
    store.setItem(rk,JSON.stringify(map));return true;
  },()=>true);
  assert(out.status==="blocked"&&out.reason==="AUTO_SETTLEMENT_INCOMPLETE","incomplete settlement blocked");
  assert(JSON.stringify(await a.readRepositorySnapshot())===beforePartial,"partial settlement unchanged");
  assert(JSON.stringify(Object.entries(localStorage).sort())===legacy,"legacy unchanged");
  // Exercise actual deadlineMs/Date.now checks, not just an authorization counter.
  // Freeze only this TEST_ONLY realm. Move time after each selected native IDB
  // transaction's authorization callback, before its asynchronous readback.
  const NativeDate=window.Date, baseClock=NativeDate.parse(date+"T12:00:00+09:00"), deadline=baseClock+1000;
  let clock=baseClock;
  window.Date=class extends NativeDate {
    constructor(...args){super(...(args.length?args:[clock]));}
    static now(){return clock;}
  };
  const checks=[];
  const sourceFor=s=>({getItem:k=>k===sk?JSON.stringify(s.slots):k===rk?JSON.stringify(s.results):null});
  const hidden=(s,n)=>!Object.hasOwn(a.visiblePredictionRecords(s.slots,sourceFor(s)),"race:"+n)&&!Object.hasOwn(a.visiblePredictionResults(s.results,sourceFor(s)),"race:"+n);
  const timed=(n,rev,shiftAt)=>{let calls=0;return {...input(n,rev),deadlineMs:deadline,authorize:()=>{if(++calls===shiftAt)queueMicrotask(()=>{clock=deadline;});return true;}};};
  try{
    clock=deadline;
    out=await a.saveRepositoryPreparedFormal(timed(4,9,0));
    assert(out.status==="blocked"&&out.revision===9&&out.reason==="COMMIT_GUARD_BLOCKED","exact cutoff blocked");
    assert(JSON.stringify(await a.readRepositorySnapshot())===beforePartial,"cutoff no write");
    checks.push("exact_cutoff_blocked");
    clock=baseClock;
    out=await a.saveRepositoryPreparedFormal(timed(5,9,2));
    s=await a.readRepositorySnapshot();
    assert(clock===deadline&&out.reason==="PENDING_AFTER_CUTOFF"&&s.revision===10&&s.slots["race:5"].predictionText===raw&&hidden(s,5),"first readback at cutoff hidden");
    checks.push("pending_readback_at_cutoff");
    clock=baseClock;
    out=await a.saveRepositoryPreparedFormal(timed(6,10,4));
    s=await a.readRepositorySnapshot();
    assert(clock===deadline&&out.reason==="PAIR_AFTER_CUTOFF"&&s.revision===12&&s.slots["race:6"].predictionText===raw&&hidden(s,6),"pair readback at cutoff hidden");
    checks.push("pair_readback_at_cutoff");
    clock=baseClock;
    let publicationBlocked=false;
    try{await a.saveRepositoryPreparedFormal(timed(7,12,5));}catch(e){publicationBlocked=e.message==="COMMIT_GUARD_BLOCKED";}
    s=await a.readRepositorySnapshot();
    assert(clock===deadline&&publicationBlocked&&s.revision===14&&s.slots["race:7"].predictionText===raw&&hidden(s,7),"publication gate at cutoff hidden");
    assert((await a.saveRepositoryPreparedFormal(timed(7,14,0))).status==="blocked","no late retry");
    checks.push("publication_gate_at_cutoff");
    clock=baseClock;
    out=await a.saveRepositoryPreparedFormal(timed(8,14,6));
    s=await a.readRepositorySnapshot();
    const published=s.slots["race:8"];
    // Current semantics: an already authorized publication transaction may
    // complete late. Record this observed behavior, NOT owner approval or seal.
    assert(clock===deadline&&out.status==="saved"&&s.revision===18&&published.saveState==="validated"&&published.predictionText===raw&&NativeDate.parse(published.idbQaFinalPairReadbackAt)<deadline&&s.results["race:8"].investment===100&&!hidden(s,8),"late visibility current behavior");
    assert([5,6,7].every(n=>hidden(s,n)),"no promotion of pending rows");
    assert(JSON.stringify(Object.entries(localStorage).sort())===legacy,"cutoff legacy unchanged");
    const evidence=published.idbPublicationEvidence;
    assert(evidence.version===1&&evidence.source==="BROWSER_LOCAL_OBSERVATION"&&NativeDate.parse(evidence.deadlineAt)===deadline&&NativeDate.parse(evidence.authorizedAt)<deadline&&NativeDate.parse(evidence.commitObservedAt)===deadline&&NativeDate.parse(evidence.readbackObservedAt)===deadline&&evidence.timing==="READBACK_AT_OR_AFTER_CUTOFF","late evidence persisted");
    checks.push("late_publication_evidence_persisted");
    clock=baseClock;
    let receiptGates=0;
    out=await a.saveRepositoryPreparedFormal({...timed(9,18,0),authorize:()=>++receiptGates<7});
    s=await a.readRepositorySnapshot();
    assert(out.status==="committed-needs-review"&&out.reason==="PUBLICATION_EVIDENCE_NOT_SAVED"&&s.revision===21&&s.slots["race:9"].predictionText===raw&&hidden(s,9)&&!s.slots["race:9"].idbPublicationEvidence,"receipt failure remains pending");
    assert((await a.saveRepositoryPreparedFormal(timed(9,21,0))).status==="blocked","no receipt failure promotion");
    assert(JSON.stringify(Object.entries(localStorage).sort())===legacy,"receipt failure legacy unchanged");
    checks.push("receipt_failure_pending_protected");
  }finally{window.Date=NativeDate;}
  return {revision:9,pendingProtected:true,formalPublished:true,deltaAndClear:true,cutoffChecks:checks,finalRevision:s.revision};
 });
 assert.equal(report.revision,9);assert.equal(report.finalRevision,21);assert.equal(report.cutoffChecks.length,6);console.log("STEP05_D03B2_PREPARED_WRITE_PASS",JSON.stringify(report));
}finally{await ctx.close();await browser.close();}
