import test from "node:test";
import assert from "node:assert/strict";
import { verifiedKdreamsGroupedLineup } from "../src/lib/verifiedKdreamsLineup.mjs";
import { todayUpdateTestApi } from "./update-today-races.mjs";
const date = "2026-12-12", venueCode = "38", fetchedAt = "2026-12-11T15:08:07.405Z";
const url = "https://keirin.kdreams.jp/shizuoka/racedetail/3820261212010005/";
const makeRace = () => ({
  date, venueCode, raceNo: 5, time: "22:00", title: "A級特予選",
  lineup: "1 4 5 2 6 3 7", kdreamsLineupRaw: "14 526 37",
  lineupObservation: { date, venueCode, raceNo: 5, provider: "kdreams", fetchedAt },
  riders: Array.from({ length: 7 }, (_, i) => ({
    carNo: String(i + 1), registrationNo: String(10000 + i).padStart(6, "0"), name: "test" + i,
    grade: "A1", supplementarySource: { name: "kdreams:racedetail", url, fetchedAt },
  })),
  result: { status: "pending" }, payouts: [],
});
const makeOfficial = r => ({
  lineup: "1 4 5 2 6 3 7", raceMeta: { startTime: r.time },
  entries: r.riders.map(x => ({ carNo: x.carNo, registrationNo: x.registrationNo, name: x.name, raceClass: x.grade })),
});
test("same-race grouped observation survives official overlay", () => {
  const r = makeRace();
  const result = todayUpdateTestApi.applyOfficialEntryToRace(r, makeOfficial(r), "test");
  assert.equal(result.lineup, "14 526 37");
  assert.equal(result.kdreamsLineupRaw, r.kdreamsLineupRaw);
  assert.equal(result.lineupObservation, r.lineupObservation);
  assert.equal(result.result, r.result);
  assert.equal(result.payouts, r.payouts);
  assert.equal(r.lineup, "1 4 5 2 6 3 7");
});
test("flat order, duplicates, incomplete roster, wrong context and invalid evidence are rejected", () => {
  const r = makeRace();
  for (const x of [
    { ...r, kdreamsLineupRaw: "1 4 5 2 6 3 7" },
    { ...r, kdreamsLineupRaw: "14 526 33" },
    { ...r, kdreamsLineupRaw: "14 526" },
    { ...r, lineupObservation: { ...r.lineupObservation, date: "2026-12-11" } },
    { ...r, lineupObservation: { ...r.lineupObservation, raceNo: 6 } },
    { ...r, lineupObservation: { ...r.lineupObservation, fetchedAt: "2026-12-12T13:30:00Z" } },
    { ...r, riders: r.riders.map((x,i) => i ? x : { ...x, supplementarySource: undefined }) },
    { ...r, riders: r.riders.map((x,i) => i ? x : { ...x, registrationNo: "" }) },
  ]) assert.equal(verifiedKdreamsGroupedLineup(x), "");
  assert.equal(verifiedKdreamsGroupedLineup(r, { date: "2026-12-13" }), "");
  assert.equal(verifiedKdreamsGroupedLineup(r, { venueCode: "31" }), "");
});
test("girls' order and official identity conflict are not promoted", () => {
  const r = makeRace();
  assert.equal(verifiedKdreamsGroupedLineup({ ...r, isGirls: true }), "");
  const official = makeOfficial(r);
  official.entries[0].registrationNo = "999999";
  const result = todayUpdateTestApi.applyOfficialEntryToRace(r, official, "test");
  assert.equal(result.lineup, official.lineup);
  assert.equal(result.kdreamsLineupRaw, r.kdreamsLineupRaw);
});
