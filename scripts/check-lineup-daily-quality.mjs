import fs from "node:fs";
import { verifiedKdreamsGroupedLineup, verifiedCorroboratedLineup, officialLineupReferenceRaw, officialLineupComparison } from "../src/lib/verifiedKdreamsLineup.mjs";

const path = process.argv[2] ?? "public/data/races/today.generated.json";
const payload = JSON.parse(fs.readFileSync(path, "utf8"));
if (!payload.date || !Array.isArray(payload.venues) || !payload.venues.length) throw Error("empty lineup audit scope");
const rows = [];
for (const venue of payload.venues) {
  for (const race of venue.races ?? []) {
    const riders = Array.isArray(race.riders) ? race.riders : [];
    const context = { date: payload.date, venueCode: venue.venueCode };
    const girls = race.isGirls || /ガールズ|女子|[ＬL]級/u.test(String(race.title ?? "")) ||
      riders.some(r => /^L[12]$/iu.test(String(r.grade ?? r.raceClass ?? "")));
    const status = girls ? "GIRLS_EXCLUDED" :
      ["cancelled","postponed","suspended"].includes(race.raceOperationStatus) ? "EXCLUDED_OPERATION" :
      verifiedKdreamsGroupedLineup(race, context) ? "VERIFIED_KDREAMS" :
      verifiedCorroboratedLineup(race, context) ? "VERIFIED_CROSS_SOURCE" :
      race.kdreamsLineupRaw ? "HOLD_EVIDENCE" : "HOLD_NOT_ACQUIRED";
    rows.push({ venue: venue.venue, venueCode: venue.venueCode, raceNo: race.raceNo,
      session: venue.session, status, officialReference: officialLineupReferenceRaw(race,context) || null, sourceComparison: officialLineupComparison(race,context), originalIdentityConflict: Boolean(race.lineupObservation?.identityConflict),
      originalMissingIds: race.lineupObservation?.roster?.filter(r => !/^\d{6}$/u.test(String(r.registrationNo ?? ""))).length ?? null,
      checkedAt: race.lineupCorroboration?.checkedAt ?? null });
  }
}
if (!rows.length) throw Error("empty race lineup audit scope");
const statuses = ["VERIFIED_KDREAMS","VERIFIED_CROSS_SOURCE","HOLD_EVIDENCE","HOLD_NOT_ACQUIRED","GIRLS_EXCLUDED","EXCLUDED_OPERATION"];
const count = list => Object.fromEntries(statuses.map(s => [s,list.filter(r => r.status === s).length]));
const byVenue = payload.venues.map(v => ({ venue:v.venue, session:v.session, ...count(rows.filter(r => r.venueCode === v.venueCode)) }));
console.log(JSON.stringify({date:payload.date,total:rows.length,counts:count(rows),byVenue,rows},null,2));
if (process.env.GITHUB_STEP_SUMMARY) {
  const summary = ["### Lineup evidence (independent from update success)",
    "| Venue | Kdreams verified | Cross-source verified | HOLD evidence | HOLD not acquired | Girls excluded | Operation excluded |",
    "|---|---:|---:|---:|---:|---:|---:|",
    ...byVenue.map(v => "| "+[v.venue,...statuses.map(s=>v[s])].join(" | ")+" |"),
    "", "HOLD is not a verified line. Missing/conflicting sources do not block official results publication.", ""].join("\n");
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary);
}
