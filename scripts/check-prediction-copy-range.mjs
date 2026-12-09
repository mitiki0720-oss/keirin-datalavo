import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { build } from "esbuild";

globalThis.__TEST_ONLY_GLOB__ = () => ({});
const bundled = await build({
  stdin: {
    contents: 'export { buildPredictionBatchExportText, buildPredictionExportText, buildPredictionOddsExport, PAST_ANALYSIS_REFERENCE_TEXT, MISSING_PREDICTION_VENUE_SUMMARY } from "./src/pages/PageImplementations";',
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
