import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile, mkdir, writeFile} from "node:fs/promises";
import {chromium} from "playwright";
import {verifiedKdreamsGroupedLineup,lineupRosterMatches} from "../src/lib/verifiedKdreamsLineup.mjs";
const root="https://mitiki0720-oss.github.io/keirin-datalavo/";
const out="step11-12d-evidence";
await mkdir(out,{recursive:true});
const report={startedAt:new Date().toISOString(),root,readOnly:true,checks:[]};
const check=async(name,fn)=>{try{const detail=await fn();report.checks.push({name,status:"PASS",detail});console.log("PASS",name,JSON.stringify(detail));}catch(e){report.checks.push({name,status:"FAIL",reason:String(e)});console.error("FAIL",name,String(e));}};
const hash=s=>createHash("sha256").update(s).digest("hex");
const fetchText=async path=>{const url=new URL(path,root);url.searchParams.set("step11_12d",String(Date.now()));const r=await fetch(url,{cache:"no-store",headers:{"cache-control":"no-cache"}});assert.equal(r.status,200,url.href);return {text:await r.text(),url:r.url,status:r.status,lastModified:r.headers.get("last-modified"),etag:r.headers.get("etag")};};
let feed,official,normal,girls;
await check("public HTML and JavaScript asset",async()=>{const html=await fetchText("");const m=html.text.match(/<script[^>]+src="([^"]+\.js)"/);assert.ok(m,"module asset missing");const asset=await fetchText(m[1]);return {htmlSha256:hash(html.text),asset:m[1],assetSha256:hash(asset.text),bytes:asset.text.length,lastModified:asset.lastModified,sharedHoldText:asset.text.includes("未照合の原文をライン・役割の根拠として使用しない")};});
await check("public data full roster and lineup",async()=>{
 const f=await fetchText("data/races/today.generated.json"),o=await fetchText("data/races/keirin-jp-entries.generated.json");feed=JSON.parse(f.text);official=JSON.parse(o.text);assert.equal(feed.date,official.date);
 const rows=feed.venues.flatMap(v=>v.races.map(r=>({v,r,raw:verifiedKdreamsGroupedLineup(r,{date:feed.date,venueCode:v.venueCode}),girls:Boolean(r.isGirls||/ガールズ|[ＬL]級/u.test(r.title??"")||r.riders?.some(x=>/^L[12]$/iu.test(x.grade??"")))})));
 normal=rows.filter(x=>x.raw&&!x.girls);girls=rows.filter(x=>x.girls);
 let match=0,people=0;const missing=[];
 for(const x of rows){const other=official.venues.find(v=>String(v.venueCode)===String(x.v.venueCode))?.races.find(r=>Number(r.raceNumber)===x.r.raceNo);if(lineupRosterMatches(x.r.riders,other?.entries)){match++;people+=x.r.riders.length;}else missing.push([x.v.venue,x.r.raceNo]);}
 const counts={date:feed.date,generatedAt:feed.generatedAt,sha256:hash(f.text),officialSha256:hash(o.text),venues:feed.venues.length,races:rows.length,riders:rows.reduce((n,x)=>n+x.r.riders.length,0),normal:rows.filter(x=>!x.girls).length,verified:normal.length,girls:girls.length,girlsGrouped:girls.filter(x=>x.raw).length,rosterRaces:match,rosterRiders:people,missing,observationV2:rows.filter(x=>x.r.lineupObservation?.version===2).length,conflicts:rows.filter(x=>x.r.lineupObservation?.identityConflict).length};
 report.feed=counts;assert.equal(counts.girlsGrouped,0);assert.equal(counts.verified,counts.normal);assert.equal(match,rows.length);return counts;
});
const browser=await chromium.launch({headless:true});
const selectVenue=async(page,venue)=>{const v=page.getByRole("button",{name:new RegExp("^"+venue+"(?:\\s|$)")}).first();await v.waitFor({timeout:45000});await v.click();};
const selectRace=async(page,n)=>{const b=page.getByRole("button",{name:new RegExp("^"+n+"R(?:\\s|$)")}).first();await b.waitFor({timeout:30000});await b.click();};
const sample=normal?.find(x=>x.v.venue==="静岡"&&x.r.raceNo===5)??normal?.[0];
const girl=girls?.[0];
for(const width of [1440,390]){
 const ctx=await browser.newContext({viewport:{width,height:900},locale:"ja-JP",timezoneId:"Asia/Tokyo",isMobile:width===390,hasTouch:width===390,permissions:["clipboard-read","clipboard-write"],acceptDownloads:true,serviceWorkers:"block"});
 // No writes to production or connected APIs. All browser storage is a fresh disposable context.
 await ctx.route("**/*",route=>["GET","HEAD","OPTIONS"].includes(route.request().method())?route.continue():route.abort());
 const page=await ctx.newPage();const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await check("RACES normal "+width,async()=>{assert.ok(sample,"no verified sample");await page.goto(root+"#races-page",{waitUntil:"domcontentloaded"});await selectVenue(page,sample.v.venue);await selectRace(page,sample.r.raceNo);const expected="ライン: "+sample.raw.split(" ").join("－");await page.getByText(expected,{exact:true}).first().waitFor({timeout:30000});await page.getByText(expected,{exact:true}).first().scrollIntoViewIfNeeded();await page.screenshot({path:out+"/races-"+width+".png"});return {venue:sample.v.venue,race:sample.r.raceNo,expected,visible:await page.getByText(expected,{exact:true}).first().innerText(),viewport:width};});
 await check("RACES girls "+width,async()=>{assert.ok(girl,"no girls sample");await selectVenue(page,girl.v.venue);await selectRace(page,girl.r.raceNo);const el=page.getByText(/ライン: (未確認|未登録)/).first();await el.waitFor({timeout:30000});return {venue:girl.v.venue,race:girl.r.raceNo,visible:await el.innerText()};});
 await check("Prediction single material "+width,async()=>{assert.ok(sample);await page.goto(root+"#prediction-page",{waitUntil:"domcontentloaded"});await selectVenue(page,sample.v.venue);await selectRace(page,sample.r.raceNo);const b=page.getByRole("button",{name:sample.r.raceNo+"Rの素材をコピー",exact:true}).first();await b.waitFor({timeout:30000});await b.click();await page.waitForFunction(async()=> (await navigator.clipboard.readText()).includes("ライン区切り:"),{},{timeout:20000});const t=await page.evaluate(()=>navigator.clipboard.readText());const expected="- ライン区切り: "+sample.raw.split(" ").map(g=>g.split("").join("-")).join(" / ");assert.ok(t.includes(expected),"expected "+expected+"; actual "+t.split("\n").filter(x=>/ライン区切り:|区切り候補の証跡:/.test(x)).join(" | "));assert.match(t,/区切り候補の証跡: kdreams/);return {venue:sample.v.venue,race:sample.r.raceNo,lines:t.split("\n").filter(x=>/^- (?:ライン区切り:|区切り候補の証跡:|KDreams raw:)/.test(x)),sha256:hash(t),bytes:Buffer.byteLength(t)};});
 await check("Prediction girls material "+width,async()=>{assert.ok(girl);await selectVenue(page,girl.v.venue);await selectRace(page,girl.r.raceNo);const b=page.getByRole("button",{name:girl.r.raceNo+"Rの素材をコピー",exact:true}).first();await b.click();await page.waitForFunction(async()=> (await navigator.clipboard.readText()).includes("ライン区切り:"),{},{timeout:20000});const t=await page.evaluate(()=>navigator.clipboard.readText());assert.ok(!/^- ライン区切り: [1-9]/m.test(t),"girls group promoted");return {venue:girl.v.venue,race:girl.r.raceNo,lines:t.split("\n").filter(x=>/^- (?:ライン区切り:|KDreams並び予想:)/.test(x))};});
 await check("browser errors "+width,async()=>{assert.deepEqual(errors,[]);return {count:errors.length};});
 if(width===1440)await check("Review result copy and TXT parity",async()=>{
 await page.goto(root+"#review-page",{waitUntil:"domcontentloaded"});const cards=page.locator("#review-venue-cards");const card=cards.getByRole("button").filter({hasText:"小田原"}).first();await card.waitFor({timeout:45000});await card.click();const area=page.locator("#review-export-material");await area.getByText(/結果まとめをコピー.*7\/7/).first().waitFor({timeout:30000});
 // Instrument only the disposable browser, preserve native clipboard behaviour and record actual promise outcome.
 await page.evaluate(()=>{const cb=navigator.clipboard;const native=cb.writeText.bind(cb);window.__reviewWrites=[];Object.defineProperty(cb,"writeText",{configurable:true,value:async function(value){const entry={value,status:"pending"};window.__reviewWrites.push(entry);try{await native(value);entry.status="resolved";}catch(e){entry.status="rejected";entry.error=String(e);throw e;}}});});
 await page.bringToFront();
 const button=area.getByRole("button",{name:"コピー",exact:true}).last();await button.click();
 let entry=null;for(let i=0;i<80;i++){entry=await page.evaluate(()=>window.__reviewWrites.at(-1)??null);if(entry&&entry.status!=="pending")break;await new Promise(r=>setTimeout(r,250));}
 const read=await page.evaluate(async()=>{try{return {value:await navigator.clipboard.readText()};}catch(e){return {error:String(e)};}});
 const dl=page.waitForEvent("download",{timeout:30000});await area.getByRole("button",{name:"TXT",exact:true}).last().click();const file=await dl;const txt=await readFile(await file.path(),"utf8");
 const races=[...txt.matchAll(/^【(\d+)R】$/gm)].map(m=>Number(m[1]));const detail={venue:"小田原",races,filename:file.suggestedFilename(),txtBytes:Buffer.byteLength(txt),txtSha256:hash(txt),writeStatus:entry?.status??"not-called",writeError:entry?.error??null,clipboardReadError:read.error??null,writeBytes:entry?Buffer.byteLength(entry.value):null,writeSha256:entry?hash(entry.value):null,readBytes:read.value===undefined?null:Buffer.byteLength(read.value),readSha256:read.value===undefined?null:hash(read.value),writeEqualsTxt:entry?.value===txt,readEqualsTxt:read.value===txt,bodyStatus:(await page.getByText(/結果まとめをコピーしました|コピーできませんでした/).allTextContents()).slice(0,5)};
 report.reviewDiagnostic=detail;console.log("REVIEW_NATIVE_DIAGNOSTIC "+JSON.stringify(detail));await writeFile(out+"/review-diagnostic.json",JSON.stringify(detail,null,2));assert.deepEqual(races,[1,2,3,4,5,6,7]);assert.equal(entry?.status,"resolved","native clipboard write did not resolve");assert.ok(entry.value.includes("【Review結果まとめ】")&&entry.value.includes("対象会場: 小田原"));assert.equal(detail.writeEqualsTxt,true,"clipboard write payload differs from TXT");assert.equal(detail.readEqualsTxt,true,"native clipboard readback differs from TXT");return detail;
 });
 await ctx.close();
}
await browser.close();
report.finishedAt=new Date().toISOString();await writeFile(out+"/report.json",JSON.stringify(report,null,2)+"\n");console.log("STEP11_12D_REPORT "+JSON.stringify(report));if(report.checks.some(x=>x.status==="FAIL"))process.exitCode=1;
