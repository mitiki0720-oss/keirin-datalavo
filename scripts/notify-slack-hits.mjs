import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isOfficialResultOnHold } from "../src/lib/officialResultConflict.mjs";
import { classifyReviewTickets } from "../src/lib/reviewPerformanceMetrics.ts";
import { evaluateNumericReview } from "../src/lib/numericReviewMetrics.ts";
import { verifiedDeadHeat, officialWinningPayouts } from "../src/lib/reviewSimulationMetrics.ts";
import { parseKeirinCanonicalPredictionBlock } from "../src/lib/keirinPredictionCanonicalFormat.ts";
import { loadLedger, reserveNotifications, eligibleReservations, completeReservations, notificationAliases } from "./lib/slack-notification-ledger.mjs";

const ROOT_DIR = process.cwd();

const PREDICTIONS_FILE = path.join(
  ROOT_DIR,
  "public",
  "data",
  "predictions",
  "saved-predictions.generated.json",
);

const TODAY_RACES_FILE = path.join(
  ROOT_DIR,
  "public",
  "data",
  "races",
  "today.generated.json",
);

const SLACK_WEBHOOK_URL = process.env.SLACK_WEBHOOK_URL;
const SITE_URL = "https://mitiki0720-oss.github.io/keirin-datalavo/#mobile-dashboard";
const DRY_RUN = process.argv.includes("--dry-run");
const SELF_TEST_PAYOUT_PARSER = process.argv.includes("--self-test-payout-parser");
const LOG_PREFIX = "[notify-slack-results]";
const MAX_BLOCKS_PER_MESSAGE = 45;
const SLACK_RESERVED_BLOCKS_PER_MESSAGE = 3;
const MAX_HITS_PER_CHUNK = Math.min(40, MAX_BLOCKS_PER_MESSAGE - SLACK_RESERVED_BLOCKS_PER_MESSAGE);
const MAX_SECTION_TEXT_LENGTH = 2800;
const MAX_FALLBACK_TEXT_LENGTH = 35000;
const DEFAULT_RETRY_AFTER_SECONDS = 60;
const MAX_429_RETRY_COUNT = 1;

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/[＞>→]/g, "-")
    .replace(/[－ー―‐−–]/g, "-")
    .replace(/\s+/g, "")
    .trim();
}

function normalizeRaceId(value) {
  if (!value) return "";
  return String(value)
    .replace(/^prediction-slot:/, "")
    .replace(/^race:/, "")
    .trim();
}

function normalizeVenueName(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/競輪場|競輪/g, "")
    .replace(/\s+/g, "")
    .trim();
}

function normalizeVenueCode(value) {
  const code = String(value ?? "").normalize("NFKC").trim();
  return /^\d{2}$/.test(code) ? code : "";
}

function getBetTypeKind(betType) {
  const text = String(betType ?? "");

  if (text.includes("3連単") || text.includes("三連単")) return "3tan";
  if (text.includes("2車単") || text.includes("2連単") || text.includes("二車単")) return "2tan";

  return "other";
}

function normalizeBetTypeLabel(value) {
  const kind = getBetTypeKind(value);
  if (kind === "3tan") return "3連単";
  if (kind === "2tan") return "2車単";
  return String(value ?? "").normalize("NFKC").trim();
}

function getCarNo(value) {
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  if (!value || typeof value !== "object") return "";
  return String(value.carNo ?? value.number ?? value.no ?? "").trim();
}

function getResultOrder(race) {
  const finishOrder = (race?.result?.finishOrder ?? []).map(getCarNo).filter(Boolean);
  if (finishOrder.length >= 3) return finishOrder.slice(0, 3).join("-");

  const topRows = (race?.resultTop3 ?? []).map((item) => getCarNo(item)).filter(Boolean);
  if (topRows.length >= 3) return topRows.slice(0, 3).join("-");

  return "";
}

function normalizePayoutDigits(value) {
  return String(value)
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[，,]/g, "");
}

function parsePayoutAmountYen(value) {
  if (value == null) return null;

  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.round(value);
  }

  if (typeof value === "object") {
    const candidates = [
      value.amountYen,
      value.payoutYen,
      value.yen,
      value.amount,
      value.payout,
      value.value,
      value.text,
      value.label,
    ];

    for (const candidate of candidates) {
      const parsed = parsePayoutAmountYen(candidate);
      if (parsed != null) return parsed;
    }

    return null;
  }

  const text = String(value).trim();
  if (!text) return null;

  const yenMatch = text.match(/([0-9０-９][0-9０-９,，]*)\s*円/);
  if (yenMatch) {
    const amount = Number(normalizePayoutDigits(yenMatch[1]));
    return Number.isFinite(amount) ? amount : null;
  }

  if (/^[0-9０-９,，]+$/.test(text)) {
    const amount = Number(normalizePayoutDigits(text));
    return Number.isFinite(amount) ? amount : null;
  }

  return null;
}

function formatYen(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "--";
  if (value === 0) return "0円";
  return `${value > 0 ? "+" : "-"}${Math.abs(value).toLocaleString("ja-JP")}円`;
}

function formatPlainYen(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "--";
  return `${value.toLocaleString("ja-JP")}円`;
}

function formatRate(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "--";
  return `${value.toFixed(1)}%`;
}

function truncateText(value, maxLength = MAX_SECTION_TEXT_LENGTH) {
  const text = String(value ?? "");
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 1))}…`;
}

function chunkArray(values, chunkSize) {
  const chunks = [];
  for (let index = 0; index < values.length; index += chunkSize) {
    chunks.push(values.slice(index, index + chunkSize));
  }
  return chunks;
}

function findSlotRecords(payload) {
  if (payload?.records && typeof payload.records === "object") {
    return Object.values(payload.records);
  }

  if (Array.isArray(payload?.recordList)) {
    return payload.recordList;
  }

  return [];
}

function makeVenueDate(todayFeed, venue) {
  return venue?.date ?? venue?.startDate ?? todayFeed?.date ?? "";
}

function makeVenueName(venue) {
  return venue?.venue ?? venue?.venueName ?? venue?.name ?? venue?.trackName ?? "";
}

function makeVenueCode(venue) {
  return normalizeVenueCode(venue?.venueCode ?? venue?.venue_code ?? venue?.code);
}

function makeRaceNumber(race) {
  const raceNo = Number(race?.raceNumber ?? race?.raceNo);
  return Number.isFinite(raceNo) && raceNo > 0 ? raceNo : undefined;
}

function makeRaceLookupKeys(race, venue, todayFeed) {
  const date = race?.date ?? makeVenueDate(todayFeed, venue);
  const venueName = race?.venueName ?? race?.trackName ?? makeVenueName(venue);
  const normalizedVenue = normalizeVenueName(venueName);
  const raceNo = makeRaceNumber(race);
  const raceIdFromVenue = raceNo ? venue?.raceIds?.[raceNo - 1] : "";

  return [
    normalizeRaceId(race?.race_id),
    normalizeRaceId(race?.raceId),
    normalizeRaceId(raceIdFromVenue),
    date && venueName && raceNo ? `${date}:${venueName}:${raceNo}` : "",
    date && normalizedVenue && raceNo ? `${date}:${normalizedVenue}:${raceNo}` : "",
  ].filter(Boolean);
}

function makeSlotLookupKeys(slot) {
  const date = slot?.date ?? "";
  const venueName = slot?.venue ?? slot?.venueName ?? slot?.trackName ?? "";
  const normalizedVenue = normalizeVenueName(venueName);
  const raceNo = Number(slot?.raceNumber ?? slot?.raceNo);

  return [
    normalizeRaceId(slot?.raceId),
    normalizeRaceId(slot?.race_id),
    normalizeRaceId(slot?.raceKey),
    date && venueName && Number.isFinite(raceNo) ? `${date}:${venueName}:${raceNo}` : "",
    date && normalizedVenue && Number.isFinite(raceNo) ? `${date}:${normalizedVenue}:${raceNo}` : "",
  ].filter(Boolean);
}

function buildRaceIndex(todayFeed) {
  const raceMap = new Map();

  for (const venue of todayFeed?.venues ?? []) {
    for (const race of venue.races ?? []) {
      const raceNo = makeRaceNumber(race);
      const raceId = normalizeRaceId(race?.raceId ?? race?.race_id ?? (raceNo ? venue?.raceIds?.[raceNo - 1] : ""));
      const date = race?.date ?? makeVenueDate(todayFeed, venue);
      const venueName = makeVenueName(venue);
      const venueCode = makeVenueCode(venue);
      const raceInfo = { venue, race, date, raceId, venueName, venueCode, raceNo };

      for (const key of makeRaceLookupKeys(race, venue, todayFeed)) {
        if (!raceMap.has(key)) raceMap.set(key, raceInfo);
      }
    }
  }

  return raceMap;
}

function isRaceResultConfirmed(race) {
  if (isOfficialResultOnHold(race)) return false;
  const resultOrder = getResultOrder(race);
  if (!resultOrder) return false;

  const result = race?.result ?? {};
  const statusConfirmed = result.status === "confirmed" || race?.resultStatus === "confirmed";
  const hasPayouts =
    Boolean(result.payout2tan?.payout) ||
    Boolean(result.payout3tan?.payout) ||
    Boolean(result.payout3fuku?.payout) ||
    (Array.isArray(result.payout2fuku) && result.payout2fuku.length > 0) ||
    (Array.isArray(result.payoutWide) && result.payoutWide.length > 0) ||
    (Array.isArray(race?.payouts) && race.payouts.length > 0);

  return statusConfirmed || hasPayouts;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function normalizePayoutItem(payout, betType) {
  if (!payout) return null;
  if (typeof payout === "string" || typeof payout === "number") {
    return { betType, payout };
  }
  if (typeof payout !== "object") return null;
  return { ...payout, betType: payout.betType ?? payout.type ?? payout.ticketType ?? payout.kind ?? payout.name ?? payout.label ?? betType };
}

function collectRacePayoutItems(race) {
  const result = race?.result ?? {};
  const items = [
    normalizePayoutItem(result.payout2tan, "2車単"),
    normalizePayoutItem(result.payout3tan, "3連単"),
    normalizePayoutItem(result.payout3fuku, "3連複"),
    ...asArray(result.payouts),
    ...asArray(race?.payouts),
    ...asArray(result.payoffs),
    ...asArray(race?.payoffs),
    ...asArray(result.refunds),
    ...asArray(race?.refunds),
  ];

  return items.filter(Boolean);
}

function getPayoutItemBetType(item) {
  if (!item || typeof item !== "object") return "";
  return normalizeBetTypeLabel(item.betType ?? item.type ?? item.ticketType ?? item.kind ?? item.name ?? item.label);
}

function getPayoutItemCombination(item) {
  if (!item || typeof item !== "object") return "";
  return normalizePredictionCombination(
    item.combination ?? item.numbers ?? item.result ?? item.combo ?? item.line ?? item.ticket,
  );
}

function findRacePayoutForHit(race, betType, combination) {
  const targetBetType = normalizeBetTypeLabel(betType);
  const targetCombination = normalizePredictionCombination(combination);
  if (!race || !targetBetType || !targetCombination) return null;

  const sameBetTypeItems = collectRacePayoutItems(race)
    .map((item) => normalizePayoutItem(item, ""))
    .filter((item) => item && getPayoutItemBetType(item) === targetBetType);

  const exactItem = sameBetTypeItems.find((item) => getPayoutItemCombination(item) === targetCombination);
  if (exactItem) return exactItem;

  const fallbackItem = sameBetTypeItems.find((item) => {
    const itemCombination = getPayoutItemCombination(item);
    return !itemCombination || itemCombination === targetCombination;
  });

  return fallbackItem ?? null;
}

function normalizePredictionCombination(value) {
  return normalizeText(value);
}

function extractPredictionBetEntries(predictionText) {
  const normalizedText = String(predictionText ?? "").replace(/\r\n/g, "\n").normalize("NFKC");
  const blockLines = [];
  let inBetBlock = false;

  for (const rawLine of normalizedText.split("\n")) {
    const line = rawLine.trim();
    const normalizedLine = line.replace(/[【】]/g, "").trim();

    if (!inBetBlock) {
      if (/^買い目/.test(normalizedLine)) inBetBlock = true;
      continue;
    }

    if (/^(タグ|結果|メモ|振り返り)/.test(normalizedLine)) break;
    blockLines.push(line);
  }

  const lines = blockLines.map((line) => line.replace(/（[^）]*）|\([^)]*\)/g, " ").trim());
  const entries = [];
  const seen = new Set();
  let currentBetType = "3連単";

  for (const line of lines) {
    if (!line) continue;

    const lineWithoutBrackets = line.replace(/[【】]/g, "").trim();
    if (/3連単/.test(lineWithoutBrackets) && !/^\d{1,2}\s/.test(lineWithoutBrackets)) {
      currentBetType = "3連単";
      continue;
    }
    if (/2車単/.test(lineWithoutBrackets) && !/^\d{1,2}\s/.test(lineWithoutBrackets)) {
      currentBetType = "2車単";
      continue;
    }

    const withType = line.match(/^(\d{1,2})\s+(3連単|2車単)\s+([1-9]\s*[-→＞ー−–]\s*[1-9](?:\s*[-→＞ー−–]\s*[1-9])?)(?:\s|$)/);
    const noType = line.match(/^(\d{1,2})\s+([1-9]\s*[-→＞ー−–]\s*[1-9](?:\s*[-→＞ー−–]\s*[1-9])?)(?:\s|$)/);
    const match = withType ?? noType;
    if (!match) continue;

    const index = match[1].padStart(2, "0");
    const betType = withType ? match[2] : currentBetType;
    const combination = normalizePredictionCombination(withType ? match[3] : match[2]);
    const key = `${index}:${betType}:${combination}`;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ index, betType, combination });
  }

  if (entries.length > 0) return entries;

  const fallbackMatches = normalizedText.replace(/[→＞ー−–]/g, "-").match(/\b[1-9]\s*-\s*[1-9]\s*-\s*[1-9]\b/g) ?? [];
  return Array.from(new Set(fallbackMatches.map(normalizePredictionCombination).filter(Boolean))).map((combination, index) => ({
    index: String(index + 1).padStart(2, "0"),
    betType: "3連単",
    combination,
  }));
}

function resolveTickets(slot) {
  const classification = classifyReviewTickets(slot?.predictionJson, slot?.predictionText);
  if (classification.status !== "classified" || classification.warnings.length > 0) return [];
  const canonical = parseKeirinCanonicalPredictionBlock(slot?.predictionText);
  if (canonical.isCanonical && !canonical.isValid) return [];
  const identity = (ticket) => `${ticket.betType}:${ticket.combination}`;
  for (const section of ["purchase", "shadow"]) {
    const tickets = classification[`${section}Tickets`];
    if (new Set(tickets.map(identity)).size !== tickets.length) return [];
    if (canonical.isValid && tickets.map(identity).sort().join("|") !== canonical[`${section}Tickets`].map(identity).sort().join("|")) return [];
  }
  const originals = [...canonical.purchaseTickets, ...canonical.shadowTickets];
  return ["purchase", "shadow"].flatMap((section) => classification[`${section}Tickets`].map((ticket) => {
    const original = originals.find((item) => item.section === section && item.betType === ticket.betType && item.combination === ticket.combination);
    const structured = slot?.predictionJson?.tickets?.find((item) => item.betType === ticket.betType && normalizePredictionCombination(item.combination) === ticket.combination);
    const note = structured?.note?.trim();
    const role = original?.role ?? (note && note.length <= 40 && !/[\r\n]/.test(note) ? note : undefined)
      ?? (structured?.group !== "その他" ? structured?.group : undefined) ?? "ラベル未記載";
    return { ...ticket, section, role, unitStake: classification.unitStakeYen ?? 100 };
  }));
}

function summarizeTickets(tickets) {
  const trifectaCount = tickets.filter((ticket) => getBetTypeKind(ticket.betType) === "3tan").length;
  const exactaCount = tickets.filter((ticket) => getBetTypeKind(ticket.betType) === "2tan").length;
  return [
    trifectaCount ? `3連単${trifectaCount}点` : "",
    exactaCount ? `2車単${exactaCount}点` : "",
  ].filter(Boolean).join(" / ") || `${tickets.length}点`;
}

// A verified official tie may bypass only the old single-combination result flag.
// All other eligibility, refund, identity and conflict gates stay closed.
function slackDeadHeat(race) {
  const result = race?.result;
  if (!result || result.status !== "confirmed" || result.reviewSettlementEligible !== false
    || race.reviewSettlementEligible === false || race.officialResultDisplayOnly || result.officialResultDisplayOnly
    || isOfficialResultOnHold(race) || race.raceOperationStatus === "cancelled"
    || race.reviewRefundEvidence || result.reviewRefundEvidence
    || (result.officialResultSource ?? race.officialResultSource) !== "KEIRIN.JP"
    || String(result.sourceType ?? race.sourceType ?? "").toUpperCase() !== "OFFICIAL"
    || collectRacePayoutItems(race).some(item => /返還/.test(String(item?.payout ?? "") + String(item?.combination ?? "")))) return undefined;
  const finish = result.finishOrder ?? [], roster = race.riders;
  if (!Array.isArray(finish) || !Array.isArray(roster) || roster.length !== finish.length || ![5,6,7,8,9].includes(roster.length)
    || roster.some(r => !r || !/^[1-9]$/.test(r.carNo ?? "") || !/^\d{6}$/.test(String(r.registrationNo ?? "")) || r.registrationNo === "000000")
    || new Set(roster.map(r=>r.carNo)).size !== roster.length
    || new Set(roster.map(r=>String(r.registrationNo))).size !== roster.length
    || roster.some(r => !finish.some(row => row?.carNo === r.carNo && row?.registrationNo === r.registrationNo))) return undefined;
  if (!Array.isArray(race.payouts) || result.payout3tan != null) return undefined;
  const rows = type => race.payouts.filter(row => getPayoutItemBetType(row) === type)
    .map(row => ({combination:getPayoutItemCombination(row),amount:parsePayoutAmountYen(row)}));
  const official = verifiedDeadHeat(finish,{"3連単":rows("3連単"),"2車単":rows("2車単")});
  if (!official) return undefined;
  if (result.payout2tan && !officialWinningPayouts(official,"2車単").some(row =>
    row.combination === getPayoutItemCombination(result.payout2tan) && row.amount === parsePayoutAmountYen(result.payout2tan))) return undefined;
  return official;
}

function evaluateSlackNumeric(slot, race, deadHeat) {
  const refund = collectRacePayoutItems(race).some(item =>
    /返還/.test(String(item?.payout ?? "")) || /返還/.test(String(item?.combination ?? "")));
  return evaluateNumericReview({
    comparison: slot?.predictionJson?.numericComparison, predictionText: slot?.predictionText,
    validated: slot?.saveState === "validated",
    blocked: isOfficialResultOnHold(race) || refund || Boolean(race?.reviewRefundEvidence),
    cancelled: race?.raceOperationStatus === "cancelled",
    official: (race?.result?.officialResultSource ?? race?.officialResultSource) === "KEIRIN.JP"
      && String(race?.result?.sourceType ?? race?.sourceType ?? "").toUpperCase() === "OFFICIAL",
    confirmed: race?.result?.status === "confirmed",
    settlementEligible: Boolean(deadHeat) || race?.result?.reviewSettlementEligible === true,
    finish: race?.result?.finishOrder, resultCombination: race?.result?.payout3tan?.combination,
    resultCombinations: deadHeat?.winningCombinations,
  });
}

function resolveSettledResult(slot, raceInfo) {
  const tickets = resolveTickets(slot);
  const classification = classifyReviewTickets(slot?.predictionJson, slot?.predictionText);
  const canonical = parseKeirinCanonicalPredictionBlock(slot?.predictionText);
  // An empty valid SKIP is different from an unknown or conflicting ticket set.
  const emptySkip = classification.status === "classified" && classification.explicitSkip
    && classification.warnings.length === 0 && classification.purchaseTickets.length === 0
    && classification.shadowTickets.length === 0 && canonical.isValid
    && canonical.purchaseTickets.length === 0 && canonical.shadowTickets.length === 0;
  if (!Array.isArray(tickets) || (tickets.length === 0 && !emptySkip)) return null;

  const race = raceInfo.race;
  const deadHeat = slackDeadHeat(race);
  const finish = race.result?.finishOrder ?? [];
  const ranks = finish.map(row => row?.rank).filter(rank => rank != null);
  const hasTie = new Set(ranks).size !== ranks.length || (race.payouts ?? []).filter(row => getPayoutItemBetType(row) === "3連単").length > 1;
  const resultOrder = getResultOrder(race);
  if (!resultOrder || !isRaceResultConfirmed(race) ||
    (!deadHeat && (hasTie || race.reviewSettlementEligible === false || race.result?.reviewSettlementEligible === false))) return null;
  if (deadHeat && (slot?.saveState !== "validated" || !canonical.isValid || canonical.holdStatus
    || classification.purchaseDecision === "hold"
    || !/^evaluationEligibility:\s*PRE_ELIGIBLE\s*$/m.test(String(slot.predictionText).normalize("NFKC"))
    || !/^analysisTimeClass:\s*PRE_START\s*$/m.test(String(slot.predictionText).normalize("NFKC"))
    || new Set(tickets.map(t=>t.betType+":"+t.combination)).size !== tickets.length)) return null;

  const resultParts = normalizeText(resultOrder).split("-").filter(Boolean);
  const resultTop3 = resultParts.slice(0, 3).join("-");
  const resultTop2 = resultParts.slice(0, 2).join("-");
  const winning3 = deadHeat?.winningCombinations ?? [resultTop3];
  const winning2 = deadHeat ? officialWinningPayouts(deadHeat,"2車単").map(row=>row.combination) : [resultTop2];
  const amountFor = ticket => deadHeat
    ? officialWinningPayouts(deadHeat,ticket.betType)?.find(row=>row.combination===ticket.combination)?.amount ?? null
    : parsePayoutAmountYen(findRacePayoutForHit(race,ticket.betType,ticket.combination));
  let numeric = evaluateSlackNumeric(slot, race, deadHeat);
  if (!deadHeat && numeric.status === "hit" && race.result?.payout3tan?.combination !== resultTop3)
    numeric = {status:"excluded",reason:"RESULT_COMBINATION_CONFLICT"};
  const numericHit = numeric.status === "hit";
  const numericIndex = numericHit ? slot.predictionJson.numericComparison.top.findIndex(t => winning3.includes(t.combination)) : -1;
  const numericRank = numericHit ? numericIndex + 1 : undefined;
  if (tickets.length === 0 && !numericHit) return null;

  const matchesResult = (ticket) => {
    const ticketCombination = normalizePredictionCombination(ticket.combination);
    const kind = getBetTypeKind(ticket.betType);

    if (kind === "3tan") return winning3.includes(ticketCombination);
    if (kind === "2tan") return winning2.includes(ticketCombination);

    return false;
  };
  const purchaseTickets = tickets.filter((ticket) => ticket.section === "purchase");
  const shadowTickets = tickets.filter((ticket) => ticket.section === "shadow");
  const matchedPurchaseTickets = purchaseTickets.filter(matchesResult);
  const matchedShadowTickets = shadowTickets.filter(matchesResult);
  const hitTicket = matchedPurchaseTickets[0] ?? matchedShadowTickets[0];

  const hitKind = getBetTypeKind(hitTicket?.betType);
  const hitBetType = hitKind === "2tan" ? "2車単" : hitKind === "3tan" ? "3連単" : "";
  const payout = hitTicket ? amountFor(hitTicket) : 0;
  if (hitTicket && (payout == null || payout <= 0)) return null;
  const investment = purchaseTickets.reduce((sum, ticket) => sum + ticket.unitStake, 0);
  let resolvedPayout = 0;
  for (const ticket of matchedPurchaseTickets) {
    const amount = amountFor(ticket);
    if (amount == null || amount <= 0) return null;
    resolvedPayout += amount * ticket.unitStake / 100;
  }
  const referenceInvestment = shadowTickets.reduce((sum, ticket) => sum + ticket.unitStake, 0);
  let referencePayout = 0;
  for (const ticket of matchedShadowTickets) {
    const amount = amountFor(ticket);
    if (amount == null || amount <= 0) return null;
    referencePayout += amount * ticket.unitStake / 100;
  }
  const profitLoss =
    typeof investment === "number" && typeof resolvedPayout === "number"
      ? resolvedPayout - investment
      : undefined;
  const roi =
    typeof investment === "number" && investment > 0
      ? (resolvedPayout / investment) * 100
      : undefined;

  return {
    status: hitTicket || numericHit ? "hit" : "miss",
    purchaseMatch: purchaseTickets.length ? (matchedPurchaseTickets.length ? "hit" : "miss") : "none",
    shadowMatch: shadowTickets.length ? (matchedShadowTickets.length ? "hit" : "miss") : "none",
    numericStatus: numeric.status,
    numericRank,
    venue: raceInfo.venueName,
    venueCode: raceInfo.venueCode,
    raceNo: raceInfo.raceNo,
    date: raceInfo.date,
    raceId: raceInfo.raceId,
    resultOrder: deadHeat ? winning3.join(" / ") : resultTop3,
    betType: hitTicket ? hitBetType : numericHit ? "3連単" : "",
    combination: hitTicket?.combination ?? (numericHit ? slot.predictionJson.numericComparison.top[numericIndex].combination : ""),
    ticketSummary: summarizeTickets(tickets),
    ticketCount: tickets.length,
    purchaseCount: purchaseTickets.length,
    shadowCount: shadowTickets.length,
    hitSection: hitTicket?.section ?? (numericHit ? "numeric" : undefined),
    hitRoles: [...new Set((matchedPurchaseTickets.length ? matchedPurchaseTickets : matchedShadowTickets).map((ticket) => ticket.role))],
    matchedTickets: [...matchedPurchaseTickets, ...matchedShadowTickets].map((ticket) => ({
      betType: ticket.betType, combination: ticket.combination, role: ticket.role, section: ticket.section,
      payoutPer100: amountFor(ticket),
    })),
    referenceInvestment,
    referencePayout,
    payout: resolvedPayout,
    investment,
    profitLoss,
    roi,
  };
}

function buildDedupeKey(result) {
  return [
    result.date,
    normalizeVenueName(result.venue),
    result.raceNo,
    normalizeText(result.resultOrder),
    "settled",
    "v2",
  ].join(":");
}

function buildResultDedupeKey(result) {
  return buildDedupeKey(result);
}

function buildHitDedupeKey(result) {
  return [
    result.date,
    normalizeVenueName(result.venue),
    result.raceNo,
    normalizeRaceId(result.raceId),
    "hit",
    normalizeBetTypeLabel(result.betType),
    normalizePredictionCombination(result.combination),
    normalizeText(result.resultOrder),
    "v3",
  ].join(":");
}

function buildRaceNotificationKey(result) {
  const date = String(result?.date ?? "").trim();
  const raceNo = Number(result?.raceNo);
  const venueIdentity = normalizeVenueCode(result?.venueCode) || normalizeVenueName(result?.venue);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !venueIdentity || !Number.isInteger(raceNo) || raceNo < 1) {
    return "";
  }
  return `${date}:${venueIdentity}:${raceNo}:slack-hit-race:v1`;
}

function prepareNotificationResult(result) {
  const resultKey = buildResultDedupeKey(result);
  const hitKey = result.status === "hit" ? buildHitDedupeKey(result) : "";
  return {
    ...result,
    dedupeKey: resultKey,
    resultKey,
    hitKey,
    legacyKey: buildDedupeKey(result),
    raceNotificationKey: result.status === "hit" ? buildRaceNotificationKey(result) : "",
  };
}

function classifyHitNotification(result, notifiedKeys) {
  const legacyRacePrefix = [
    result.date,
    normalizeVenueName(result.venue),
    result.raceNo,
  ].join(":") + ":";
  const legacyHitForSameRace = Array.from(notifiedKeys.hit).some(
    (key) => String(key).startsWith(legacyRacePrefix),
  );
  const alreadyRaceNotified = Boolean(
    result.raceNotificationKey
    && notifiedKeys.race.has(result.raceNotificationKey)
  );
  const alreadyLegacyNotified = (
    notifiedKeys.hit.has(result.hitKey)
    || notifiedKeys.hit.has(result.legacyKey)
    || notifiedKeys.result.has(result.legacyKey)
    || legacyHitForSameRace
  );
  return {
    alreadyNotified: alreadyRaceNotified || alreadyLegacyNotified,
    alreadyRaceNotified,
    alreadyLegacyNotified,
    migrateRaceNotificationKey: !alreadyRaceNotified && alreadyLegacyNotified
      ? result.raceNotificationKey
      : "",
  };
}

function keepTodayDedupeKeys(keys, todayDate) {
  if (!todayDate) return [];
  return Array.from(new Set(
    (Array.isArray(keys) ? keys : [])
      .map((key) => String(key ?? "").trim())
      .filter((key) => key.startsWith(`${todayDate}:`)),
  ));
}

function buildNextNotificationState({
  todayDate,
  retainedResultKeys,
  retainedHitKeys,
  retainedRaceKeys,
  missResults,
  hitResults,
  successfulHitKeys,
  migratedRaceKeys,
}) {
  const successfulHitKeySet = new Set(successfulHitKeys);
  const successfulHitResults = hitResults.filter((result) => successfulHitKeySet.has(result.hitKey));
  const processedResultKeys = [
    ...missResults.map((result) => result.resultKey),
    ...successfulHitResults.map((result) => result.resultKey),
  ];
  const successfulRaceKeys = successfulHitResults
    .map((result) => result.raceNotificationKey)
    .filter(Boolean);

  return {
    resultKeys: keepTodayDedupeKeys([...retainedResultKeys, ...processedResultKeys], todayDate),
    hitKeys: keepTodayDedupeKeys([...retainedHitKeys, ...successfulHitKeys], todayDate),
    raceKeys: keepTodayDedupeKeys(
      [...retainedRaceKeys, ...migratedRaceKeys, ...successfulRaceKeys],
      todayDate,
    ),
    processedResultKeys,
    successfulRaceKeys,
  };
}

async function loadJson(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, "utf-8");
    return JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    return fallback;
  }
}

async function writePayloadWithNotifiedKeys(predictionsPayload, resultKeys, hitKeys, raceKeys) {
  await fs.writeFile(
    PREDICTIONS_FILE,
    `${JSON.stringify({
      ...predictionsPayload,
      notifiedSlackResultKeys: resultKeys,
      notifiedSlackHitKeys: hitKeys,
      notifiedSlackRaceKeys: raceKeys,
    }, null, 2)}\n`,
    "utf-8",
  );
}

function buildSlackMessage(result) {
  if (result.status === "hit") {
    return [
      `🎯 的中｜${result.venue} ${result.raceNo}R`,
      `結果：${result.resultOrder}`,
      `的中：${result.betType} ${result.combination}`,
      `払戻：${formatPlainYen(result.payout)}`,
      `投資：${formatPlainYen(result.investment)}`,
      `収支：${formatYen(result.profitLoss)}`,
      `回収率：${formatRate(result.roi)}`,
    ].join("\n");
  }

  return [
    `😿 不的中｜${result.venue} ${result.raceNo}R`,
    `結果：${result.resultOrder}`,
    `買い目：${result.ticketSummary}`,
    `投資：${formatPlainYen(result.investment)}`,
    "払戻：0円",
    `収支：${formatYen(result.profitLoss)}`,
  ].join("\n");
}

async function postToSlackLegacy(results) {
  if (results.length === 0) {
    console.log(`${LOG_PREFIX} No new settled prediction results.`);
    return;
  }

  if (DRY_RUN) {
    console.log(`${LOG_PREFIX} dry-run: would notify ${results.length} result(s)`);
    for (const result of results) {
      console.log("---");
      console.log(buildSlackMessage(result));
    }
    return;
  }

  if (!SLACK_WEBHOOK_URL) {
    console.warn(`${LOG_PREFIX} SLACK_WEBHOOK_URL is missing; skip send`);
    return;
  }

  const hitCount = results.filter((result) => result.status === "hit").length;
  const missCount = results.filter((result) => result.status === "miss").length;
  const payload = {
    text: `競輪予想結果通知 的中${hitCount}件 / 不的中${missCount}件`,
    blocks: [
      {
        type: "header",
        text: {
          type: "plain_text",
          text: `競輪予想結果通知 的中${hitCount}件 / 不的中${missCount}件`,
          emoji: true,
        },
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: results.map(buildSlackMessage).join("\n\n---\n\n"),
        },
      },
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: `<${SITE_URL}|KURARI DATA LAVO モバイルページを開く>`,
        },
      },
    ],
  };

  const response = await fetch(SLACK_WEBHOOK_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=utf-8",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Slack webhook failed: ${response.status} ${text}`);
  }

  console.log(`${LOG_PREFIX} Sent ${results.length} result(s) to Slack.`);
}

function buildSlackBlockPayload(hitResults, meta) {
  const title = `KURARI keirin hits ${meta.chunkIndex}/${meta.chunkCount}`;
  const summary = `hit ${meta.hitCount} / chunk ${hitResults.length}`;
  const blocks = [
    {
      type: "header",
      text: {
        type: "plain_text",
        text: truncateText(title, 150),
        emoji: true,
      },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: truncateText(`*Today's hit results*\n${summary}`),
      },
    },
    ...hitResults.map((result) => ({
      type: "section",
      text: {
        type: "mrkdwn",
        text: truncateText(buildSlackHitMessage(result)),
      },
    })),
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `<${SITE_URL}|Open KURARI DATA LAVO mobile dashboard>`,
      },
    },
  ];

  if (blocks.length > MAX_BLOCKS_PER_MESSAGE) {
    throw new Error(`Slack payload block count exceeds limit: ${blocks.length}`);
  }

  return {
    text: truncateText(`${title}: ${summary}`, MAX_FALLBACK_TEXT_LENGTH),
    blocks,
  };
}

function buildSlackPlainTextPayload(hitResults, meta) {
  return {
    text: truncateText([
      `KURARI keirin hits ${meta.chunkIndex}/${meta.chunkCount}`,
      `hit ${meta.hitCount} / chunk ${hitResults.length}`,
      ...hitResults.map(buildSlackHitMessage),
      SITE_URL,
    ].join("\n\n---\n\n"), MAX_FALLBACK_TEXT_LENGTH),
  };
}

function buildSlackHitMessage(result) {
  const escape = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/[*_~`]/g, "");
  const labels = [
    result.purchaseMatch === "hit" ? "買い目的中" : "",
    result.shadowMatch === "hit" ? "影目一致" : "",
    result.numericStatus === "hit" ? "数値予想一致" : "",
  ].filter(Boolean);
  const title = labels.length ? labels.join("＋") + (result.purchaseMatch !== "hit" ? "（非購入の参考）" : "")
    : result.hitSection === "shadow" ? "影目的中"
    : result.hitRoles?.length ? result.hitRoles.map((role) => `${escape(role)}的中`).join("・") : "HIT";
  const ticketLabel = (status, purchase = false) => status === "hit" ? (purchase ? "◎ 的中（予想組）" : "◎ 一致") : status === "miss" ? "× 不一致" : "対象なし";
  const numericLabel = {hit:"◎ 一致",miss:"× 不一致",pending:"判定待ち",excluded:"評価対象外",unavailable:"素材不足・未検証","not-recorded":"未記録"};
  const threeWay = result.numericStatus !== undefined ? [
    `買い目: ${ticketLabel(result.purchaseMatch, true)}`,
    `影目: ${ticketLabel(result.shadowMatch)}`,
    `数値予想: ${numericLabel[result.numericStatus] ?? "未確認"}${result.numericStatus === "hit" ? "／数値順位 " + result.numericRank + "位（上位10組中）" : ""}（非購入）`,
  ] : [];
  return [
    `*HIT / ${title}* ${escape(result.venue)} ${result.raceNo}R`,
    ...(result.hitSection ? [`買い目（${result.purchaseCount}点） / 影目（${result.shadowCount}点）${result.purchaseCount === 0 ? "・購入なし" : ""}`] : []),
    `result: ${result.resultOrder}`,
    ...threeWay,
    ...(result.matchedTickets?.length ? result.matchedTickets.map((ticket) =>
      `ticket: ${ticket.betType} ${ticket.combination} [${ticket.section === "shadow" ? "影目・参考" : "買い目"} / ${escape(ticket.role)}] 払戻100円あたり ${formatPlainYen(ticket.payoutPer100)}`)
      : result.hitSection === "numeric" ? [] : [`ticket: ${result.betType} ${result.combination}`]),
    ...(result.numericStatus !== undefined ? ["以下は買い目の記録ベース（実投票証明ではありません）。影目・数値予想は加算しません。"] : []),
    `payout: ${formatPlainYen(result.payout)}`,
    `investment: ${formatPlainYen(result.investment)}`,
    `profit: ${formatYen(result.profitLoss)}`,
    `roi: ${formatRate(result.roi)}`,
    ...(result.hitSection === "shadow" ? [
      `影目の参考払戻: ${formatPlainYen(result.referencePayout)}`,
      `参考投資: ${formatPlainYen(result.referenceInvestment)}`,
      `参考損益: ${formatYen(result.referencePayout - result.referenceInvestment)}`,
      `参考回収率: ${formatRate(result.referenceInvestment > 0 ? result.referencePayout / result.referenceInvestment * 100 : undefined)}（実収支ではありません）`,
    ] : []),
  ].join("\n");
}

function parseRetryAfterSeconds(headers) {
  const raw = headers?.get?.("retry-after") ?? headers?.get?.("Retry-After") ?? "";
  const seconds = Number.parseInt(String(raw).trim(), 10);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_RETRY_AFTER_SECONDS;
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function isPayloadFallbackEligible(status, body) {
  if (status === 429) return false;
  if (typeof status !== "number") return false;
  if (status < 400 || status >= 500) return false;
  const text = String(body ?? "");
  if (!text) return true;
  return /invalid_blocks|invalid_payload|invalid_json|bad_payload|bad_request/iu.test(text);
}

async function sendSlackPayload(payload, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const webhookUrl = options.webhookUrl ?? SLACK_WEBHOOK_URL;
  const response = await fetchImpl(webhookUrl, {
    method: "POST",
    signal: AbortSignal.timeout(30000),
    headers: {
      "Content-Type": "application/json; charset=utf-8",
    },
    body: JSON.stringify(payload),
  });
  const responseBody = response.ok ? "" : await response.text();
  return {
    ok: response.ok,
    status: response.status,
    body: responseBody,
    retryAfterSeconds: response.status === 429 ? parseRetryAfterSeconds(response.headers) : null,
  };
}

function logSlackFailure({ payloadType, chunkIndex, itemCount, blockCount, textLength, status, body }) {
  console.warn(`${LOG_PREFIX} Slack webhook warning`, {
    payloadType,
    chunkIndex,
    itemCount,
    blockCount,
    textLength,
    status,
    body,
  });
}

async function sendSlackPayloadWithFallback(payload, hitResults, meta, options = {}) {
  const blockCount = Array.isArray(payload.blocks) ? payload.blocks.length : 0;
  const sleepImpl = options.sleepImpl ?? sleep;
  let first;
  try {
    first = await sendSlackPayload(payload, options);
  } catch (error) {
    first = {
      ok: false,
      status: "network-error",
      body: error instanceof Error ? error.message : String(error),
    };
  }
  if (first.ok) return true;

  logSlackFailure({
    payloadType: "blocks",
    chunkIndex: meta.chunkIndex,
    itemCount: hitResults.length,
    blockCount,
    textLength: payload.text.length,
    status: first.status,
    body: first.body,
  });

  if (first.status === 429) {
    const retryAfterSeconds = first.retryAfterSeconds ?? DEFAULT_RETRY_AFTER_SECONDS;
    console.warn(`${LOG_PREFIX} Slack 429 ${first.body || "rate_limited"}`, {
      chunkIndex: meta.chunkIndex,
      itemCount: hitResults.length,
      retryAfterSeconds,
      retryCount: MAX_429_RETRY_COUNT,
    });
    await sleepImpl(retryAfterSeconds * 1000);
    let retry;
    try {
      retry = await sendSlackPayload(payload, options);
    } catch (error) {
      retry = {
        ok: false,
        status: "network-error",
        body: error instanceof Error ? error.message : String(error),
      };
    }
    if (retry.ok) {
      console.warn(`${LOG_PREFIX} Slack 429 retry succeeded`, {
        chunkIndex: meta.chunkIndex,
        itemCount: hitResults.length,
        retryAfterSeconds,
      });
      return true;
    }
    logSlackFailure({
      payloadType: "blocks_429_retry",
      chunkIndex: meta.chunkIndex,
      itemCount: hitResults.length,
      blockCount,
      textLength: payload.text.length,
      status: retry.status,
      body: retry.body,
    });
    return false;
  }

  if (!isPayloadFallbackEligible(first.status, first.body)) return false;

  const fallbackPayload = buildSlackPlainTextPayload(hitResults, meta);
  let fallback;
  try {
    fallback = await sendSlackPayload(fallbackPayload, options);
  } catch (error) {
    fallback = {
      ok: false,
      status: "network-error",
      body: error instanceof Error ? error.message : String(error),
    };
  }
  if (fallback.ok) {
    console.warn(`${LOG_PREFIX} Slack plain text fallback succeeded`, {
      chunkIndex: meta.chunkIndex,
      itemCount: hitResults.length,
      textLength: fallbackPayload.text.length,
    });
    return true;
  }

  logSlackFailure({
    payloadType: "plain_text_fallback",
    chunkIndex: meta.chunkIndex,
    itemCount: hitResults.length,
    blockCount: 0,
    textLength: fallbackPayload.text.length,
    status: fallback.status,
    body: fallback.body,
  });
  return false;
}

async function postToSlack(results, options = {}) {
  const emptyResult = { successfulHitKeys: [], failedHitKeys: [], failureCount: 0 };
  const hitResults = results.filter((result) => result.status === "hit");
  const chunks = chunkArray(hitResults, MAX_HITS_PER_CHUNK);
  const dryRun = options.dryRun ?? DRY_RUN;
  const webhookUrl = options.webhookUrl ?? SLACK_WEBHOOK_URL;

  if (dryRun) {
    console.log(`${LOG_PREFIX} dry-run slack chunks`, {
      chunkCount: chunks.length,
      hitCount: hitResults.length,
      maxHitsPerChunk: MAX_HITS_PER_CHUNK,
      maxBlocksPerMessage: MAX_BLOCKS_PER_MESSAGE,
    });
    chunks.forEach((chunk, index) => {
      const payload = buildSlackBlockPayload(chunk, {
        chunkIndex: index + 1,
        chunkCount: chunks.length,
        hitCount: hitResults.length,
      });
      console.log(`${LOG_PREFIX} dry-run slack chunk`, {
        chunkIndex: index + 1,
        itemCount: chunk.length,
        blockCount: payload.blocks.length,
        textLength: payload.text.length,
      });
    });
    return emptyResult;
  }

  if (hitResults.length === 0) {
    console.log(`${LOG_PREFIX} No new hit prediction results to send to Slack.`);
    return emptyResult;
  }

  if (!webhookUrl) {
    console.warn(`${LOG_PREFIX} SLACK_WEBHOOK_URL is missing; skip hit send`);
    return {
      successfulHitKeys: [],
      failedHitKeys: hitResults.map((result) => result.hitKey),
      failureCount: chunks.length,
    };
  }

  const successfulHitKeys = [];
  const failedHitKeys = [];
  let failureCount = 0;

  for (const [index, chunk] of chunks.entries()) {
    const meta = {
      chunkIndex: index + 1,
      chunkCount: chunks.length,
      hitCount: hitResults.length,
    };
    const payload = buildSlackBlockPayload(chunk, meta);
    const sent = await sendSlackPayloadWithFallback(payload, chunk, meta, {
      ...options,
      webhookUrl,
    });
    if (sent) {
      successfulHitKeys.push(...chunk.map((result) => result.hitKey));
    } else {
      failureCount += 1;
      failedHitKeys.push(...chunk.map((result) => result.hitKey));
    }
  }

  console.log(`${LOG_PREFIX} Slack hit notify result`, {
    chunkCount: chunks.length,
    successfulHitCount: successfulHitKeys.length,
    failedHitCount: failedHitKeys.length,
    failureCount,
  });
  return { successfulHitKeys, failedHitKeys, failureCount };
}

function runPayoutParserSelfTest() {
  const cases = [
    ["5,920円（22人気）", 5920],
    ["5,920円 (22)", 5920],
    ["18,000円 / 4人気", 18000],
    ["1,110円（3人気）", 1110],
    ["1,730円（2人気）", 1730],
    ["960円（4人気）", 960],
    ["2,120円 (6)", 2120],
  ];

  let failed = 0;
  for (const [input, expected] of cases) {
    const actual = parsePayoutAmountYen(input);
    const ok = actual === expected;
    if (!ok) failed += 1;
    console.log(`${LOG_PREFIX} payout parser ${ok ? "ok" : "ng"}: ${input} => ${actual}`);
  }

  if (failed > 0) {
    throw new Error(`payout parser self-test failed: ${failed}`);
  }
}

async function main() {
  if (SELF_TEST_PAYOUT_PARSER) {
    runPayoutParserSelfTest();
    return;
  }

  const ledgerFile = path.join(ROOT_DIR, ".github/state/slack-hit-notifications.json");
  const planArg = process.argv.indexOf("--plan-path");
  const planFile = planArg >= 0 ? process.argv[planArg + 1] : undefined;
  const runId = process.env.GITHUB_RUN_ID && `${process.env.GITHUB_RUN_ID}:${process.env.GITHUB_RUN_ATTEMPT ?? "1"}`;
  const readJson = async (file) => JSON.parse((await fs.readFile(file, "utf8")).replace(/^\uFEFF/, ""));
  const ledger = await loadLedger(ledgerFile);
  if (process.argv.includes("--deliver")) {
    if (!planFile || !runId || process.env.SLACK_RESERVATION_PERSISTED !== "true") throw new Error("Persist Slack reservation before delivery");
    const plan = await readJson(planFile);
    const targets = eligibleReservations(ledger, plan, runId);
    // Persisted reservations survive crashes; uncertain outcomes never auto-retry.
    await fs.writeFile(ledgerFile, `${JSON.stringify(completeReservations(ledger, targets, []), null, 2)}\n`);
    const delivery = await postToSlack(targets);
    await fs.writeFile(ledgerFile, `${JSON.stringify(completeReservations(ledger, targets, delivery.successfulHitKeys), null, 2)}\n`);
    if (delivery.failureCount > 0) throw new Error("Slack delivery incomplete; reservations held for manual review (no automatic resend)");
    return;
  }
  if (!DRY_RUN && (!process.argv.includes("--prepare") || !planFile || !runId)) throw new Error("Use --prepare and persisted reservations, then --deliver; or --dry-run");
  const predictionsPayload = await readJson(PREDICTIONS_FILE);
  const todayFeed = await readJson(TODAY_RACES_FILE);
  const todayDate = todayFeed?.date ?? "";
  const retainedNotifiedSlackResultKeys = keepTodayDedupeKeys(
    predictionsPayload?.notifiedSlackResultKeys,
    todayDate,
  );
  const retainedNotifiedSlackHitKeys = keepTodayDedupeKeys(
    predictionsPayload?.notifiedSlackHitKeys,
    todayDate,
  );
  const retainedNotifiedSlackRaceKeys = keepTodayDedupeKeys(
    predictionsPayload?.notifiedSlackRaceKeys,
    todayDate,
  );

  const slots = findSlotRecords(predictionsPayload);
  const raceIndex = buildRaceIndex(todayFeed);
  const notifiedResultKeys = new Set(retainedNotifiedSlackResultKeys);
  const notifiedHitKeys = new Set(retainedNotifiedSlackHitKeys);
  const notifiedRaceKeys = new Set(retainedNotifiedSlackRaceKeys);
  const stats = {
    predictionRecordCount: slots.length,
    todayVenueCount: todayFeed?.venues?.length ?? 0,
    raceIndexCount: raceIndex.size,
    hasNotifiedKeys: notifiedResultKeys.size > 0 || notifiedHitKeys.size > 0 || notifiedRaceKeys.size > 0,
    skippedOldPredictions: 0,
    unmatchedTodayPredictions: 0,
    matchedPredictions: 0,
    pendingResults: 0,
    missingStableRaceIdentity: 0,
    alreadyNotified: 0,
    skippedAlreadyNotifiedHits: 0,
    skippedDuplicateRaceHits: 0,
    skippedAlreadyProcessedResults: 0,
    notifiedHit: 0,
    notifiedMiss: 0,
    noTicketPredictions: 0,
    slackWebhookConfigured: Boolean(SLACK_WEBHOOK_URL),
    dryRun: DRY_RUN,
  };

  const results = [];
  const migratedRaceKeys = [];
  const historicalResults = [];
  const plannedRaceNotificationKeys = new Set();

  for (const slot of slots) {
    if (todayDate && slot?.date !== todayDate) {
      stats.skippedOldPredictions += 1;
      continue;
    }

    const tickets = resolveTickets(slot);
    if (tickets.length === 0) {
      stats.noTicketPredictions += 1;
      if (slot?.predictionJson?.numericComparison?.status !== "AVAILABLE") continue;
    }

    const raceInfo = makeSlotLookupKeys(slot).map((key) => raceIndex.get(key)).find(Boolean);

    if (!raceInfo) {
      stats.unmatchedTodayPredictions += 1;
      continue;
    }

    stats.matchedPredictions += 1;

    if (!isRaceResultConfirmed(raceInfo.race)) {
      stats.pendingResults += 1;
      continue;
    }

    const result = resolveSettledResult(slot, raceInfo);
    if (!result) {
      stats.pendingResults += 1;
      continue;
    }

    const preparedResult = prepareNotificationResult(result);
    if (result.status === "hit" && !preparedResult.raceNotificationKey) {
      stats.missingStableRaceIdentity += 1;
      console.warn(`${LOG_PREFIX} skip hit without stable race identity`, {
        date: result.date,
        venue: result.venue,
        venueCode: result.venueCode,
        raceNo: result.raceNo,
      });
      continue;
    }
    if (result.status === "hit" && notificationAliases(preparedResult).some((key) => ledger.records[key])) {
      stats.skippedAlreadyNotifiedHits += 1;
      continue;
    }
    const hitNotificationState = result.status === "hit"
      ? classifyHitNotification(preparedResult, {
        result: notifiedResultKeys,
        hit: notifiedHitKeys,
        race: notifiedRaceKeys,
      })
      : null;
    const alreadyHitNotified = hitNotificationState?.alreadyNotified ?? false;
    const alreadyResultProcessed = result.status !== "hit"
      && notifiedResultKeys.has(preparedResult.resultKey);

    if (alreadyHitNotified || alreadyResultProcessed) {
      stats.alreadyNotified += 1;
      if (alreadyHitNotified) {
        historicalResults.push(preparedResult);
        stats.skippedAlreadyNotifiedHits += 1;
        if (hitNotificationState.migrateRaceNotificationKey) {
          migratedRaceKeys.push(hitNotificationState.migrateRaceNotificationKey);
        }
      }
      if (alreadyResultProcessed) stats.skippedAlreadyProcessedResults += 1;
      continue;
    }

    if (result.status === "hit" && plannedRaceNotificationKeys.has(preparedResult.raceNotificationKey)) {
      stats.skippedDuplicateRaceHits += 1;
      continue;
    }

    if (result.status === "hit") {
      plannedRaceNotificationKeys.add(preparedResult.raceNotificationKey);
      stats.notifiedHit += 1;
    }
    if (result.status === "miss") stats.notifiedMiss += 1;
    results.push(preparedResult);
  }

  console.log(`${LOG_PREFIX} loaded`, {
    predictionRecordCount: stats.predictionRecordCount,
    todayDate,
    todayVenueCount: stats.todayVenueCount,
    raceIndexCount: stats.raceIndexCount,
    hasNotifiedKeys: stats.hasNotifiedKeys,
    slackWebhookConfigured: stats.slackWebhookConfigured,
    dryRun: stats.dryRun,
  });
  console.log(`${LOG_PREFIX} skipped old predictions: ${stats.skippedOldPredictions}`);
  console.log(`${LOG_PREFIX} matched predictions: ${stats.matchedPredictions}`);
  console.log(`${LOG_PREFIX} unmatched today predictions: ${stats.unmatchedTodayPredictions}`);
  console.log(`${LOG_PREFIX} no-ticket predictions: ${stats.noTicketPredictions}`);
  console.log(`${LOG_PREFIX} pending results: ${stats.pendingResults}`);
  console.log(`${LOG_PREFIX} missing stable race identity: ${stats.missingStableRaceIdentity}`);
  console.log(`${LOG_PREFIX} already notified: ${stats.alreadyNotified}`);
  console.log(`${LOG_PREFIX} skipped already-notified hits: ${stats.skippedAlreadyNotifiedHits}`);
  console.log(`${LOG_PREFIX} skipped duplicate same-run hits: ${stats.skippedDuplicateRaceHits}`);
  console.log(`${LOG_PREFIX} skipped already-processed results: ${stats.skippedAlreadyProcessedResults}`);
  console.log(`${LOG_PREFIX} notified hit: ${stats.notifiedHit}`);
  console.log(`${LOG_PREFIX} notified miss: ${stats.notifiedMiss}`);

  const hitResults = results.filter((result) => result.status === "hit");
  const missResults = results.filter((result) => result.status === "miss");
  console.log(`${LOG_PREFIX} slack send target hit only`, {
    hitNotificationTargetCount: hitResults.length,
    newHitNotificationCount: hitResults.length,
    skippedAlreadyNotifiedHits: stats.skippedAlreadyNotifiedHits,
    missCount: missResults.length,
    missProcessedOnlyCount: missResults.length,
  });

  if (DRY_RUN) {
    await postToSlack(hitResults, { dryRun: true });
    console.log(`${LOG_PREFIX} dry-run: no delivery or file writes`);
    return;
  }
  if (hitResults.length > 0 && !SLACK_WEBHOOK_URL) throw new Error("SLACK_WEBHOOK_URL missing; no reservation created");
  const reserved = reserveNotifications(ledger, hitResults, runId, historicalResults);
  await fs.mkdir(path.dirname(ledgerFile), { recursive: true });
  await fs.writeFile(ledgerFile, `${JSON.stringify(reserved.ledger, null, 2)}\n`);
  await fs.writeFile(planFile, `${JSON.stringify(reserved.plan)}\n`, { mode: 0o600 });
  console.log(`${LOG_PREFIX} reserved ${reserved.plan.results.length} new race notifications; no Slack POST yet`);
}

export const slackDeliveryTestApi = {
  MAX_BLOCKS_PER_MESSAGE,
  MAX_HITS_PER_CHUNK,
  MAX_SECTION_TEXT_LENGTH,
  MAX_FALLBACK_TEXT_LENGTH,
  DEFAULT_RETRY_AFTER_SECONDS,
  MAX_429_RETRY_COUNT,
  buildSlackBlockPayload,
  buildSlackPlainTextPayload,
  buildRaceNotificationKey,
  prepareNotificationResult,
  classifyHitNotification,
  buildNextNotificationState,
  keepTodayDedupeKeys,
  parseRetryAfterSeconds,
  postToSlack,
  resolveTickets,
  resolveSettledResult,
  buildSlackHitMessage,
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`${LOG_PREFIX} failed`, error);
    process.exit(1);
  });
}
