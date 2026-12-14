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
  // Native built app: verify initial cleanup, focus/resume and real JST boundary.
  const weatherCtx=await browser.newContext();
  try{
    const page=await weatherCtx.newPage();
    const before=new Date("2026-12-14T01:59:50+09:00");
    await page.clock.install({time:new Date(before.getTime()-1000)});await page.clock.pauseAt(before);
    await page.addInitScript(({seed,at})=>{
      if(sessionStorage.getItem('TEST_ONLY_weather_seeded'))return;
      sessionStorage.setItem('TEST_ONLY_weather_seeded','yes');
      for(const [k,v] of Object.entries(seed))localStorage.setItem(k,v);
      const fixture=JSON.stringify({fetchedAt:at,data:{weather:"TEST_ONLY"}});
      for(const [d,t] of [["2026-12-12","10:00"],["2026-12-13","10:00"],["2026-12-14","10:00"],["current","current"]])sessionStorage.setItem("kurari-weather-v2:TEST_ONLY::"+d+"::"+t,fixture);
      sessionStorage.setItem("kurari-weather-v2:TEST_ONLY::2026-12-12::11:00","broken");
      sessionStorage.setItem("kurari-data-labo-unsaved-prediction-draft","TEST_ONLY draft");
    },{seed,at:before.getTime()});
    await page.goto(base+"#prediction-page");
    const keys=()=>page.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith("kurari-weather-v2:TEST_ONLY::")).sort());
    assert.equal(await page.evaluate(()=>sessionStorage.getItem("kurari-weather-v2:TEST_ONLY::2026-12-12::10:00")),null);
    assert.deepEqual(await keys(),["kurari-weather-v2:TEST_ONLY::2026-12-12::11:00","kurari-weather-v2:TEST_ONLY::2026-12-13::10:00","kurari-weather-v2:TEST_ONLY::current::current"]);
    // App reloads at 02:00. Wait for its actual navigation before inspecting.
    const reloaded=page.waitForEvent("framenavigated",{predicate:frame=>frame===page.mainFrame(),timeout:30000});
    await page.clock.fastForward(10000);
    await reloaded;
    await page.waitForLoadState("load");
    assert.equal(await page.evaluate(()=>sessionStorage.getItem("kurari-weather-v2:TEST_ONLY::2026-12-13::10:00")),null);
    assert.deepEqual(await keys(),["kurari-weather-v2:TEST_ONLY::2026-12-12::11:00"]);
    assert.deepEqual(await page.evaluate(keys=>Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)])),Object.keys(seed)),seed);
    assert.equal(await page.evaluate(()=>sessionStorage.getItem("kurari-data-labo-unsaved-prediction-draft")),"TEST_ONLY draft");
    console.log("STEP05_G04_WEATHER_DAY_PASS");
  }finally{await weatherCtx.close();}
  console.log("STEP05_C01_BROWSER_PASS=2");
}finally{await browser.close();}
