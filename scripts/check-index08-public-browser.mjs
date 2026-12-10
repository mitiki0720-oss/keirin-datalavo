import assert from "node:assert/strict";
import { chromium } from "playwright";
const browser=await chromium.launch({headless:true});
const root="https://mitiki0720-oss.github.io/keirin-datalavo";
let passed=0;
try{
 for(const width of [1440,390]){
  for(const mode of ["baseline","404","invalid","network"]){
   const context=await browser.newContext({viewport:{width,height:900}});
   const page=await context.newPage();
   const errors=[];page.on("pageerror",e=>errors.push(e.message));
   const blocked=[]; await context.route("**/*",route=>{const m=route.request().method();if(m!=="GET"&&m!=="HEAD"){blocked.push(m);return route.abort();}return route.continue();});
   const requests=[];page.on("request",r=>{if(r.url().includes("/data/index08-research/"))requests.push(r.method());});
   if(mode!=="baseline")await page.route("**/data/index08-research/review-baseline.json",r=>mode==="404"?r.fulfill({status:404,body:""}):mode==="network"?r.abort():r.fulfill({contentType:"application/json",body:'{"forwardValidR":200}'}));
   await page.goto(root+"/#review-page");
   const panel=page.getByTestId("index08-review");
   const state=mode==="baseline"?"baseline":mode==="invalid"?"invalid":"unavailable";
   await panel.locator("tbody tr").first().waitFor();
   await page.waitForFunction(expected=>document.querySelector('[data-testid="index08-review"]')?.getAttribute("data-state")===expected,state);
   assert.equal(await panel.getByTestId("index08-valid").textContent(),mode==="baseline"?"0 / 200":"—");
   assert.equal(await panel.getByTestId("index08-days").textContent(),mode==="baseline"?"0 / 20":"—");
   assert.equal(await panel.getByTestId("index08-adoptions").textContent(),mode==="baseline"?"0件":"—");
   assert.equal(await panel.locator("tbody tr").count(),5);
   assert.equal(await panel.locator("tbody td").count(),20);
   const expected=mode==="baseline"?"未評価":mode==="invalid"?"データ不適合":"取得不能";
   assert((await panel.locator("tbody td").allTextContents()).every(x=>x===expected));
   assert((await panel.textContent()).includes("実レース研究 HOLD"));
   assert(requests.length>0&&requests.every(x=>x==="GET"));
   assert(await panel.evaluate(el=>el.getBoundingClientRect().left>=0&&el.getBoundingClientRect().right<=innerWidth+1));
   assert(await panel.locator(".index08-review-table-wrap").evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1));
   assert.equal(await page.getByText("実購入成績",{exact:true}).count(),1);
   assert.equal(await page.getByText("影目の効果",{exact:true}).count(),1);
   // Copy controls are conditional on venue selection; current output is exercised by native fixtures.
   assert.equal(await page.getByText("SEARCH & FILTER",{exact:true}).count(),1);
   await page.getByPlaceholder("例：別府 / 熊本 / 豊橋").fill("TEST_ONLY_NO_VENUE");
   assert.equal(await panel.getAttribute("data-state"),state);
   await page.getByPlaceholder("例：別府 / 熊本 / 豊橋").fill("");
   assert.equal(await panel.locator(".index08-review-table-wrap").evaluate(el=>getComputedStyle(el).overflowX),"auto");
   assert.deepEqual(errors,[]);

   const detail=page.getByTestId("index08-breakdown");
   await detail.waitFor();
   assert.equal(await detail.getAttribute("data-state"),state);
   assert.equal(await detail.getByTestId("index08-detail-total").textContent(),"未確認");
   assert.equal(await detail.getByTestId("index08-detail-hold").textContent(),"未確認");
   assert.equal(await detail.getByTestId("index08-detail-valid").textContent(),mode==="baseline"?"0":"未確認");
   const dim=detail.getByTestId("index08-detail-dimension"), mod=detail.getByTestId("index08-detail-model");
   for(const d of ["venue","race","day","grade","history"]){
    await dim.selectOption(d);
    for(const m of ["STAGE_WIN1","INTERACT","PL_SCORE","STAGE_SCORE","FIXED05"]){
     await mod.selectOption(m);
     assert((await detail.locator("caption").textContent()).includes(m));
     const rows=detail.getByTestId("index08-detail-group-row");
     assert.equal(await rows.count(),d==="grade"?4:d==="history"?3:0);
     if(d==="grade"||d==="history"){
      assert((await detail.getByTestId("index08-detail-group-valid").allTextContents()).every(t=>t===(mode==="baseline"?"0":"未確認")));
      assert((await detail.getByTestId("index08-detail-metric").allTextContents()).every(t=>t===expected));
     } else assert.equal(await detail.getByTestId("index08-detail-empty").count(),1);
     assert.equal(await panel.getByTestId("index08-valid").textContent(),mode==="baseline"?"0 / 200":"—");
    }
    assert(await detail.evaluate(el=>el.getBoundingClientRect().left>=0&&el.getBoundingClientRect().right<=innerWidth+1));
    assert(await detail.locator(".index08-review-table-wrap").evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1));
   }
   await dim.selectOption("race");
   assert.equal(await detail.getByTestId("index08-detail-races").count(),1);
   assert.equal(await detail.getByTestId("index08-detail-empty").count(),1);
   assert.deepEqual(errors,[]);
   if(mode==="baseline"){
    await page.goto(root+"/#prediction-page");
    await panel.waitFor({state:"detached"});
    assert.equal(await panel.count(),0);
    assert.equal(await detail.count(),0);
    await page.goto(root+"/#review-page");
    await panel.waitFor();
    await page.waitForFunction(()=>document.querySelector('[data-testid="index08-review"]')?.getAttribute("data-state")==="baseline");
    assert.deepEqual(errors,[]);
   }
   assert.deepEqual(blocked,[],"no write network requests");
   await context.close();passed++;console.log("PASS",width,mode);
  }
 }
}finally{await browser.close();}
console.log("INDEX08_BROWSER_CASES_PASS="+passed);
console.log("INDEX08_DETAIL_DIMENSION_MODEL_CASES_PASS="+passed*25);
