import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { build } from "esbuild";

globalThis.__TEST_ONLY_GLOB__ = () => ({});
const bundled = await build({
  stdin: {
    contents: 'export { buildPredictionBatchExportText, buildPredictionExportText, buildPredictionOddsExport, buildPredictionWeatherExportLines, formatPredictionEvidenceTimestamp, resolvePredictionHourlyForecastIndex, formatPredictionWeatherNumber, formatPredictionWeatherTemperature, convertPredictionWeatherToResultWeatherActual, PAST_ANALYSIS_REFERENCE_TEXT, MISSING_PREDICTION_VENUE_SUMMARY } from "./src/pages/PageImplementations"; export { BANK_DIMENSIONS, BANK_MASTER_CHECKED_DATE, resolvePhysicalBank, buildPhysicalBankLines } from "./src/lib/physicalBankMaster";',
    resolveDir: process.cwd(), loader: "ts",
  },
  bundle: true, platform: "node", format: "esm", write: false,
  define: { "import.meta.env.BASE_URL": '"/"', "import.meta.env.DEV": "false", "import.meta.glob": "__TEST_ONLY_GLOB__" },
});
const api = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString("base64")}`);
const date = "2026-12-08";
const makeVenue = (code, count) => ({
  id: `TEST_ONLY_${code}`, venue: `TEST_ONLY_${code}`, venueCode: code, slug: `test-${code}`,
  grade: "F2", session: "day", raceIds: Array.from({length: count}, (_, i) => `TEST_RACE_${code}_${i + 1}_`),
  races: Array.from({length: count}, (_, i) => ({ raceNo: i + 1,
    raceId: `TEST_RACE_${code}_${i + 1}_`, title: "TEST_ONLY", time: "21:00",
    riders: [{ carNo: "1", name: `TEST_ONLY_RIDER_${code}_${i+1}_`, registrationNo: "099001" }],
  })),
});
const venues = [makeVenue("98", 7), makeVenue("99", 12)];
const feed = {date, venues};
const priority = "【最優先：全R分析・欠損再取得・競輪分析DB直接参照・v1.2完全準拠・Web保存互換】";
function assertPriorityInstructions(text) {
  assert(text.startsWith(priority));
  assert.equal(text.split(priority).length - 1, 1);
  assert(text.startsWith(api.PAST_ANALYSIS_REFERENCE_TEXT + "\n"));
  assert.equal(text.split("【過去分析データの参照先】").length - 1, 1);
  assert.equal(text.split("【予想出力フォーマット契約 / COPY RANGE】").length - 1, 1);
  assert(text.indexOf("【予想出力フォーマット契約 / COPY RANGE】") > api.PAST_ANALYSIS_REFERENCE_TEXT.length);
  assert(text.indexOf("【EX source contract】") > api.PAST_ANALYSIS_REFERENCE_TEXT.length);
  for (const token of ["109（A3:G3）→97→92（A53以降・B54）→93→83→49→51→120", "必須30列", "P01～P22およびP22a～e", "projectRuleVersion: v1.2", "INDEX: RESEARCH_ONLY_NOT_USED", "analysisGrade", "PRE_START", "POST_START_REFERENCE", "RESULT_KNOWN", "TIME_UNKNOWN", "PRE_ELIGIBLE", "REFERENCE_ONLY", "INDOOR_NA", "PARTIAL_PRE", "HOLD_DB_ACCESS", "■参考分析（購入・正式成績対象外）"]) {
    assert(api.PAST_ANALYSIS_REFERENCE_TEXT.includes(token), `missing shared priority instruction: ${token}`);
  }
  assert.doesNotMatch(text, /完全運用ルール v1\.1に|v1\.1のHOLD判定|v1\.1のHOLD規定/u);
}
test("single-R material begins with the same priority instructions and has a one-R COPY RANGE", () => {
  const venue = venues[1];
  const race = venue.races[3];
  const text = api.buildPredictionExportText({
    date, feed, venue, race, gradeLabel: "F2",
    venueSummary: api.MISSING_PREDICTION_VENUE_SUMMARY,
    weather: null, weatherFallbackText: "TEST_ONLY",
    memo: "", riderBasicText: "", recentPerformanceText: "",
    recentRaceText: "", matchupText: "", trackAffinityText: "",
    dataAnalysisText: "", oddsText: "",
  });
  assertPriorityInstructions(text);
  assert.match(text, /^必須対象R: 4R$/mu);
  assert(text.includes("TEST_ONLY_RIDER_99_4_"));
  assert(!text.includes("TEST_ONLY_RIDER_99_3_"));
});

for (const [venueIndex, range, start, end] of [[0,"1-7",1,7],[1,"1-6",1,6],[1,"7-final",7,12]]) {
  test(`range ${range} uses exactly ${start}–${end} of the clicked venue and date`, () => {
    const venue = venues[venueIndex], other = venues[1 - venueIndex];
    const result = api.buildPredictionBatchExportText({
      predictionFeed: feed, selectedPredictionMaterialVenue: venue, selectedPredictionMaterialRace: venue.races.at(-1),
      predictionBatchRange: range, selectedVenueSummary: api.MISSING_PREDICTION_VENUE_SUMMARY, selectedVenueGradeLabel:"F2",
      selectedWeather: null, selectedWeatherFallbackText:"TEST_ONLY", weatherByRace:{}, weatherStatusByRace:{},
      predictionRegistrationIdentityCandidates: [],
    });
    assert.equal(result.startR, start);
    assert.equal(result.endR, end);
    assert.equal(result.raceCount, end - start + 1);
    assert(result.text.includes(date));
    assert(!result.text.includes(other.venue));
    for (const race of venue.races) {
      assert.equal(result.text.includes(`TEST_ONLY_RIDER_${venue.venueCode}_${race.raceNo}_`), race.raceNo >= start && race.raceNo <= end);
    }
    assertPriorityInstructions(result.text);
    assert.match(result.text, /完全運用ルール v1\.2/u);
    assert.doesNotMatch(result.text, /完全運用ルール v1\.1に|v1\.1のHOLD判定|v1\.1のHOLD規定/u);
    for (const token of ["DB_PARTIAL", "HOLD_DB_ACCESS", "INDOOR_NA", "気象", "再取得", "analysisStatus", "analysisTimeClass", "oddsQuality", "evaluationEligibility", "■参考分析（購入・正式成績対象外）", "正式HOLD", "candidateCount: 0", "本文内コードフェンス禁止", "上書きしない"]) {
      assert(result.text.includes(token), `missing v1.2 migration guidance: ${token}`);
    }
  });
}
test("range buttons use their clicked range and never enqueue a wait for removed analysis", async () => {
  const page = await readFile("src/pages/PageImplementations.tsx", "utf8");
  assert.match(page, /onClick=\{\(\) => handlePredictionBatchCopy\(range\.id\)\}/u);
  assert.match(page, /buildPredictionBatchExportText\(\{ \.\.\.predictionBatchInput, predictionBatchRange: range \}\)/u);
  assert.match(page, /navigator\.clipboard\.writeText\(text\)/u);
  assert.doesNotMatch(page, /pendingPredictionBatchCopyRange/);
});

/* v1.2 odds material fixtures; no real race, provider request, or persisted data. */
const oddsDate = "2026-12-08";
const oddsVenue = "98";
const oddsRaceNo = 4;
const oddsUrl = "https://keirin.kdreams.jp/test/racedetail/9820261208010004/?pageType=odds&kakeshikiType=3rentan";
const oddsAt = "2026-12-08T10:00:00.000Z";
const oddsStart = "21:00";
function makeOddsRace(n) {
  const cars = Array.from({length:n},(_,i)=>String(i+1));
  const items = cars.flatMap(a=>cars.flatMap(b=>cars.filter(c=>a!==b&&a!==c&&b!==c).map(c=>({combination:[a,b,c].join("-"),odds:12.34,source:"kdreams"}))));
  const observation = {date:oddsDate,venueCode:oddsVenue,raceNo:oddsRaceNo,provider:"kdreams",fetchedAt:oddsAt,sourceUrl:oddsUrl};
  const acquisition = {...observation,requestedAt:oddsAt,status:"odds-verified",httpAttempted:true};
  return {raceNo:oddsRaceNo,time:oddsStart,riders:cars.map(carNo=>({carNo,name:"TEST_ONLY"})),
    oddsObservation:observation,oddsAcquisition:acquisition,oddsTrifecta:items,
    preRaceOddsSnapshot:{oddsObservation:observation,oddsAcquisition:acquisition,scheduledStartTime:oddsStart,riderCars:cars,oddsTrifecta:items,reusedAt:null}};
}
const exportOdds = race => api.buildPredictionOddsExport(race,oddsDate,oddsVenue);
const countOdds = text => [...text.matchAll(/\b[1-9]-[1-9]-[1-9]=[\d.]+/gu)].length;
for(const [n,expected] of [[7,210],[9,504]]) {
  test("verified odds material transfers every unique combination for "+n+" cars",()=>{
    const race=makeOddsRace(n), text=exportOdds(race);
    assert.match(text,/oddsQuality: VERIFIED_PRE/);
    assert.equal(countOdds(text),expected);
    assert.equal(new Set([...text.matchAll(/\b([1-9]-[1-9]-[1-9])=[\d.]+/gu)].map(x=>x[1])).size,expected);
    assert(text.includes("期待組数（掲載車番基準）="+expected+" / 保持="+expected+" / 検証済・出力="+expected));
    assert(text.includes(oddsUrl));
    assert(text.includes("2026-12-08T19:00:00.000+09:00"));
    assert(text.includes("=12.34"));
    assert(!text.includes("[3連単上位15件]"));
  });
}
test("partial snapshot is not full coverage",()=>{
  const race=makeOddsRace(7);
  race.preRaceOddsSnapshot.oddsTrifecta=race.oddsTrifecta.slice(0,15);
  const text=exportOdds(race);
  assert.match(text,/oddsQuality: PARTIAL_PRE/);
  assert.equal(countOdds(text),15);
});
test("snapshot is separate from newer post-start odds",()=>{
  const race=makeOddsRace(7);
  race.oddsObservation={...race.oddsObservation,fetchedAt:"2026-12-08T13:00:00Z"};
  race.oddsAcquisition={...race.oddsAcquisition,fetchedAt:race.oddsObservation.fetchedAt,requestedAt:race.oddsObservation.fetchedAt};
  race.oddsTrifecta=[{combination:"1-2-3",odds:9999,source:"kdreams"}];
  race.preRaceOddsSnapshot.reusedAt="2026-12-08T13:01:00Z";
  const text=exportOdds(race);
  assert.match(text,/oddsQuality: VERIFIED_PRE/);
  assert.equal(countOdds(text),210);
  assert(!text.includes("=9999"));
  assert(text.includes(oddsAt));
  assert(text.includes(race.preRaceOddsSnapshot.reusedAt));
});
for (const [label,mutate,reason] of [
  ["no original URL",r=>{r.preRaceOddsSnapshot=null; r.oddsObservation={...r.oddsObservation,sourceUrl:null};},"SOURCE_URL_NOT_RECORDED"],
  ["wrong race URL",r=>{r.preRaceOddsSnapshot.oddsObservation={...r.oddsObservation,sourceUrl:oddsUrl.replace("0004/","0005/")};},"SOURCE_URL_IDENTITY_MISMATCH"],
  ["wrong roster",r=>{r.riders=r.riders.slice(0,6);},"ROSTER_UNVERIFIED_OR_CHANGED"],
  ["duplicate combination",r=>{r.preRaceOddsSnapshot.oddsTrifecta=[r.oddsTrifecta[0],r.oddsTrifecta[0]];},"EXISTING_ODDS_VALIDATION_FAILED"],
  ["post-start without snapshot",r=>{r.preRaceOddsSnapshot=null;r.oddsObservation={...r.oddsObservation,fetchedAt:"2026-12-08T12:00:00Z"};r.oddsAcquisition={...r.oddsAcquisition,fetchedAt:r.oddsObservation.fetchedAt,requestedAt:r.oddsObservation.fetchedAt};},"AT_OR_AFTER_SCHEDULED_START"],
  ["changed to earlier start",r=>{r.time="18:59";},"AT_OR_AFTER_SCHEDULED_START"],
  ["latest identity conflict",r=>{r.oddsAcquisition={...r.oddsAcquisition,status:"identity-conflict-blocked"};},"LATEST_ACQUISITION_IDENTITY_CONFLICT"],
]) test("invalid odds withheld: "+label,()=>{
  const race=makeOddsRace(7); mutate(race); const text=exportOdds(race);
  assert.match(text,/oddsQuality: ASOF_UNVERIFIED/);assert.equal(countOdds(text),0);assert(text.includes(reason));
});
test("no odds values are not zero or HOLD of the whole analysis",()=>{
  const text=exportOdds({raceNo:oddsRaceNo,time:oddsStart,riders:[]});
  assert.match(text,/oddsQuality: UNAVAILABLE/);
  assert.equal(countOdds(text),0);
  assert(text.includes("採算評価のみ保留し展開分析を継続"));
});

/* STEP2-03: synthetic weather values only; no live HTTP or persisted data. */
const weatherDate="2026-12-08", weatherVenue="防府", weatherStart="09:10";
const makeWeather=()=>({
  weatherLabel:"晴", temperatureText:"11℃", windSpeedText:"13.2 km/h", windDirectionText:"北", precipitationText:"0.0 mm",
  updatedAtText:"09:00", referenceText:"基準時刻: 09:10発走 / 09:00予報採用",
  sourceUrl:"https://api.open-meteo.com/v1/forecast?latitude=34.0&longitude=131.5&timezone=Asia%2FTokyo&wind_speed_unit=kmh",
  sourceRequestedAt:"2026-12-07T23:00:00Z", sourceFetchedAt:"2026-12-07T23:00:01Z",
  targetVenue:weatherVenue,targetDate:weatherDate,targetRaceTime:weatherStart,forecastTargetJst:weatherDate+"T09:00",forecastKind:"HOURLY_FORECAST",
  latitude:34,longitude:131.5,windSpeedKmh:13.2,windDirectionDegrees:0,temperatureC:10.6,precipitationMm:0,weatherCode:0
});
const exportWeather=(w,date=weatherDate,venue=weatherVenue,start=weatherStart)=>api.buildPredictionWeatherExportLines(w,date,venue,start,"天気情報なし","OUTDOOR").join("\n");
test("weather clocks cross UTC midnight without changing JST race date",()=>{
  const text=exportWeather(makeWeather());
  assert.match(text,/weatherQuality: VERIFIED_PRE/);
  assert(text.includes("2026-12-08T08:00:01.000+09:00"));
  assert(text.includes("予報対象時刻JST: 2026-12-08T09:00+09:00"));
  assert(text.includes("予報対象時刻UTC: 2026-12-08T00:00:00.000Z"));
  assert(text.includes("風速: 3.67 m/s（原値 13.2 km/h"));
  assert(text.includes("風向: 北 / 0°"));
  assert(text.includes("気温: 10.6 ℃"));
  assert(text.includes("降水: 0 mm（予報対象時刻までの直前1時間合計）"));
  assert(text.includes("発走との対象時刻差: 10 分"));
  assert(text.includes("予報発表・モデル更新日時: 未取得"));
  assert(text.includes("場内実測ではない"));
});
test("missing weather values never become zeros; true zero is preserved",()=>{
  for(const v of [null,undefined,"",false,NaN,Infinity]){
    assert.equal(api.formatPredictionWeatherNumber(v,"km/h"),"観測値未提供");
    assert.equal(api.formatPredictionWeatherTemperature(v),"観測値未提供");
  }
  const w=makeWeather();w.windSpeedKmh=null;w.temperatureC=null;w.precipitationMm=null;
  const text=exportWeather(w);
  assert.match(text,/weatherQuality: PARTIAL_PRE/);
  for(const label of ["風速","気温","降水"]) assert(text.includes(label+": 未取得／事前利用不可"));
  assert(!text.includes("0.00 m/s"));
  w.windSpeedKmh=0; w.temperatureC=0; w.precipitationMm=0;
  const zero=exportWeather(w);
  assert(zero.includes("風速: 0.00 m/s"));
  assert(zero.includes("気温: 0 ℃"));
  assert(zero.includes("降水: 0 mm"));
});
test("select exact target day and nearby hourly forecast, no adjacent day fallback",()=>{
  const hourlyTimes=["2026-12-07T09:00","2026-12-08T08:00","2026-12-08T09:00","2026-12-08T10:00","2026-12-09T09:00"];
  assert.equal(api.resolvePredictionHourlyForecastIndex({hourlyTimes,isoDate:weatherDate,raceTime:"09:10"}),2);
  assert.equal(api.resolvePredictionHourlyForecastIndex({hourlyTimes:["2026-12-07T09:00"],isoDate:weatherDate,raceTime:"09:10"}),-1);
  assert.equal(api.resolvePredictionHourlyForecastIndex({hourlyTimes,isoDate:weatherDate,raceTime:"24:00"}),-1);
  assert.equal(api.resolvePredictionHourlyForecastIndex({hourlyTimes:["2026-12-08T05:00"],isoDate:weatherDate,raceTime:"09:10"}),-1);
  assert.equal(api.resolvePredictionHourlyForecastIndex({hourlyTimes:["2026-12-08T09:00Z"],isoDate:weatherDate,raceTime:"09:10"}),-1);
});
for(const [label,mutate,reason] of [
  ["at scheduled start",w=>{w.sourceFetchedAt="2026-12-08T00:10:00Z"},"AT_OR_AFTER_SCHEDULED_START"],
  ["after scheduled start",w=>{w.sourceFetchedAt="2026-12-08T03:00:00Z"},"AT_OR_AFTER_SCHEDULED_START"],
  ["original fetch missing",w=>{w.sourceFetchedAt=undefined},"ORIGINAL_FETCH_TIME_UNKNOWN"],
  ["clock without timezone",w=>{w.sourceFetchedAt="2026-12-08T08:00:00"},"ORIGINAL_FETCH_TIME_UNKNOWN"],
  ["request after completion",w=>{w.sourceRequestedAt="2026-12-07T23:01:00Z"},"REQUEST_TIME_UNVERIFIED"],
  ["different day",w=>{w.forecastTargetJst="2026-12-07T09:00"},"FORECAST_TARGET_MISMATCH"],
  ["distant target",w=>{w.forecastTargetJst=weatherDate+"T11:00"},"FORECAST_TARGET_MISMATCH"],
  ["current model fallback",w=>{w.forecastKind="CURRENT_MODEL_FALLBACK"},"NOT_RACE_HOURLY_FORECAST"],
  ["different race time",w=>{w.targetRaceTime="09:50"},"RACE_CONTEXT_UNVERIFIED"],
  ["different venue",w=>{w.targetVenue="小倉"},"RACE_CONTEXT_UNVERIFIED"],
  ["bad source",w=>{w.sourceUrl="https://example.invalid/weather"},"SOURCE_URL_UNVERIFIED"],
  ["different coordinates",w=>{w.latitude=35},"SOURCE_URL_UNVERIFIED"],
  ["legacy missing raw context",w=>{w.targetDate=undefined},"RACE_CONTEXT_UNVERIFIED"],
])test("withhold unverified pre-race weather: "+label,()=>{
  const w=makeWeather();mutate(w);const text=exportWeather(w);
  assert.match(text,/weatherQuality: ASOF_UNVERIFIED/);
  assert(text.includes(reason));
  for(const label of ["天候","気温","風速","風向","降水"])assert(text.includes(label+": 未取得／事前利用不可"));
  assert(!text.includes("3.67 m/s"));
});
test("no weather only suspends weather corrections",()=>{
  const text=exportWeather(null);
  assert.match(text,/weatherQuality: UNAVAILABLE/);
  assert(text.includes("該当気象補正のみ保留し、他の分析を継続"));
});
test("evidence clocks preserve original, UTC and JST",()=>{
  assert(api.formatPredictionEvidenceTimestamp("2026-12-08T08:00:00+09:00").includes("UTC 2026-12-07T23:00:00.000Z"));
  assert(api.formatPredictionEvidenceTimestamp("2026-12-07T23:00:00Z").includes("JST 2026-12-08T08:00:00.000+09:00"));
  for(const v of [null,undefined,"08:00","2026-12-08T08:00:00","invalid"])assert.equal(api.formatPredictionEvidenceTimestamp(v),"未確認");
});
test("new review weather does not substitute forecast target for fetch clock",()=>{
  const w=makeWeather(), actual=api.convertPredictionWeatherToResultWeatherActual(w);
  assert.equal(actual.fetchedAt,w.sourceFetchedAt);
  assert(actual.referenceText.includes("場外モデル予報・場内実測ではない"));
  w.sourceFetchedAt=undefined;
  assert.equal(api.convertPredictionWeatherToResultWeatherActual(w).fetchedAt,undefined);
});

/* STEP2-04: physical bank master, conservative historical/transfer handling and weather applicability. */
const bankDate=api.BANK_MASTER_CHECKED_DATE;
const bank=(venueCode,venue,extra={})=>({venueCode,venue,...extra});
const bankLines=(v,date=bankDate)=>api.buildPhysicalBankLines(v,date).join("\n");
test("42 unique physical bank reference rows and correct circumference distribution",()=>{
  const rows=api.BANK_DIMENSIONS;
  assert.equal(rows.length,42);
  assert.equal(new Set(rows.map(r=>r[0])).size,42);
  assert.equal(new Set(rows.map(r=>r[1])).size,42);
  for(const [length,count] of [[333,6],[335,1],[400,32],[500,3]])assert.equal(rows.filter(r=>r[2]===length).length,count);
  for(const row of rows){
    assert(row.slice(2).every(n=>Number.isFinite(n)&&n>0));
    assert(row[3]<row[2]);
    assert(row[4]<45);
    const resolved=api.resolvePhysicalBank(bank(row[0],row[1]),bankDate);
    if(row[0]==="54"){assert.equal(resolved.row,null);assert.equal(resolved.weatherApplicability,"UNKNOWN");continue;}
    assert.equal(resolved.row[0],row[0]);
    assert.equal(resolved.weatherApplicability,["22","81"].includes(row[0])?"INDOOR_NA":"OUTDOOR");
  }
});
test("four audited venue geometries including Matsusaka missing master markdown",()=>{
  for(const [code,name,length,straight] of [["63","防府",333,42.5],["24","宇都宮",500,63.3],["81","小倉",400,56.9],["47","松阪",400,61.5]]){
    const txt=bankLines(bank(code,name));
    assert(txt.includes("- 周長: "+length+" m"));
    assert(txt.includes("- みなし直線: "+straight+" m"));
    assert(txt.includes("寸法source:"));
    assert(txt.includes("二次資料"));
    assert(txt.includes("ホーム／バック方位: 未確認"));
  }
  assert(bankLines(bank("22","前橋")).includes("- 周長: 335 m"));
});
test("PIST6 is separate from standard bank dimensions",()=>{
  const v=bank("32","千葉");
  assert.equal(api.resolvePhysicalBank(v,bankDate).weatherApplicability,"INDOOR_NA");
  assert.equal(api.resolvePhysicalBank(v,bankDate).row,null);
  assert(bankLines(v).includes("PIST6別形式"));
  assert(!bankLines(v).includes("500 m"));
});
test("uncertain identity, redevelopment, transfer and historical dates never use guessed bank dimensions",()=>{
  for(const [v,date] of [
    [bank("54","向日町"),bankDate],[bank("54","京都向日町",{title:"京紅葉賞in奈良"}),bankDate],
    [bank("22","小倉"),bankDate],[bank(undefined,"小倉"),bankDate],
    [bank("99","TEST_ONLY"),bankDate],[bank("81","小倉"),"2026-12-08"],
    [bank("81","小倉"),"2027-02-30"],[bank("81","小倉",{title:"開催 in 奈良"}),bankDate],
    [bank("81","小倉",{races:[{title:"奈良競輪場にて開催"}]}),bankDate],
  ]){
    assert.equal(api.resolvePhysicalBank(v,date).weatherApplicability,"UNKNOWN");
    assert.equal(api.resolvePhysicalBank(v,date).row,null);
    assert(bankLines(v,date).includes("周長: 未確認"));
    assert(!bankLines(v,date).includes("周長: 400 m"));
  }
  assert.equal(api.resolvePhysicalBank(bank("37","伊東温泉競輪場"),bankDate).weatherApplicability,"OUTDOOR");
});
test("indoor or unknown applicability never exposes external values for direct weather correction",()=>{
  for(const [kind,status] of [["INDOOR_NA","NOT_APPLICABLE"],["UNKNOWN","WITHHELD"]]){
    for(const w of [makeWeather(),null]){
      const txt=api.buildPredictionWeatherExportLines(w,weatherDate,weatherVenue,weatherStart,"天気情報なし",kind).join("\n");
      assert(txt.includes("weatherApplicability: "+kind));
      assert(txt.includes("weatherUse: "+status));
      assert(!txt.includes("風速: 3.67 m/s"));
      assert(!txt.includes("気温: 10.6 ℃"));
      assert(!txt.includes("降水: 0 mm"));
      assert(txt.includes("未取得もHOLD理由にしない"));
    }
  }
  assert(exportWeather(makeWeather()).includes("weatherUse: OUTDOOR_MODEL_REFERENCE"));
});
test("single and batch material use independent physical bank master and explicit applicability",()=>{
  const venue={...makeVenue("81",7),venue:"小倉"};
  const race=venue.races[0];
  const single=api.buildPredictionExportText({date:bankDate,feed:{date:bankDate,venues:[venue]},venue,race,gradeLabel:"F2",venueSummary:api.MISSING_PREDICTION_VENUE_SUMMARY,weather:null,weatherFallbackText:"未取得",memo:"",riderBasicText:"",recentPerformanceText:"",recentRaceText:"",matchupText:"",trackAffinityText:"",dataAnalysisText:"",oddsText:""});
  const batch=api.buildPredictionBatchExportText({predictionFeed:{date:bankDate,venues:[venue]},selectedPredictionMaterialVenue:venue,selectedPredictionMaterialRace:race,predictionBatchRange:"1-7",selectedVenueGradeLabel:"F2",selectedVenueSummary:api.MISSING_PREDICTION_VENUE_SUMMARY,selectedWeather:null,selectedWeatherFallbackText:"未取得",weatherByRace:{},weatherStatusByRace:{},predictionRegistrationIdentityCandidates:[]});
  assert(single.includes("- みなし直線: 56.9 m"));
  assert(single.includes("weatherUse: NOT_APPLICABLE"));
  assert.equal(batch.text.split("- みなし直線: 56.9 m").length-1,1);
  assert.equal(batch.text.split("weatherUse: NOT_APPLICABLE").length-1,7);
});
