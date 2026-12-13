import assert from "node:assert/strict";
import {chromium} from "playwright";
const base=process.env.WEB_TEST_ROOT??"http://127.0.0.1:4173/keirin-datalavo/";
const browser=await chromium.launch({headless:true});
const flag="kurari-data-labo-prediction-retention-enabled-v1",journal="kurari-data-labo-prediction-retention-journal-v1";
const key="prediction-slot:2020-01-01:test_only:1";
const row={raceKey:key,date:"2020-01-01",venue:"TEST_ONLY",raceNumber:1,saveState:"validated",predictionText:"TEST_ONLY untouched"};
const seed={"kurari-data-labo-prediction-slots":JSON.stringify({[key]:row}),"kurari-data-labo-prediction-results":JSON.stringify({[key]:{...row,investment:100}}),"kurari:prediction-reference-archive:v1":JSON.stringify([{raceKey:key,date:row.date,venue:row.venue,raceNumber:1,raw:"TEST_ONLY history",kind:"reference",savedAt:"2020-01-01T00:00:00Z",reasons:[]}]),"kurari-boat-data-labo-prediction-records":"TEST_ONLY boat"};
try {
  for(const pending of [false,true]){
    const ctx=await browser.newContext();
    const page=await ctx.newPage();
    await page.addInitScript(({seed,flag,journal,pending})=>{
      if(sessionStorage.getItem("TEST_ONLY_seeded"))return;
      for(const [k,v] of Object.entries(seed))localStorage.setItem(k,v);
      localStorage.setItem(flag,"true");
      if(pending)localStorage.setItem(journal,"TEST_ONLY unresolved journal");
      sessionStorage.setItem("TEST_ONLY_seeded","yes");
      sessionStorage.setItem("kurari-data-labo-unsaved-prediction-draft",JSON.stringify({raceKey:"TEST_ONLY other",date:"2020-01-01",text:"TEST_ONLY draft"}));
    },{seed,flag,journal,pending});
    await page.goto(base+"#prediction-page");
    await page.waitForFunction(k=>localStorage.getItem(k)===null,flag,{timeout:30000});
    await page.evaluate(()=>{window.dispatchEvent(new Event("focus"));window.dispatchEvent(new Event("pageshow"));});
    const second=await ctx.newPage();await second.goto(base+"#review-page");
    for(const p of [page,second]){
      const actual=await p.evaluate(keys=>Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)])),Object.keys(seed));
      assert.deepEqual(actual,seed);
      assert.equal(await p.evaluate(k=>localStorage.getItem(k),journal),pending?"TEST_ONLY unresolved journal":null);
    }
    assert.match(await page.evaluate(()=>sessionStorage.getItem("kurari-data-labo-unsaved-prediction-draft")),/TEST_ONLY draft/);
    await ctx.close();
  }
  console.log("STEP05_C01_BROWSER_PASS=2");
}finally{await browser.close();}
