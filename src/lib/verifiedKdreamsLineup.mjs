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
  const official = officialLineupReferenceRaw(race, context);
  if (official && groupKey(raw) !== groupKey(official)) return "";
  return raw;
}


// Cross-source evidence is separate from the original Kdreams observation.
// Never fill missing registration numbers into the original roster.
const isoMillis = value => typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(value) ? Date.parse(value) : NaN;
const jstDate = ms => Number.isFinite(ms) ? new Date(ms + 9 * 3600000).toISOString().slice(0, 10) : "";
const raceStart = race => /^\d{4}-\d{2}-\d{2}$/u.test(race?.date ?? "") &&
  /^(?:[01]?\d|2[0-3]):[0-5]\d$/u.test(race?.time ?? "")
  ? Date.parse(race.date + "T" + race.time.padStart(5, "0") + ":00+09:00") : NaN;
const groupKey = value => value.split(" ").sort().join(" ");

export function officialPositionGroups(positions, officialOrder, riders) {
  if (!Array.isArray(positions) || !Array.isArray(riders) ||
    !lineupRosterMatches(riders, riders) || positions.length !== riders.length) return "";
  const groups = [], seen = new Set();
  let last = 0;
  for (const row of positions) {
    if (!row || !Number.isSafeInteger(row.position) || row.position <= last ||
      !/^[1-9]$/u.test(String(row.carNo ?? "")) || seen.has(String(row.carNo))) return "";
    const c = String(row.carNo);
    if (!groups.length || row.position !== last + 1) groups.push("");
    groups[groups.length - 1] += c;
    seen.add(c);
    last = row.position;
  }
  if (String(officialOrder ?? "") !== positions.map(x => String(x.carNo)).join(" ") ||
    !riders.every(r => seen.has(car(r))) || groups.length < 2 || !groups.some(g => g.length > 1)) return "";
  return groups.join(" ");
}

function officialRaceUrlsMatch(entryUrl, lineupUrl) {
  try {
    const e = new URL(entryUrl), l = new URL(lineupUrl);
    return [e, l].every(u => u.origin === "https://keirin.jp" && u.pathname === "/pc/json" && !u.username && !u.password) &&
      e.searchParams.get("type") === "JSJ006" && l.searchParams.get("type") === "JSJ005" &&
      Boolean(e.searchParams.get("encp")) && e.searchParams.get("encp") === l.searchParams.get("encp");
  } catch { return false; }
}

function incompleteOriginalRosterMatches(original, official) {
  if (!Array.isArray(original) || !Array.isArray(official) || original.length !== official.length ||
    !lineupRosterMatches(official, official) || !original.some(r => reg(r) === "") ||
    new Set(original.map(car)).size !== original.length || new Set(original.map(name)).size !== original.length) return false;
  return original.every(r => {
    const x = official.find(q => car(q) === car(r));
    return Boolean(x && name(r) && name(r) === name(x) && (!reg(r) || sameLineupRiderIdentity(r, x)));
  });
}

export function verifiedCorroboratedLineup(race, context = {}) {
  const o = race?.lineupObservation, c = race?.lineupCorroboration, riders = race?.riders;
  if (!o || !c || c.version !== 1 || c.provider !== "KEIRIN.JP:JSJ005+JSJ006" ||
    o.version !== 2 || o.provider !== "kdreams" || !Array.isArray(riders) ||
    race.isGirls || /ガールズ|女子|[ＬL]級/u.test(String(race.title ?? "")) ||
    riders.some(r => /^L[12]$/iu.test(String(r?.grade ?? r?.raceClass ?? "")))) return "";
  if (o.date !== race.date || o.venueCode !== race.venueCode || o.raceNo !== race.raceNo ||
    c.date !== race.date || c.venueCode !== race.venueCode || c.raceNo !== race.raceNo ||
    (context.date && context.date !== race.date) || (context.venueCode && String(context.venueCode) !== race.venueCode)) return "";
  const raw = String(race.kdreamsLineupRaw ?? "").trim();
  const url = o.sourceUrl;
  const id = typeof url === "string" && url.match(/^https:\/\/keirin\.kdreams\.jp\/[^/]+\/racedetail\/(\d{16})\/?$/u)?.[1];
  if (!id || !kdreamsRaceIdMatches(id, o.date, o.venueCode, o.raceNo) ||
    !/^[1-9]+(?: [1-9]+)+$/u.test(raw) || raw !== o.raw ||
    c.kdreamsRaw !== raw || c.kdreamsSourceUrl !== url || c.kdreamsFetchedAt !== o.fetchedAt ||
    !incompleteOriginalRosterMatches(o.roster, c.officialRoster) ||
    !lineupRosterMatches(c.officialRoster, riders) ||
    !officialRaceUrlsMatch(c.entryUrl, c.lineupUrl)) return "";
  const start = raceStart(race), k = isoMillis(o.fetchedAt), e = isoMillis(c.entryFetchedAt),
    l = isoMillis(c.lineupFetchedAt), checked = isoMillis(c.checkedAt);
  if (![start, k, e, l, checked].every(Number.isFinite) ||
    [k, e, l, checked].some(ms => jstDate(ms) !== race.date || ms >= start || ms > checked) || e > l) return "";
  const official = officialPositionGroups(c.positions, c.officialOrder, c.officialRoster);
  // Compare boundaries and order within each line; whole-line display order
  // may differ. Use the independently observed official display order.
  if (!official || groupKey(raw) !== groupKey(official) || c.officialGroupedRaw !== official) return "";
  const reference = officialLineupReferenceRaw(race, context);
  if (reference && groupKey(reference) !== groupKey(official)) return "";
  return official;
}

export function createLineupCorroboration(race, officialRace, context = {}) {
  const x = officialRace?.officialLineup, e = x?.evidence, o = race?.lineupObservation;
  if (!e || !o || officialRace.entryStatus !== "available" || officialRace.raceEnded ||
    officialRace.operationStatus !== "scheduled" ||
    x.source !== "KEIRIN.JP:JSJ005:narabiyoso" ||
    context.date !== race?.date || String(context.venueCode ?? "") !== race?.venueCode ||
    Number(officialRace.raceNumber) !== race?.raceNo ||
    String(officialRace.official?.bKeirinjyoCd ?? "") !== race.venueCode ||
    e.date !== race.date || e.venueCode !== race.venueCode || e.raceNo !== race.raceNo) return null;
  const candidate = {
    version: 1, provider: "KEIRIN.JP:JSJ005+JSJ006",
    date: race.date, venueCode: race.venueCode, raceNo: race.raceNo,
    checkedAt: context.checkedAt,
    kdreamsRaw: o.raw, kdreamsSourceUrl: o.sourceUrl, kdreamsFetchedAt: o.fetchedAt,
    entryUrl: e.entryUrl, entryFetchedAt: e.entryFetchedAt,
    lineupUrl: e.lineupUrl, lineupFetchedAt: e.lineupFetchedAt,
    positions: Array.isArray(x.positions) ? x.positions.map(row => ({ ...row })) : [],
    officialOrder: x.lineup, officialRoster: lineupRosterSnapshot(officialRace.entries),
    officialGroupedRaw: officialPositionGroups(x.positions, x.lineup, officialRace.entries),
  };
  return verifiedCorroboratedLineup({ ...race, lineupCorroboration: candidate }, context) ? candidate : null;
}

 // Official first for display/reference; this is NOT independent corroboration.
export function officialLineupReferenceRaw(race, context = {}) {
  const r = race?.officialLineupReference, riders = race?.riders;
  if (!r || r.version !== 1 || r.provider !== "KEIRIN.JP:JSJ005+JSJ006" ||
      race.isGirls || /ガールズ|女子|[ＬL]級/u.test(String(race.title ?? "")) ||
      !Array.isArray(riders) || riders.some(x => /^L[12]$/iu.test(String(x?.grade ?? x?.raceClass ?? "")))) return "";
  if (r.date !== race.date || r.venueCode !== race.venueCode || r.raceNo !== race.raceNo ||
      !/^\d{2}$/u.test(r.venueCode ?? "") || !Number.isInteger(r.raceNo) || r.raceNo < 1 || r.raceNo > 12 ||
      (context.date && r.date !== context.date) || (context.venueCode && r.venueCode !== String(context.venueCode)) ||
      r.startTime !== race.time || !lineupRosterMatches(r.officialRoster, riders) ||
      !officialRaceUrlsMatch(r.entryUrl, r.lineupUrl)) return "";
  const start = raceStart(race), e = isoMillis(r.entryFetchedAt), l = isoMillis(r.lineupFetchedAt), c = isoMillis(r.checkedAt);
  if (![start,e,l,c].every(Number.isFinite) || [e,l,c].some(t => jstDate(t) !== r.date || t >= start) || e > l || l > c) return "";
  const raw = officialPositionGroups(r.positions,r.officialOrder,r.officialRoster);
  return raw && raw === r.officialGroupedRaw ? raw : "";
}

export function createOfficialLineupReference(race, officialRace, context = {}) {
  const x = officialRace?.officialLineup, e = x?.evidence;
  if (!e || officialRace.entryStatus !== "available" || officialRace.raceEnded ||
      officialRace.operationStatus !== "scheduled" || x.source !== "KEIRIN.JP:JSJ005:narabiyoso" ||
      context.date !== race?.date || String(context.venueCode ?? "") !== race?.venueCode ||
      e.date !== race.date || e.venueCode !== race.venueCode || e.raceNo !== race.raceNo ||
      Number(officialRace.raceNumber) !== race.raceNo || String(officialRace.official?.bKeirinjyoCd ?? "") !== race.venueCode ||
      String(officialRace.raceMeta?.startTime ?? "").trim() !== race.time) return null;
  const ref = { version:1, provider:"KEIRIN.JP:JSJ005+JSJ006", date:race.date, venueCode:race.venueCode,
    raceNo:race.raceNo,startTime:race.time,checkedAt:context.checkedAt,entryUrl:e.entryUrl,entryFetchedAt:e.entryFetchedAt,
    lineupUrl:e.lineupUrl,lineupFetchedAt:e.lineupFetchedAt,positions:Array.isArray(x.positions)?x.positions.map(p=>({...p})):[],
    officialOrder:x.lineup,officialRoster:lineupRosterSnapshot(officialRace.entries),
    officialGroupedRaw:officialPositionGroups(x.positions,x.lineup,officialRace.entries) };
  return officialLineupReferenceRaw({...race,officialLineupReference:ref},context) ? ref : null;
}

// Never treat different whole-line display order as a different formation.
export function officialLineupComparison(race, context = {}) {
  const official = officialLineupReferenceRaw(race,context);
  if (!official) return "OFFICIAL_REFERENCE_UNAVAILABLE";
  const raw = String(race.kdreamsLineupRaw ?? "").trim(), o = race.lineupObservation;
  if (!raw) return "SUPPLEMENT_UNAVAILABLE";
  const start = raceStart(race), t = isoMillis(o?.fetchedAt);
  const roster = race.officialLineupReference.officialRoster;
  const id = typeof o?.sourceUrl === "string" && o.sourceUrl.match(/^https:\/\/keirin\.kdreams\.jp\/[^/]+\/racedetail\/(\d{16})\/?$/u)?.[1];
  if (!o || o.version !== 2 || o.provider !== "kdreams" || o.raw !== raw ||
      o.date !== race.date || o.venueCode !== race.venueCode || o.raceNo !== race.raceNo ||
      !kdreamsRaceIdMatches(id,race.date,race.venueCode,race.raceNo) || !Number.isFinite(t) || t >= start || jstDate(t) !== race.date ||
      !(lineupRosterMatches(o.roster,roster) || incompleteOriginalRosterMatches(o.roster,roster)) ||
      !/^[1-9]+(?: [1-9]+)+$/u.test(raw) || !raw.split(" ").some(g=>g.length>1) ||
      raw.replace(/ /g,"").length !== roster.length || new Set(raw.replace(/ /g,"")).size !== roster.length ||
      !roster.every(x=>raw.replace(/ /g,"").includes(car(x)))) return "SUPPLEMENT_UNVERIFIED";
  return groupKey(raw) === groupKey(official) ? "MATCH" : "DIFFERENT";
}

export function officialPreferredVerifiedLineup(race,context={}) {
  const raw = officialLineupReferenceRaw(race,context);
  const verified = verifiedCorroboratedLineup(race,context) || verifiedKdreamsGroupedLineup(race,context);
  return raw && verified && groupKey(raw) === groupKey(verified) ? raw : "";
}
