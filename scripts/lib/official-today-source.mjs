import { normalizeVenueName, venueMap } from "../kurari-ex-history-common.mjs";
import { fetchWithRetry, isRetryableHttpStatus } from "./fetch-with-retry.mjs";
import { isOfficialResultOnHold, withOfficialResultHold } from "../../src/lib/officialResultConflict.mjs";

const slugByName = new Map(Object.entries(venueMap).map(([slug, name]) => [normalizeVenueName(name), slug]));

function clean(value) {
  return String(value ?? "").trim();
}

function normalizedName(value) {
  return clean(value).normalize("NFKC").replace(/\s+/gu, "");
}

export function assertCurrentDayWriteDate(targetDate, currentDate, phase) {
  if (targetDate !== currentDate) {
    throw new Error(`[guard] ${phase} crossed the JST date boundary; refusing current-day overwrite for ${targetDate}`);
  }
}

export async function fetchOfficialResultJson(url, options = {}, retryOptions = {}) {
  const attempts = 3;
  const retryDelayMs = retryOptions.retryDelayMs ?? 750;
  const label = retryOptions.label ?? "KEIRIN.JP result";
  let lastError;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetchWithRetry(url, options, { ...retryOptions, attempts: 1 });
      if (!response.ok) {
        lastError = new Error(`KEIRIN.JP request failed: ${response.status} ${response.statusText}`);
        if (!isRetryableHttpStatus(response.status)) throw lastError;
      } else {
        try {
          if (!retryOptions.onResponse) return await response.json();
          const bytes = new Uint8Array(await response.arrayBuffer());
          const value = JSON.parse(new TextDecoder().decode(bytes));
          await retryOptions.onResponse(response, bytes, value);
          return value;
        } catch (error) {
          lastError = error;
        }
      }
    } catch (error) {
      if (error === lastError) throw error;
      lastError = error;
    }

    if (attempt === attempts) break;
    console.warn(`[network] ${label} retry ${attempt}/${attempts} after ${lastError instanceof Error ? lastError.message : String(lastError)}`);
    if (retryDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, retryDelayMs * attempt));
  }

  throw lastError;
}

export function isFreshOfficialResultSnapshot(payload, nowMs = Date.now()) {
  const generatedAt = clean(payload?.generatedAt);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(generatedAt)) return false;
  const ageMs = nowMs - Date.parse(generatedAt);
  return Number.isFinite(ageMs) && ageMs >= -120_000 && ageMs <= 20 * 60_000;
}

export function validateOfficialTodayEntries(payload, targetDate) {
  if (payload?.source?.provider !== "KEIRIN.JP" || payload.date !== targetDate || !Array.isArray(payload.venues) || !payload.venues.length) {
    throw new Error(`official entries unavailable for ${targetDate}: source=${payload?.source?.provider ?? "missing"} date=${payload?.date ?? "missing"}`);
  }
  const raceKeys = new Set();
  const venueCodes = new Set();
  let riderCount = 0;
  for (const venue of payload.venues) {
    const code = clean(venue.venueCode);
    if (venue.date !== targetDate || !/^\d{2}$/.test(code) || !slugByName.has(normalizeVenueName(venue.venueName)) || !Array.isArray(venue.races) || !venue.races.length) {
      throw new Error(`invalid official venue: ${code} ${venue.venueName ?? ""}`);
    }
    if (venueCodes.has(code)) throw new Error(`duplicate official venue: ${code}`);
    venueCodes.add(code);
    for (const race of venue.races) {
      const raceNo = Number(race.raceNumber);
      const key = `${targetDate}:${code}:${raceNo}`;
      if (!Number.isInteger(raceNo) || raceNo < 1 || raceNo > 12 || raceKeys.has(key)) throw new Error(`duplicate or invalid official race: ${key}`);
      raceKeys.add(key);
      if (race.entryStatus !== "available" || !Array.isArray(race.entries) || !race.entries.length) throw new Error(`official entries incomplete: ${key}`);
      if (!/^\d{1,2}:\d{2}$/.test(clean(race.raceMeta?.startTime))) throw new Error(`official start time unavailable: ${key}`);
      const cars = new Set();
      const registrations = new Set();
      for (const entry of race.entries) {
        const car = clean(entry.carNo);
        const registration = clean(entry.registrationNo);
        if (!/^[1-9]$/.test(car) || !/^\d{5,6}$/.test(registration) || !clean(entry.name) || cars.has(car) || registrations.has(registration)) {
          throw new Error(`official rider identity invalid: ${key}:${car}`);
        }
        cars.add(car);
        registrations.add(registration);
        riderCount += 1;
      }
    }
  }
  return { venueCount: payload.venues.length, raceCount: raceKeys.size, riderCount };
}

export function officialEntryToTodayRider(entry) {
  return {
    carNo: clean(entry.carNo),
    registrationNo: clean(entry.registrationNo),
    registrationNoSource: "KEIRIN.JP:JSJ006",
    name: clean(entry.name),
    fullName: clean(entry.name),
    prefecture: clean(entry.prefecture).replace(/\s+/gu, ""),
    age: entry.age == null ? "" : String(entry.age),
    term: clean(entry.graduationTerm),
    grade: clean(entry.raceClass),
    style: clean(entry.style),
    score: entry.score == null ? "" : String(entry.score),
    s: entry.stats?.startCount == null ? "" : String(entry.stats.startCount),
    h: entry.stats?.homeCount == null ? "" : String(entry.stats.homeCount),
    hSource: entry.stats?.homeCount == null ? "" : "KEIRIN.JP:JSJ006",
    b: entry.stats?.backCount == null ? "" : String(entry.stats.backCount),
    nige: entry.stats?.escapeCount == null ? "" : String(entry.stats.escapeCount),
    escape: entry.stats?.escapeCount == null ? "" : String(entry.stats.escapeCount),
    makuri: entry.stats?.makuriCount == null ? "" : String(entry.stats.makuriCount),
    sashi: entry.stats?.sashiCount == null ? "" : String(entry.stats.sashiCount),
    mark: entry.stats?.markCount == null ? "" : String(entry.stats.markCount),
    winRate: entry.stats?.winRate == null ? "" : String(entry.stats.winRate),
    quinellaRate: entry.stats?.quinellaRate == null ? "" : String(entry.stats.quinellaRate),
    trifectaRate: entry.stats?.trioRate == null ? "" : String(entry.stats.trioRate),
  };
}

export function mergeOfficialTodayRiders(officialEntries, candidateRiders) {
  const candidates = new Map();
  for (const rider of Array.isArray(candidateRiders) ? candidateRiders : []) {
    const car = clean(rider?.carNo);
    if (candidates.has(car)) throw new Error(`duplicate supplemental rider car: ${car}`);
    candidates.set(car, rider);
  }
  return officialEntries.map((entry) => {
    const base = officialEntryToTodayRider(entry);
    const candidate = candidates.get(base.carNo);
    if (!candidate) return base;
    if (normalizedName(candidate.name ?? candidate.fullName) !== normalizedName(base.name) || (candidate.registrationNo && clean(candidate.registrationNo) !== base.registrationNo)) {
      throw new Error(`supplemental identity conflict: car=${base.carNo} official=${base.registrationNo} ${base.name}`);
    }
    return { ...candidate, ...base };
  });
}

export function buildOfficialTodayVenues(payload, scheduleItems, operationUpdatedAt) {
  validateOfficialTodayEntries(payload, payload.date);
  return payload.venues.map((venue) => {
    const venueName = normalizeVenueName(venue.venueName);
    const code = clean(venue.venueCode);
    const schedule = scheduleItems.find((item) =>
      normalizeVenueName(item.venueName ?? item.venue) === venueName &&
      item.startDate <= payload.date && item.endDate >= payload.date &&
      (!item.venueCode || clean(item.venueCode) === code));
    const raceNos = venue.races.map((race) => Number(race.raceNumber));
    const startDate = schedule?.startDate ?? "";
    const endDate = schedule?.endDate ?? "";
    const eventDayNumber = startDate ? Math.round((Date.parse(`${payload.date}T00:00:00+09:00`) - Date.parse(`${startDate}T00:00:00+09:00`)) / 86400000) + 1 : null;
    return {
      id: `live-${payload.date.replaceAll("-", "")}${code}`,
      venue: venueName,
      venueCode: code,
      slug: slugByName.get(venueName),
      title: `${venueName} 出走表一覧`,
      grade: clean(venue.grade),
      startDate,
      endDate,
      eventStartDate: startDate,
      eventEndDate: endDate,
      eventDayNumber,
      eventDayLabel: eventDayNumber ? `${eventDayNumber}日目${endDate === payload.date ? "・最終日" : ""}` : null,
      session: ["day", "night", "midnight"].includes(schedule?.session) ? schedule.session : "unknown",
      hasGirls: Boolean(schedule?.hasGirls) || venue.races.some((race) => race.entries.some((entry) => /^L[12]$/.test(clean(entry.raceClass)))),
      note: "KEIRIN.JP公式出走表から生成",
      raceNos,
      venueOperationStatus: "scheduled",
      venueOperationLabel: "",
      venueOperationReason: "",
      venueOperationSource: "KEIRIN.JP:JSJ048/JSJ001",
      venueOperationUpdatedAt: operationUpdatedAt,
      venueOperationRaw: "",
      raceIds: raceNos.map(() => ""),
      raceDetailLinks: [],
      races: [],
    };
  });
}

export function indexOfficialTodayRaces(payload) {
  return new Map(payload.venues.flatMap((venue) => venue.races.map((race) => [`${venue.venueCode}:${race.raceNumber}`, race])));
}

export function indexOfficialTodayResults(payload, targetDate) {
  if (payload?.source?.provider !== "KEIRIN.JP" || payload.date !== targetDate || !Array.isArray(payload.venues) || !payload.venues.length) throw new Error("official result date/source mismatch");
  if ((payload.errorCount != null && payload.errorCount !== 0) ||
      payload.venues.some((venue) => Array.isArray(venue.races) && venue.races.some((race) => race.resultStatus === "error"))) {
    throw new Error("official result fetch errors: snapshot is not usable as fresh results");
  }
  const races = new Map();
  for (const venue of payload.venues) {
    if (venue.date !== targetDate || !/^\d{2}$/.test(clean(venue.venueCode)) || !Array.isArray(venue.races)) throw new Error("official result venue mismatch");
    for (const race of venue.races) {
      const raceNo = Number(race.raceNumber);
      const key = `${venue.venueCode}:${raceNo}`;
      if (!Number.isInteger(raceNo) || raceNo < 1 || raceNo > 12 || races.has(key)) throw new Error(`official result duplicate/invalid race ${key}`);
      races.set(key, race);
    }
  }
  return races;
}

const payoutLabels = {
  quinella: "2車複",
  exacta: "2車単",
  trio: "3連複",
  trifecta: "3連単",
  wide: "ワイド",
};

export function normalizeOfficialFinishStatus(row) {
  const items = [
    ...(row.kojinState ? [{ kojinState: row.kojinState, tyakuNote: row.tyakuNote }] : []),
    ...(Array.isArray(row.kojinStateItemSubData) ? row.kojinStateItemSubData : []),
  ];
  const labels = items.map((item) => {
    const state = clean(item.kojinState);
    const note = clean(item.tyakuNote);
    return state ? `${state}${note ? `（${note}）` : ""}` : note;
  }).filter(Boolean);
  const rank = clean(row.tyaku);
  if (rank && !/^\d+$/.test(rank) && !labels.some((label) => label === rank || label.startsWith(`${rank}（`))) labels.unshift(rank);
  return [...new Set(labels)].join(" / ");
}

export function isOfficialNonFinisherStatus(status) {
  const labels = clean(status).split(" / ").map((label) => label.replace(/（.*）$/u, ""));
  const hasDisqualification = labels.some((label) => ["失格", "失"].includes(label));
  // Re-entry describes the incident, not a final placing: accept it only with an explicit disqualification.
  return labels.length > 0 && labels.every((label) =>
    ["失格", "落車棄権", "落車", "棄権", "欠場", "欠車", "失", "落", "棄", "欠"].includes(label)
    || (label === "落再入" && hasDisqualification));
}

export function officialResultToTodayRace(officialResult, officialEntries, sourceFetchedAt = "") {
  if (isOfficialResultOnHold(officialResult)) return withOfficialResultHold({}, officialResult.officialResultConflict);
  if (officialResult?.resultStatus !== "confirmed") return null;
  const rows = Array.isArray(officialResult.finishOrder) ? officialResult.finishOrder : [];
  if (rows.some((row) => /^\d+$/.test(clean(row.rank))
    ? /失格|棄権|欠場|欠車/.test(clean(row.status))
    : !isOfficialNonFinisherStatus(row.status))) return null;
  if (new Set(rows.map((row) => clean(row.carNo))).size !== rows.length ||
      new Set(rows.map((row) => clean(row.registrationNo))).size !== rows.length) {
    throw new Error("official result/entry identity conflict");
  }
  const rankedRows = rows.filter((row) => /^\d+$/.test(clean(row.rank)));
  if (rankedRows.length < 3) return null;
  let lastRank = 0;
  for (const [index, row] of rankedRows.entries()) {
    const rank = Number(row.rank);
    if (rank < lastRank || (rank !== lastRank && rank !== index + 1)) return null;
    lastRank = rank;
  }
  const topRows = rankedRows.filter((row) => Number(row.rank) <= 3);
  if (topRows.length < 3) return null;
  const top3 = topRows.length === 3 && topRows.map((row) => clean(row.rank)).join("") === "123" ? topRows : [];
  const entries = new Map((officialEntries?.entries ?? []).map((entry) => [clean(entry.carNo), entry]));
  if (!entries.size || entries.size !== rows.length || rows.some((row) => {
    const entry = entries.get(clean(row.carNo));
    return !entry || clean(row.registrationNo) !== clean(entry.registrationNo) || normalizedName(row.name) !== normalizedName(entry.name);
  })) throw new Error("official result/entry identity conflict");
  const payouts = Object.entries(payoutLabels).flatMap(([key, betType]) =>
    (officialResult.payouts?.[key] ?? []).filter((row) => Number.isFinite(row.payoutYen) && row.payoutYen > 0).map((row) => ({
      betType,
      combination: clean(row.combination),
      payout: `${row.payoutYen}円${row.popularity == null ? "" : ` (${row.popularity})`}`,
      popularity: row.popularity == null ? null : String(row.popularity),
    })));
  const trifectas = payouts.filter((item) => item.betType === "3連単");
  const validTrifectas = new Set();
  const visit = (order, remaining) => {
    if (order.length === 3) {
      validTrifectas.add(order.join("-"));
      return;
    }
    const nextRank = Math.min(...remaining.map((row) => Number(row.rank)));
    for (const row of remaining.filter((item) => Number(item.rank) === nextRank)) {
      visit([...order, clean(row.carNo)], remaining.filter((item) => item !== row));
    }
  };
  visit([], topRows);
  const exactas = payouts.filter((item) => item.betType === "2車単");
  const validExactas = new Set([...validTrifectas].map((item) => item.split("-").slice(0, 2).join("-")));
  if (trifectas.some((item) => !validTrifectas.has(item.combination)) ||
      exactas.some((item) => !validExactas.has(item.combination)) ||
      new Set(trifectas.map((item) => item.combination)).size !== trifectas.length ||
      new Set(exactas.map((item) => item.combination)).size !== exactas.length) return null;
  const reviewSettlementEligible = top3.length === 3 && trifectas.length === 1 &&
    trifectas[0].combination === top3.map((row) => clean(row.carNo)).join("-");
  const finishOrder = rows.map((row) => ({
    rank: clean(row.rank), carNo: clean(row.carNo), name: clean(row.name), registrationNo: clean(row.registrationNo),
    agari: clean(row.agari), gap: clean(row.gap), kimarite: clean(row.kimarite),
    mark: clean(row.mark), status: clean(row.status),
  }));
  const resultTop3 = top3.map((row) => ({
    place: clean(row.rank), carNo: clean(row.carNo), name: clean(row.name),
    margin: clean(row.gap), agari: clean(row.agari), kimarite: clean(row.kimarite),
    sMark: clean(row.mark).includes("S"), hMark: clean(row.mark).includes("H"), bMark: clean(row.mark).includes("B"),
  }));
  const byType = (betType) => payouts.filter((item) => item.betType === betType);
  return {
    resultStatus: "confirmed",
    officialResultConflict: officialResult.officialResultConflict,
    resultNote: reviewSettlementEligible ? undefined : "公式結果あり・購入照合保留",
    officialResultSource: "KEIRIN.JP", sourceName: "KEIRIN.JP", sourceType: "OFFICIAL", sourceFetchedAt,
    resultTop3,
    payouts,
    result: {
      status: "confirmed", finishOrder,
      reviewSettlementEligible,
      kimarite: clean(officialResult.kimarite), secondKimarite: clean(officialResult.secondKimarite),
      sLeaderCarNo: clean(officialResult.sLeaderCarNo), hLeaderCarNo: clean(officialResult.hLeaderCarNo), bLeaderCarNo: clean(officialResult.bLeaderCarNo),
      payout2tan: exactas.length === 1 ? exactas[0] : null, payout2fuku: byType("2車複"),
      payout3tan: trifectas.length === 1 ? trifectas[0] : null, payout3fuku: byType("3連複")[0] ?? null,
      payoutWide: byType("ワイド"), finalizedAt: clean(officialResult.lastUpdateTime),
      weatherActual: officialResult.weatherActual ? {
        weather: clean(officialResult.weatherActual.condition),
        windSpeed: officialResult.weatherActual.windSpeedMps == null ? undefined : String(officialResult.weatherActual.windSpeedMps),
        source: "KEIRIN.JP", fetchedAt: sourceFetchedAt,
      } : undefined,
      officialResultSource: "KEIRIN.JP", sourceName: "KEIRIN.JP", sourceType: "OFFICIAL", sourceFetchedAt,
    },
  };
}

export function attachKdreamsDetailLinks(officialVenues, kdreamsVenues, targetDate) {
  const byCode = new Map(kdreamsVenues.map((venue) => [clean(venue.venueCode), venue]));
  return officialVenues.map((venue) => {
    const supplemental = byCode.get(venue.venueCode);
    if (!supplemental || normalizeVenueName(supplemental.venue) !== normalizeVenueName(venue.venue)) return venue;
    const allowedRaces = new Set(venue.raceNos);
    const eventStart = clean(venue.eventStartDate).replaceAll("-", "");
    const eventDay = Number(venue.eventDayNumber);
    if (!/^\d{8}$/.test(eventStart) || !Number.isInteger(eventDay) || eventDay < 1 || eventDay > 99 ||
        new Date(`${venue.eventStartDate}T00:00:00+09:00`) > new Date(`${targetDate}T00:00:00+09:00`)) return venue;
    const expectedPrefix = `${venue.venueCode}${eventStart}${String(eventDay).padStart(2, "0")}`;
    const links = (supplemental.raceDetailLinks ?? []).filter((link) =>
      allowedRaces.has(link.raceNo) &&
      clean(link.raceId) === `${expectedPrefix}${String(link.raceNo).padStart(4, "0")}`);
    const counts = new Map();
    for (const link of links) counts.set(link.raceNo, (counts.get(link.raceNo) ?? 0) + 1);
    const uniqueLinks = links.filter((link) => counts.get(link.raceNo) === 1);
    return { ...venue, raceDetailLinks: uniqueLinks, raceIds: venue.raceNos.map((raceNo) => uniqueLinks.find((link) => link.raceNo === raceNo)?.raceId ?? "") };
  });
}
