import assert from "node:assert/strict";
import {chromium} from "playwright";
import {build} from "esbuild";
import {readFile} from "node:fs/promises";
const base=process.env.WEB_TEST_ROOT??"http://127.0.0.1:4173/keirin-datalavo/";
const qa=process.env.IDB_QA_ROOT??"http://127.0.0.1:4174/";
const browser=await chromium.launch({headless:true});
const bundle=await build({stdin:{contents:'export * from "./src/lib/numericPrediction";',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"node",format:"esm",write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
// Synthetic Review fixtures must follow the app's JST 02:00 boundary, not calendar midnight.
const date=new Date(Date.now()+7*3600000).toISOString().slice(0,10);
const raceId="99"+date.replaceAll("-","")+"010001";
const riders=Array.from({length:7},(_,i)=>({carNo:String(i+1),registrationNo:String(i+1).padStart(6,"0"),score:String(80+i),supplementarySource:{name:"kdreams:racedetail",fetchedAt:date+"T00:00:00+09:00",url:"https://keirin.kdreams.jp/test/racedetail/"+raceId+"/"}}));
const comparison=api.numericFromMaterial({date,start:"23:59",raceId,riders});
assert.equal(comparison.status,"AVAILABLE");
const combo=comparison.top[0].combination;
const raw=[`【${date} TEST_ONLY 1R】`,`date: ${date}`,"venue: TEST_ONLY","race: 1R","raceSelectGrade: A","purchaseDecision: BUY","purchasePoints: 1","investmentYen: 100","【出走表】","TEST_ONLY","【並び】","TEST_ONLY","【展開】","TEST_ONLY","【買い目】",`01 | 3連単 | ${combo} | TEST_ONLY`,"【影目】","02 | 3連単 | 1-2-3 | TEST_ONLY","【設計メモ】","projectRuleVersion: v1.2","analysisStatus: COMPLETE","analysisTimeClass: PRE_START","evaluationEligibility: PRE_ELIGIBLE","analysisGrade: A","DB_ACCESS: DB_READ_OK","oddsQuality: UNAVAILABLE","weatherApplicability: UNKNOWN","predictionStatus: READY","candidateCount: 2","reasonCodes: TEST_ONLY",...api.numericMemoLines(comparison)].join("\n");
const finish=[...combo.split("-"),...riders.map(r=>r.carNo).filter(c=>!combo.split("-").includes(c))].map((c,i)=>({rank:String(i+1),carNo:c,name:"TEST_ONLY",registrationNo:riders.find(r=>r.carNo===c).registrationNo,status:""}));
 const key="prediction-slot:"+date+":TEST_ONLY:1";
 const record={raceKey:key,raceId,venue:"TEST_ONLY",date,raceNumber:1,savedAt:new Date().toISOString(),saveState:"validated",predictionText:raw,predictionJson:{tickets:[{index:"01",betType:"3連単",combination:combo},{index:"02",betType:"3連単",combination:"1-2-3"}],betPlan:{status:"structured",purchaseTicketIndices:["01"],shadowTicketIndices:["02"],purchaseDecision:"BUY",declaredPurchasePoints:1,declaredInvestmentYen:100,unitStakeYen:100},numericComparison:{...comparison,sourceStatus:"MATERIAL_MATCHED"}}};
 const result={status:"confirmed",reviewSettlementEligible:true,finishOrder:finish,payout3tan:{betType:"3連単",combination:combo,payout:"1234567"},officialResultSource:"KEIRIN.JP",sourceType:"OFFICIAL"};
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

const sk="kurari-data-labo-prediction-slots",rk="kurari-data-labo-prediction-results",ref="kurari:prediction-reference-archive:v1";
const source={[sk]:JSON.stringify(normalRecords),[rk]:"{}",[ref]:JSON.stringify([...refRecords,...others])};
async function check(root,idb){
 const ctx=await browser.newContext({viewport:{width:1440,height:900},permissions:["clipboard-read","clipboard-write"],acceptDownloads:true});
 const mixPage=await ctx.newPage(),errors=[];mixPage.on("pageerror",e=>errors.push(e.message));
 await mixPage.clock.setFixedTime(new Date(date+"T23:59:59+09:00"));
 try{
  await ctx.addInitScript(source=>{for(const [key,value] of Object.entries(source))localStorage.setItem(key,value);localStorage.setItem("kurari-boat-data-labo-private","TEST_ONLY");},source);
    await mixPage.route("**/data/races/today.generated.json*",r=>r.fulfill({json:{date,venues:[{venue:mixedVenue,slug:"test-mixed",venueCode:"99",races:Array.from({length:7},(_,i)=>({raceNo:i+1,time:"23:59",raceOperationStatus:"finished",resultStatus:"confirmed",result,officialResultSource:"KEIRIN.JP",sourceType:"OFFICIAL"}))},{venue:otherVenue,slug:"test-other",venueCode:"98",races:Array.from({length:12},(_,i)=>({raceNo:i+1,time:"23:59",raceOperationStatus:i===2?"scheduled":"finished",resultStatus:i===2?"pending":"confirmed",result:i===2?{status:"pending"}:result,officialResultSource:"KEIRIN.JP",sourceType:"OFFICIAL"}))}]}}));
  await mixPage.route("**/data/races/keirin-jp-results.generated.json*",r=>r.fulfill({json:{date,source:{provider:"KEIRIN.JP"},venues:[]}}));
  await mixPage.route("**/data/predictions/saved-predictions.generated.json*",r=>r.fulfill({json:{records:{}}}));
  await mixPage.route("**/data/reviews/index.json*",r=>r.fulfill({json:{dates:[]}}));

  if(idb){
    const seedUrl=new URL("migration-seed-test-only.html",root).href;
    await mixPage.route(seedUrl,r=>r.fulfill({contentType:"text/html",body:"<html>TEST_ONLY</html>"}));
    await mixPage.goto(seedUrl);
    const copied=await mixPage.evaluate(async()=>{const api=await import("/src/lib/predictionIndexedDbRepository.ts");return api.copyLegacyIntoQaRepository(localStorage);});
    assert.deepEqual(copied.counts,[3,0,refRecords.length+others.length]);
    assert.equal(copied.status,"COPY_VERIFIED");
  }
  await mixPage.goto(root+"#review-page");
  const card=mixPage.locator("#review-venue-cards").getByRole("button").filter({hasText:mixedVenue}).first();
  await card.getByText("予想 7/7",{exact:true}).waitFor({timeout:120000});await card.click();
  const area=mixPage.locator("#review-export-material");
  assert.match(await area.innerText(),/予想まとめをコピー（7\/7）/);
  await area.getByRole("button",{name:"コピー",exact:true}).first().click();
  await mixPage.waitForFunction(async()=> (await navigator.clipboard.readText()).includes("TEST_MIXED 7R"),{},{timeout:30000});
  const copied=await mixPage.evaluate(()=>navigator.clipboard.readText());
  assert.deepEqual([...copied.matchAll(/^■ TEST_MIXED (\d+)R$/gm)].map(m=>Number(m[1])),[1,2,3,4,5,6,7]);
  assert.equal([...copied.matchAll(/^recordedSaveState: reference-archive$/gm)].length,4);
  assert.equal([...copied.matchAll(/^recordedSaveState: validated$/gm)].length,3);
  for(const r of refRecords.slice(1))assert(copied.includes(r.raw));
  assert(!copied.includes("TEST_REFERENCE_RAW_0"));
  const download=mixPage.waitForEvent("download",{timeout:30000});await area.getByRole("button",{name:"TXT",exact:true}).first().click();
  assert.equal(await readFile(await (await download).path(),"utf8"),copied);
  const current=await mixPage.evaluate(({sk,rk,ref})=>({[sk]:localStorage.getItem(sk),[rk]:localStorage.getItem(rk),[ref]:localStorage.getItem(ref)}),{sk,rk,ref});
  assert.deepEqual(current,source);assert.deepEqual(errors,[]);
  if(idb){const state=await mixPage.evaluate(async()=>{const api=await import("/src/lib/predictionIndexedDbRepository.ts");return api.readRepositorySnapshot();});assert.deepEqual(state.slots,normalRecords);assert.deepEqual(state.references,[...refRecords,...others]);}
  return copied;
 }finally{await ctx.close();}
}
try{
 const old=await check(base,false),next=await check(qa,true);
 assert.equal(next,old);
 console.log("STEP05_D04_MIXED_UI_PASS",JSON.stringify({races:7,formal:3,reference:4,txtBytes:Buffer.byteLength(next),byteParity:true}));
}finally{await browser.close();}
