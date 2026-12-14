import assert from "node:assert/strict";
import {chromium} from "playwright";
const browser=await chromium.launch({headless:true});
const base=process.env.WEB_TEST_ROOT??"http://127.0.0.1:4173/keirin-datalavo/";
const ctx=await browser.newContext({viewport:{width:1440,height:900}});
const page=await ctx.newPage();
const sk="kurari-data-labo-prediction-slots",rk="kurari-data-labo-prediction-results",ref="kurari:prediction-reference-archive:v1",dbName="kurari-keirin-prediction-v1";
const target={raceKey:"TEST_ONLY",date:"2026-12-12",venue:"TEST_ONLY",raceNumber:1};
const raw="TEST_ONLY 登録番号: 000123\r\nNC1: [] 🚴  ";
const slot={...target,predictionText:raw,predictionJson:{unknown:[1,null]},saveState:"validated"};
const result={...target,investment:0,unknown:true};
const history={...target,raw,kind:"reference",savedAt:"2026-12-12T00:00:00Z",reasons:["TEST_ONLY"]};
const values={[sk]:" "+JSON.stringify({TEST_ONLY:slot})+" ",[rk]:JSON.stringify({TEST_ONLY:result}),[ref]:JSON.stringify([history,history])};
try{
 await ctx.addInitScript(({values})=>{for(const [k,v] of Object.entries(values))if(localStorage.getItem(k)===null)localStorage.setItem(k,v);localStorage.setItem("kurari-boat-data-labo-private","TEST_ONLY boat");},{values});
 await page.goto(base+"#prediction-page");
 const outer=page.getByText("作業データの日次整理（JST 02:00）",{exact:true});await outer.waitFor({timeout:120000});await outer.click();
 const inner=page.getByText("IndexedDB移行準備（初回のみ・切替なし）",{exact:true});await inner.click();
 const area=inner.locator("..");
 const exists=()=>page.evaluate(async name=>(await indexedDB.databases()).some(x=>x.name===name),dbName);
 const source=()=>page.evaluate(keys=>keys.map(k=>localStorage.getItem(k)),[sk,rk,ref,"kurari-boat-data-labo-private"]);
 const before=await source();assert.equal(await exists(),false);
 await area.getByRole("button",{name:"移行前の件数・容量を確認"}).click();
 await area.getByText("正式 1件 ／ 成績 1件 ／ 参考履歴 2件",{exact:true}).waitFor();
 assert.equal(await exists(),false,"preview must not create IDB");
 const copy=area.getByRole("button",{name:"確認済み原本をコピー（切替・削除なし）"});
 assert.equal(await copy.isDisabled(),true);
 // Change source after preview, without a storage event in this tab.
 await page.evaluate(k=>localStorage.setItem(k,"[]"),ref);
 await area.getByRole("checkbox").check();
 // F07 rejects stale exact bytes before opening the confirmation or repository.
 let dialogs=0;
 const unexpectedDialog=async d=>{dialogs++;await d.dismiss();};
 page.on("dialog",unexpectedDialog);
 await copy.click();
 await area.getByRole("status").filter({hasText:"保存状態が変化した可能性があります。再確認してください。"}).waitFor();
 page.off("dialog",unexpectedDialog);
 assert.equal(dialogs,0,"stale preview must stop before confirmation");
 assert.equal(await exists(),false,"stale preview must not create candidate");
 assert.equal(await copy.count(),0,"stale confirmation removed");
 assert.deepEqual(await source(),[before[0],before[1],"[]",before[3]],"no source mutation by stale guard");
 assert.equal(await page.evaluate(()=>localStorage.getItem("kurari-data-labo-prediction-backend-v1")),null);
 await page.evaluate(({ref,value})=>localStorage.setItem(ref,value),{ref,value:values[ref]});
 await area.getByRole("button",{name:"移行前の件数・容量を確認"}).click();
 await area.getByText("正式 1件 ／ 成績 1件 ／ 参考履歴 2件",{exact:true}).waitFor();
 await area.getByRole("checkbox").check();page.once("dialog",d=>d.accept());await copy.click();
 await area.getByRole("status").filter({hasText:"COPY_VERIFIED"}).waitFor({timeout:30000});
 assert.equal(await exists(),true);assert.deepEqual(await source(),before);
 const copied=await page.evaluate(async name=>{
   const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(name);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
   try{return await new Promise((resolve,reject)=>{const tx=db.transaction(["meta","formalSlots","results","referenceHistory"],"readonly");
     const meta=tx.objectStore("meta").get("legacy-copy"),slots=tx.objectStore("formalSlots").getAll(),results=tx.objectStore("results").getAll(),refs=tx.objectStore("referenceHistory").getAll();
     tx.oncomplete=()=>resolve({meta:meta.result,slots:slots.result,results:results.result,refs:refs.result});tx.onabort=()=>reject(tx.error);
   });}finally{db.close();}
 },dbName);
 assert.deepEqual(copied.meta.raw,[values[sk],values[rk],values[ref]]);assert.deepEqual(copied.slots[0].value,slot);assert.deepEqual(copied.results[0].value,result);assert.deepEqual(copied.refs.map(r=>r.value),[history,history]);
 await page.reload();assert.deepEqual(await source(),before);
 // Candidate copy must not be used as the active read path. Legacy changes
 // after copy remain visible in the preflight, while candidate is immutable.
 await page.evaluate(k=>localStorage.setItem(k,"[]"),ref);
 await page.getByText("作業データの日次整理（JST 02:00）",{exact:true}).click();await page.getByText("IndexedDB移行準備（初回のみ・切替なし）",{exact:true}).click();
 await area.getByRole("button",{name:"移行前の件数・容量を確認"}).click();
 await area.getByText("正式 1件 ／ 成績 1件 ／ 参考履歴 0件",{exact:true}).waitFor();
 await area.getByRole("checkbox").check();page.once("dialog",d=>d.accept());await copy.click();
 await area.getByRole("status").filter({hasText:"MIGRATION_CONFLICT"}).waitFor();
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),ref),"[]");
 console.log("STEP05_D05A_COPY_PREFLIGHT_PASS",JSON.stringify({previewReadOnly:true,staleBlocked:true,copyVerified:true,sourcePreserved:true,conflictBlocked:true,activation:false}));
}finally{await ctx.close();await browser.close();}
