// Current v1.2 acceptance; legacy EX audits remain unchanged for historical investigation.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { build } from "esbuild";

globalThis.__TEST_ONLY_GLOB__ = () => ({});
const bundled = await build({
  stdin: { contents: 'export { buildPredictionBatchExportText, buildPredictionExportText, enrichPredictionFeedWithKeirinJpEntries, MISSING_PREDICTION_VENUE_SUMMARY } from "./src/pages/PageImplementations"; export { buildPredictionGptMaterialSourceContract, resolvePredictionRegistrationNo, resolvePredictionGptSourceMetadata } from "./src/lib/predictionGptSourceContract";',
    resolveDir:process.cwd(),loader:"ts" },
  bundle:true,platform:"node",format:"esm",write:false,
  define:{"import.meta.env.BASE_URL":'"/"',"import.meta.env.DEV":"false","import.meta.glob":"__TEST_ONLY_GLOB__"}
});
const api = await import("data:text/javascript;base64,"+Buffer.from(bundled.outputFiles[0].contents).toString("base64"));
const read = async p=>JSON.parse(await readFile(p,"utf8"));
const today=await read("public/data/races/today.generated.json");
const official=await read("public/data/races/keirin-jp-entries.generated.json");
const exactName=x=>String(x??"").normalize("NFKC").replace(/\s/gu,"");
const rows=text=>text.split("\n").filter(l=>/^[1-9] \/ /u.test(l)).map(l=>l.split(" / "));
const section=text=>text.split(/^【EX source contract】\r?$/mu).slice(1).map(t=>t.split(/^\[A\. レース基本情報\]\r?$/mu)[0]);
const assertNoRetired = text => {
  assert.doesNotMatch(text,/^(?:【(?:RISK SIGNAL|PLAYER EX|KURARI EX TREND MATERIAL|FAILURE STRUCTURE GUIDANCE|Summary学習メモ|共通会場・KURARI EXメモ)[^】]*】|\[[A-Z]\. (?:RISK SIGNAL|PLAYER EX|KURARI EX TREND MATERIAL|FAILURE STRUCTURE GUIDANCE)[^\]]*\])$/miu);
  assert.match(text,/projectRuleVersion: v1\.2/u);
};
const options={venueSummary:api.MISSING_PREDICTION_VENUE_SUMMARY,weather:null,weatherFallbackText:"未取得",memo:"",riderBasicText:"",recentPerformanceText:"",recentRaceText:"",matchupText:"",trackAffinityText:"",dataAnalysisText:"",oddsText:""};
const snapshots=new Map(official.venues.flatMap(v=>v.races.map(r=>[v.venueCode+"|"+r.raceNumber,r])));
const base={carNo:"1",name:"TEST_ONLY",prefecture:"東京",term:"99"};
const oldCandidate={source:"material-registered-player-card",playerName:"TEST_ONLY",carNo:"1",registrationNo:"001234",prefecture:"東京",term:"99"};
test("explicit six-digit strings and conflicting/missing fields",()=>{
  const resolve=r=>api.resolvePredictionRegistrationNo(r,[oldCandidate]);
  assert.equal(resolve({...base,registrationNo:"001234"}).registrationNo,"001234");
  assert.equal(resolve({...base,registrationNo:"001234",registrationNumber:"001234"}).registrationNo,"001234");
  for(const r of [base,{...base,playerId:"001234"},{...base,registrationNo:1234},{...base,registrationNo:"01234"},{...base,registrationNo:"id001234"},{...base,registrationNo:"001234",registrationNumber:"001235"},{...base,registrationNo:"001234",registrationNoSource:"kurari-ex-rider-exact"},{...base,registrationNo:"001234",registrationNoStatus:"safe-material-match"},{...base,registrationNo:"001234",registrationNoStatus:"conflict-blocked"}]) assert.equal(resolve(r).registrationNo,"null");
  assert.equal(resolve({...base,registrationNo:"001234",registrationNoSource:"KEIRIN.JP:JSJ006"}).source,"KEIRIN.JP:JSJ006");
});
test("source tuple cannot be synthesized or promoted by name",()=>{
  const fetched="2026-12-09T07:00:00Z";
  const m=r=>api.resolvePredictionGptSourceMetadata(r);
  assert.equal(m({race:{sourceName:"KEIRIN.JP",sourceFetchedAt:fetched}}).sourceType,"unknown");
  assert.equal(m({race:{raceOperationSource:"KEIRIN.JP:JSJ012",raceOperationUpdatedAt:fetched}}).sourceName,"unknown");
  assert.deepEqual(m({race:{sourceName:"KDreams"},feed:{sourceName:"KEIRIN.JP",sourceType:"official",sourceFetchedAt:fetched}}),{sourceName:"KDreams",sourceFetchedAt:"unknown",sourceType:"unknown"});
  assert.equal(m({race:{sourceName:"KEIRIN.JP",sourceType:"OFFICIAL",sourceFetchedAt:fetched}}).sourceType,"official");
  assert.equal(m({race:{sourceName:"KEIRIN.JP",sourceType:"official",sourceFetchedAt:"2026-12-09 16:00"}}).sourceType,"unknown");
  assert.equal(m({race:{sourceName:"KEIRIN.JP",sourceType:"user-entered-from-official",sourceFetchedAt:fetched}}).sourceType,"user-entered-from-official");
});
test("rejected original field retained separately; unknowns are null",()=>{
  const text=api.buildPredictionGptMaterialSourceContract({date:"2026-12-09",venue:{venue:"TEST_ONLY"},race:{raceNo:1},riders:[{...base,registrationNo:1234}],registrationCandidates:[oldCandidate]});
  assert.deepEqual(rows(text)[0].slice(2,5),["null","none","conflict-blocked"]);
  assert.match(text,/登録番号原文（未確認・使用禁止）: 車番 1 \/ \[1234,/u);
  const missing=api.buildPredictionGptMaterialSourceContract({date:"2026-12-09",venue:{},race:{},riders:[]});
  assert.match(missing,/null \/ null \/ null \/ none \/ unavailable \/ null \/ null \/ null \/ null/u);
});
const day="2026-12-09", now=Date.parse("2026-12-09T08:00:00Z");
const makeOfficial=()=>({date:day,generatedAt:"2026-12-09T07:00:01Z",source:{provider:"KEIRIN.JP",entryType:"JSJ006",detailType:"JSJ001",expectedDate:day,fetchStartedAt:"2026-12-09T06:59:00Z",fetchCompletedAt:"2026-12-09T07:00:00Z",resolvedListUrl:"https://keirin.jp/pc/json?type=JSJ048"},venues:[{date:day,venueCode:"24",venueName:"宇都宮競輪場",races:[{raceNumber:1,entryStatus:"available",operationStatus:"scheduled",raceEnded:false,raceMeta:{deadlineTime:"18:00",startTime:"18:05"},entries:[1,2,3].map(i=>({carNo:String(i),registrationNo:"00123"+i,name:"TEST_ONLY_"+i,prefecture:"東京",graduationTerm:"99"}))}]}]});
const makeFeed=()=>({date:day,venues:[{venue:"宇都宮",venueCode:"24",races:[{raceNo:1,time:"18:05",riders:[1,2,3].map(i=>({...base,carNo:String(i),name:"TEST_ONLY_"+i}))}]}]});
const rider1=(f,o,t=now)=>api.enrichPredictionFeedWithKeirinJpEntries(f,o,t).venues[0].races[0].riders[0];
test("only complete matching current official identity before deadline can supplement",()=>{
  const f=makeFeed(),o=makeOfficial(),r=rider1(f,o);
  assert.equal(r.registrationNo,"001231");
  assert.equal(r.registrationNoSourceFetchedAt,o.source.fetchCompletedAt);
  assert.equal(r.registrationNoSourceUrl,o.source.resolvedListUrl);
  assert.equal(f.venues[0].races[0].riders[0].registrationNo,undefined);
  const txt=api.buildPredictionGptMaterialSourceContract({date:day,venue:{venue:"宇都宮"},race:{raceNo:1},riders:[r]});
  assert.match(txt,/登録番号補足証拠:/u);
});
for (const [label,mutateF,mutateO,time] of [
 ["name mismatch",f=>f.venues[0].races[0].riders[0].name="別人",null,now],
 ["prefecture mismatch",f=>f.venues[0].races[0].riders[0].prefecture="大阪",null,now],
 ["missing term",f=>delete f.venues[0].races[0].riders[0].term,null,now],
 ["venue code mismatch",f=>f.venues[0].venueCode="25",null,now],
 ["duplicate official row",null,o=>o.venues[0].races[0].entries.push({...o.venues[0].races[0].entries[0]}),now],
 ["unverified source",null,o=>o.source.provider="unknown",now],
 ["wrong date",null,o=>o.date="2026-12-08",now],
 ["after cutoff",null,null,Date.parse("2026-12-09T09:00:00Z")],
 ["known result",f=>f.venues[0].races[0].resultStatus="confirmed",null,now],
]) test("supplement blocked: "+label,()=>{const f=makeFeed(),o=makeOfficial();mutateF?.(f);mutateO?.(o);assert.equal(rider1(f,o,time).registrationNo,undefined);});
test("original explicit conflicting field is preserved, not overwritten",()=>{
  const f=makeFeed();f.venues[0].races[0].riders[0].registrationNo="bad";
  assert.equal(rider1(f,makeOfficial()).registrationNo,"bad");
});
let raceCount=0,riderCount=0;
for(const venue of today.venues) test("saved feed full single/range material: "+venue.venue,()=>{
  for(const race of venue.races){
    const matched=snapshots.get(venue.venueCode+"|"+race.raceNo);
    assert(matched,"missing official race");
    const text=api.buildPredictionExportText({date:today.date,feed:today,venue,race,gradeLabel:venue.grade??"F2",...options});
    assertNoRetired(text);
    assert.equal(section(text).length,1);
    const rr=rows(section(text)[0]);
    assert.equal(rr.length,matched.entries.length);
    for(const row of rr){
      assert.equal(row.length,9);
      const entry=matched.entries.find(e=>String(e.carNo)===row[0]);
      assert(entry);
      assert.match(row[2],/^\d{6}$/u);
      assert.equal(row[2],entry.registrationNo);
      assert.equal(exactName(row[1]),exactName(entry.name));
      riderCount++;
    }
    assert.match(text,/\[A\. レース基本情報\]/u);
    assert.match(text,/\[C\. バンク基本仕様\]/u);
    assert.match(text,/weatherApplicability: (?:INDOOR_NA|OUTDOOR|UNKNOWN)/u);
    assert.match(text,/\[F\. KDreams 出走表詳細\]/u);
    assert.match(text,/\[L\. KDreams オッズ\]/u);
    raceCount++;
  }
  const batch=api.buildPredictionBatchExportText({predictionFeed:today,selectedPredictionMaterialVenue:venue,selectedPredictionMaterialRace:venue.races[0],predictionBatchRange:"all",selectedVenueSummary:options.venueSummary,selectedVenueGradeLabel:venue.grade??"F2",selectedWeather:null,selectedWeatherFallbackText:"未取得",weatherByRace:{},weatherStatusByRace:{},predictionRegistrationIdentityCandidates:[oldCandidate]});
  assertNoRetired(batch.text);
  assert.equal(batch.raceCount,venue.races.length);
  assert.equal(section(batch.text).length,venue.races.length);
  assert.equal(batch.text.split("【共通バンク基本仕様】").length-1,1);
  for(const [i,t] of section(batch.text).entries()){
    const rno=Number(t.match(/^raceNumber: (\d+)$/mu)?.[1]);
    const matched=snapshots.get(venue.venueCode+"|"+rno);
    assert.equal(rno,venue.races[i].raceNo);
    assert(matched);
    const rr=rows(t);
    assert.equal(rr.length,matched.entries.length);
    for(const row of rr){
      const entry=matched.entries.find(e=>String(e.carNo)===row[0]);
      assert(entry);
      assert.equal(row[2],entry.registrationNo);
      assert.equal(exactName(row[1]),exactName(entry.name));
    }
  }
});
test("saved feed scope reconciles without claiming current or pre-start data",()=>{
  assert.equal(today.date,official.date);
  assert.equal(raceCount,official.entryRaceCount);
  assert.equal(riderCount,official.totalEntryCount);
  console.log(JSON.stringify({scope:"stored-feed replay; not live acquisition or pre-start certification",date:today.date,venues:today.venues.length,raceCount,riderCount}));
});
