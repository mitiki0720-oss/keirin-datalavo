// Shared lineup evidence and rider-identity checks. Never infer groups from car order.
const cleanName = value => String(value ?? "").normalize("NFKC").replace(/[\s\u3000]+/gu, "");
const car = rider => String(rider?.carNo ?? "").trim();
const reg = rider => String(rider?.registrationNo ?? "").trim();
const name = rider => cleanName(rider?.name ?? rider?.fullName);
export function sameLineupRiderIdentity(left, right) {
  return /^[1-9]$/u.test(car(left)) && car(left) === car(right)
    && /^\d{6}$/u.test(reg(left)) && reg(left) === reg(right)
    && Boolean(name(left)) && name(left) === name(right);
}
export function lineupRosterSnapshot(riders) {
  return (Array.isArray(riders) ? riders : []).map(r => ({
    carNo: car(r), registrationNo: reg(r), name: String(r?.name ?? r?.fullName ?? ""),
  }));
}
export function lineupRosterMatches(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || !left.length || left.length !== right.length) return false;
  if (new Set(left.map(car)).size !== left.length || new Set(right.map(car)).size !== right.length
    || new Set(left.map(reg)).size !== left.length || new Set(right.map(reg)).size !== right.length) return false;
  return left.every(r => sameLineupRiderIdentity(r, right.find(x => car(x) === car(r))));
}
// 16-digit Kdreams id: venue(2), event start(8), day number(2), race number(4).
export function kdreamsRaceIdMatches(raceId, date, venueCode, raceNo) {
  if (typeof raceId !== "string" || !/^\d{16}$/u.test(raceId) || !/^\d{4}-\d{2}-\d{2}$/u.test(date ?? "")
    || !/^\d{2}$/u.test(venueCode ?? "") || !Number.isInteger(raceNo) || raceNo < 1 || raceNo > 12
    || raceId.slice(0, 2) !== venueCode || Number(raceId.slice(12)) !== raceNo) return false;
  const startDate = raceId.slice(2, 6) + "-" + raceId.slice(6, 8) + "-" + raceId.slice(8, 10);
  const start = Date.parse(startDate + "T00:00:00Z");
  const day = Number(raceId.slice(10, 12));
  if (!Number.isFinite(start) || new Date(start).toISOString().slice(0, 10) !== startDate || day < 1) return false;
  return new Date(start + (day - 1) * 86400000).toISOString().slice(0, 10) === date;
}
// Only recover explicit group boundaries from the original, same-race Kdreams observation.
// JSJ005's space-separated car order does not contain line boundaries.
export function verifiedKdreamsGroupedLineup(race, context = {}) {
  const o = race?.lineupObservation;
  const riders = race?.riders ?? [];
  if (!o || !Array.isArray(riders) || riders.some(r => !r) || o.identityConflict || o.provider !== "kdreams" || race.isGirls
    || /ガールズ|[ＬL]級/u.test(String(race.title ?? ""))
    || riders.some(r => /^L[12]$/iu.test(String(r.grade ?? "")))) return "";
  if (o.date !== race.date || o.venueCode !== race.venueCode || o.raceNo !== race.raceNo
    || (context.date && o.date !== context.date)
    || (context.venueCode && o.venueCode !== String(context.venueCode))
    || !/^\d{4}-\d{2}-\d{2}$/u.test(o.date ?? "")
    || !/^\d{2}$/u.test(o.venueCode ?? "")
    || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/u.test(o.fetchedAt ?? "")) return "";
  const observed = Date.parse(o.fetchedAt);
  const start = /^(?:[01]?\d|2[0-3]):[0-5]\d$/u.test(race.time ?? "")
    ? Date.parse(o.date + "T" + race.time.padStart(5, "0") + ":00+09:00") : NaN;
  if (!Number.isFinite(observed) || !Number.isFinite(start) || observed >= start
    || new Date(observed + 9 * 3600000).toISOString().slice(0, 10) !== o.date) return "";
  const raw = String(race.kdreamsLineupRaw ?? "").trim();
  // Existing observations lack a roster snapshot. Do not manufacture one retrospectively.
  // New observations must match their original raw text and original roster.
  if (o.version !== undefined || o.roster !== undefined || o.raw !== undefined || o.sourceUrl !== undefined) {
    if (o.version !== 2 || o.raw !== raw || !lineupRosterMatches(o.roster, riders)) return "";
  }
  if (!/^[1-9]+(?: [1-9]+)+$/u.test(raw)) return "";
  const groups = raw.split(" ");
  if (!groups.some(g => g.length > 1)) return "";
  const cars = groups.join("").split("");
  const ids = riders.map(r => String(r.registrationNo ?? ""));
  if (!lineupRosterMatches(riders, riders) || cars.length !== riders.length || new Set(cars).size !== cars.length
    || ids.some(id => !/^\d{6}$/u.test(id)) || new Set(ids).size !== ids.length
    || new Set(riders.map(r => String(r.carNo))).size !== riders.length
    || !riders.every(r => cars.includes(String(r.carNo)))) return "";
  const url = riders[0]?.supplementarySource?.url;
  const raceId = typeof url === "string" && url.match(/^https:\/\/keirin\.kdreams\.jp\/[^/]+\/racedetail\/(\d{16})\/?$/u)?.[1];
  if (!kdreamsRaceIdMatches(raceId, o.date, o.venueCode, o.raceNo)
    || (o.version === 2 && o.sourceUrl !== url)
    || !riders.every(r => r.supplementarySource?.name === "kdreams:racedetail"
      && r.supplementarySource?.url === url && r.supplementarySource?.fetchedAt === o.fetchedAt)) return "";
  return raw;
}
