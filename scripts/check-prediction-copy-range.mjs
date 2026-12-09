import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { build } from "esbuild";

globalThis.__TEST_ONLY_GLOB__ = () => ({});
const bundled = await build({
  stdin: {
    contents: 'export { buildPredictionBatchExportText, MISSING_PREDICTION_VENUE_SUMMARY } from "./src/pages/PageImplementations";',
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
    assert.equal(result.text.split("【過去分析データの参照先】").length - 1, 1);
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
