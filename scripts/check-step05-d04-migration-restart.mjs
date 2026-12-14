import assert from "node:assert/strict";
import {chromium} from "playwright";
import {build} from "esbuild";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
const bundle=await build({stdin:{contents:'import * as r from "./src/lib/predictionIndexedDbRepository"; Object.assign(window,{qa:r});',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"browser",format:"iife",write:false});
const url=new URL("idb-recovery-test-only.html",process.env.WEB_TEST_ROOT??"http://127.0.0.1:4173/keirin-datalavo/").href;
const profile=await mkdtemp(join(tmpdir(),"keirin-idb-recovery-")),stressProfile=await mkdtemp(join(tmpdir(),"keirin-idb-stress-"));
let ctx;
async function start(dir){
 ctx=await chromium.launchPersistentContext(dir,{headless:true});
 const page=ctx.pages()[0]??await ctx.newPage();
 await page.route(url,r=>r.fulfill({contentType:"text/html",body:"<html>TEST_ONLY</html>"}));
 await page.goto(url);await page.addScriptTag({content:bundle.outputFiles[0].text});return page;
}
async function close(){await ctx?.close();ctx=undefined;}
try{
 let page=await start(profile);
 const first=await page.evaluate(async()=>{
  const a=window.qa,assert=(ok,msg)=>{if(!ok)throw Error(msg);},eq=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
  const reject=async(fn,re)=>{try{await fn();}catch(e){assert(re.test(String(e)),String(e));return;}throw Error("expected rejection");};
  const sk="kurari-data-labo-prediction-slots",rk="kurari-data-labo-prediction-results",ref="kurari:prediction-reference-archive:v1",jk="kurari-data-labo-prediction-retention-journal-v1";
  const date="2026-12-12",venue="TEST_ONLY",id=n=>({raceKey:"race:"+n,date,venue,raceNumber:n});
  const raw="原文 TEST_ONLY\r\n登録番号: 000123\nNC1: [] 🚴  \ud800";
  const slots={"race:1":{...id(1),predictionText:raw,predictionJson:{unknown:[1,null]},saveState:"validated"},"race:2":{...id(2),predictionText:raw,saveState:"pending"},"race:3":{...id(3),predictionText:"",predictionJson:null,predictionClearedAt:date+"T00:00:00Z",saveState:"validated"},"unknown":null};
  const results={"race:1":{...id(1),investment:100,unknown:"keep"}};
  const reference={...id(4),raw,kind:"reference",savedAt:date+"T00:00:00Z",reasons:["TEST_ONLY"]};
  const refs=[reference,reference,{...reference,raw:"older"},null];
  const texts=[" "+JSON.stringify(slots,null,1)+" ",JSON.stringify(results),JSON.stringify(refs)];
  [sk,rk,ref].forEach((k,i)=>localStorage.setItem(k,texts[i]));localStorage.setItem("kurari-boat-data-labo-private","TEST_ONLY boat");
  const original=JSON.stringify(Object.entries(localStorage).sort());
  localStorage.setItem(jk,"old");await reject(()=>a.copyLegacyIntoQaRepository(localStorage),/LEGACY_RETENTION/);localStorage.removeItem(jk);
  // Fail inside the native transaction AFTER rows have been enqueued.
  const add=IDBObjectStore.prototype.add;
  IDBObjectStore.prototype.add=function(...args){if(this.name==="meta"&&args[1]==="legacy-copy")throw new DOMException("TEST_ONLY quota","QuotaExceededError");return add.apply(this,args);};
  try{await reject(()=>a.copyLegacyIntoQaRepository(localStorage),/QuotaExceededError/);}finally{IDBObjectStore.prototype.add=add;}
  assert((await a.readRepositorySnapshot()).revision===0,"atomic rollback");
  const copied=await a.copyLegacyIntoQaRepository(localStorage);
  assert(copied.status==="COPY_VERIFIED"&&copied.counts.join(",")==="4,1,4"&&!copied.reused&&copied.deletableCount===0,"copy");
  const snapshot=await a.readRepositorySnapshot();assert(eq(snapshot.slots,slots)&&eq(snapshot.results,results)&&eq(snapshot.references,refs),"exact rows");
  assert((await a.copyLegacyIntoQaRepository(localStorage)).reused,"repeat");
  localStorage.setItem(ref,"[]");await reject(()=>a.copyLegacyIntoQaRepository(localStorage),/MIGRATION_CONFLICT/);localStorage.setItem(ref,texts[2]);
  assert(JSON.stringify(Object.entries(localStorage).sort())===original,"legacy changed");
  return {snapshot,copied,original};
 });
 await close();page=await start(profile);
 const restarted=await page.evaluate(async()=>({snapshot:await window.qa.readRepositorySnapshot(),copy:await window.qa.copyLegacyIntoQaRepository(localStorage),original:JSON.stringify(Object.entries(localStorage).sort())}));
 assert.deepEqual(restarted.snapshot,first.snapshot);assert.equal(restarted.copy.sha256,first.copied.sha256);assert.equal(restarted.copy.reused,true);assert.equal(restarted.original,first.original);
 await close();
 page=await start(stressProfile);
 const stress=await page.evaluate(async()=>{
  const a=window.qa,date="2026-12-12",slots={},results={},references=[],text="競".repeat(32768);
  for(let i=0;i<300;i++){const id={raceKey:"race:"+i,date,venue:"TEST_ONLY_"+Math.floor(i/12),raceNumber:i%12+1};
   if(i<150){slots[id.raceKey]={...id,predictionText:text+"\n"+i,predictionJson:{numericInput:[i]},saveState:"validated"};results[id.raceKey]={...id,investment:100};}
   else references.push({...id,raw:text+"\n"+i,kind:"reference",savedAt:date+"T00:00:00Z",reasons:["TEST_ONLY"]});
  }
  const raw={"kurari-data-labo-prediction-slots":JSON.stringify(slots),"kurari-data-labo-prediction-results":JSON.stringify(results),"kurari:prediction-reference-archive:v1":JSON.stringify(references)};
  const out=await a.copyLegacyIntoQaRepository({getItem:k=>raw[k]??null});
  const snapshot=await a.readRepositorySnapshot();
  if(JSON.stringify(snapshot.slots)!==raw["kurari-data-labo-prediction-slots"]||JSON.stringify(snapshot.results)!==raw["kurari-data-labo-prediction-results"]||JSON.stringify(snapshot.references)!==raw["kurari:prediction-reference-archive:v1"])throw Error("stress mismatch");
  return out;
 });
 assert.deepEqual(stress.counts,[150,150,150]);assert(stress.sourceValueBytes>=300*65536);
 await close();page=await start(stressProfile);
 const after=await page.evaluate(async()=>{
  const s=await window.qa.readRepositorySnapshot();
  const raw=[JSON.stringify(s.slots),JSON.stringify(s.results),JSON.stringify(s.references)];
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(raw)));
  return {counts:[Object.keys(s.slots).length,Object.keys(s.results).length,s.references.length],sha256:Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("")};
 });
 assert.deepEqual(after.counts,stress.counts);assert.equal(after.sha256,stress.sha256);
 console.log("STEP05_D04_MIGRATION_RESTART_PASS",JSON.stringify({smallCounts:first.copied.counts,stressCounts:stress.counts,stressBytes:stress.sourceValueBytes,restart:true,quotaRollback:true,sourceUnchanged:true}));
}finally{await close();await rm(profile,{recursive:true,force:true});await rm(stressProfile,{recursive:true,force:true});}
