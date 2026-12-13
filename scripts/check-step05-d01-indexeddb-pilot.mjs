import assert from "node:assert/strict";
import {chromium} from "playwright";
import {build} from "esbuild";
const bundle=await build({stdin:{contents:'import * as api from "./src/lib/predictionIndexedDbPilot"; Object.assign(window,{pilot:api});',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"browser",format:"iife",write:false});
const browser=await chromium.launch({headless:true});
const base=process.env.WEB_TEST_ROOT??"http://127.0.0.1:4173/keirin-datalavo/";
const ctx=await browser.newContext(),page=await ctx.newPage();
const target=new URL("idb-pilot-test-only.html",base).href;
try{
 await page.route(target,r=>r.fulfill({contentType:"text/html",body:"<html><body>TEST_ONLY</body></html>"}));
 await page.goto(target);await page.addScriptTag({content:bundle.outputFiles[0].text});
 const report=await page.evaluate(async()=>{
   const {copyPredictionPilot:copy,PILOT_DB:name}=window.pilot;
   const sk="kurari-data-labo-prediction-slots",rk="kurari-data-labo-prediction-results",ref="kurari:prediction-reference-archive:v1",flag="kurari-data-labo-prediction-retention-enabled-v1",journal="kurari-data-labo-prediction-retention-journal-v1",boat="kurari-boat-data-labo-private";
   const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
   const rejects=async(fn,pattern)=>{try{await fn();}catch(e){assert(pattern.test(String(e)),"unexpected "+e);return;}throw Error("expected rejection");};
   const open=()=>new Promise((resolve,reject)=>{const r=indexedDB.open(name,1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
   const read=async(store,generation)=>{const db=await open();try{return await new Promise((resolve,reject)=>{const tx=db.transaction(store,"readonly"),s=tx.objectStore(store),r=store==="meta"?s.get(generation):s.index("generation").getAll(generation);tx.oncomplete=()=>resolve(r.result);tx.onabort=()=>reject(tx.error);});}finally{db.close();}};
   const raw="\ufeff登録番号: 000123\r\nNC1: []\r\n🚴‍♀️  \ud800";
   const slots=' { "race-a": '+JSON.stringify({predictionText:raw,saveState:"pending",predictionJson:{unknown:[1,null]}})+', "clear": {"predictionText":"","predictionClearedAt":"TEST_ONLY"}, "unknown": null } ';
   const results=JSON.stringify({"race-a":{investment:100,resultOrder:"1-2-3",unknown:true}});
   const hist=JSON.stringify([{raw,kind:"reference",savedAt:"a"},{raw,kind:"reference",savedAt:"a"},{raw:"other",kind:"raw-draft"},null]);
   localStorage.setItem(sk,slots);localStorage.setItem(rk,results);localStorage.setItem(ref,hist);localStorage.setItem(boat,"TEST_ONLY boat");
   const original=JSON.stringify(Object.entries(localStorage).sort()),a=await copy(localStorage);
   assert(a.status==="COPY_VERIFIED"&&a.counts.join(",")==="3,1,4"&&!a.reused&&a.deletableCount===0,"copy");
   assert(JSON.stringify(Object.entries(localStorage).sort())===original,"legacy changed");
   const meta=await read("meta",a.generation),refs=await read("referenceHistory",a.generation),formal=await read("formalSlots",a.generation);
   assert(meta.state==="SNAPSHOT_COPIED"&&JSON.stringify(meta.source)===JSON.stringify([slots,results,hist]),"exact source");
   assert(refs.length===4&&refs[0].value.raw===raw&&refs[1].value.raw===raw&&refs[3].value===null,"history");
   assert(formal.find(x=>x.id==="race-a").value.predictionText===raw,"raw");
   const b=await copy(localStorage);assert(b.reused&&a.generation===b.generation,"retry");
   // Native shared lock serializes two same-generation requests.
   const pair=await Promise.all([copy(localStorage),copy(localStorage)]);assert(pair.every(x=>x.reused),"concurrent retry");
   localStorage.setItem(flag,"true");await rejects(()=>copy(localStorage),/LEGACY_RETENTION/);localStorage.removeItem(flag);
   localStorage.setItem(journal,"bad");await rejects(()=>copy(localStorage),/LEGACY_RETENTION/);localStorage.removeItem(journal);
   localStorage.setItem(sk,"broken");await rejects(()=>copy(localStorage),/SyntaxError/);localStorage.setItem(sk,slots);
   // A change during asynchronous fingerprint/readback cannot be reported as current.
   let reads=0;await rejects(()=>copy({getItem(k){if(k===sk&&++reads===2)return "changed";return localStorage.getItem(k);}}),/SOURCE_CHANGED/);
   // Native transaction abort on a simulated quota failure after requests were enqueued.
   const source=new Map([[sk,JSON.stringify({fresh:{predictionText:"new"}})],[rk,"{}"],[ref,"[]"]]);
   const reader={getItem:k=>source.get(k)??null};
   const add=IDBObjectStore.prototype.add;let writes=0;
   IDBObjectStore.prototype.add=function(...args){if(++writes===2)throw new DOMException("TEST_ONLY quota","QuotaExceededError");return add.apply(this,args);};
   try{await rejects(()=>copy(reader),/QuotaExceededError/);}finally{IDBObjectStore.prototype.add=add;}
   const recovered=await copy(reader);assert(!recovered.reused&&recovered.counts[0]===1,"atomic retry");
   const empty=await copy({getItem:()=>null}),explicit=await copy({getItem:k=>k===ref?"[]":k===sk||k===rk?"{}":null});
   assert(empty.generation!==explicit.generation,"absence distinction");
   assert((await read("meta",empty.generation)).source.every(v=>v===null),"null source");
   // Tamper with pilot copy only; retry must fail rather than overwrite it.
   const db=await open();await new Promise((resolve,reject)=>{const tx=db.transaction("formalSlots","readwrite");tx.objectStore("formalSlots").put({...formal[0],value:"tampered"});tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();
   await rejects(()=>copy(localStorage),/IDB_READBACK_MISMATCH/);
   // Large synthetic source is memory-backed because localStorage itself cannot hold this size.
   const largeText="競".repeat(32768),large={};
   for(let i=0;i<300;i++)large["race-"+i]={predictionText:largeText,predictionJson:{numericInput:[i]},date:"2026-12-12"};
   const largeRaw=JSON.stringify(large),stress=await copy({getItem:k=>k===sk?largeRaw:null});
   assert(stress.counts[0]===300&&stress.sourceValueBytes>=300*65536,"stress copy");
   assert(JSON.stringify(Object.entries(localStorage).sort())===original,"source or boat changed");
   return {cases:10,stressRecords:stress.counts[0],stressValueBytes:stress.sourceValueBytes};
 });
 console.log("STEP05_D01_PILOT_PASS",JSON.stringify(report));
}finally{await ctx.close();await browser.close();}
