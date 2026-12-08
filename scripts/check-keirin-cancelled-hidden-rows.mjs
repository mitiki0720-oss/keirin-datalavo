import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { build } from "esbuild";
import { createRaceResult, validateOfficialResultIdentity } from "./update-keirin-jp-results.mjs";
import { todayUpdateTestApi } from "./update-today-races.mjs";
import { slackDeliveryTestApi as slack } from "./notify-slack-hits.mjs";

const date = "2026-12-08", venueCode = "81", raceNumber = 1;
const groups = ["WH2", "WT2", "SH2", "ST2", "RH3", "RT3", "W"];
const starters = Array.from({length: 7}, (_, n) =>
  ({ syaban: String(n + 1), sensyuName: `TEST_ONLY_${n + 1}`, sensyuRegistNo: `99000${n + 1}` }));
const meta = { flgRaceEnd: true, flgActvRaceBtn: true, rcvKekka: "1", rcvRefund: "1" };
function context() {
  return structuredClone({
    date, venueCode, raceNumber,
    entries: { resultCd: 0, bKeirinjyoCd: venueCode, sensyuTypeInfo: starters },
    detail: { resultCd: 0, C0201data: {
      selKaisai: "20261208", selKjyoCd: venueCode, selRaceNo: raceNumber, flgSectionCancel: true,
      flgRaceCancel: false, hhMessage: "1レースは中止となりました。", C0201race: [meta],
      C0201racedtl: { C0201sensyu: starters.map(rider => ({ carNum: rider.syaban, numPlayer: rider.sensyuRegistNo })) },
    } },
    data: { resultCd: 0, tyakujyunDispFlg: false, haraiGakuDispFlg: true, syabanItemDispFlg: false,
      tyakujyunItemSubData: [{ ...starters[0], tyaku: "", kojinStateItemSubData: [{ kojinState: "欠場", tyakuNote: "" }] }],
      haraiGakuSubData: { APartReturnDispFlg: false, ...Object.fromEntries(groups.map((group, i) =>
        [group + "HaraiGakuDispItemSubData", [{ haraiGaku: i < 2 ? "【未発売】" : "【全返還】", kumiDispFlg: false, ninkiDispFlg: false }]])) },
    },
  });
}
const normalize = c => createRaceResult(raceNumber, meta, c.data, validateOfficialResultIdentity(c));

test("hidden absent rider is not a finisher on a proven cancellation", () => {
  const race = normalize(context());
  assert.equal(race.officialPublicationState.kind, "cancelled");
  assert.equal(race.resultStatus, "pending");
  assert.equal(race.operationStatus, "cancelled");
  assert.deepEqual(race.finishOrder, []);
  assert.equal(race.payout2tan, null);
  assert.equal(race.payout3tan, null);
  assert.equal(race.payouts.trifecta[0].payoutYen, null);
});

for (const [name, mutate, expected] of [
  ["wrong official day", c => { c.detail.C0201data.selKaisai = "20261207"; }, /RACE_IDENTITY_MISMATCH/],
  ["wrong venue", c => { c.entries.bKeirinjyoCd = "82"; }, /RACE_IDENTITY_MISMATCH/],
  ["wrong race", c => { c.detail.C0201data.selRaceNo = 2; }, /RACE_IDENTITY_MISMATCH/],
  ["unavailable JSJ006", c => { c.entries.resultCd = 1; }, /RACE_IDENTITY_MISMATCH/],
  ["wrong rider", c => { c.data.tyakujyunItemSubData[0].sensyuRegistNo = "999999"; }, /ROW_IDENTITY_MISMATCH/],
  ["falsely ranked hidden row", c => { c.data.tyakujyunItemSubData[0].tyaku = "1"; }, /ROW_FORMAT_INVALID/],
  ["duplicate absence row", c => { c.data.tyakujyunItemSubData.push(c.data.tyakujyunItemSubData[0]); }, /ROW_IDENTITY_MISMATCH/],
  ["wrong note", c => { c.detail.C0201data.hhMessage = "2レースは中止となりました。"; }, /CANCELLATION_EVIDENCE_MISSING/],
  ["missing cancel flag", c => { c.detail.C0201data.flgSectionCancel = false; }, /CANCELLATION_EVIDENCE_MISSING/],
  ["payout with an actual winning combination", c => { c.data.haraiGakuSubData.RT3HaraiGakuDispItemSubData =
    [{kumiBan:"1-2-3", haraiGaku:"1200", kumiDispFlg:true, ninkiDispFlg:true}]; }, /REFUND_PAYOUT_CONTRADICTION/],
  ["non-cancelled hidden result", c => { c.data.syabanItemDispFlg = true; }, /RACE_IDENTITY_MISMATCH/],
]) test(name, () => { const c = context(); mutate(c); assert.throws(() => normalize(c), expected); });

test("identity mismatch diagnostics include only field and normalized comparison", () => {
  const c = context();
  c.detail.C0201data.selKaisai = "20261207";
  assert.throws(() => normalize(c), error => {
    assert.deepEqual(error.mismatches, [{ field: "JSJ001.selKaisai", expected: date, actual: "2026-12-07" }]);
    return true;
  });
});

test("today overlay retains other results, identifies cancellation and cannot trigger Slack", () => {
  const race = normalize(context()), normal = { raceNo: 2, resultStatus: "confirmed", resultTop3: [{carNo:"2"}] };
  const result = { raceNo: 1, resultStatus: "pending", resultTop3: [{carNo:"1"}] };
  const today = {date, venues: [{venue:"TEST_ONLY", venueCode, races:[result, normal]}]};
  const feed = {date, errorCount:0, source:{provider:"KEIRIN.JP"},
    venues:[{date, venueCode, venueName:"TEST_ONLY", races:[race]}]};
  const map = todayUpdateTestApi.buildOfficialAllRefundRaceMap(date, feed);
  assert.equal(todayUpdateTestApi.applyOfficialAllRefundResults(today, map).appliedCount, 1);
  assert.equal(result.raceOperationStatus, "cancelled");
  assert.equal(result.resultStatus, "pending");
  assert.deepEqual(result.resultTop3, []);
  assert.equal(result.result.reviewSettlementEligible, false);
  assert.equal(normal.resultStatus, "confirmed");
  assert.equal(slack.resolveSettledResult(null, {date, venueName:"TEST_ONLY", venueCode, raceNo:1,race:result}), null);
  assert.equal(todayUpdateTestApi.buildOfficialAllRefundRaceMap("2026-12-09", feed).size, 0);
  assert.equal(todayUpdateTestApi.buildOfficialAllRefundRaceMap(date, {...feed, errorCount:1}).size, 0);
  const prior = { raceNo: 1, resultStatus: "confirmed", raceOperationSource: "KEIRIN.JP:JSJ012", result: { status: "confirmed" } };
  assert.equal(todayUpdateTestApi.applyOfficialAllRefundResults({date,venues:[{venue:"TEST_ONLY",venueCode,races:[prior]}]}, map).appliedCount, 0);
  assert.equal(prior.resultStatus, "confirmed");
});

if (process.env.KOKURA_IDENTITY_PROOF_DIR) test("read-only captured official proof: hashed source and exact cancellation", () => {
  const expected = {
    JSJ012: "15e01918daab81fbd1c3a2fc6503af5d2349b84ea35af4238d2ece68aab91e75",
    JSJ006: "57168e2c71eed571007e6577cee8bfa73689882487d3ebb405ab4eb6fe565578",
    JSJ001: "01be123b8d9e42c6f0743d45009a9f6a8a1ee8e3b8cf81777237587b925bf87e",
  };
  const [data, entries, detail] = Object.entries(expected).map(([api, sha]) => {
    const bytes = readFileSync(`${process.env.KOKURA_IDENTITY_PROOF_DIR}/${api}-${sha}.json`);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), sha);
    return JSON.parse(bytes);
  });
  const race = normalize({ date, venueCode, raceNumber, data, entries, detail });
  assert.equal(race.operationStatus, "cancelled");
  assert.deepEqual(race.finishOrder, []);
  assert.equal(race.payout3tan, null);
});

if (process.env.KOKURA_TODAY_PROOF_DIR) test("actual Review recognizes the isolated official cancellation and never charges an old miss", async () => {
  const folder = process.env.KOKURA_TODAY_PROOF_DIR;
  const today = JSON.parse(readFileSync(`${folder}/today-12-08-official-only.json`, "utf8"));
  const official = JSON.parse(readFileSync(`${folder}/replay-2026-12-08-official-results.json`, "utf8"));
  const source = readFileSync("src/pages/ReviewPage.tsx", "utf8");
  globalThis.__TEST_ONLY_GLOB__ = () => ({});
  const bundled = await build({
    stdin: { contents: source + "\nexport { attachReviewOfficialRefundEvidence, isReviewAllRefundRace, resolveReviewRacePerformance };",
      resolveDir: "src/pages", loader: "tsx" },
    bundle: true, platform: "node", format: "esm", write: false,
    define: { "import.meta.env.BASE_URL": '"/"', "import.meta.env.DEV": "false", "import.meta.glob": "__TEST_ONLY_GLOB__" },
  });
  const review = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString("base64")}`);
  const feed = review.attachReviewOfficialRefundEvidence(today, official);
  const race = feed.venues.find(venue => venue.venueCode === venueCode).races.find(row => row.raceNo === raceNumber);
  assert(review.isReviewAllRefundRace(race));
  const previous = { date, venue: "小倉", raceNumber, investment: 100, investmentSource: "manual", hitStatus: "miss", resultOrder: "1-2-3" };
  const performance = review.resolveReviewRacePerformance({ predictionText: "TEST_ONLY" }, previous, race);
  assert.equal(performance.status, "pending");
  assert.equal(performance.refund.status, "pending");
  assert.equal(performance.actualProfit, undefined);
  assert.equal(previous.hitStatus, "miss");
});
