import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { build } from "esbuild";

globalThis.__TEST_ONLY_GLOB__ = () => ({});
const bundled = await build({
  stdin: {
    contents: 'export { buildPredictionBatchExportText, buildPredictionExportText, PAST_ANALYSIS_REFERENCE_TEXT, MISSING_PREDICTION_VENUE_SUMMARY } from "./src/pages/PageImplementations";',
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
