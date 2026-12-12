import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { verifiedKdreamsGroupedLineup, sameLineupRiderIdentity, lineupRosterMatches, lineupRosterSnapshot, kdreamsRaceIdMatches } from "../src/lib/verifiedKdreamsLineup.mjs";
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

const withObservationV2 = r => ({
  ...r,
  lineupObservation: { ...r.lineupObservation, version: 2,
    raw: r.kdreamsLineupRaw, sourceUrl: r.riders[0].supplementarySource.url,
    roster: lineupRosterSnapshot(r.riders) },
});
test("Kdreams URL event day matches the target day, including month/year boundaries", () => {
  const r = makeRace();
  assert.equal(verifiedKdreamsGroupedLineup(r), "14 526 37");
  for (const [id, expected] of [
    ["3820261212010005", true],
    ["3820261211020005", true],
    ["3820261210030005", true],
    ["3820261112010005", false],
    ["3820261212000005", false],
    ["3820261212010105", false],
    ["3820260230010005", false],
  ]) {
    assert.equal(kdreamsRaceIdMatches(id, date, venueCode, 5), expected, id);
    const x = structuredClone(r);
    x.riders.forEach(y => y.supplementarySource.url = "https://keirin.kdreams.jp/shizuoka/racedetail/" + id + "/");
    assert.equal(Boolean(verifiedKdreamsGroupedLineup(x)), expected, id);
  }
  assert.equal(kdreamsRaceIdMatches("3820261231020005", "2027-01-01", "38", 5), true);
  assert.equal(kdreamsRaceIdMatches("3820261130020005", "2026-12-01", "38", 5), true);
});
test("v2 observation binds original raw, roster, source URL and acquisition time", () => {
  const r = withObservationV2(makeRace());
  assert.equal(verifiedKdreamsGroupedLineup(r), "14 526 37");
  for (const mutate of [
    x => { x.riders[0].registrationNo = "999999"; },
    x => { x.riders[0].name = "different"; },
    x => { x.riders[0].carNo = "8"; },
    x => { x.riders[0].registrationNo = x.riders[1].registrationNo; },
    x => { x.kdreamsLineupRaw = "15 426 37"; },
    x => { delete x.lineupObservation.roster; },
    x => { delete x.lineupObservation.sourceUrl; },
    x => { x.lineupObservation.identityConflict = true; },
    x => { x.lineupObservation.raw = "14 52 637"; },
    x => { x.time = "24:00"; },
    x => { x.riders = {}; },
  ]) {
    const x = structuredClone(r);
    mutate(x);
    assert.equal(verifiedKdreamsGroupedLineup(x), "");
  }
  assert.equal(verifiedKdreamsGroupedLineup(r), "14 526 37", "test copies must not mutate original");
});
test("official update flags conflict without changing the old observation or result/payouts", () => {
  const r = withObservationV2(makeRace());
  const official = makeOfficial(r);
  official.entries[0].registrationNo = "999999";
  official.entries[0].name = "replacement";
  const x = todayUpdateTestApi.applyOfficialEntryToRace(r, official, "test");
  assert.equal(x.lineupObservation.identityConflict, true);
  assert.equal(x.lineupObservation.raw, r.lineupObservation.raw);
  assert.deepEqual(x.lineupObservation.roster, r.lineupObservation.roster);
  assert.equal(r.lineupObservation.identityConflict, undefined);
  assert.equal(verifiedKdreamsGroupedLineup(x), "");
  assert.equal(x.riders[0].registrationNo, "999999");
  assert.equal(x.riders[0].supplementarySource, undefined);
  assert.equal(x.result, r.result);
  assert.equal(x.payouts, r.payouts);
});
// Execute actual TSX function declarations, not copies of their logic. React UI rendering
// and the full build remain separate browser/CI checks.
function loadActualFunctions(relativePath, names, bindings, exports) {
  const file = readFileSync(new URL(relativePath, import.meta.url), "utf8");
  const source = ts.createSourceFile(relativePath, file, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const chosen = new Map();
  for (const statement of source.statements) {
    const name = ts.isFunctionDeclaration(statement) ? statement.name?.text
      : ts.isVariableStatement(statement) && statement.declarationList.declarations.length === 1
        ? statement.declarationList.declarations[0].name.getText(source) : "";
    if (names.includes(name)) chosen.set(name, statement.getText(source).replace(/^export\s+/u, ""));
  }
  assert.equal(chosen.size, names.length, "all actual function declarations found");
  const output = ts.transpileModule([...chosen.values()].join("\n"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  return new Function(...Object.keys(bindings), output + "\nreturn {" + exports.join(",") + "};")(...Object.values(bindings));
}
const browser = loadActualFunctions("../src/pages/RacesPage.tsx", [
  "formatOfficialEntryNumber", "mapOfficialEntryToLiveRider", "appendOfficialEntrySourceNote", "mergeOfficialRaceIntoLiveRace",
], { sameLineupRiderIdentity, lineupRosterMatches }, ["mergeOfficialRaceIntoLiveRace"]);
const prediction = loadActualFunctions("../src/pages/PageImplementations.tsx", [
  "isPredictionGirlsRace", "getPredictionLineupCandidates", "parsePredictionLineupRaw", "hasPredictionLineupEvidence",
  "resolvePredictionLineup", "buildPredictionVerifiedLineupRaw", "buildPredictionLineupOrderRaw", "buildPredictionLineupGroups",
], { verifiedKdreamsGroupedLineup, lineupRosterMatches }, ["buildPredictionVerifiedLineupRaw", "buildPredictionLineupOrderRaw", "buildPredictionLineupGroups"]);
test("browser official overlay uses actual rider identity and shares the prediction gate", () => {
  const r = withObservationV2(makeRace());
  r.riders[0].comment = "original rider only";
  const official = { ...makeOfficial(r), entryStatus: "available" };
  const normal = browser.mergeOfficialRaceIntoLiveRace(r, official, false);
  assert.equal(prediction.buildPredictionVerifiedLineupRaw(normal, {date, venueCode}), "14 526 37");
  assert.deepEqual(prediction.buildPredictionLineupGroups(normal), ["1-4", "5-2-6", "3-7"]);
  assert.equal(prediction.buildPredictionLineupOrderRaw(normal), "1 4 5 2 6 3 7");
  assert.equal(normal.riders[0].comment, "original rider only");
  for (const mutate of [
    e => { e.registrationNo = "999999"; },
    e => { e.name = "replacement"; },
    e => { e.registrationNo = ""; },
  ]) {
    const x = structuredClone(official);
    mutate(x.entries[0]);
    const merged = browser.mergeOfficialRaceIntoLiveRace(r, x, false);
    assert.equal(merged.riders[0].supplementarySource, undefined);
    assert.equal(merged.riders[0].comment, "");
    assert.equal(merged.lineupObservation.identityConflict, true);
    assert.equal(prediction.buildPredictionVerifiedLineupRaw(merged), "");
    assert.deepEqual(prediction.buildPredictionLineupGroups(merged), []);
    assert.equal(merged.result, r.result);
    assert.equal(merged.payouts, r.payouts);
  }
});
test("no evidence cannot become a confirmed group in either page", () => {
  const r = withObservationV2(makeRace());
  const x = { ...r, lineup: r.kdreamsLineupRaw, lineupObservation: null };
  assert.equal(prediction.buildPredictionVerifiedLineupRaw(x), "");
  assert.deepEqual(prediction.buildPredictionLineupGroups(x), []);
  assert.equal(prediction.buildPredictionLineupOrderRaw(x), "1 4 5 2 6 3 7");
  assert.equal(prediction.buildPredictionVerifiedLineupRaw(r, { date: "2026-12-13", venueCode }), "");
  assert.equal(prediction.buildPredictionVerifiedLineupRaw({ ...r, isGirls: true }), "");
  const invalid = { ...x, lineup: "14 526 33", kdreamsLineupRaw: "14 526 33" };
  assert.equal(prediction.buildPredictionLineupOrderRaw(invalid), "");
  const page = readFileSync(new URL("../src/pages/RacesPage.tsx", import.meta.url), "utf8");
  assert.match(page, /parseRacesPageLineup\(verifiedRaceLineup\)/u);
  assert.match(page, /lineup: raceHasGirls \? undefined : verifiedRaceLineup \|\| undefined/u);
});
