import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createHash } from "node:crypto";
import ts from "typescript";
import { load } from "cheerio";
import { build } from "esbuild";

const proof = process.env.GPT_MATERIAL_PROOF;
assert(proof, "GPT_MATERIAL_PROOF must identify isolated HTML evidence");
const text = fs.readFileSync("scripts/update-today-races.mjs","utf8");
const sf = ts.createSourceFile("update.mjs",text,99,true);
const functions = sf.statements.filter(n=>ts.isFunctionDeclaration(n)
  || ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>/^(JAPANESE_PREFECTURE|LINEUP_RAW_)/.test(d.name.getText(sf))))
  .map(n=>n.getText(sf)).join("\n");
const api = vm.runInNewContext(functions+";({extractKdreamsRiders,extractKdreamsLineupFromForecast,fetchKdreamsRaceDetail,preferBetterRiders,shouldFetchRiderDetailForRace})",
  {load,console,URL,Date,Map,Set,TextDecoder,AbortSignal,KDREAMS_RACE_DETAIL_BASE_URL:"https://keirin.kdreams.jp",
    SOURCE_POLICY:{kdreams:true}});
const current=JSON.parse(fs.readFileSync("public/data/races/today.generated.json","utf8"));
const measurements=[];
for (const [slug,code,id,no] of [["hofu","63","6320261208010001",1],["kokura","81","8120261207020002",2],["gifu","43","4320261206030001",1]]) {
  const html=fs.readFileSync(path.join(proof,id+".html"),"utf8"),dom=load(html);
  const riders=api.extractKdreamsRiders(html);
  assert.equal(riders.length,7);
  assert(riders.every(r=>r.yearlyStats && r.recentStats));
  const car7=riders.find(r=>r.carNo==="7");
  const table=dom("table").toArray().find(t=>dom(t).find("th").toArray().some(th=>dom(th).text().trim()==="年間勝利度数"));
  assert(table);
  assert(dom(table).find("tr.n7").length>0);
  for (const rider of riders) {
    const comment=dom("table tr.n"+rider.carNo+" td.comment").first().text().replace(/\s+/g," ").trim().normalize("NFKC");
    assert.equal(rider.comment,comment);
    assert.equal(rider.recentStats.period,"直近4ヶ月");
    assert.equal(rider.recentStats.starts,rider.starts);
  }
  const saved=current.venues.find(v=>v.venueCode===code).races.find(r=>r.raceNo===no);
  assert(api.shouldFetchRiderDetailForRace(saved,{session:"night"},{phase:"backfill",catchUp:true,session:"all"}));
  const fresh=riders.map(r=>({...r,kdreamsMaterialVersion:2,supplementarySource:{name:"kdreams:racedetail",type:"unknown",fetchedAt:"2026-12-08T11:29:18Z"}}));
  assert.equal(api.preferBetterRiders(fresh,saved.riders),fresh);
  assert.equal(api.preferBetterRiders(saved.riders,fresh),fresh);
  assert.equal(api.shouldFetchRiderDetailForRace({...saved,riders:fresh},{session:"night"},{phase:"backfill",catchUp:true,session:"all"}),false);
  measurements.push({id,sha256:createHash("sha256").update(html).digest("hex"),savedAnnual:saved.riders.filter(r=>r.yearlyStats).length,
    parsedAnnual:riders.filter(r=>r.yearlyStats).length,savedComments:saved.riders.filter(r=>r.comment).length,
    parsedComments:riders.filter(r=>r.comment).length,car7:car7.yearlyStats});
}
globalThis.__TEST_ONLY_GLOB__=()=>({});
const built=await build({stdin:{contents:'export { mergePredictionTodayFeedsPreserveRichData, buildPredictionHistoricalRaceLine, buildPredictionRecentPerformanceExport, buildPredictionKdreamsLineupExport, buildPredictionRiderProfileLine } from "./src/pages/PageImplementations";',resolveDir:process.cwd(),loader:"ts"},
  write:false,bundle:true,format:"esm",platform:"node",define:{"import.meta.env.BASE_URL":'"/keirin-datalavo/"',"import.meta.env.DEV":"false","import.meta.glob":"__TEST_ONLY_GLOB__"},
  plugins:[{name:"material-test-exports",setup(b){b.onLoad({filter:/PageImplementations\.tsx$/},({path})=>({loader:"tsx",contents:fs.readFileSync(path,"utf8")+"\nexport { buildPredictionHistoricalRaceLine,buildPredictionRecentPerformanceExport,buildPredictionKdreamsLineupExport,buildPredictionRiderProfileLine };"}));}}]});
const moduleSource=built.outputFiles[0].text;
const page=await import("data:text/javascript;base64,"+Buffer.from(moduleSource).toString("base64"));
assert.deepEqual(page.mergePredictionTodayFeedsPreserveRichData([current]).source,current.source);
assert.match(page.buildPredictionHistoricalRaceLine({date:"11/23",venue:"TEST_ONLY",raceName:"1R"},0),/取得元掲載順1/);
assert.match(page.buildPredictionRecentPerformanceExport([{rider:{carNo:"1",name:"TEST_ONLY"}}]),/コメント: 未取得/);
assert.match(page.buildPredictionKdreamsLineupExport({raceNo:1,kdreamsLineupRaw:"12 345 67",riders:Array.from({length:7},(_,i)=>({carNo:String(i+1)}))}),/公式確定ラインではない/);
assert.match(page.buildPredictionRiderProfileLine({rider:{carNo:"1",name:"TEST_ONLY",recentStats:{period:"直近4ヶ月",starts:"20",wins:"2",seconds:"3",thirds:"4",losses:"11"},supplementarySource:{name:"kdreams:racedetail",type:"unknown",fetchedAt:"2026-12-08T11:29:18Z"}}}),/2026-12-08T11:29:18Z/);
// Export-only checks use source functions, not browser behavior.
const pageText=fs.readFileSync("src/pages/PageImplementations.tsx","utf8");
assert(!pageText.includes("走前:"));
assert(pageText.includes("年月日・開催Rの時系列未照合"));
assert(pageText.includes("公式に中止・全返還が確認されたRは予想対象外"));
assert(pageText.includes("取得元の未掲載とは断定しない"));
assert(pageText.includes("取得日時・同一性未照合、公式確定ラインではない"));
assert(!text.includes("prediction-retention-enabled"));
fs.writeFileSync(path.join(proof,"comparison.json"),JSON.stringify(measurements,null,2));
console.log(JSON.stringify(measurements,null,2));
console.log("GPT material quality: PASS (HTML/parser/cache/metadata/labels; no browser claim)");
