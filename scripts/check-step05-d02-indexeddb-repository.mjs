import assert from "node:assert/strict";
import {chromium} from "playwright";
import {build} from "esbuild";
const bundle=await build({stdin:{contents:'import * as api from "./src/lib/predictionIndexedDbRepository"; Object.assign(window,{repo:api});',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"browser",format:"iife",write:false});
const browser=await chromium.launch({headless:true});
const ctx=await browser.newContext(),page=await ctx.newPage();
const url=new URL("idb-repository-test-only.html",process.env.WEB_TEST_ROOT??"http://127.0.0.1:4173/keirin-datalavo/").href;
try{
 await page.route(url,r=>r.fulfill({contentType:"text/html",body:"<html><body>TEST_ONLY</body></html>"}));
 await page.goto(url);await page.addScriptTag({content:bundle.outputFiles[0].text});
 const report=await page.evaluate(async()=>{
   const a=window.repo,assert=(ok,msg)=>{if(!ok)throw Error(msg);},eq=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
   const rejects=async(fn,pattern)=>{try{await fn();}catch(e){assert(pattern.test(String(e)),String(e));return;}throw Error("expected rejection");};
   const date=new Date(Date.now()+7*3600000).toISOString().slice(0,10),venue="TEST_ONLY",key=n=>"prediction-slot:"+date+":test_only:"+n;
   const target=n=>({raceKey:key(n),raceId:"TEST_ONLY-"+n,date,venue,raceNumber:n});
   const slot=n=>({...target(n),predictionText:"TEST_ONLY 登録番号: 000123\r\nNC1: [] 🚴",predictionJson:{unknown:["x",null]},saveState:"validated"});
   const result=n=>({...target(n),investment:100,hitStatus:"pending",unknown:"retain"});
   const ref=(n,raw="TEST_ONLY ref")=>({...target(n),raw,kind:"reference",savedAt:new Date().toISOString(),reasons:["TEST_ONLY"]});
   const input=(rev,n)=>({expectedRevision:rev,slot:slot(n),result:result(n),deadlineMs:Date.now()+60000,authorize:()=>true});
   localStorage.setItem("kurari-data-labo-prediction-slots","TEST_ONLY original");
   localStorage.setItem("kurari-boat-data-labo-private","TEST_ONLY boat");
   const legacy=JSON.stringify(Object.entries(localStorage).sort());
   let out=await a.seedTestRepository({slots:{[key(8)]:{...slot(8),saveState:"pending"},[key(9)]:{...slot(9),predictionText:"",predictionJson:null,predictionClearedAt:new Date().toISOString()}},results:{},references:[ref(7),ref(7)]});
   assert(out.status==="saved"&&out.revision===1,"seed");
   const seeded=await a.readRepositorySnapshot();
   assert(eq(Object.keys(seeded),["revision","slots","results","references"])&&eq(seeded.slots[key(8)],{...slot(8),saveState:"pending"})&&seeded.references.length===2,"seed readback and envelope order");
   out=await a.saveRepositoryFormal(input(1,1));assert(out.status==="saved"&&out.revision===2,"pair");
   let s=await a.readRepositorySnapshot();assert(eq(s.slots[key(1)],slot(1))&&eq(s.results[key(1)],result(1)),"readback");
   assert((await a.saveRepositoryFormal(input(1,2))).reason==="REVISION_CONFLICT","stale");
   assert((await a.saveRepositoryFormal(input(2,1))).status==="unchanged","idempotent");
   assert((await a.saveRepositoryFormal({...input(2,1),slot:{...slot(1),predictionText:"different"}})).status==="blocked","protect original");
   assert((await a.saveRepositoryFormal(input(2,8))).status==="blocked"&&(await a.saveRepositoryFormal(input(2,9))).status==="blocked","pending and tombstone");
   assert((await a.saveRepositoryFormal({...input(2,2),deadlineMs:Date.now()-1})).status==="blocked","deadline");
   assert((await a.saveRepositoryFormal({...input(2,2),authorize:()=>false})).status==="blocked","independent guard");
   out=await a.appendRepositoryReference(2,ref(1));assert(out.status==="saved"&&out.revision===3,"ref");
   assert((await a.appendRepositoryReference(3,ref(1))).status==="unchanged","ref duplicate");
   s=await a.readRepositorySnapshot();assert(s.references.length===3&&eq(s.slots[key(1)],slot(1))&&eq(s.results[key(1)],result(1)),"isolation");
   // Inject a failure after the formal row request was enqueued, before result write.
   const put=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(...args){if(this.name==="results")throw new DOMException("TEST_ONLY quota","QuotaExceededError");return put.apply(this,args);};
   try{await rejects(()=>a.saveRepositoryFormal(input(3,2)),/QuotaExceededError/);}finally{IDBObjectStore.prototype.put=put;}
   assert(eq(await a.readRepositorySnapshot(),s),"pair rollback");
   out=await a.saveRepositoryFormal(input(3,2));assert(out.status==="saved"&&out.revision===4,"retry");
   out=await a.saveRepositoryResult(4,key(2),{...result(2),investment:200});assert(out.status==="saved"&&out.revision===5,"result only");
   assert((await a.clearRepositorySlot(5,target(2),false)).status==="blocked","explicit clear required");
   out=await a.clearRepositorySlot(5,target(2),true);assert(out.status==="saved"&&out.revision===6,"clear");
   s=await a.readRepositorySnapshot();assert(s.slots[key(2)].predictionText===""&&s.results[key(2)].investment===200&&s.references.length===3,"tombstone and preservation");
   assert((await a.saveRepositoryFormal(input(6,2))).status==="blocked","no resurrection");
   const pair=await Promise.all([a.appendRepositoryReference(6,ref(3)),a.appendRepositoryReference(6,ref(4))]);
   assert(pair.filter(x=>x.status==="saved").length===1&&pair.filter(x=>x.reason==="REVISION_CONFLICT").length===1,"parallel stale");
   assert(JSON.stringify(Object.entries(localStorage).sort())===legacy,"legacy or boat changed");
   return {revision:(await a.readRepositorySnapshot()).revision,checks:18};
 });
 assert.equal(report.revision,7);
 console.log("STEP05_D02_REPOSITORY_PASS",JSON.stringify(report));
}finally{await ctx.close();await browser.close();}
