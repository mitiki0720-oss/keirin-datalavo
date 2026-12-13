import assert from "node:assert/strict";
import {chromium} from "playwright";
import {readFile} from "node:fs/promises";
const browser=await chromium.launch({headless:true});
const qa=process.env.IDB_QA_ROOT??"http://127.0.0.1:4174/";
const legacy=process.env.WEB_TEST_ROOT??"http://127.0.0.1:4173/keirin-datalavo/";
const sk="kurari-data-labo-prediction-slots",rk="kurari-data-labo-prediction-results",ref="kurari:prediction-reference-archive:v1";
const ctx=await browser.newContext({viewport:{width:1440,height:900},permissions:["clipboard-read","clipboard-write"],acceptDownloads:true});
const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
const data=JSON.parse(await readFile("public/data/races/today.generated.json","utf8"));
assert.match(data.date,/^\d{4}-\d{2}-\d{2}$/);
const replayClock=new Date(data.date+"T23:59:59+09:00");
try{
 await page.clock.setFixedTime(replayClock);
 await ctx.addInitScript(({sk,rk,ref})=>{localStorage.setItem(sk,"{}");localStorage.setItem(rk,"{}");localStorage.setItem(ref,"[]");localStorage.setItem("kurari-boat-data-labo-private","TEST_ONLY sentinel");},{sk,rk,ref});
 await page.goto(qa+"#prediction-page");
 const draft=page.getByPlaceholder(/ここにGPTの予想文を貼り付け/);await draft.waitFor({timeout:120000});
 // The editor mounts before async race feed/selection resolves. Wait for the actual material control.
 await page.getByRole("button",{name:/^\d+Rの素材をコピー$/}).first().waitFor({timeout:120000});
 const targetLabel=page.getByText("対象レース",{exact:true}).last().locator("..");
 await targetLabel.getByText(/.+ \d+R/).first().waitFor({timeout:30000});
 const targetText=await targetLabel.innerText();
 const match=targetText.match(/([^\n]+) (\d+)R/);assert(match,targetText);
 const venue=match[1],n=Number(match[2]),date=data.date;
 const raw=[`【${date} ${venue} ${n}R】`,`date: ${date}`,`venue: ${venue}`,`race: ${n}R`,"raceSelectGrade: C","purchaseDecision: SKIP","purchasePoints: 0","investmentYen: 0","【出走表】","TEST_ONLY","【並び】","TEST_ONLY","【展開】","■参考分析（購入・正式成績対象外）","参考本線候補: 1-2-3","参考別展開候補: 3-2-1","TEST_ONLY","【買い目】","なし","【影目】","なし","【設計メモ】","projectRuleVersion: v1.3","analysisStatus: PARTIAL","analysisTimeClass: POST_START_REFERENCE","evaluationEligibility: REFERENCE_ONLY","analysisGrade: C","DB_ACCESS: DB_PARTIAL","oddsQuality: ASOF_UNVERIFIED","weatherApplicability: UNKNOWN","predictionStatus: HOLD","candidateCount: 0","reasonCodes: TEST_ONLY","purchaseFinalizedAt: null"].join("\n");
 let automaticDownloads=0;page.on("download",()=>automaticDownloads++);
 await draft.fill(raw);await page.getByRole("button",{name:"判定・保存",exact:true}).click();
 await page.getByRole("status").filter({hasText:"NOT_FORMAL_STATISTICS"}).waitFor({timeout:45000});
 assert.match(await page.getByRole("status").filter({hasText:"NOT_FORMAL_STATISTICS"}).innerText(),/Web内に保存しました/);
 assert.equal(automaticDownloads,0);assert.equal(await draft.inputValue(),raw);
 const read=()=>page.evaluate(async()=>{const api=await import("/src/lib/predictionIndexedDbRepository.ts");return api.readRepositorySnapshot();});
 const snapshot=await read();assert.equal(snapshot.references.length,1);assert.equal(snapshot.references[0].raw,raw);assert.deepEqual(snapshot.slots,{});assert.deepEqual(snapshot.results,{});
 const legacyState=()=>page.evaluate(({sk,rk,ref})=>[localStorage.getItem(sk),localStorage.getItem(rk),localStorage.getItem(ref),localStorage.getItem("kurari-boat-data-labo-private")],{sk,rk,ref});
 assert.deepEqual(await legacyState(),["{}","{}","[]","TEST_ONLY sentinel"]);
 await page.reload();await draft.waitFor({timeout:120000});await page.waitForFunction(raw=>[...document.querySelectorAll("textarea")].some(e=>e.value===raw),raw,{timeout:30000});
 assert.equal(await draft.inputValue(),raw);
 // Actual Review UI on the QA build versus the existing production-mode preview.
 async function exported(p,base){
   await p.goto(base+"#review-page");
   const card=p.locator("#review-venue-cards").getByRole("button").filter({hasText:venue}).first();
   await card.waitFor({timeout:120000});await card.click();
   const area=p.locator("#review-export-material");
   await area.getByRole("button",{name:"コピー",exact:true}).first().click();
   await p.waitForFunction(async raw=>(await navigator.clipboard.readText()).includes(raw),raw,{timeout:30000});
   const copy=await p.evaluate(()=>navigator.clipboard.readText());
   const download=p.waitForEvent("download",{timeout:30000});await area.getByRole("button",{name:"TXT",exact:true}).first().click();
   const file=await download;assert.equal(await readFile(await file.path(),"utf8"),copy);
   return copy;
 }
 const idbCopy=await exported(page,qa);
 const compare=await browser.newContext({viewport:{width:1440,height:900},permissions:["clipboard-read","clipboard-write"],acceptDownloads:true});
 try{
   await compare.addInitScript(({ref,records})=>localStorage.setItem(ref,JSON.stringify(records)),{ref,records:snapshot.references});
   const legacyPage=await compare.newPage();await legacyPage.clock.setFixedTime(replayClock);const legacyCopy=await exported(legacyPage,legacy);assert.equal(idbCopy,legacyCopy);
 }finally{await compare.close();}
 assert.deepEqual(await legacyState(),["{}","{}","[]","TEST_ONLY sentinel"]);
 assert.deepEqual(await read(),snapshot);assert.deepEqual(errors,[]);
 console.log("STEP05_D03B1_UI_IDB_PASS",JSON.stringify({referenceRecords:snapshot.references.length,revision:snapshot.revision,txtBytes:Buffer.byteLength(idbCopy),legacyUnchanged:true,copyTxtParity:true}));
}finally{await ctx.close();await browser.close();}
