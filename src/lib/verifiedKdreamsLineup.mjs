// Only recover explicit group boundaries from the original, same-race Kdreams observation.
// JSJ005's space-separated car order does not contain line boundaries.
export function verifiedKdreamsGroupedLineup(race, context = {}) {
  const o = race?.lineupObservation;
  const riders = race?.riders ?? [];
  if (!o || o.provider !== "kdreams" || race.isGirls
    || /ガールズ|[ＬL]級/u.test(String(race.title ?? ""))
    || riders.some(r => /^L[12]$/iu.test(String(r.grade ?? "")))) return "";
  if (o.date !== race.date || o.venueCode !== race.venueCode || o.raceNo !== race.raceNo
    || (context.date && o.date !== context.date)
    || (context.venueCode && o.venueCode !== String(context.venueCode))
    || !/^\d{4}-\d{2}-\d{2}$/u.test(o.date ?? "")
    || !/^\d{2}$/u.test(o.venueCode ?? "")
    || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/u.test(o.fetchedAt ?? "")) return "";
  const observed = Date.parse(o.fetchedAt);
  const start = /^\d{1,2}:\d{2}$/u.test(race.time ?? "")
    ? Date.parse(o.date + "T" + race.time.padStart(5, "0") + ":00+09:00") : NaN;
  if (!Number.isFinite(observed) || !Number.isFinite(start) || observed >= start
    || new Date(observed + 9 * 3600000).toISOString().slice(0, 10) !== o.date) return "";
  const raw = String(race.kdreamsLineupRaw ?? "").trim();
  if (!/^[1-9]+(?: [1-9]+)+$/u.test(raw)) return "";
  const groups = raw.split(" ");
  if (!groups.some(g => g.length > 1)) return "";
  const cars = groups.join("").split("");
  const ids = riders.map(r => String(r.registrationNo ?? ""));
  if (!riders.length || cars.length !== riders.length || new Set(cars).size !== cars.length
    || ids.some(id => !/^\d{6}$/u.test(id)) || new Set(ids).size !== ids.length
    || new Set(riders.map(r => String(r.carNo))).size !== riders.length
    || !riders.every(r => cars.includes(String(r.carNo)))) return "";
  const url = riders[0]?.supplementarySource?.url;
  const raceId = typeof url === "string" && url.match(/^https:\/\/keirin\.kdreams\.jp\/[^/]+\/racedetail\/(\d{16})\/?$/u)?.[1];
  if (!raceId || raceId.slice(0, 2) !== o.venueCode || Number(raceId.slice(-2)) !== o.raceNo
    || !riders.every(r => r.supplementarySource?.name === "kdreams:racedetail"
      && r.supplementarySource?.url === url && r.supplementarySource?.fetchedAt === o.fetchedAt)) return "";
  return raw;
}
