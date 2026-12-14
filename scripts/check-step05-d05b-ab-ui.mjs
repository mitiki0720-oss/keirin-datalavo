// Actual Prediction button, controlled synthetic official/time/roster fixture only.
// No live external source, result, DB, bet or user record is written.
import assert from "node:assert/strict";
import {chromium} from "playwright";
import {build} from "esbuild";
const built=process.env.IDB_BUILT_RELEASE_ROOT;
const qa=built??process.env.IDB_QA_ROOT??"http://127.0.0.1:4174/";
const browser=await chromium.launch({headless:true});
const date=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const venue="TEST_ONLY",raceId="99"+date.replaceAll("-","")+"010001",venueCode="99";
const fetched=date+"T10:00:00+09:00";
const riders=Array.from({length:7},(_,i)=>({carNo:String(i+1),name:"TEST "+(i+1),registrationNo:String(i+1).padStart(6,"0"),registrationNoSource:"KEIRIN.JP:JSJ006",prefecture:"TEST",term:100,grade:"A1",score:String(80+i),supplementarySource:{name:"kdreams:racedetail",fetchedAt:fetched,url:"https://keirin.kdreams.jp/test/racedetail/"+raceId+"/"}}));
const feed={date,generatedAt:fetched,venues:[{id:"TEST_ONLY",venue,venueCode,slug:"test-only",session:"day",grade:"F2",venueOperationStatus:"scheduled",raceIds:[raceId],races:[{raceNo:1,raceId,time:"12:00",raceOperationStatus:"scheduled",resultStatus:"pending",title:"A級予選",riders}]}]};
const official={date,generatedAt:date+"T10:00:01+09:00",source:{provider:"KEIRIN.JP",entryType:"JSJ006",detailType:"JSJ001",expectedDate:date,fetchStartedAt:date+"T09:59:00+09:00",fetchCompletedAt:fetched,resolvedListUrl:"https://keirin.jp/pc/json?type=JSJ048"},venues:[{date,venueCode,venueName:venue,races:[{raceNumber:1,entryStatus:"available",operationStatus:"scheduled",raceEnded:false,raceMeta:{deadlineTime:"11:57",startTime:"12:00"},entries:riders}]}]};
const bundle=await build({stdin:{contents:'export * from "./src/lib/numericPrediction";',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"node",format:"esm",write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const nc=api.numericFromMaterial({date,start:"12:00",raceId,riders});
assert.equal(nc.status,"AVAILABLE");
const header="車番 | 選手名 | 登録番号 | 登録番号source | 登録番号status | 府県 | 年齢 | 期 | 級班 | 出走状態 | 脚質 | 競走得点 | ギア | B | H | S | 逃 | 捲 | 差 | マ | 勝率% | 2連対率% | 3着内率% | 出走数 | 1着回数 | 2着回数 | 3着回数 | 着外回数 | 数値期間ID | sourceID";
const raw=[`【${date} ${venue} 1R】`,"date: "+date,"venue: "+venue,"race: 1R","raceSelectGrade: C","purchaseDecision: SKIP","purchasePoints: 0","investmentYen: 0","【出走表】",header,...riders.map(r=>[r.carNo,r.name,r.registrationNo,...Array.from({length:27},(_,i)=>i===6?"出走・欠場なし":i===8?r.score:"TEST_ONLY")].join(" | ")),"【並び】","TEST_ONLY","【展開】","TEST_ONLY","【買い目】","なし","【影目】","なし","【設計メモ】","projectRuleVersion: v1.3","analysisStatus: COMPLETE","analysisTimeClass: PRE_START","evaluationEligibility: PRE_ELIGIBLE","analysisGrade: C","DB_ACCESS: DB_READ_OK","DB_ID: 1n4iw7orNxBa9kZd-O4NzCw8U4tPkzjFj4HJNhT3hQis","INDEX: RESEARCH_ONLY_NOT_USED","oddsQuality: VERIFIED_PRE","weatherApplicability: OUTDOOR","predictionStatus: READY","candidateCount: 0","reasonCodes: なし",...api.numericMemoLines(nc)].join("\n");
const sk="kurari-data-labo-prediction-slots",rk="kurari-data-labo-prediction-results",ref="kurari:prediction-reference-archive:v1";

const oddsTime=date+"T10:30:00+09:00",oddsUrl="https://keirin.kdreams.jp/test/racedetail/"+raceId+"/?pageType=odds&kakeshikiType=3rentan";
const combos=["1-2-3","1-2-4","1-2-5","1-2-6","1-2-7","1-3-2","1-3-4","1-3-5","1-3-6","1-3-7"];
const reports=[],failures=[];
try{
 for(const grade of ["A","B"]){
  const ctx=await browser.newContext({viewport:{width:1440,height:900}});
  const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
  const count=grade==="A"?8:10,decision=grade==="A"?"BUY":"VALUE_BUY",tickets=combos.slice(0,count);
  const purchaseRaw=raw.replace("raceSelectGrade: C","raceSelectGrade: "+grade).replace("purchaseDecision: SKIP","purchaseDecision: "+decision)
    .replace("purchasePoints: 0","purchasePoints: "+count).replace("investmentYen: 0","investmentYen: "+count*100)
    .replace("analysisGrade: C","analysisGrade: "+grade).replace("candidateCount: 0","candidateCount: "+count)
    .replace("oddsQuality: VERIFIED_PRE","oddsQuality: PARTIAL_PRE\noddsSourceTime: "+oddsTime)
    .replace("【買い目】\nなし","【買い目】\n"+tickets.map((c,i)=>String(i+1).padStart(2,"0")+" | 3連単 | "+c+" | TEST_ONLY").join("\n"));
  const race=structuredClone(feed.venues[0].races[0]);
  race.oddsObservation={date,venueCode,raceNo:1,provider:"kdreams",fetchedAt:oddsTime,sourceUrl:oddsUrl};
  race.oddsAcquisition={...race.oddsObservation,status:"odds-verified",httpAttempted:true,requestedAt:date+"T10:29:00+09:00"};
  race.oddsTrifecta=combos.map((combination,i)=>({combination,odds:20+i,source:"kdreams"}));
  const localFeed={...feed,venues:[{...feed.venues[0],races:[race]}]};
  let settled=false;
  const winning=grade==="A"?"1-2-3":"7-6-5";
  const finish=[...winning.split("-"),...riders.map(r=>r.carNo).filter(c=>!winning.split("-").includes(c))].map((c,i)=>({rank:String(i+1),carNo:c,name:"TEST "+c,registrationNo:riders.find(r=>r.carNo===c).registrationNo,status:""}));
  const completedRace={...race,raceOperationStatus:"finished",resultStatus:"confirmed",officialResultSource:"KEIRIN.JP",sourceType:"OFFICIAL",result:{status:"confirmed",reviewSettlementEligible:true,finishOrder:finish,payout3tan:{betType:"3連単",combination:winning,payout:"5000"},officialResultSource:"KEIRIN.JP",sourceType:"OFFICIAL"}};
  const current=()=>settled?{...localFeed,venues:[{...localFeed.venues[0],races:[completedRace]}]}:localFeed;
  const read=()=>page.evaluate(async built=>{
    if(!built){const r=await import("/src/lib/predictionIndexedDbRepository.ts");return r.readRepositorySnapshot();}
    // Actual production bundle: use native read-only IDB inspection, not dev module imports.
    const name="kurari-keirin-prediction-v1";
    if(!(await indexedDB.databases()).some(x=>x.name===name))throw Error("ACTIVE_DB_MISSING");
    const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(name,1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onupgradeneeded=()=>r.transaction.abort();});
    try{return await new Promise((resolve,reject)=>{
      const tx=db.transaction(["meta","formalSlots","results","referenceHistory"],"readonly");
      const revision=tx.objectStore("meta").get("revision"),activation=tx.objectStore("meta").get("activation"),slots=tx.objectStore("formalSlots").getAll(),results=tx.objectStore("results").getAll(),refs=tx.objectStore("referenceHistory").getAll();
      tx.onabort=()=>reject(tx.error);tx.oncomplete=()=>{
        if(activation.result?.state!=="ACTIVE"||activation.result.sha256!==localStorage.getItem("kurari-data-labo-prediction-backend-v1")){reject(Error("ACTIVE_RECEIPT_MISMATCH"));return;}
        const ordered=rows=>rows.sort((a,b)=>a.ordinal-b.ordinal);
        resolve({revision:revision.result,slots:Object.fromEntries(ordered(slots.result).map(r=>[r.id,r.value])),results:Object.fromEntries(ordered(results.result).map(r=>[r.id,r.value])),references:ordered(refs.result).map(r=>r.value)});
      };
    });}finally{db.close();}
  },Boolean(built));
  try{
   await page.clock.setFixedTime(new Date(date+"T11:00:00+09:00"));
   await page.route("**/data/races/today.generated.json*",r=>r.fulfill({json:current()}));
   await page.route("**/scripts/debug/today.generated.local.json*",r=>r.fulfill({json:current()}));
   await page.route("**/data/races/keirin-jp-entries.generated.json*",r=>r.fulfill({json:official}));
   await page.route("**/data/races/keirin-jp-results.generated.json*",r=>r.fulfill({json:{date,source:{provider:"KEIRIN.JP"},venues:[]}}));
   await ctx.addInitScript(({sk,rk,ref})=>{localStorage.setItem(sk,"{}");localStorage.setItem(rk,"{}");localStorage.setItem(ref,"[]");localStorage.setItem("kurari-boat-data-labo-private","sentinel");},{sk,rk,ref});
   await page.goto(qa+"#prediction-page");await page.getByRole("button",{name:/^1Rの素材をコピー$/}).first().waitFor({timeout:120000});
   if(built){
     await page.getByText("作業データの日次整理（JST 02:00）",{exact:true}).click();
     await page.getByText("IndexedDB移行準備（初回のみ・切替なし）",{exact:true}).click();
     await page.getByRole("button",{name:"移行前の件数・容量を確認"}).click();
     await page.getByText("正式 0件 ／ 成績 0件 ／ 参考履歴 0件",{exact:true}).waitFor();
     await page.getByLabel(/他の競輪タブを閉じ/).check();
     await page.evaluate(()=>{window.dispatchEvent(new Event("focus"));window.dispatchEvent(new StorageEvent("storage",{key:"unrelated-test-key"}));});
     assert(await page.getByLabel(/他の競輪タブを閉じ/).isChecked());
     await page.evaluate(()=>{
       const digest=crypto.subtle.digest.bind(crypto.subtle);
       crypto.subtle.digest=async(...args)=>{window.dispatchEvent(new Event("focus"));return digest(...args);};
     });
     page.once("dialog",d=>d.accept());
     await page.getByRole("button",{name:"確認済み原本をコピー（切替・削除なし）"}).click();
     await page.getByRole("status").filter({hasText:"COPY_VERIFIED"}).waitFor({timeout:30000});
     await page.evaluate(()=>{window.dispatchEvent(new Event("focus"));window.dispatchEvent(new Event("kurari:prediction-retention-updated"));});
     assert(await page.getByRole("button",{name:"初回のみ：保存先切替"}).isVisible());
     assert.equal(await page.evaluate(()=>localStorage.getItem("kurari-data-labo-prediction-backend-v1")),null);
     const navigated=page.waitForEvent("framenavigated",{predicate:f=>f===page.mainFrame(),timeout:60000});page.once("dialog",d=>d.accept());
     await page.getByRole("button",{name:"初回のみ：保存先切替"}).click();await navigated;await page.waitForLoadState("domcontentloaded");
     await page.getByRole("button",{name:/^1Rの素材をコピー$/}).first().waitFor({timeout:120000});
     assert.equal((await read()).revision,1);
   }
   await page.getByPlaceholder(/ここにGPTの予想文を貼り付け/).fill(purchaseRaw);
   await page.getByRole("button",{name:"判定・保存",exact:true}).click();
   await page.getByRole("status").filter({hasText:"事前予定原本を保存しました"}).waitFor({timeout:45000});
   let s=await read(),key=Object.keys(s.slots)[0];assert.equal(Object.keys(s.slots).length,1);
   assert.equal(s.slots[key].predictionText,purchaseRaw);assert.equal(s.slots[key].saveState,"validated");
   assert.equal(s.slots[key].saveEvidence.oddsSnapshotMatched,true);assert.equal(s.slots[key].predictionJson.numericComparison.sourceStatus,"MATERIAL_MATCHED");
   assert(Date.parse(s.slots[key].idbQaFinalPairReadbackAt)<Date.parse(s.slots[key].saveEvidence.deadlineJst));
   const evidence=s.slots[key].idbPublicationEvidence;
   assert.equal(evidence.source,"BROWSER_LOCAL_OBSERVATION");assert(Date.parse(evidence.authorizedAt)<Date.parse(evidence.deadlineAt));assert(Date.parse(evidence.commitObservedAt)>=Date.parse(evidence.authorizedAt));assert(Date.parse(evidence.readbackObservedAt)>=Date.parse(evidence.commitObservedAt));
   assert.equal(s.results[key].investment,count*100);assert.equal(s.results[key].hitStatus,"pending");
   settled=true;await page.clock.setFixedTime(new Date(date+"T12:30:00+09:00"));await page.reload();
   const expectedStatus=grade==="A"?"hit":"miss",expectedPayout=grade==="A"?5000:0;
   // Poll in Node, explicitly await each actual IDB snapshot and test a
   // boolean. Never use an async waitForFunction predicate as a readiness signal.
   await page.getByRole("button",{name:/^1Rの素材をコピー$/}).first().waitFor({timeout:120000});
   let observed;
   const expires=Date.now()+45000;
   for(;;){
     observed=(await read()).results[key];
     if(observed?.hitStatus===expectedStatus&&observed.autoHitStatus===expectedStatus&&
        observed.resultOrder===winning&&observed.payout===expectedPayout)break;
     if(Date.now()>=expires){
       console.error("AB_SETTLEMENT_DIAGNOSTIC",JSON.stringify({grade,expectedStatus,winning,expectedPayout,observed:{hitStatus:observed?.hitStatus,autoHitStatus:observed?.autoHitStatus,resultOrder:observed?.resultOrder,payout:observed?.payout,investment:observed?.investment}}));
       assert.fail("Complete persisted settlement did not arrive: "+grade);
     }
     await new Promise(resolve=>setTimeout(resolve,200));
   }
   s=await read();assert.equal(s.slots[key].predictionText,purchaseRaw);assert.equal(s.results[key].investment,count*100);assert.equal(s.results[key].resultOrder,winning);
   assert.equal(s.results[key].payout,expectedPayout);assert.equal(s.results[key].autoHitStatus,expectedStatus);assert.equal(s.results[key].hitStatus,expectedStatus);
   assert.deepEqual(await page.evaluate(({sk,rk,ref})=>[localStorage.getItem(sk),localStorage.getItem(rk),localStorage.getItem(ref),localStorage.getItem("kurari-boat-data-labo-private")],{sk,rk,ref}),["{}","{}","[]","sentinel"]);
   assert.deepEqual(errors,[]);reports.push({grade,points:count,settled:s.results[key].hitStatus,originalUnchanged:true});
  }catch(e){failures.push(e);console.error("AB_UI_CASE_FAILED",grade,String(e));}
  finally{await ctx.close();}
 }
 if(failures.length)throw new AggregateError(failures,"A/B UI regression failed; completed cases="+JSON.stringify(reports));
 console.log(built?"STEP05_E_BUILT_RELEASE_AB_PASS":"STEP05_D05B_AB_UI_PASS",JSON.stringify(reports));
}finally{await browser.close();}
