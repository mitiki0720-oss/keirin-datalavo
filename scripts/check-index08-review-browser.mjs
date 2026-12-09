import assert from "node:assert/strict";
import { chromium } from "playwright";
const browser=await chromium.launch({headless:true});
const root="http://127.0.0.1:4173";
let passed=0;
try{
 for(const width of [1440,390]){
  for(const mode of ["baseline","404","invalid","network"]){
   const context=await browser.newContext({viewport:{width,height:900}});
   const page=await context.newPage();
   const errors=[];page.on("pageerror",e=>errors.push(e.message));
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
   assert.deepEqual(errors,[]);
   await context.close();passed++;console.log("PASS",width,mode);
  }
 }
}finally{await browser.close();}
console.log("INDEX08_BROWSER_CASES_PASS="+passed);
