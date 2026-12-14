import assert from "node:assert/strict";
import {chromium} from "playwright";
import {build} from "esbuild";
import {mkdir,readFile} from "node:fs/promises";
import {setTimeout as sleep} from "node:timers/promises";
const base=process.env.WEB_TEST_ROOT??"http://127.0.0.1:4173/keirin-datalavo/";
const origin=new URL(base).origin;
const browser=await chromium.launch({headless:true});
const bundle=await build({stdin:{contents:'export * from "./src/lib/numericPrediction";',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"node",format:"esm",write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
// Synthetic Review fixtures must follow the app's JST 02:00 boundary, not calendar midnight.
const date=new Date(Date.now()+7*3600000).toISOString().slice(0,10);
const replayFeed=JSON.parse(await readFile("public/data/races/today.generated.json","utf8"));
assert.match(replayFeed.date,/^\d{4}-\d{2}-\d{2}$/);
const replayClock=new Date(replayFeed.date+"T23:59:59+09:00");
const raceId="99"+date.replaceAll("-","")+"010001";
const riders=Array.from({length:7},(_,i)=>({carNo:String(i+1),registrationNo:String(i+1).padStart(6,"0"),score:String(80+i),supplementarySource:{name:"kdreams:racedetail",fetchedAt:date+"T00:00:00+09:00",url:"https://keirin.kdreams.jp/test/racedetail/"+raceId+"/"}}));
const comparison=api.numericFromMaterial({date,start:"23:59",raceId,riders});
assert.equal(comparison.status,"AVAILABLE");
const combo=comparison.top[0].combination;
const raw=[`【${date} TEST_ONLY 1R】`,`date: ${date}`,"venue: TEST_ONLY","race: 1R","raceSelectGrade: A","purchaseDecision: BUY","purchasePoints: 1","investmentYen: 100","【出走表】","TEST_ONLY","【並び】","TEST_ONLY","【展開】","TEST_ONLY","【買い目】",`01 | 3連単 | ${combo} | TEST_ONLY`,"【影目】","02 | 3連単 | 1-2-3 | TEST_ONLY","【設計メモ】","projectRuleVersion: v1.2","analysisStatus: COMPLETE","analysisTimeClass: PRE_START","evaluationEligibility: PRE_ELIGIBLE","analysisGrade: A","DB_ACCESS: DB_READ_OK","oddsQuality: UNAVAILABLE","weatherApplicability: UNKNOWN","predictionStatus: READY","candidateCount: 2","reasonCodes: TEST_ONLY",...api.numericMemoLines(comparison)].join("\n");
const finish=[...combo.split("-"),...riders.map(r=>r.carNo).filter(c=>!combo.split("-").includes(c))].map((c,i)=>({rank:String(i+1),carNo:c,name:"TEST_ONLY",registrationNo:riders.find(r=>r.carNo===c).registrationNo,status:""}));
// Wait on the runner clock, not an async in-page predicate or the frozen fixture clock.
// Return the exact clipboard read that satisfied the condition, avoiding a second read race.
async function waitForClipboardText(page, marker, timeout=20000){
 const deadline=Date.now()+timeout;
 let value="";
 do{
  value=await page.evaluate(()=>navigator.clipboard.readText());
  if(value.includes(marker))return value;
  await sleep(100);
 }while(Date.now()<deadline);
 assert.fail("Clipboard did not contain "+marker+"; last value="+JSON.stringify(value.slice(0,400)));
}
let passed=0;
const shot=async(page,name)=>{if(process.env.WEB_TEST_SHOTS){await mkdir(process.env.WEB_TEST_SHOTS,{recursive:true});await page.screenshot({path:process.env.WEB_TEST_SHOTS+"/"+name+".png",fullPage:false});}};
try{
 for(const width of [1920,1440,1024]){
  const ctx=await browser.newContext({viewport:{width,height:900},permissions:["clipboard-read","clipboard-write"]});
  const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
  // Checked-in actual feed replay: keep its real date and source timestamps.
  await page.clock.setFixedTime(replayClock);
  await page.goto(base+"#prediction-page");
  // The visible copy control is the authoritative output (the old detailed textarea can be hidden).
  const single=page.getByRole("button",{name:/^\d+Rの素材をコピー$/}).first();
  await single.waitFor({timeout:60000});await single.click({timeout:60000});
  await page.waitForFunction(async()=> (await navigator.clipboard.readText()).includes("予想実行依頼｜WEB改善 STEP1"),{},{timeout:20000});
  const copied=await page.evaluate(()=>navigator.clipboard.readText());
  assert.match(copied,/締切・発走・結果確定を理由に対象Rを省略したり、分析を中止したりしない/);
  assert.match(copied,/第3方式：数値比較/);
  const batch=page.getByRole("button",{name:/^\d+R〜\d+Rをコピー$/}).first();
  await batch.click({timeout:30000});
  await page.waitForFunction(async()=> (await navigator.clipboard.readText()).includes("予想実行依頼｜WEB改善 STEP1")&& (await navigator.clipboard.readText()).includes("[N. 数値比較素材]"),{},{timeout:20000});
  const draft=page.getByPlaceholder(/ここにGPTの予想文を貼り付け/);
  await draft.fill(raw);
  const preview=page.locator('[aria-label="3方式の予想プレビュー"]');
  await preview.waitFor();assert.match(await preview.innerText(),/買い目/);assert.match(await preview.innerText(),/影目/);assert.match(await preview.innerText(),/数値比較/);
  assert.match(await preview.innerText(),/10組/);
  assert(await preview.evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1));
  // The HOLD/reference path must persist exact text separately without downloading or writing a formal slot.
  const targetText=await page.getByText("対象レース",{exact:true}).last().locator("..").innerText();
  const match=targetText.match(/([^\n]+) (\d+)R/);
  assert(match,"selected race label unavailable: "+targetText);
  const selectedDate=replayFeed.date;
  const reference=[`【${selectedDate} ${match[1]} ${match[2]}R】`,`date: ${selectedDate}`,`venue: ${match[1]}`,`race: ${match[2]}R`,"raceSelectGrade: C","purchaseDecision: SKIP","purchasePoints: 0","investmentYen: 0","【出走表】","TEST_ONLY","【並び】","TEST_ONLY","【展開】","■参考分析（購入・正式成績対象外）","参考本線候補: 1-2-3","参考別展開候補: 3-2-1","TEST_ONLY","【買い目】","なし","【影目】","なし","【設計メモ】","projectRuleVersion: v1.3","analysisStatus: PARTIAL","analysisTimeClass: POST_START_REFERENCE","evaluationEligibility: REFERENCE_ONLY","analysisGrade: C","DB_ACCESS: DB_PARTIAL","oddsQuality: ASOF_UNVERIFIED","weatherApplicability: UNKNOWN","predictionStatus: HOLD","candidateCount: 0","reasonCodes: TEST_ONLY","purchaseFinalizedAt: null"].join("\n");
  const longReference=reference+"\n■QA\n"+JSON.stringify({longToken:"X".repeat(12000),numericTop:comparison.top});
  await draft.fill(longReference);
  const layout=page.getByLabel("予想入力レイアウト",{exact:true});
  const geometry=()=>layout.evaluate(el=>{const a=el.querySelector('[aria-label="GPT貼り付け用素材パネル"]'),b=el.querySelector('[aria-label="GPT予想貼り付けパネル"]'),t=b.querySelector("textarea");return {left:a.getBoundingClientRect().width,right:b.getBoundingClientRect().width,x:b.getBoundingClientRect().x,editor:t.getBoundingClientRect().width,height:t.getBoundingClientRect().height,section:el.getBoundingClientRect().width,overflow:el.scrollWidth-el.clientWidth,edge:b.getBoundingClientRect().right,viewport:innerWidth};});
  const before=await geometry();
  const assertStable=async()=>{const after=await geometry();for(const k of ["left","right","x","editor","height","section"])assert.ok(Math.abs(after[k]-before[k])<=1,"layout changed "+width+" "+k+": "+before[k]+" -> "+after[k]);assert.ok(after.overflow<=1&&after.edge<=after.viewport+1,JSON.stringify(after));};
  assert.match(await preview.innerText(),/参考本線（非購入）/);
  assert.match(await preview.innerText(),/参考別展開（非購入）/);
  assert.match(await preview.innerText(),/1-2-3/);
  assert.match(await preview.innerText(),/3-2-1/);
  const formalBefore=await page.evaluate(()=>localStorage.getItem("kurari-data-labo-prediction-slots"));
  let autoDownloads=0; const onDownload=()=>{autoDownloads++;};page.on("download",onDownload);
  await page.getByRole("button",{name:"判定・保存",exact:true}).click();
  await page.getByRole("status").filter({hasText:"NOT_FORMAL_STATISTICS"}).waitFor({timeout:30000});
  assert.equal(await draft.inputValue(),longReference);
  assert.equal(autoDownloads,0);
  await assertStable();
  const history=page.getByLabel("参考保存原本",{exact:true});
  await history.locator("summary").first().click();await assertStable();
  await history.locator("summary").first().click();
  await shot(page,"prediction-long-saved-"+width);
  assert.match(await page.getByRole("status").filter({hasText:"NOT_FORMAL_STATISTICS"}).innerText(),/Web内に保存しました/);
  const archive=await page.evaluate(()=>JSON.parse(localStorage.getItem("kurari:prediction-reference-archive:v1")||"[]"));
  assert.equal(archive.length,1);assert.equal(archive[0].raw,longReference);assert.equal(archive[0].kind,"reference");
  assert.equal(await page.evaluate(()=>localStorage.getItem("kurari-data-labo-prediction-slots")),formalBefore);
  page.off("download",onDownload);
  const manualDownload=page.waitForEvent("download",{timeout:10000});
  await page.getByRole("button",{name:"貼付原文TXT（未検証）",exact:true}).click();
  const manualFile=await manualDownload;
  assert.equal(await readFile(await manualFile.path(),"utf8"),longReference);
  assert.match(manualFile.suggestedFilename(),/raw-draft/);
  assert.equal(await draft.inputValue(),longReference);
  console.log("PASS reference archive saved, formal slots unchanged, explicit raw TXT only",width);
  await page.reload();
  await page.getByLabel("参考保存原本",{exact:true}).waitFor({timeout:60000});
  assert.match(await page.getByLabel("参考保存原本",{exact:true}).innerText(),/1件/);
  assert.match(await preview.innerText(),/参考保存済み・正式成績外/);
  assert.equal(await draft.inputValue(),longReference,"reference original must be restored in the textarea after reload");
  await assertStable();console.log("PASS prediction width stable after save, history expansion, reload",width);
  await page.goto(base+"#review-page");
  await page.getByLabel("参考保存原本（正式成績外）",{exact:true}).waitFor({timeout:30000});
  assert.match(await page.getByLabel("参考保存原本（正式成績外）",{exact:true}).textContent(),/1件/);
  await page.getByLabel("数値予想成績",{exact:true}).waitFor({timeout:30000});
  assert.equal(await page.getByText("KURARI INDEX08 独立研究",{exact:true}).count(),0);
  assert.equal(await page.getByText("会場別・R別 研究評価",{exact:true}).count(),0);
  assert.equal(await page.getByText("実購入成績",{exact:true}).count(),1);
  assert.equal(await page.getByText("影目の効果",{exact:true}).count(),1);
  await page.locator('[aria-label="影目仮想成績"]').first().waitFor();
  await page.locator('[aria-label="数値仮想成績"]').first().waitFor();
  await page.locator('[aria-label="会場別予想収支"]').first().waitFor({timeout:60000});
  assert(await page.locator('[aria-label="会場別3方式成績"]').count()>0);
  const cards=page.locator("#review-venue-cards"), exportArea=page.locator("#review-export-material");
  const first=cards.getByRole("button").first();
  await first.click();
  await page.waitForFunction(()=>document.activeElement?.id==="review-export-material");
  await page.waitForFunction(()=>{const r=document.querySelector("#review-export-material").getBoundingClientRect();return r.top>=-1&&r.top<innerHeight/2;});
  assert.match(await exportArea.innerText(),/対象会場/);
  const selected=await exportArea.innerText();
  await exportArea.getByRole("button",{name:"↑ 会場カード一覧に戻る",exact:true}).click();
  await page.waitForFunction(()=>document.activeElement?.id==="review-venue-cards");
  await page.waitForFunction(()=>{const r=document.querySelector("#review-venue-cards").getBoundingClientRect();return r.top>=-1&&r.top<innerHeight/2;});
  assert.equal(await exportArea.innerText(),selected);
  if(await cards.getByRole("button").count()>1){
    await cards.getByRole("button").nth(1).click();
    await page.waitForFunction(()=>document.activeElement?.id==="review-export-material");
    assert.notEqual(await exportArea.innerText(),selected);
  }
  console.log("PASS review export navigation",width);
  await shot(page,"review-pc-"+width);assert.deepEqual(errors,[]);
  await ctx.close();passed++;console.log("PASS desktop",width,"single/batch copy, draft preview, review, venue cards, research hidden");
 }
 // Synthetic high-money fixture: browser-only routing and storage, no production writes.
 const ctx=await browser.newContext({viewport:{width:1024,height:900},locale:"ja-JP"});
 const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.clock.setFixedTime(new Date(date+"T23:59:59+09:00"));
 const key="prediction-slot:"+date+":TEST_ONLY:1";
 const record={raceKey:key,raceId,venue:"TEST_ONLY",date,raceNumber:1,savedAt:new Date().toISOString(),saveState:"validated",predictionText:raw,predictionJson:{tickets:[{index:"01",betType:"3連単",combination:combo},{index:"02",betType:"3連単",combination:"1-2-3"}],betPlan:{status:"structured",purchaseTicketIndices:["01"],shadowTicketIndices:["02"],purchaseDecision:"BUY",declaredPurchasePoints:1,declaredInvestmentYen:100,unitStakeYen:100},numericComparison:{...comparison,sourceStatus:"MATERIAL_MATCHED"}}};
 const result={status:"confirmed",reviewSettlementEligible:true,finishOrder:finish,payout3tan:{betType:"3連単",combination:combo,payout:"1234567"},officialResultSource:"KEIRIN.JP",sourceType:"OFFICIAL"};
 await page.route("**/data/races/today.generated.json*",r=>r.fulfill({json:{date,venues:[{venue:"TEST_ONLY",venueCode:"99",races:[{raceNo:1,time:"23:59",raceOperationStatus:"finished",resultStatus:"confirmed",result,officialResultSource:"KEIRIN.JP",sourceType:"OFFICIAL"}]}]}}));
 await page.route("**/data/races/keirin-jp-results.generated.json*",r=>r.fulfill({json:{date,source:{provider:"KEIRIN.JP"},venues:[]}}));
 await page.route("**/data/predictions/saved-predictions.generated.json*",r=>r.fulfill({json:{records:{[key]:record}}}));
 await page.route("**/data/reviews/index.json*",r=>r.fulfill({json:{dates:[]}}));
 await page.goto(base+"#review-page");
 const money=page.locator('[aria-label="会場別予想収支"]').filter({has:page.locator('[data-review-metric-value="予想払戻"]',{hasText:"1,234,567円"})}).first();
 await money.waitFor({timeout:30000});
 assert.equal(await money.locator('[data-review-metric-value="予想払戻"]').innerText(),"1,234,567円");
 const card=page.locator('[data-review-venue-card="TEST_ONLY"]');
 assert.match(await card.locator('[aria-label="会場別3方式成績"]').innerText(),/1\/1R/);
 const mode=page.getByRole("group",{name:"全会場の予想方式"});
 assert.equal(await card.locator('[aria-label="影目仮想成績"]').count(),0);
 await mode.getByRole("radio",{name:"影目",exact:true}).check();
 assert.equal(await card.locator('[aria-label="会場別予想収支"]').count(),0);
 const shadowMoney=card.locator('[aria-label="影目仮想成績"]'),numericMoney=card.locator('[aria-label="数値仮想成績"]');
 assert.equal(await shadowMoney.locator('[data-review-metric-value="影目仮想投資"]').innerText(),"100円");
 assert.equal(await shadowMoney.locator('[data-review-metric-value="影目仮想払戻"]').innerText(),"0円");
 await mode.getByRole("radio",{name:"数値予想",exact:true}).check();
 assert.equal(await shadowMoney.count(),0);
 assert.equal(await numericMoney.locator('[data-review-metric-value="数値仮想投資"]').innerText(),"1,000円");
 assert.equal(await numericMoney.locator('[data-review-metric-value="数値仮想払戻"]').innerText(),"1,234,567円");
 for(const w of [1024,800]){
  await page.setViewportSize({width:w,height:900});
  for(const el of await card.locator("[data-review-metric-value]").all()){
   assert(await el.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&getComputedStyle(e).textOverflow!=="ellipsis"));
  }
 }
 await mode.getByRole("radio",{name:"買い目",exact:true}).check();
 await money.scrollIntoViewIfNeeded();await shot(page,"synthetic-large-money");assert.deepEqual(errors,[]);
 await ctx.close();passed++;console.log("PASS synthetic large-money and numeric result (browser fixture only)");

 // Seven-race mixed-save fixture: replicate reported 3 normal + 4 reference-only R, including duplicate history.
 {
  const mixCtx=await browser.newContext({viewport:{width:1440,height:900},permissions:["clipboard-read","clipboard-write"],acceptDownloads:true});
  const mixPage=await mixCtx.newPage(),mixErrors=[];mixPage.on("pageerror",e=>mixErrors.push(e.message));
  await mixPage.clock.setFixedTime(new Date(date+"T23:59:59+09:00"));
  const mixedVenue="TEST_MIXED";
  const normalRecords=Object.fromEntries([5,6,7].map(n=>{
   const k="prediction-slot:"+date+":"+mixedVenue+":"+n;
   const skipText=raw.replaceAll("TEST_ONLY",mixedVenue).replaceAll(" 1R"," "+n+"R").replace("race: 1R","race: "+n+"R").replace("raceSelectGrade: A","raceSelectGrade: C").replace("purchaseDecision: BUY","purchaseDecision: SKIP").replace("purchasePoints: 1","purchasePoints: 0").replace("investmentYen: 100","investmentYen: 0").replace("01 | 3連単 | "+combo+" | "+mixedVenue,"なし");
   return [k,{...record,raceKey:k,raceNumber:n,venue:mixedVenue,raceId:raceId.slice(0,-2)+String(n).padStart(2,"0"),predictionText:skipText,predictionJson:{...record.predictionJson,tickets:[{index:"02",betType:"3連単",combination:"1-2-3"}],betPlan:{status:"structured",purchaseTicketIndices:[],shadowTicketIndices:["02"],purchaseDecision:"SKIP",declaredPurchasePoints:0,declaredInvestmentYen:0,unitStakeYen:100}}}];
  }));
  const refRecords=[1,1,2,3,4].map((n,i)=>({date,venue:mixedVenue,raceNumber:n,raceKey:"ref:"+n,raw:[`【${date} ${mixedVenue} ${n}R】`,"date: "+date,"venue: "+mixedVenue,"race: "+n+"R","raceSelectGrade: C","purchaseDecision: SKIP","purchasePoints: 0","investmentYen: 0","【出走表】","TEST_REFERENCE_RAW_"+i,"【並び】","TEST_ONLY","【展開】","■参考分析（購入・正式成績対象外）","参考本線候補: "+combo,"参考別展開候補: 1-2-3","【買い目】","なし","【影目】","なし","【設計メモ】","projectRuleVersion: v1.3","analysisTimeClass: POST_START_REFERENCE","evaluationEligibility: REFERENCE_ONLY","analysisStatus: PARTIAL","predictionStatus: HOLD",...api.numericMemoLines(comparison)].join("\n"),kind:"reference",savedAt:date+"T00:1"+i+":00Z",reasons:["NOT_FORMAL_STATISTICS"]}));
  const otherVenue="TEST_OTHER";
  const otherRef=(n,raw)=>({...refRecords[0],venue:otherVenue,raceNumber:n,raceKey:"other:"+n,raw:raw.replaceAll(mixedVenue,otherVenue).replaceAll(" 1R"," "+n+"R")});
  const archivedShadow=(combination)=>refRecords[0].raw.replace(/■参考分析[^\n]*\n参考本線候補:[^\n]*\n参考別展開候補:[^\n]*\n/,"").replace("【影目】\nなし","【影目】\n01 | 3連単 | "+combination+" | TEST_ONLY").replace("POST_START_REFERENCE","PRE_START").replace("REFERENCE_ONLY","PRE_ELIGIBLE").replace("predictionStatus: HOLD","predictionStatus: READY");
  const archiveBuy=archivedShadow("1-2-3").replace("raceSelectGrade: C","raceSelectGrade: A").replace("purchaseDecision: SKIP","purchaseDecision: BUY").replace("purchasePoints: 0","purchasePoints: 8").replace("investmentYen: 0","investmentYen: 800").replace("【買い目】\nなし","【買い目】\n"+[combo,"1-3-2","2-1-3","2-3-1","3-1-2","3-2-1","4-1-2","4-2-1"].map((c,i)=>String(i+1).padStart(2,"0")+" | 3連単 | "+c+" | TEST").join("\n"));
  const others=[otherRef(1,refRecords[0].raw.replace("TEST_REFERENCE_RAW_0","OTHER_VENUE_RAW").replace("参考本線候補: "+combo,"参考本線候補: 1-2-3").replace("参考別展開候補: 1-2-3","参考別展開候補: "+combo)),otherRef(2,refRecords[0].raw.replace("参考本線候補: "+combo,"参考本線候補: 2-1-3")),otherRef(3,refRecords[0].raw),otherRef(4,"OTHER_VENUE_RAW_NO_CANDIDATES"),otherRef(5,archivedShadow(combo)),otherRef(6,archivedShadow("1-2-3")),otherRef(7,archiveBuy),{...refRecords[0],date:"2099-01-02",raw:"OTHER_DATE_RAW"}];
  await mixCtx.addInitScript(records=>localStorage.setItem("kurari:prediction-reference-archive:v1",JSON.stringify(records)),[...refRecords,...others]);
  await mixPage.route("**/data/races/today.generated.json*",r=>r.fulfill({json:{date,venues:[{venue:mixedVenue,slug:"test-mixed",venueCode:"99",races:Array.from({length:7},(_,i)=>({raceNo:i+1,time:"23:59",raceOperationStatus:"finished",resultStatus:"confirmed",result,officialResultSource:"KEIRIN.JP",sourceType:"OFFICIAL"}))},{venue:otherVenue,slug:"test-other",venueCode:"98",races:Array.from({length:12},(_,i)=>({raceNo:i+1,time:"23:59",raceOperationStatus:i===2?"scheduled":"finished",resultStatus:i===2?"pending":"confirmed",result:i===2?{status:"pending"}:result,officialResultSource:"KEIRIN.JP",sourceType:"OFFICIAL"}))}]}}));
  await mixPage.route("**/data/races/keirin-jp-results.generated.json*",r=>r.fulfill({json:{date,source:{provider:"KEIRIN.JP"},venues:[]}}));
  await mixPage.route("**/data/predictions/saved-predictions.generated.json*",r=>r.fulfill({json:{records:normalRecords}}));
  await mixPage.route("**/data/reviews/index.json*",r=>r.fulfill({json:{dates:[]}}));
  await mixPage.goto(base+"#review-page");
  const mixCard=mixPage.locator("#review-venue-cards").getByRole("button").filter({hasText:mixedVenue}).first();
  await mixCard.getByText("予想 7/7",{exact:true}).waitFor({timeout:30000});
  assert.doesNotMatch(await mixCard.innerText(),/通常 3R|参考のみ 4R/);
  for(const metric of ["予想投資","予想払戻","予想収支"])assert.equal(await mixCard.locator('[data-review-metric-value="'+metric+'"]').innerText(),"0円");
  assert.equal(await mixCard.locator('[data-review-metric-value="参考本線一致"]').innerText(),"4/4R");
  assert.equal(await mixCard.locator('[data-review-metric-value="参考本線一致率"]').innerText(),"100.0%");
  assert.match(await mixCard.innerText(),/通常SKIP 3R.*正式HOLD 4R・正式成績外/s);
  assert.doesNotMatch(await mixCard.innerText(),/全保存予想が見送り/);
  assert.match(await mixCard.innerText(),/参考一致率 100\.0%/);
  const mixMode=mixPage.getByRole("group",{name:"全会場の予想方式"});
  await mixMode.getByRole("radio",{name:"影目",exact:true}).check();
  await mixPage.getByRole("radio",{name:"参考原文（正式成績外）",exact:true}).check();
  assert.match(await mixCard.innerText(),/候補一致 0\/4R/);
  assert.equal(await mixCard.locator('[data-review-metric-value="参考影目候補一致"]').innerText(),"0/4R");
  assert.equal(await mixCard.locator('[data-review-metric-value="参考影目仮想投資"]').innerText(),"対象外");
  assert.match(await mixCard.innerText(),/正式HOLD 4R/);
  assert.equal(await mixPage.locator('[data-review-venue-mode="shadow"]').count(),2);
  assert.equal(await mixPage.locator('[data-review-venue-card] [aria-label="会場別予想収支"]').count(),0);
  await mixMode.getByRole("radio",{name:"買い目",exact:true}).check();
  assert.equal(await mixCard.locator('[data-review-metric-value="予想回収率"]').innerText(),"対象外");
  assert.match(await mixCard.innerText(),/実投票の証明ではありません/);
  await mixCard.click();
  const mixArea=mixPage.locator("#review-export-material");
  assert.match(await mixArea.innerText(),/予想まとめをコピー（7\/7）/);
  const chips=mixArea.getByLabel("会場別R判定一覧",{exact:true});
  assert.deepEqual(await chips.locator("[data-review-race-status]").evaluateAll(es=>es.map(e=>Number(e.getAttribute("data-review-race-status")))),[1,2,3,4,5,6,7]);
  for(let n=1;n<=4;n++)assert.equal(await chips.locator('[data-review-race-status="'+n+'"]').innerText(),n+"R · 参考本線HIT");
  for(let n=5;n<=7;n++)assert.match(await chips.locator('[data-review-race-status="'+n+'"]').innerText(),/SKIP \/ 購入なし/);
  assert.doesNotMatch(await mixArea.innerText(),/通常予想コピー|参考原本まとめ（4\/7R|予想未保存:/);
  await mixArea.getByRole("button",{name:"コピー",exact:true}).first().click();
  await mixPage.waitForFunction(async()=> (await navigator.clipboard.readText()).includes("TEST_MIXED 7R"),{},{timeout:20000});
  const unifiedCopy=await mixPage.evaluate(()=>navigator.clipboard.readText());
  assert.deepEqual([...unifiedCopy.matchAll(/^■ TEST_MIXED (\d+)R$/gm)].map(m=>Number(m[1])),[1,2,3,4,5,6,7]);
  assert.ok(!unifiedCopy.includes("TEST_REFERENCE_RAW_0"));
  for(const r of refRecords.slice(1))assert.ok(unifiedCopy.includes(r.raw));
  assert.equal([...unifiedCopy.matchAll(/^recordedSaveState: reference-archive$/gm)].length,4);
  assert.equal([...unifiedCopy.matchAll(/^recordedSaveState: validated$/gm)].length,3);
  assert.doesNotMatch(unifiedCopy,/OTHER_VENUE_RAW|OTHER_DATE_RAW/);
  const download=mixPage.waitForEvent("download",{timeout:20000});
  await mixArea.getByRole("button",{name:"TXT",exact:true}).first().click();
  const file=await download;
  assert.match(file.suggestedFilename(),/test-mixed-predictions\.txt$/);
  assert.equal(await readFile(await file.path(),"utf8"),unifiedCopy);
  await mixPage.evaluate(()=>navigator.clipboard.writeText("STEP05_D_SENTINEL"));
  await mixArea.locator('[data-review-result-copy="clipboard"]').click();
  const resultCopy=await waitForClipboardText(mixPage,"対象会場: TEST_MIXED");
  const resultScopeLines=resultCopy.split(/\r?\n/).filter(line=>/^(対象会場|対象R|予想保存区分|最終判定|参考原本照合)/.test(line));
  console.log("STEP05_D_RESULT_SCOPE",JSON.stringify(resultScopeLines));
  console.log("STEP05_D_RESULT_PREFIX",JSON.stringify({length:resultCopy.length,lf:resultCopy.split("\n").length-1,cr:resultCopy.split("\r").length-1,prefix:resultCopy.slice(0,2200)}));
  assert.equal([...resultCopy.matchAll(/^予想保存区分: 正式HOLD・参考原本保存済み・正式成績外\r?$/gm)].length,4,JSON.stringify(resultScopeLines));
  assert.equal([...resultCopy.matchAll(/^予想保存区分: 通常予想保存済み$/gm)].length,3);
  assert.doesNotMatch(resultCopy,/予想未保存 \/ 的中・収支未判定/);
  assert.equal([...resultCopy.matchAll(/^参考原本照合（正式成績外・金額加算なし）: 本線=一致/gm)].length,4);
  const resultDownload=mixPage.waitForEvent("download",{timeout:20000});
  await mixArea.locator('[data-review-result-copy="txt"]').click();
  const resultFile=await resultDownload;
  assert.match(resultFile.suggestedFilename(),/test-mixed-results\.txt$/);
  assert.equal(await readFile(await resultFile.path(),"utf8"),resultCopy);
  assert.deepEqual(await mixPage.evaluate(()=>JSON.parse(localStorage.getItem("kurari:prediction-reference-archive:v1"))),[...refRecords,...others]);
  await shot(mixPage,"mixed-seven-races");
  await mixPage.locator("#review-venue-cards").getByRole("button").filter({hasText:otherVenue}).first().click();
  await mixArea.getByText("予想まとめをコピー（7/12）",{exact:true}).waitFor();
  assert.deepEqual(await chips.locator("[data-review-race-status]").evaluateAll(es=>es.map(e=>Number(e.getAttribute("data-review-race-status")))),Array.from({length:12},(_,i)=>i+1));
  assert.equal(await chips.locator('[data-review-race-status="1"]').innerText(),"1R · 参考別展開HIT");
  assert.equal(await chips.locator('[data-review-race-status="2"]').innerText(),"2R · 参考予想・不的中");
  assert.equal(await chips.locator('[data-review-race-status="3"]').innerText(),"3R · 参考予想・結果待ち");
  assert.equal(await chips.locator('[data-review-race-status="4"]').innerText(),"4R · 参考候補・判定不能");
  assert.equal(await chips.locator('[data-review-race-status="5"]').innerText(),"5R · 参考別展開HIT");
  assert.equal(await chips.locator('[data-review-race-status="6"]').innerText(),"6R · 参考予想・不的中");
  assert.equal(await chips.locator('[data-review-race-status="7"]').innerText(),"7R · 参考本線HIT");
  const otherCard=mixPage.locator("#review-venue-cards").getByRole("button").filter({hasText:otherVenue}).first();
  assert.equal(await otherCard.locator('[data-review-metric-value="予想投資"]').innerText(),"800円");
  assert.equal(await otherCard.locator('[data-review-metric-value="予想払戻"]').innerText(),"1,234,567円");
  assert.equal(await otherCard.locator('[data-review-metric-value="予想収支"]').innerText(),"+1,233,767円");
  assert.match(await otherCard.innerText(),/参考原文・確定分/);
  assert.equal(await otherCard.locator('[data-review-metric-value="参考券面的中"]').innerText(),"1/1R");
  assert.match(await otherCard.innerText(),/参考原文・確定分（正式成績外）/);
  await mixMode.getByRole("radio",{name:"影目",exact:true}).check();
  assert.match(await otherCard.innerText(),/通常予想なし/);
  await mixMode.getByRole("radio",{name:"買い目",exact:true}).check();
  for(const width of [1920,1440,1024,800]){
   await mixPage.setViewportSize({width,height:900});
   for(const m of ["買い目","影目","数値予想"]){
    await mixMode.getByRole("radio",{name:m,exact:true}).check();
    const boxes=await mixPage.locator("[data-review-venue-card]").evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect(),h=e.firstElementChild.getBoundingClientRect();return {topGap:h.top-r.top,height:r.height,width:r.width,scroll:e.scrollWidth,client:e.clientWidth,metrics:e.querySelectorAll("[data-review-metric-value]").length}}));
    assert.equal(boxes.length,2);
    assert(boxes.every(x=>x.topGap>=0&&x.topGap<30&&x.height<650&&x.scroll<=x.client+1&&x.metrics===6),JSON.stringify(boxes));
   }
  }
  await mixMode.getByRole("radio",{name:"買い目",exact:true}).check();
  for(let n=8;n<=12;n++)assert.equal(await chips.locator('[data-review-race-status="'+n+'"]').innerText(),n+"R · 予想未保存");
  await mixPage.evaluate(()=>navigator.clipboard.writeText("STEP05_D_SENTINEL_OTHER"));
  await mixArea.locator('[data-review-result-copy="clipboard"]').click();
  const otherResults=await waitForClipboardText(mixPage,"対象会場: TEST_OTHER");
  assert.equal([...otherResults.matchAll(/^予想保存区分: 予想未保存$/gm)].length,5);
  assert.equal([...otherResults.matchAll(/^予想保存区分: 参考原本保存済み・正式成績外$/gm)].length,4);
  assert.match(otherResults,/予想保存区分: 正式HOLD・参考原本保存済み・正式成績外\n結果確定ステータス: pending\n最終判定: 結果未取得／精算保留/);
  await mixCard.click();
  assert.equal(await chips.locator("[data-review-race-status]").count(),7);
  assert.deepEqual(mixErrors,[]);await mixCtx.close();
  console.log("PASS all 7/12 race status chips, venue switching, reference hit/miss/pending and unsaved");
  passed++;console.log("PASS mixed 7/7 unified prediction copy/TXT, exact raw, provenance, preserved history (browser fixture)");
 }
 // Real checked-in official source: read-only browser fixture, no generated-data writes.
 const actualFeed=JSON.parse(await readFile("public/data/races/today.generated.json","utf8"));
 const actualOfficial=JSON.parse(await readFile("public/data/races/keirin-jp-results.generated.json","utf8"));
 if(actualFeed.date==="2026-12-10"&&actualOfficial.date===actualFeed.date&&date===actualFeed.date){
  const realCtx=await browser.newContext({viewport:{width:1440,height:900},permissions:["clipboard-read","clipboard-write"],acceptDownloads:true});
  const realPage=await realCtx.newPage(),realErrors=[];realPage.on("pageerror",e=>realErrors.push(e.message));
  await realPage.route("**/data/races/today.generated.json*",r=>r.fulfill({json:actualFeed}));
  await realPage.route("**/data/races/keirin-jp-results.generated.json*",r=>r.fulfill({json:actualOfficial}));
  await realPage.goto(base+"#review-page");
  const card=realPage.locator("#review-venue-cards").getByRole("button").filter({hasText:"佐世保"}).first();
  await card.waitFor({timeout:60000});await card.click();
  const area=realPage.locator("#review-export-material");
  await area.getByText(/結果まとめをコピー.*12\/12/).first().waitFor({timeout:30000});
  await area.getByRole("button",{name:"コピー",exact:true}).last().click();
  await realPage.waitForFunction(async()=> (await navigator.clipboard.readText()).includes("【12R】"),{},{timeout:30000});
  const copied=await realPage.evaluate(()=>navigator.clipboard.readText());
  assert.equal([...copied.matchAll(/^【(\d+)R】$/gm)].length,12);assert.match(copied,/事故棄権/);assert.match(copied,/5-2-4/);
  const downloaded=realPage.waitForEvent("download",{timeout:30000});await area.getByRole("button",{name:"TXT",exact:true}).last().click();
  const dl=await downloaded;const body=await readFile(await dl.path(),"utf8");
  assert.equal([...body.matchAll(/^【(\d+)R】$/gm)].length,12);assert.match(body,/事故棄権/);
  assert.deepEqual(realErrors,[]);await shot(realPage,"sasebo-12-results");await realCtx.close();passed++;console.log("PASS SASEBO actual 12/12 clipboard and TXT");
 }
 // Replay the actual checked-in Matsudo conflict (read-only).
 if(actualFeed.date==="2026-12-11"&&actualOfficial.date===actualFeed.date&&date===actualFeed.date&&actualOfficial.venues.find(v=>v.venueCode==="31")?.races.find(r=>r.raceNumber===1)?.officialResultConflict?.status==="unresolved"){
  const ctx=await browser.newContext({viewport:{width:1440,height:900},permissions:["clipboard-read","clipboard-write"],acceptDownloads:true});
  const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/data/races/today.generated.json*",r=>r.fulfill({json:actualFeed}));
  await page.route("**/data/races/keirin-jp-results.generated.json*",r=>r.fulfill({json:actualOfficial}));
  await page.route("**/data/reviews/index.json*",r=>r.fulfill({json:{dates:[]}}));
  await page.goto(base+"#review-page");
  const card=page.locator("#review-venue-cards").getByRole("button").filter({hasText:"松戸"}).first();
  await card.getByText("結果 12/12",{exact:true}).waitFor({timeout:60000});await card.click();
  const area=page.locator("#review-export-material");
  await area.getByText(/結果まとめをコピー.*12\/12/).first().waitFor({timeout:30000});
  assert.match(await area.innerText(),/公式変更・精算保留: 1R/);
  await area.getByRole("button",{name:"コピー",exact:true}).last().click();
  await page.waitForFunction(async()=> (await navigator.clipboard.readText()).includes("【12R】"),{},{timeout:30000});
  const body=await page.evaluate(()=>navigator.clipboard.readText());
  assert.match(body,/結果資料収録R: 12\/12/);assert.match(body,/失格（斜行） \/ 落車棄権/);assert.match(body,/5-3-4/);assert.match(body,/精算・的中判定保留/);
  const dl=page.waitForEvent("download",{timeout:30000});await area.getByRole("button",{name:"TXT",exact:true}).last().click();
  assert.equal(await readFile(await (await dl).path(),"utf8"),body);
  assert.deepEqual(errors,[]);await shot(page,"matsudo-conflict-material");await ctx.close();passed++;
  console.log("PASS MATSUDO actual 12/12 clipboard/TXT and hold preserved");
 }
 for(const width of [390,430]){
  const ctx=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto(base+"#mobile-dashboard");
  const nav=page.getByRole("navigation",{name:"Mobile page navigation"});await nav.waitFor({timeout:60000});
  for(const name of ["Calendar","Summary","Hit","Venues"]){await nav.getByRole("button",{name:new RegExp(name)}).click();}
  assert(await nav.evaluate(e=>e.getBoundingClientRect().left>=-1&&e.getBoundingClientRect().right<=innerWidth+1));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  await shot(page,"mobile-"+width);assert.deepEqual(errors,[]);
  await ctx.close();passed++;console.log("PASS mobile dashboard",width,"navigation and viewport");
 }
}finally{await browser.close();}
console.log("WEB_STEP5_BROWSER_CASES_PASS="+passed);
