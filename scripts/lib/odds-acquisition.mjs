const STATUSES = new Set([
  "outside-phase",
  "cached-verified",
  "racecard-maintenance",
  "transport-error",
  "http-error",
  "format-changed",
  "race-id-unresolved",
  "individual-odds-unavailable",
  "sale-state-unverified",
  "odds-verified",
  "identity-conflict-blocked",
]);

export function classifyRacecardFailure({ httpStatus = null, html = "", error = null } = {}) {
  if (error) return { status: "transport-error", httpStatus: null, reason: "racecard transport failed" };
  if (httpStatus !== 200) return { status: "http-error", httpStatus, reason: `racecard HTTP ${httpStatus}` };
  if (/DERUCA\s+MAINTENANCE|緊急メンテナンス|全てのサービスを停止/i.test(html)) {
    return { status: "racecard-maintenance", httpStatus, reason: "racecard maintenance page" };
  }
  return { status: "format-changed", httpStatus, reason: "current racecard table unavailable" };
}

export function classifyOddsPage({ html = "", oddsCount = 0, valid = false } = {}) {
  if (classifyRacecardFailure({ httpStatus: 200, html }).status === "racecard-maintenance") return "individual-odds-unavailable";
  if (oddsCount > 0) return valid ? "odds-verified" : "identity-conflict-blocked";
  return "sale-state-unverified";
}

export function createOddsAcquisition({ date, venueCode, raceNo, phase, status, racecard = null,
  provider = "kdreams", requestedAt = null, fetchedAt = null, httpAttempted = false,
  httpStatus = null, reason = "", sourceUrl = null }) {
  if (!STATUSES.has(status)) throw new Error(`unsupported odds status: ${status}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date)) || !/^\d{2}$/.test(String(venueCode)) ||
      !Number.isInteger(Number(raceNo)) || Number(raceNo) < 1) throw new Error("odds race identity invalid");
  if (!httpAttempted && (requestedAt || fetchedAt)) throw new Error("unrequested odds cannot have fetch timestamps");
  if (httpAttempted && !requestedAt) throw new Error("requestedAt required for HTTP attempt");
  if (requestedAt && !Number.isFinite(Date.parse(requestedAt))) throw new Error("requestedAt invalid");
  if (fetchedAt && !Number.isFinite(Date.parse(fetchedAt))) throw new Error("fetchedAt invalid");
  if (requestedAt && fetchedAt && Date.parse(fetchedAt) < Date.parse(requestedAt)) throw new Error("fetchedAt precedes request");
  if (status === "odds-verified" && (!httpAttempted || !fetchedAt)) throw new Error("verified odds require fetch evidence");
  if (status !== "odds-verified" && fetchedAt) throw new Error("only verified odds may have fetchedAt");
  return { date, venueCode: String(venueCode), raceNo: Number(raceNo), phase, provider, status,
    racecard, httpAttempted, requestedAt, fetchedAt, httpStatus, reason,
    ...(httpAttempted && sourceUrl ? { sourceUrl } : {}) };
}

export function validateKdreamsRaceLink(link, venue, raceNo, targetDate) {
  const code = String(venue?.venueCode ?? "");
  const eventStart = String(venue?.eventStartDate ?? "").replaceAll("-", "");
  const eventDay = Number(venue?.eventDayNumber);
  const id = String(link?.raceId ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate) || !/^\d{2}$/.test(code) ||
      !/^\d{8}$/.test(eventStart) || !Number.isInteger(eventDay) || eventDay < 1 || eventDay > 99 ||
      !/^\d{1,2}$/.test(String(raceNo)) || Number(link?.raceNo) !== Number(raceNo) ||
      !/^[a-z0-9-]+$/i.test(String(link?.slug ?? "")) ||
      (venue.slug && venue.slug !== link.slug)) return false;
  const startMs = Date.parse(`${venue.eventStartDate}T00:00:00+09:00`);
  const targetMs = Date.parse(`${targetDate}T00:00:00+09:00`);
  if (!Number.isFinite(startMs) || !Number.isFinite(targetMs) ||
      Math.floor((targetMs - startMs) / 86400000) + 1 !== eventDay) return false;
  return id === `${code}${eventStart}${String(eventDay).padStart(2, "0")}${String(raceNo).padStart(4, "0")}`;
}

export function validateTrifectaOdds(items, riderCars, provider = "kdreams") {
  if (!Array.isArray(items) || items.length === 0) return { valid: false, reason: "no trifecta odds" };
  const cars = new Set((riderCars ?? []).map((car) => String(car)));
  if (cars.size < 3) return { valid: false, reason: "entry cars unavailable" };
  const seen = new Set();
  for (const item of items) {
    const parts = String(item?.combination ?? "").split("-");
    if (parts.length !== 3 || parts.some((part) => !/^[1-9]$/.test(part) || !cars.has(part)) ||
        new Set(parts).size !== 3 || seen.has(item.combination) ||
        !Number.isFinite(item.odds) || item.odds <= 0 || item.source !== provider) {
      return { valid: false, reason: "trifecta combination, price, or source conflict" };
    }
    seen.add(item.combination);
  }
  return { valid: true, reason: "" };
}

export function hasConflictingTrifectaPrices(items) {
  const prices = new Map();
  for (const item of items) {
    const previous = prices.get(item.combination);
    if (previous !== undefined && previous !== item.odds) return true;
    prices.set(item.combination, item.odds);
  }
  return false;
}

export function reusableVerifiedOdds(race, { date, venueCode, raceNo, riderCars }) {
  const evidence = race?.oddsObservation;
  const fetchedAt = String(evidence?.fetchedAt ?? "");
  const fetchedMs = Date.parse(fetchedAt);
  const fetchedJstDate = Number.isFinite(fetchedMs)
    ? new Date(fetchedMs + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)
    : null;
  if (!evidence || evidence.date !== date || String(evidence.venueCode) !== String(venueCode) ||
      Number(evidence.raceNo) !== Number(raceNo) || evidence.provider !== "kdreams" ||
      !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(fetchedAt) ||
      fetchedJstDate !== date) return null;
  if (!validateTrifectaOdds(race.oddsTrifecta, riderCars).valid) return null;
  const favorite = race.finalTrifectaFavorite;
  if (favorite && !race.oddsTrifecta.some((item) => item.combination === favorite.combination && item.odds === favorite.odds)) return null;
  return {
    oddsPreview: race.oddsPreview ?? [], oddsTrifecta: race.oddsTrifecta,
    finalTrifectaFavorite: race.finalTrifectaFavorite ?? null,
    topOdds: race.topOdds ?? null, topTrifectaOdds: race.topTrifectaOdds ?? null,
    favoriteOdds: race.favoriteOdds ?? null, favoriteCombination: race.favoriteCombination ?? "",
    oddsObservation: evidence,
  };
}

/** Preserve a dated, same-race pre-scheduled-start observation separately from latest/result odds.
 * Never reconstruct a missing URL or timestamp; an old snapshot is not a new observation.
 * Current roster/time must still be verified by the material consumer. */
export function retainPreRaceOddsSnapshot(previous, fresh, { date, venueCode, raceNo, riderCars, startTime, reusedAt }) {
  const code = String(venueCode ?? "");
  const cars = [...new Set((riderCars ?? []).map(String))].sort();
  const normalizedStart = /^\d{1,2}:\d{2}$/.test(String(startTime ?? "")) ? String(startTime).padStart(5, "0") : "";
  const startMs = normalizedStart ? Date.parse(`${date}T${normalizedStart}:00+09:00`) : NaN;
  const isIso = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
  const identityMatches = (o) => o?.date === date && o.venueCode === code && o.raceNo === Number(raceNo) && o.provider === "kdreams";
  const urlMatches = (url) => {
    const m = String(url ?? "").match(/^https:\/\/keirin\.kdreams\.jp\/[a-z0-9-]+\/racedetail\/(\d{16})\/\?pageType=odds&kakeshikiType=3rentan$/i);
    if (!m || m[1].slice(0,2) !== code || Number(m[1].slice(-4)) !== Number(raceNo)) return false;
    const id = m[1];
    const start = Date.parse(`${id.slice(2,6)}-${id.slice(6,8)}-${id.slice(8,10)}T00:00:00+09:00`);
    const target = Date.parse(`${date}T00:00:00+09:00`);
    return Number.isFinite(start) && Number.isFinite(target) && Math.floor((target-start)/86400000)+1 === Number(id.slice(10,12));
  };
  const valid = (snapshot) => {
    const o = snapshot?.oddsObservation;
    if (!identityMatches(o) || !isIso(o.fetchedAt) || !urlMatches(o.sourceUrl)) return false;
    const ts = Date.parse(o.fetchedAt);
    const cutoff = Date.parse(`${date}T${snapshot.scheduledStartTime}:00+09:00`);
    return new Date(ts + 9*3600000).toISOString().slice(0,10) === date &&
      Number.isFinite(cutoff) && ts < cutoff &&
      Array.isArray(snapshot.riderCars) && snapshot.riderCars.length >= 3 &&
      validateTrifectaOdds(snapshot.oddsTrifecta, snapshot.riderCars).valid;
  };
  const old = previous?.preRaceOddsSnapshot;
  const oldValid = valid(old);
  const acquisition = fresh?.oddsAcquisition;
  const observation = fresh?.oddsObservation;
  let candidate = null;
  if (acquisition?.status === "odds-verified" && acquisition.httpAttempted === true &&
      identityMatches(acquisition) && acquisition.fetchedAt === observation?.fetchedAt &&
      acquisition.sourceUrl === observation?.sourceUrl &&
      isIso(acquisition.requestedAt) && Date.parse(acquisition.requestedAt) <= Date.parse(observation.fetchedAt) &&
      Number.isFinite(startMs) && cars.length >= 3 && cars.length <= 9 &&
      cars.every(car => /^[1-9]$/.test(car)) && cars.length === (riderCars ?? []).length) {
    const snapshot = {
      oddsObservation: { ...observation },
      oddsAcquisition: { date: acquisition.date, venueCode: acquisition.venueCode, raceNo: acquisition.raceNo,
        provider: acquisition.provider, status: acquisition.status, requestedAt: acquisition.requestedAt,
        fetchedAt: acquisition.fetchedAt, sourceUrl: acquisition.sourceUrl, httpAttempted: true },
      scheduledStartTime: normalizedStart,
      riderCars: cars,
      oddsTrifecta: fresh.oddsTrifecta,
      oddsPreview: fresh.oddsPreview ?? [],
      favoriteCombination: fresh.favoriteCombination ?? "",
      favoriteOdds: fresh.favoriteOdds ?? null,
      reusedAt: null,
    };
    if (valid(snapshot)) candidate = snapshot;
  }
  if (candidate && (!oldValid || Date.parse(candidate.oddsObservation.fetchedAt) > Date.parse(old.oddsObservation.fetchedAt))) return candidate;
  if (oldValid) {
    return { ...old, reusedAt: isIso(reusedAt) && Date.parse(reusedAt) >= Date.parse(old.oddsObservation.fetchedAt) ? reusedAt : old.reusedAt ?? null };
  }
  return null;
}
