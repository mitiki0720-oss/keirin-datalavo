import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { verifiedKdreamsGroupedLineup, verifiedCorroboratedLineup, officialLineupReferenceRaw, officialLineupComparison, officialPreferredVerifiedLineup, createOfficialLineupReference, createLineupCorroboration, sameLineupRiderIdentity, lineupRosterMatches, lineupRosterSnapshot, kdreamsRaceIdMatches } from "../src/lib/verifiedKdreamsLineup.mjs";
import { todayUpdateTestApi } from "./update-today-races.mjs";
import { needsLineupEntryRefresh, buildTodayUpdatePlan } from "./lib/today-update-plan.mjs";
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
], { verifiedKdreamsGroupedLineup, verifiedCorroboratedLineup, lineupRosterMatches, officialLineupReferenceRaw, officialPreferredVerifiedLineup }, ["buildPredictionVerifiedLineupRaw", "buildPredictionLineupOrderRaw", "buildPredictionLineupGroups"]);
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


// Synthetic fixture: Kdreams original IDs are missing. The separately observed
// official positions and the official full registration roster corroborate grouping.
function crossSourceFixture() {
  const full = makeRace();
  const r = withObservationV2({ ...full, riders: full.riders.map(x => ({ ...x, registrationNo: "" })) });
  const official = {
    ...makeOfficial(full), raceNumber: r.raceNo, entryStatus: "available",
    operationStatus: "scheduled", raceEnded: false, official: { bKeirinjyoCd: venueCode },
    lineup: "3 7 1 4 5 2 6",
    officialLineup: {
      source: "KEIRIN.JP:JSJ005:narabiyoso", lineup: "3 7 1 4 5 2 6",
      positions: [3,7,1,4,5,2,6].map((n,i) => ({ carNo: String(n), position: [1,2,4,5,7,8,9][i] })),
      evidence: { date, venueCode, raceNo: 5,
        entryUrl: "https://keirin.jp/pc/json?encp=test-only&type=JSJ006",
        lineupUrl: "https://keirin.jp/pc/json?encp=test-only&type=JSJ005",
        entryFetchedAt: "2026-12-12T00:10:00Z", lineupFetchedAt: "2026-12-12T00:11:00Z" },
    },
  };
  const context = { date, venueCode, checkedAt: "2026-12-12T00:12:00Z" };
  return { r, official, context };
}

test("new v2 observations with missing source IDs use independent evidence without changing originals", () => {
  const { r, official, context } = crossSourceFixture();
  const original = structuredClone(r.lineupObservation);
  const x = todayUpdateTestApi.applyOfficialEntryToRace(r, official, "fixture", context);
  assert.equal(x.lineupObservation.identityConflict, true);
  assert.deepEqual(x.lineupObservation.roster, original.roster);
  assert.deepEqual(r.lineupObservation, original);
  assert.equal(verifiedKdreamsGroupedLineup(x), "");
  assert.equal(verifiedCorroboratedLineup(x), "37 14 526");
  assert.equal(x.lineup, "37 14 526");
  assert.equal(prediction.buildPredictionVerifiedLineupRaw(x, {date, venueCode}), "37 14 526");
  assert.deepEqual(prediction.buildPredictionLineupGroups(x), ["3-7", "1-4", "5-2-6"]);
  assert.equal(prediction.buildPredictionLineupOrderRaw(x), "3 7 1 4 5 2 6");
  assert.equal(prediction.buildPredictionVerifiedLineupRaw(browser.mergeOfficialRaceIntoLiveRace(x, official, false)), "37 14 526");
  assert.equal(x.result, r.result);
  assert.equal(x.payouts, r.payouts);
  assert.equal(verifiedCorroboratedLineup(x, {date:"2026-12-13"}), "");
});

test("cross-source gate rejects actual conflicts, missing/late evidence, and girls", () => {
  for (const mutate of [
    (r,o) => { o.entries[0].name = "other"; },
    (r,o) => { o.entries[0].registrationNo = o.entries[1].registrationNo; },
    (r,o) => { r.lineupObservation.roster[0].registrationNo = "999999"; },
    (r,o) => { r.lineupObservation.roster[0].name = "other"; },
    (r,o) => { o.officialLineup.positions[2].position = 3; },
    (r,o) => { o.officialLineup.positions[2].position = 2; },
    (r,o) => { o.officialLineup.positions[0].carNo = "7"; },
    (r,o) => { o.officialLineup.evidence.date = "2026-12-13"; },
    (r,o) => { o.officialLineup.evidence.venueCode = "31"; },
    (r,o) => { o.officialLineup.evidence.raceNo = 6; },
    (r,o) => { o.officialLineup.evidence.lineupUrl = "https://keirin.jp/pc/json?encp=wrong&type=JSJ005"; },
    (r,o) => { delete o.officialLineup.evidence; },
    (r,o) => { o.officialLineup.evidence.lineupFetchedAt = "2026-12-12T13:00:00Z"; },
    (r,o,c) => { c.checkedAt = "2026-12-12T13:00:00Z"; },
    (r,o) => { o.raceEnded = true; },
    (r,o) => { r.isGirls = true; },
    (r,o) => { r.kdreamsLineupRaw = "1 4 5 2 6 3 7"; },
  ]) {
    const {r, official, context} = crossSourceFixture();
    mutate(r, official, context);
    const x = todayUpdateTestApi.applyOfficialEntryToRace(r, official, "fixture", context);
    assert.equal(verifiedCorroboratedLineup(x), "", String(mutate));
    assert.equal(prediction.buildPredictionVerifiedLineupRaw(x), "", String(mutate));
  }
});

test("later refresh retains pre-start evidence only for the same roster; late evidence cannot be created", () => {
  const {r, official, context} = crossSourceFixture();
  const x = todayUpdateTestApi.applyOfficialEntryToRace(r, official, "fixture", context);
  const late = { ...context, checkedAt: "2026-12-12T14:00:00Z" };
  const result = todayUpdateTestApi.applyOfficialEntryToRace(x, {...official, raceEnded:true}, "fixture", late);
  assert.deepEqual(result.lineupCorroboration, x.lineupCorroboration);
  assert.equal(verifiedCorroboratedLineup(result), "37 14 526");
  assert.equal(createLineupCorroboration({...r,riders:x.riders}, official, late), null);
  const changed = structuredClone(official);
  changed.entries[0].registrationNo = "999999";
  assert.equal(verifiedCorroboratedLineup(todayUpdateTestApi.applyOfficialEntryToRace(x,changed,"fixture",late)), "");
  const lateRace = structuredClone(r);
  lateRace.lineupObservation.fetchedAt = "2026-12-12T14:00:00Z";
  const retained = todayUpdateTestApi.mergeRaceDetailWithFallback(lateRace,x);
  assert.equal(retained.lineupObservation.fetchedAt, x.lineupObservation.fetchedAt);
  assert.deepEqual(retained.lineupCorroboration,x.lineupCorroboration);
});

test("invalid cached grouping is retried pre-start across all automatic sessions", () => {
  const {r, official, context} = crossSourceFixture();
  const x = todayUpdateTestApi.applyOfficialEntryToRace(r, official, "fixture", context);
  const phase = {phase:"odds",session:"day",catchUp:true};
  const c = {...context,startTime:r.time,nowMs:Date.parse(context.checkedAt)};
  for (const session of ["morning","day","night","midnight","unknown"]) {
    assert.equal(todayUpdateTestApi.shouldFetchLineupForRace(r,{session},phase,c),true);
    assert.equal(todayUpdateTestApi.shouldFetchLineupForRace(x,{session},phase,c),false);
  }
  assert.equal(todayUpdateTestApi.shouldFetchLineupForRace(r,{session:"day"},phase,{...c,nowMs:Date.parse("2026-12-12T14:00:00Z")}),false);
  assert.equal(todayUpdateTestApi.shouldFetchLineupForRace({...r,isGirls:true},{session:"day"},phase,c),false);
});

function retryFixture() {
  const { r, official, context } = crossSourceFixture();
  const verified = todayUpdateTestApi.applyOfficialEntryToRace(r, official, "fixture", context);
  const held = { ...verified, lineupCorroboration: null };
  const today = { date, venues: [{ venueCode, session: "unknown", races: [held] }] };
  const entries = { date, source: { provider: "KEIRIN.JP", fetchCompletedAt: date + "T20:14:00+09:00" },
    venues: [{ date, venueCode, races: [official] }] };
  return { today, entries, verified, now: new Date(date + "T20:37:00+09:00") };
}

test("near-start unresolved lineup refreshes BOTH sources between official checkpoints", () => {
  const f = retryFixture();
  assert.equal(needsLineupEntryRefresh(f), true);
  const oldPlan = buildTodayUpdatePlan({ ...f, today: undefined });
  assert.equal(oldPlan.entries, false);
  const plan = buildTodayUpdatePlan(f);
  assert.equal(plan.entries, true);
  assert.equal(plan.lineupEntryRetry, true);
  for (const session of ["morning", "day", "night", "midnight", "unknown"]) {
    f.today.venues[0].session = session;
    assert.equal(needsLineupEntryRefresh(f), true);
  }
});

test("official lineup retry respects cooldown, time window, current date and terminal phase", () => {
  const f = retryFixture();
  for (const time of ["20:20", "19:30", "22:00", "23:00"]) {
    assert.equal(needsLineupEntryRefresh({ ...f, now: new Date(date + "T" + time + ":00+09:00") }), false, time);
  }
  const distant = retryFixture(); distant.entries.venues[0].races[0].raceMeta.startTime = "23:00";
  assert.equal(needsLineupEntryRefresh(distant), false);
  const wrong = retryFixture(); wrong.today.date = "2026-12-11";
  assert.equal(needsLineupEntryRefresh(wrong), false);
  const future = retryFixture(); future.entries.source.fetchCompletedAt = date + "T21:00:00+09:00";
  assert.equal(needsLineupEntryRefresh(future), false);
  assert.equal(buildTodayUpdatePlan({ ...f, event: "workflow_dispatch", requestedPhase: "backfill" }).entries, false);
  assert.equal(buildTodayUpdatePlan({ ...f, event: "workflow_dispatch", requestedPhase: "backfill" }).lineupEntryRetry, false);
});

test("already verified, girls, ended, cancelled and date-mismatched races cannot trigger extra official requests", () => {
  const f = retryFixture(); f.today.venues[0].races[0] = f.verified;
  assert.equal(needsLineupEntryRefresh(f), false);
  for (const mutate of [
    x => x.today.venues[0].races[0].isGirls = true,
    x => x.today.venues[0].races[0].resultStatus = "confirmed",
    x => x.today.venues[0].races[0].raceOperationStatus = "cancelled",
    x => x.today.venues[0].races[0].date = "2026-12-11",
    x => x.entries.venues[0].races[0].raceEnded = true,
    x => x.entries.venues[0].races[0].operationStatus = "postponed",
    x => x.entries.venues[0].races[0].entries[0].raceClass = "L1",
    x => x.entries.venues[0].races[0].raceMeta.startTime = "24:00",
    x => x.entries.venues[0].date = "2026-12-11",
  ]) {
    const held = retryFixture();
    mutate(held);
    assert.equal(needsLineupEntryRefresh(held), false, String(mutate));
  }
});

test("retry planning is read-only and does not promote HOLD or rewrite evidence", () => {
  const f = retryFixture();
  const before = JSON.stringify(f);
  buildTodayUpdatePlan(f);
  assert.equal(JSON.stringify(f), before);
  assert.equal(verifiedCorroboratedLineup(f.today.venues[0].races[0]), "");
});

test("identical pre-start reobservation preserves verified original through missing official positions", () => {
  const { r, official, context } = crossSourceFixture();
  const prior = todayUpdateTestApi.applyOfficialEntryToRace(r, official, "fixture", context);
  const snapshot = structuredClone(prior);
  const fresh = structuredClone(r);
  fresh.lineupObservation.fetchedAt = "2026-12-12T00:20:00Z";
  const merged = todayUpdateTestApi.mergeRaceDetailWithFallback(fresh, prior);
  assert.deepEqual(merged.lineupObservation, prior.lineupObservation);
  assert.deepEqual(merged.lineupCorroboration, prior.lineupCorroboration);
  assert.equal(verifiedCorroboratedLineup(merged), "37 14 526");
  assert.match(merged.sourceNote, /reobservedAt=2026-12-12T00:20:00Z/);
  const missing = { ...official, lineup: "", officialLineup: { ...official.officialLineup, lineup: "", positions: [] } };
  const checked = { ...context, checkedAt: "2026-12-12T00:21:00Z" };
  const refreshed = todayUpdateTestApi.applyOfficialEntryToRace(merged, missing, "fixture", checked);
  assert.equal(verifiedCorroboratedLineup(refreshed), "37 14 526");
  assert.deepEqual(refreshed.lineupCorroboration, prior.lineupCorroboration);
  const conflicting = structuredClone(official);
  conflicting.officialLineup.positions[2].position = 3;
  const rejected = todayUpdateTestApi.applyOfficialEntryToRace(merged, conflicting, "fixture", checked);
  assert.equal(verifiedCorroboratedLineup(rejected), "");
  assert.deepEqual(prior, snapshot);
});

test("changed source, roster, grouping or scope cannot reuse previous corroboration", () => {
  for (const mutate of [
    x => { x.kdreamsLineupRaw = "14 52 637"; x.lineupObservation.raw = x.kdreamsLineupRaw; },
    x => { x.riders[0].name = "changed"; x.lineupObservation.roster[0].name = "changed"; },
    x => { x.lineupObservation.sourceUrl += "?changed=1"; },
    x => { x.raceNo = 6; },
    x => { x.date = "2026-12-13"; },
    x => { x.time = "22:01"; },
    x => { x.lineupObservation.fetchedAt = "2026-12-12T00:00:00"; },
  ]) {
    const { r, official, context } = crossSourceFixture();
    const prior = todayUpdateTestApi.applyOfficialEntryToRace(r, official, "fixture", context);
    const fresh = structuredClone(r);
    fresh.lineupObservation.fetchedAt = "2026-12-12T00:20:00Z";
    mutate(fresh);
    const merged = todayUpdateTestApi.mergeRaceDetailWithFallback(fresh, prior);
    assert.equal(verifiedCorroboratedLineup(merged), "", String(mutate));
  }
});

test("missing forecast layout diagnostics never promote unrecognized HTML", () => {
  const fixtures = [
    ["<p>nothing</p>", "label-absent"],
    ["<p>並び予想</p>", "label-outside-dt"],
    ["<dl><dt>並び予想</dt><dd>未掲載</dd></dl>", "container-absent"],
    ['<dl><dt>並び予想</dt><dd><div class="line_position"></div></dd></dl>', "tokens-absent"],
    ['<dl><dt class="forecast">並び予想</dt><dd><div class="line_position" data-test="fixture"><i class="icon_p"><span>1</span></i></div></dd></dl>', "unparsed-structure"],
  ];
  for (const [html, layout] of fixtures) {
    const result = todayUpdateTestApi.extractKdreamsLineupFromForecast(html, 5);
    assert.equal(result.lineup, "");
    assert.equal(result.rawText, "");
    assert.ok(result.reason.includes("layout=" + layout), result.reason);
  }
});

test("unacquired lineup with blank inner scope is eligible for retry only with full official identity", () => {
  const fixture = () => {
    const f = retryFixture();
    const race = f.today.venues[0].races[0];
    Object.assign(race, { date: "", venueCode: "", kdreamsLineupRaw: "", lineupObservation: null, lineupCorroboration: null });
    return f;
  };
  const f = fixture();
  const before = JSON.stringify(f);
  assert.equal(needsLineupEntryRefresh(f), true);
  assert.equal(buildTodayUpdatePlan(f).lineupEntryRetry, true);
  assert.equal(JSON.stringify(f), before);
  assert.equal(verifiedCorroboratedLineup(f.today.venues[0].races[0]), "");
  for (const mutate of [
    x => x.today.venues[0].races[0].date = "2026-12-11",
    x => x.today.venues[0].races[0].venueCode = "31",
    x => x.today.venues[0].races[0].riders[0].registrationNo = "999999",
    x => x.today.venues[0].races[0].riders.pop(),
    x => x.today.venues[0].races[0].lineupObservation = {},
    x => x.today.venues[0].races[0].kdreamsLineupRaw = "14 526 37",
    x => x.entries.venues[0].races.push(structuredClone(x.entries.venues[0].races[0])),
    x => x.today.venues[0].races.push(structuredClone(x.today.venues[0].races[0])),
  ]) {
    const x = fixture();
    mutate(x);
    assert.equal(needsLineupEntryRefresh(x), false, String(mutate));
  }
});

test("official reference alone keeps HOLD, preserves source order and cannot promote original missing evidence",()=>{
  const {r,official,context}=crossSourceFixture();
  const x=todayUpdateTestApi.applyOfficialEntryToRace({...r,kdreamsLineupRaw:"",lineupObservation:null},official,"fixture",context);
  assert.equal(officialLineupReferenceRaw(x),"37 14 526");
  assert.equal(officialLineupComparison(x),"SUPPLEMENT_UNAVAILABLE");
  assert.equal(officialPreferredVerifiedLineup(x),"");
  assert.equal(prediction.buildPredictionVerifiedLineupRaw(x),"");
  assert.equal(prediction.buildPredictionLineupOrderRaw(x),"3 7 1 4 5 2 6");
});
test("official priority preserves both originals and detects true grouping conflict even with complete supplemental IDs",()=>{
  const {official,context}=crossSourceFixture();
  const r=withObservationV2(makeRace());
  const original=structuredClone(r);
  const matched=todayUpdateTestApi.applyOfficialEntryToRace(r,official,"fixture",context);
  assert.equal(officialLineupComparison(matched),"MATCH");
  assert.equal(officialPreferredVerifiedLineup(matched),"37 14 526");
  assert.equal(prediction.buildPredictionVerifiedLineupRaw(matched),"37 14 526");
  const different=structuredClone(official);
  different.officialLineup.positions[2].position=3;
  const held=todayUpdateTestApi.applyOfficialEntryToRace(r,different,"fixture",context);
  assert.equal(officialLineupComparison(held),"DIFFERENT");
  assert.equal(officialLineupReferenceRaw(held),"371 4 526");
  assert.equal(held.kdreamsLineupRaw,"14 526 37");
  assert.equal(prediction.buildPredictionVerifiedLineupRaw(held),"");
  assert.equal(verifiedKdreamsGroupedLineup(held),"");
  assert.deepEqual(r,original);
});
test("official reference rejects late, previous-day, mismatched identity and malformed positions",()=>{
  const {r,official,context}=crossSourceFixture();
  const full={...r,riders:official.entries};
  for(const change of [
    (o,c)=>{c.checkedAt="2026-12-12T13:00:00Z"},
    (o,c)=>{o.officialLineup.evidence.date="2026-12-11"},
    (o,c)=>{o.entries[0].registrationNo="999999"},
    (o,c)=>{o.officialLineup.positions[0].position=o.officialLineup.positions[1].position},
    (o,c)=>{delete o.officialLineup.evidence},
    (o,c)=>{o.raceEnded=true},
  ]) { const o=structuredClone(official),c={...context};change(o,c);assert.equal(createOfficialLineupReference(full,o,c),null); }
  const valid=createOfficialLineupReference(full,official,context);
  assert.ok(valid);
  assert.equal(officialLineupReferenceRaw({...full,officialLineupReference:valid},{date:"2026-12-13"}),"");
});
test("official reference is not retroactively generated from result-era input",()=>{
  const {r,official,context}=crossSourceFixture();
  const late=todayUpdateTestApi.applyOfficialEntryToRace(r,official,"fixture",{...context,checkedAt:"2026-12-12T14:00:00Z"});
  assert.equal(late.officialLineupReference,null);
  assert.equal(prediction.buildPredictionVerifiedLineupRaw(late),"");
});
