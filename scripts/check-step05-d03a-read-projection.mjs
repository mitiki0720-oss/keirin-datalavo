import assert from "node:assert/strict";
import {chromium} from "playwright";
import {build} from "esbuild";
const bundle=await build({stdin:{contents:`
import {seedTestRepository} from "./src/lib/predictionIndexedDbRepository";
import {readTestRepositoryProjection} from "./src/lib/predictionRepositoryReadBridge";
import {assertPredictionProjectionMatches} from "./src/lib/predictionReadProjection";
import {visiblePredictionRecords,visiblePredictionResults,isPredictionSlotCleared} from "./src/lib/predictionSlotSave";
import {readPredictionReferenceArchive,mergePredictionAnalysisSections} from "./src/lib/predictionReferenceArchive";
Object.assign(window,{qa:{seedTestRepository,readTestRepositoryProjection,assertPredictionProjectionMatches,visiblePredictionRecords,visiblePredictionResults,isPredictionSlotCleared,readPredictionReferenceArchive,mergePredictionAnalysisSections}});`,resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"browser",format:"iife",write:false});
const browser=await chromium.launch({headless:true});
const ctx=await browser.newContext(),page=await ctx.newPage();
const url=new URL("idb-read-projection-test-only.html",process.env.WEB_TEST_ROOT??"http://127.0.0.1:4173/keirin-datalavo/").href;
try{
 await page.route(url,r=>r.fulfill({contentType:"text/html",body:"<html><body>TEST_ONLY</body></html>"}));
 await page.goto(url);await page.addScriptTag({content:bundle.outputFiles[0].text});
 const report=await page.evaluate(async()=>{
  const q=window.qa,assert=(ok,msg)=>{if(!ok)throw Error(msg);},eq=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
  const sk="kurari-data-labo-prediction-slots",rk="kurari-data-labo-prediction-results",ref="kurari:prediction-reference-archive:v1",journal="kurari-data-labo-prediction-retention-journal-v1";
  const date="2026-12-12",venue="TEST_ONLY",target=n=>({date,venue,raceNumber:n,raceKey:"race:"+n});
  const text=n=>"【TEST_ONLY "+n+"R】\r\n登録番号: 000123\r\nnumericInput: [] 🚲  ";
  const slot=n=>({...target(n),predictionText:text(n),saveState:"validated",predictionJson:{unknown:[n,null]}});
  const record=(n,raw=text(n),savedAt="2026-12-12T01:00:00Z")=>({...target(n),raw,kind:"reference",savedAt,reasons:["TEST_ONLY"]});
  const slots={"race:1":slot(1),"race:2":{...slot(2),saveState:"pending"},"race:3":{...slot(3),predictionText:"",predictionJson:null,predictionClearedAt:"2026-12-12T00:00:00Z"}};
  const results={"race:1":{...target(1),investment:100,hitStatus:"pending"},"race:2":{...target(2),investment:200,hitStatus:"pending"}};
  const references=[record(1),record(4,"OLD"),record(4,text(4),"2026-12-12T02:00:00Z"),record(4,text(4),"2026-12-12T02:00:00Z")];
  localStorage.setItem(sk,JSON.stringify(slots));localStorage.setItem(rk,JSON.stringify(results));localStorage.setItem(ref,JSON.stringify(references));
  localStorage.setItem("kurari-boat-data-labo-private","sentinel");
  const before=JSON.stringify(Object.entries(localStorage).sort());
  const seeded=await q.seedTestRepository({slots,results,references});assert(seeded.status==="saved","seed");
  const {source,revision}=await q.readTestRepositoryProjection();assert(revision===1,"revision");
  q.assertPredictionProjectionMatches(localStorage,source);
  function view(s){
    const formal=q.visiblePredictionRecords(JSON.parse(s.getItem(sk)),s),result=q.visiblePredictionResults(JSON.parse(s.getItem(rk)),s);
    const refs=q.readPredictionReferenceArchive(s);
    const normal=Object.values(formal).filter(v=>!q.isPredictionSlotCleared(v)).map(v=>({raceNumber:v.raceNumber,text:v.predictionText}));
    const merged=q.mergePredictionAnalysisSections(normal,refs,date,venue);
    const txt=merged.map(x=>"■ "+venue+" "+x.raceNumber+"R\n"+x.text).join("\n\n");
    return {formal,result,refs,merged,txt};
  }
  const old=view(localStorage),next=view(source);
  assert(eq(old,next),"projection / guards / merged TXT parity");
  assert(next.merged.map(x=>x.raceNumber).join(",")==="1,4","formal precedence and latest reference");
  assert(next.refs.length===4&&next.txt.includes(text(1))&&next.txt.includes(text(4))&&!next.txt.includes("OLD"),"history and original");
  assert(!Object.hasOwn(next.result,"race:2"),"pending result protected");
  localStorage.setItem(journal,"TEST_ONLY");let blocked=false;try{q.assertPredictionProjectionMatches(localStorage,source);}catch{blocked=true;}assert(blocked,"journal");localStorage.removeItem(journal);
  localStorage.setItem(ref,"[]");blocked=false;try{q.assertPredictionProjectionMatches(localStorage,source);}catch{blocked=true;}assert(blocked,"changed legacy");localStorage.setItem(ref,JSON.stringify(references));
  assert(JSON.stringify(Object.entries(localStorage).sort())===before,"legacy changed");
  return {revision,formal:Object.keys(next.formal).length,references:next.refs.length,exportRaces:next.merged.length,txtBytes:new TextEncoder().encode(next.txt).length};
 });
 assert.equal(report.exportRaces,2);
 console.log("STEP05_D03A_READ_PROJECTION_PASS",JSON.stringify(report));
}finally{await ctx.close();await browser.close();}
