// Rehearsal only, isolated synthetic browser context. No user data.
import assert from "node:assert/strict";
import {chromium} from "playwright";
const browser=await chromium.launch({headless:true});
const base=process.env.IDB_RELEASE_QA_ROOT??"http://127.0.0.1:4175/";
const ctx=await browser.newContext({viewport:{width:1440,height:900}});
const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
const sk="kurari-data-labo-prediction-slots",rk="kurari-data-labo-prediction-results",ref="kurari:prediction-reference-archive:v1",fence="kurari-data-labo-prediction-backend-v1";
const date=new Date(Date.now()+7*3600000).toISOString().slice(0,10);
const venue="TEST_ONLY",raceId="99"+date.replaceAll("-","")+"010001",target={raceKey:"TEST_ONLY",date,venue,raceNumber:1};
const raw="TEST_ONLY 移行元原文 000123";
const history={...target,raw,kind:"reference",savedAt:date+"T00:00:00+09:00",reasons:["TEST_ONLY"]};
const values={[sk]:"{}",[rk]:"{}",[ref]:JSON.stringify([history])};
const fixture={date,venues:[{id:venue,venue,slug:"test-only",venueCode:"99",session:"day",raceIds:[raceId],races:[{raceNo:1,time:"23:59",raceOperationStatus:"scheduled",resultStatus:"pending",riders:[]}]}]};
try{
 // Freeze the synthetic race at an ordinary hour within its operational day.
 await page.clock.setFixedTime(new Date(date+"T11:00:00+09:00"));
 await ctx.addInitScript(values=>{for(const [k,v] of Object.entries(values))if(localStorage.getItem(k)===null)localStorage.setItem(k,v);localStorage.setItem("kurari-boat-data-labo-private","sentinel");},values);
 await ctx.route("**/data/races/today.generated.json*",r=>r.fulfill({json:fixture}));
 await ctx.route("**/scripts/debug/today.generated.local.json*",r=>r.fulfill({json:fixture}));
 await ctx.route("**/data/races/keirin-jp-entries.generated.json*",r=>r.fulfill({json:{date,venues:[]}}));
 await page.goto(base+"#prediction-page");
 await page.getByRole("button",{name:/^1Rの素材をコピー$/}).first().waitFor({timeout:120000});
 await page.getByText("作業データの日次整理（JST 02:00）",{exact:true}).click();
 await page.getByText("IndexedDB移行準備（初回のみ・切替なし）",{exact:true}).click();
 await page.getByRole("button",{name:"移行前の件数・容量を確認"}).click();
 await page.getByText("正式 0件 ／ 成績 0件 ／ 参考履歴 1件",{exact:true}).waitFor();
 await page.getByLabel(/他の競輪タブを閉じ/).check();
 page.once("dialog",d=>d.accept());await page.getByRole("button",{name:"確認済み原本をコピー（切替・削除なし）"}).click();
 await page.getByRole("status").filter({hasText:"COPY_VERIFIED"}).waitFor({timeout:30000});
 await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
 assert(await page.getByRole("button",{name:"試験専用：保存先切替"}).isVisible());
 await page.evaluate(k=>{const original=localStorage.getItem(k);localStorage.setItem(k,original.replace("000123","000124"));window.dispatchEvent(new Event("kurari:prediction-slots-updated"));},ref);
 await page.getByRole("status").filter({hasText:"保存状態が変化した可能性"}).waitFor();
 assert.equal(await page.getByRole("button",{name:"試験専用：保存先切替"}).count(),0);
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),fence),null);
 // Restore only the synthetic fixture, not a user record; reverify the existing candidate.
 await page.evaluate(({ref,raw})=>localStorage.setItem(ref,raw),{ref,raw:values[ref]});
 await page.getByRole("button",{name:"移行前の件数・容量を確認"}).click();
 await page.getByText("正式 0件 ／ 成績 0件 ／ 参考履歴 1件",{exact:true}).waitFor();
 await page.getByLabel(/他の競輪タブを閉じ/).check();
 page.once("dialog",d=>d.accept());await page.getByRole("button",{name:"確認済み原本をコピー（切替・削除なし）"}).click();
 await page.getByRole("status").filter({hasText:"COPY_VERIFIED"}).waitFor({timeout:30000});
 console.log("STEP05_F07_NOTIFICATION_GUARD_PASS");
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),fence),null);
 const navigated=page.waitForEvent("framenavigated",{predicate:f=>f===page.mainFrame(),timeout:60000});
 page.once("dialog",d=>d.accept());await page.getByRole("button",{name:"試験専用：保存先切替"}).click();
 await navigated;await page.waitForLoadState("domcontentloaded");
 // Wait for the new document, not the old editor which remains visible until reload.
 await page.getByText("作業データの日次整理（JST 02:00）",{exact:true}).click();
 await page.getByRole("status").filter({hasText:"試験接続：IndexedDB稼働中"}).waitFor({timeout:30000});
 await page.getByRole("button",{name:/^1Rの素材をコピー$/}).first().waitFor({timeout:120000});
 await page.waitForFunction(k=>/^[a-f0-9]{64}$/.test(localStorage.getItem(k)??""),fence);
 const read=()=>page.evaluate(async k=>{const api=await import("/src/lib/predictionIndexedDbRepository.ts");return (await api.readActiveProductionRepository(localStorage,localStorage.getItem(k))).snapshot;},fence);
 const before=await read();assert.equal(before.references.length,1);
 const fenced=await page.evaluate(async()=>{const api=await import("/src/lib/predictionRetention.ts");let ran=false;try{await api.withPredictionWriteLock(()=>{ran=true;});}catch(e){return {ran,reason:String(e)};}return {ran,reason:""};});
 assert.equal(fenced.ran,false);assert.match(fenced.reason,/LEGACY_BACKEND_FENCED/);
 const newRaw=[`【${date} ${venue} 1R】`,"date: "+date,"venue: "+venue,"race: 1R","raceSelectGrade: C","purchaseDecision: SKIP","purchasePoints: 0","investmentYen: 0","【出走表】","TEST_ONLY","【並び】","TEST_ONLY","【展開】","■参考分析（購入・正式成績対象外）","参考本線候補: 判定不能","参考別展開候補: 判定不能","【買い目】","なし","【影目】","なし","【設計メモ】","projectRuleVersion: v1.3","analysisStatus: PARTIAL","analysisTimeClass: POST_START_REFERENCE","evaluationEligibility: REFERENCE_ONLY","analysisGrade: C","DB_ACCESS: DB_PARTIAL","oddsQuality: ASOF_UNVERIFIED","weatherApplicability: UNKNOWN","predictionStatus: HOLD","candidateCount: 0","reasonCodes: TEST_ONLY","purchaseFinalizedAt: null"].join("\n");
 const draft=page.getByPlaceholder(/ここにGPTの予想文を貼り付け/);
 await draft.fill(newRaw);await page.getByRole("button",{name:"判定・保存",exact:true}).click();
 try{await page.getByRole("status").filter({hasText:"Web内に保存しました"}).waitFor({timeout:45000});}catch(e){console.error("CUTOVER_SAVE_STATUS",await page.getByRole("status").allTextContents());throw e;}
 const after=await read();assert.equal(after.references.length,2);assert.equal(after.references[1].raw,newRaw);
 assert.deepEqual(await page.evaluate(keys=>keys.map(k=>localStorage.getItem(k)),[sk,rk,ref,"kurari-boat-data-labo-private"]),["{}","{}",values[ref],"sentinel"]);
 await page.reload();await page.getByRole("button",{name:/^1Rの素材をコピー$/}).first().waitFor({timeout:120000});
 assert.deepEqual(await read(),after);
 // Simulate an obsolete tab changing the original source, then reload: no fallback.
 await page.evaluate(k=>localStorage.setItem(k,"[]"),ref);await page.reload();
 await page.getByRole("alert").filter({hasText:"保存・出力を停止しました"}).waitFor({timeout:30000});
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),ref),"[]");
 assert.match(await page.evaluate(k=>localStorage.getItem(k),fence),/^[a-f0-9]{64}$/);
 assert.deepEqual(errors,[]);
 console.log("STEP05_D05B_CUTOVER_REHEARSAL_PASS",JSON.stringify({copyVerified:true,activated:true,referenceAppend:true,reload:true,legacyUnchangedBeforeConflict:true,divergenceBlocked:true}));
 // Separate fresh profile: interrupt exactly after the fence write, before the
 // IDB receipt is committed. No existing active record is reused or reset.
 const recoveryCtx=await browser.newContext({viewport:{width:1440,height:900}});
 try{
   const p=await recoveryCtx.newPage();
   await p.clock.setFixedTime(new Date(date+"T11:00:00+09:00"));
   await recoveryCtx.addInitScript(values=>{for(const [k,v] of Object.entries(values))if(localStorage.getItem(k)===null)localStorage.setItem(k,v);localStorage.setItem("kurari-boat-data-labo-private","sentinel");},values);
   await recoveryCtx.route("**/data/races/today.generated.json*",r=>r.fulfill({json:fixture}));
   await recoveryCtx.route("**/scripts/debug/today.generated.local.json*",r=>r.fulfill({json:fixture}));
   await recoveryCtx.route("**/data/races/keirin-jp-entries.generated.json*",r=>r.fulfill({json:{date,venues:[]}}));
   await p.goto(base+"#prediction-page");await p.getByRole("button",{name:/^1Rの素材をコピー$/}).first().waitFor({timeout:120000});
   const interrupted=await p.evaluate(async()=>{
     const api=await import("/src/lib/predictionIndexedDbRepository.ts");
     const preview=await api.previewProductionCandidate(localStorage);
     await api.copyLegacyIntoProductionCandidate(localStorage,preview.sha256,true);
     const add=IDBObjectStore.prototype.add;
     IDBObjectStore.prototype.add=function(...args){
       if(this.name==="meta"&&args[1]==="activation")throw new DOMException("TEST_ONLY interruption","QuotaExceededError");
       return add.apply(this,args);
     };
     try{await api.activateProductionCandidateForRehearsal(localStorage,preview.sha256,true);throw Error("unexpected success");}
     catch(e){if(!String(e).includes("TEST_ONLY interruption"))throw e;}
     finally{IDBObjectStore.prototype.add=add;}
     return {fence:localStorage.getItem(api.PRODUCTION_BACKEND_FENCE),receipt:await api.candidateHasActivation()};
   });
   assert.match(interrupted.fence,/^[a-f0-9]{64}$/);assert.equal(interrupted.receipt,false);
   await p.reload();const fault=p.getByRole("alert").filter({hasText:"保存・出力を停止しました"});await fault.waitFor({timeout:30000});
   const recover=fault.getByRole("button",{name:"試験専用：中断した切替を再確認して再開"});
   // A changed source cannot be recovered or silently overwritten.
   await p.evaluate(k=>localStorage.setItem(k,"[]"),ref);
   p.once("dialog",d=>d.accept());await recover.click();
   await fault.getByRole("status").filter({hasText:"再開不可"}).waitFor({timeout:30000});
   assert.equal(await p.evaluate(k=>localStorage.getItem(k),ref),"[]");
   // Restore the synthetic source only; recovery never touches originals.
   await p.evaluate(({ref,value})=>localStorage.setItem(ref,value),{ref,value:values[ref]});
   const resumed=p.waitForEvent("framenavigated",{predicate:f=>f===p.mainFrame(),timeout:60000});
   p.once("dialog",d=>d.accept());await recover.click();await resumed;await p.waitForLoadState("domcontentloaded");
   await p.getByRole("button",{name:/^1Rの素材をコピー$/}).first().waitFor({timeout:120000});
   const active=await p.evaluate(async k=>{const api=await import("/src/lib/predictionIndexedDbRepository.ts");return (await api.readActiveProductionRepository(localStorage,localStorage.getItem(k))).snapshot;},fence);
   assert.equal(active.revision,1);assert.deepEqual(active.references,[history]);
   assert.deepEqual(await p.evaluate(keys=>keys.map(k=>localStorage.getItem(k)),[sk,rk,ref,"kurari-boat-data-labo-private"]),["{}","{}",values[ref],"sentinel"]);
   console.log("STEP05_D05B_INTERRUPTED_ACTIVATION_PASS",JSON.stringify({fenceRetained:true,noReceipt:true,changedSourceBlocked:true,explicitResume:true,originalUnchanged:true}));
 }finally{await recoveryCtx.close();}
 const conflictCtx=await browser.newContext({viewport:{width:1440,height:900}});
 try{
   const p=await conflictCtx.newPage();await p.clock.setFixedTime(new Date(date+"T11:00:00+09:00"));
   const originalResult={...target,investment:0,hitStatus:"pending"};
   const oldValues={...values,[rk]:JSON.stringify({TEST_ONLY:originalResult})};
   await conflictCtx.addInitScript(values=>{for(const [k,v] of Object.entries(values))if(localStorage.getItem(k)===null)localStorage.setItem(k,v);},oldValues);
   await conflictCtx.route("**/data/races/today.generated.json*",r=>r.fulfill({json:fixture}));
   await conflictCtx.route("**/scripts/debug/today.generated.local.json*",r=>r.fulfill({json:fixture}));
   await conflictCtx.route("**/data/races/keirin-jp-entries.generated.json*",r=>r.fulfill({json:{date,venues:[]}}));
   await p.goto(base+"#prediction-page");await p.getByRole("button",{name:/^1Rの素材をコピー$/}).first().waitFor({timeout:120000});
   const seed=await p.evaluate(async()=>{const a=await import("/src/lib/predictionIndexedDbRepository.ts");const preview=await a.previewProductionCandidate(localStorage);await a.copyLegacyIntoProductionCandidate(localStorage,preview.sha256,true);return preview.sha256;});
   const inspectOld=()=>p.evaluate(async()=>{const name="kurari-keirin-prediction-v1";const db=await new Promise((resolve,reject)=>{const q=indexedDB.open(name);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});try{return await new Promise((resolve,reject)=>{const tx=db.transaction(["meta","formalSlots","results","referenceHistory"],"readonly"),m=tx.objectStore("meta").getAll(),s=tx.objectStore("formalSlots").getAll(),r=tx.objectStore("results").getAll(),h=tx.objectStore("referenceHistory").getAll();tx.oncomplete=()=>resolve([m.result,s.result,r.result,h.result]);tx.onabort=()=>reject(tx.error);});}finally{db.close();}});
   const oldSnapshot=await inspectOld();
   const newResult={...originalResult,hitStatus:"miss",payout:0};
   const updated={...oldValues,[rk]:JSON.stringify({TEST_ONLY:newResult})};
   await p.evaluate(({rk,value})=>localStorage.setItem(rk,value),{rk,value:updated[rk]});
   // A protected reference change cannot create a fresh candidate.
   const refused=await p.evaluate(async({ref,value})=>{const a=await import("/src/lib/predictionIndexedDbRepository.ts");localStorage.setItem(ref,"[]");const preview=await a.previewProductionCandidate(localStorage);const report=await a.inspectProductionCandidateConflict(localStorage,preview.sha256);let blocked=false;try{await a.copySeparateProductionCandidate(localStorage,preview.sha256,report.previousHash,true);}catch(e){blocked=e.message==="PROTECTED_ORIGINAL_CONFLICT";}localStorage.setItem(ref,value);return {blocked,canCopy:report.canCopy};},{ref,value:oldValues[ref]});
   assert.deepEqual(refused,{blocked:true,canCopy:false});
   await p.getByText("作業データの日次整理（JST 02:00）",{exact:true}).click();await p.getByText("IndexedDB移行準備（初回のみ・切替なし）",{exact:true}).click();
   await p.getByRole("button",{name:"移行前の件数・容量を確認"}).click();await p.getByText("正式 0件 ／ 成績 1件 ／ 参考履歴 1件",{exact:true}).waitFor();
   await p.getByLabel(/他の競輪タブを閉じ/).check();p.once("dialog",d=>d.accept());await p.getByRole("button",{name:"確認済み原本をコピー（切替・削除なし）"}).click();
   await p.getByText("差分領域: 成績",{exact:true}).waitFor();
   p.once("dialog",d=>d.accept());await p.getByRole("button",{name:"旧候補を保持して別候補にコピー（切替・削除なし）"}).click();
   await p.getByRole("status").filter({hasText:"COPY_VERIFIED（別候補・旧候補保持）"}).waitFor();
   assert.deepEqual(await inspectOld(),oldSnapshot);assert.equal(await p.evaluate(k=>localStorage.getItem(k),fence),null);
   const nav=p.waitForEvent("framenavigated",{predicate:f=>f===p.mainFrame(),timeout:60000});p.once("dialog",d=>d.accept());await p.getByRole("button",{name:"試験専用：保存先切替"}).click();await nav;await p.waitForLoadState("domcontentloaded");await p.getByRole("button",{name:/^1Rの素材をコピー$/}).first().waitFor({timeout:120000});
   const readNew=()=>p.evaluate(async k=>{const a=await import("/src/lib/predictionIndexedDbRepository.ts");return a.readActiveProductionRepository(localStorage,localStorage.getItem(k));},fence);
   const active=await readNew();assert.notEqual(await p.evaluate(k=>localStorage.getItem(k),fence),seed);assert.match(active.databaseName,/-candidate-[a-f0-9]{64}$/);assert.deepEqual(active.snapshot.results.TEST_ONLY,newResult);
   const append=await p.evaluate(async record=>{const a=await import("/src/lib/predictionUiQaSource.ts");return a.appendPredictionQaReference(record);},{...history,raw:raw+" NEW"});
   assert.equal(append,"saved");const after=await readNew();assert.equal(after.snapshot.references.length,2);
   await p.reload();await p.getByRole("button",{name:/^1Rの素材をコピー$/}).first().waitFor({timeout:120000});assert.deepEqual(await readNew(),after);assert.deepEqual(await inspectOld(),oldSnapshot);
   assert.deepEqual(await p.evaluate(keys=>keys.map(k=>localStorage.getItem(k)),[sk,rk,ref]),[updated[sk],updated[rk],updated[ref]]);
   console.log("STEP05_F07_SEPARATE_CANDIDATE_PASS");
 }finally{await conflictCtx.close();}
}finally{await ctx.close();await browser.close();}
