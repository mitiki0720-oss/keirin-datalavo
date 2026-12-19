import { useEffect, useMemo, useRef, useState } from "react";
import { predictionWorkReadSource } from "../lib/predictionUiQaSource";
import { ReviewTxtVerification } from "./ReviewTxtVerification";
import { readPredictionReferenceArchive, selectPredictionReferenceRecords, getPredictionSavedCoverage, mergePredictionAnalysisSections, buildPredictionReferenceArchiveText, compareArchivedPredictionCandidates, readArchivedPaperPlan, settleArchivedPaperPlan, type PredictionReferenceRecord } from "../lib/predictionReferenceArchive";
import {evaluateNumericReview, aggregateNumericReview, type NumericReview} from "../lib/numericReviewMetrics";
import {parseNumericComparison} from "../lib/numericPrediction";
import {parseKeirinCanonicalPredictionBlock} from "../lib/keirinPredictionCanonicalFormat";
import {simulateReviewTickets,aggregateReviewSimulation,verifiedDeadHeat,type SimulationOfficial,type SimulationRow,type ReviewSimulationSummary} from "../lib/reviewSimulationMetrics";
import { buildReviewOfficialResultsFeed } from "../lib/reviewOfficialResults";
import { attachOfficialReviewResults, attachReviewConflictMaterial } from "../lib/officialResultPublication.mjs";
import type { LocalPaperSaveEvidence } from "../lib/officialPredictionSaveTiming";
import { resolvePhysicalBank } from "../lib/physicalBankMaster";
import { attachOfficialConflictHolds, isOfficialResultOnHold, withOfficialResultHold, conflictSummary, OFFICIAL_CONFLICT_HOLD_LABEL } from "../lib/officialResultConflict.mjs";
import type { OfficialResultConflictSummary } from "../lib/officialResultConflict.mjs";
import {
  SiteHeader,
  fetchPredictionVenueWeather,
  getPredictionOddsUnavailableLabel,
  getPredictionVenueStageLabel,
  normalizeBetTypeLabel,
  parsePayoutAmountYen,
  resolveRacePayoutByBetType,
  type PredictionWeatherData,
} from "./PageImplementations";
import { cleanupLegacyReviewSnapshotStorage } from "../lib/legacyReviewSnapshotStorage";
import {
  buildReviewTextFilename,
  getReviewVenueSlugFromSourceFiles,
} from "../lib/reviewTextFilename";
import {
  aggregateReviewPerformance,
  compareReviewRaceReadiness,
  evaluateReviewRacePerformance,
  getReviewMetricValueFontSize,
  hasPublicPredictionEvidence,
  type ReviewPerformanceSummary,
  type ReviewPredictionJsonLike,
  type ReviewRacePerformance,
} from "../lib/reviewPerformanceMetrics";
import { buildReviewRaceSourceUnion } from "../lib/reviewRaceSourceUnion";
import { isPredictionSlotCleared, visiblePredictionRecords, type PredictionSlotSaveState } from "../lib/predictionSlotSave";
import { getJstOperationalDate, nextJstRetentionBoundary, PREDICTION_RETENTION_EVENT } from "../lib/predictionRetention";
type PredictionSlotRecord = {
  idbQaFinalPairReadbackAt?: string;
  idbPublicationEvidence?: unknown;
  predictionClearedAt?: string;
  saveState?: PredictionSlotSaveState;
  saveEvidence?: LocalPaperSaveEvidence;
  publicPredictionEvidence?: boolean;
  recordedSavedAt?: string | null;
  raceKey: string;
  raceId: string;
  venue: string;
  date: string;
  raceNumber: number;
  predictionText: string;
  predictionJson?: ReviewPredictionJsonLike;
  savedAt: string;
};

type PredictionResultHitStatus = "hit" | "miss" | "pending";

// Read-only receipt data; a prediction or an old payout is never a refund confirmation.
type ReviewRefundConfirmation = {
  status: "confirmed";
  sourceType: "OFFICIAL";
  sourceName: string;
  sourceUrl: string;
  purchaseId: string;
  date: string;
  venueCode: string;
  raceNumber: number;
  purchaseAmountYen: number;
  refundAmountYen: number;
  refundedAt: string;
};

type ReviewRefundEvidence = {
  date: string;
  venueCode: string;
  venueName: string;
  raceNumber: number;
};

type ReviewRefundSettlement = {
  status: "pending" | "confirmed";
  recordedInvestmentYen?: number;
  plannedInvestmentYen?: number;
  refundAmountYen?: number;
  netProfitYen?: number;
};

type ReviewRacePerformanceView = ReviewRacePerformance & { refund?: ReviewRefundSettlement };

type PredictionResultRecord = {
  raceKey: string;
  raceId: string;
  venue: string;
  date: string;
  raceNumber: number;
  resultOrder: string;
  autoHitStatus: PredictionResultHitStatus;
  manualHitStatus?: PredictionResultHitStatus;
  hitStatus: PredictionResultHitStatus;
  hitBetType?: "3連単" | "2車単";
  hitCombination?: string;
  investment?: number;
  investmentSource?: "auto" | "manual";
  payout?: number;
  profitLoss?: number;
  roi?: number;
  refundConfirmation?: ReviewRefundConfirmation;
  weatherActual?: PredictionRaceResultWeatherActual;
  memo: string;
  savedAt: string;
};

type PredictionRaceResultPayoutItem = {
  betType?: string;
  combination?: string;
  payout?: string;
  popularity?: string;
};

type PredictionRaceResultEntry = {
  place?: string;
  status?: string;
  carNo?: string;
  name?: string;
  margin?: string;
  agari?: string;
  kimarite?: string;
  sMark?: boolean;
  hMark?: boolean;
  bMark?: boolean;
  registrationNo?: string | number;
  registration?: string | number;
  registrationNumber?: string | number;
  registrationNoSource?: string;
  registrationNoTrustStatus?: string;
  prefecture?: string;
  age?: string | number;
  term?: string | number;
  grade?: string;
  className?: string;
};

type PredictionRaceResultWeatherActual = {
  weather?: string;
  windDirection?: string;
  windSpeed?: string;
  temperature?: string;
  precipitation?: string;
  fetchedAt?: string;
  referenceText?: string;
  source?: string;
};

type PredictionRaceFinishOrderItem = {
  rank: string;
  carNo: string;
  name: string;
  agari?: string;
  gap?: string;
  kimarite?: string;
  mark?: string;
  status?: string;
  registrationNo?: string | number;
  registration?: string | number;
  registrationNumber?: string | number;
  registrationNoSource?: string;
  registrationNoTrustStatus?: string;
  prefecture?: string;
  age?: string | number;
  term?: string | number;
  grade?: string;
  className?: string;
};

type PredictionRaceResult = {
  officialResultConflict?: OfficialResultConflictSummary;
  status?: "pending" | "confirmed";
  reviewSettlementEligible?: boolean;
  finishOrder?: Array<string | PredictionRaceFinishOrderItem>;
  kimarite?: string;
  secondKimarite?: string;
  payout2tan?: PredictionRaceResultPayoutItem | null;
  payout2fuku?: PredictionRaceResultPayoutItem[];
  payout3tan?: PredictionRaceResultPayoutItem | null;
  payout3fuku?: PredictionRaceResultPayoutItem | null;
  payoutWide?: PredictionRaceResultPayoutItem[];
  finalizedAt?: string;
  weatherActual?: PredictionRaceResultWeatherActual;
  sLeaderCarNo?: string;
  hLeaderCarNo?: string;
  bLeaderCarNo?: string;
  officialResultSource?: string;
  sourceName?: string;
  sourceType?: string;
  sourceFetchedAt?: string;
  sourceHash?: string;
};

type PredictionOddsPreviewItem = {
  combo: string;
  odds: string;
  tag?: string;
};

type PredictionTrifectaItem = {
  combination: string;
  odds: number;
  popularity?: number;
  source?: string;
};

type PredictionFinalTrifectaFavorite = {
  combination?: string;
  odds?: number | string;
  oddsText?: string;
  popularity?: number;
  source?: string;
  sort?: string;
  capturedAt?: string;
};

type ReviewConflictObservation = PredictionRaceItem & { officialUpdatedAt?: string; rawPayouts?: Record<string,Array<{combination?:string;payoutYen?:number|null;payoutDisplay?:string;popularity?:number|null}>> };
type ReviewConflictMaterial = {conflictId:string;changedFields:string[];firstDetectedAt:string;lastObservedAt:string;evidenceSha256:string;previous:ReviewConflictObservation;candidate:ReviewConflictObservation};

type PredictionRaceItem = {
  reviewConflictMaterial?: ReviewConflictMaterial;
  officialResultConflict?: OfficialResultConflictSummary;
  raceNo: number;
  reviewRefundEvidence?: ReviewRefundEvidence;
  officialResultDisplayOnly?: boolean;
  officialResultListUrl?: string;
  time?: string;
  title?: string;
  lineup?: string;
  raceOperationStatus?: "scheduled" | "cancelled" | "postponed" | "suspended" | "unknown" | "finished";
  isGirls?: boolean;
  sourceNote?: string;
  resultNote?: string;
  oddsNote?: string;
  oddsPreview?: PredictionOddsPreviewItem[];
  oddsTrifecta?: PredictionTrifectaItem[];
  finalTrifectaFavorite?: PredictionFinalTrifectaFavorite | null;
  topOdds?: number | null;
  topTrifectaOdds?: number | null;
  favoriteOdds?: number | null;
  favoriteCombination?: string;
  resultStatus?: "pending" | "confirmed";
  resultTop3?: PredictionRaceResultEntry[];
  payouts?: PredictionRaceResultPayoutItem[];
  result?: PredictionRaceResult;
  riders?: Array<{
    carNo?: string;
    name?: string;
    fullName?: string;
    registrationNo?: string | number;
    registration?: string | number;
    registrationNumber?: string | number;
    registrationId?: string | number;
    registrationNoSource?: string;
    registrationNoTrustStatus?: string;
    prefecture?: string;
    age?: string | number;
    term?: string | number;
    grade?: string;
    className?: string;
  }>;
  officialResultSource?: string;
  sourceName?: string;
  sourceType?: string;
  sourceFetchedAt?: string;
  sourceHash?: string;
};

type ReviewFinalTrifectaFavoriteOdds = {
  combination: string;
  oddsText: string;
  source: string;
};

type ReviewFinalOddsReference = {
  favorite: ReviewFinalTrifectaFavoriteOdds | null;
  source: "feed" | "snapshot" | "none";
  oddsNote?: string;
};

type PredictionVenueItem = {
  venue: string;
  venueCode?: string;
  slug?: string;
  grade?: string;
  session?: string;
  title?: string;
  startDate?: string;
  endDate?: string;
  raceNos?: number[];
  races: PredictionRaceItem[];
};

type PredictionTodayFeed = {
  generatedAt?: string;
  date: string;
  venues: PredictionVenueItem[];
};

type ReviewRaceResultSnapshotMap = Record<string, PredictionRaceItem>;
type ReviewWeatherActualMap = Record<string, PredictionRaceResultWeatherActual>;

type ReviewFileIndexItem = {
  date: string;
  venue: string;
  predictionFile?: string;
  resultFile?: string;
  summaryFile?: string;
};

type ReviewFileIndex = {
  version: number;
  items: ReviewFileIndexItem[];
};

type ReviewFileVenueGroup = {
  date: string;
  venue: string;
  predictionFile?: string;
  resultFile?: string;
  summaryFile?: string;
  predictionText: string;
  resultText: string;
  summaryText: string;
};

type ReviewFileCardMetrics = {
  hitRate: string;
  hitSub: string;
  roi: string;
  roiSub: string;
  profit: string;
  profitSub: string;
  checkedCount: string;
  checkedSub: string;
  predictionReady: boolean;
  resultReady: boolean;
  summaryReady: boolean;
};

type VenueReviewRace = {
  idbQaFinalPairReadbackAt?: string;
  idbPublicationEvidence?: unknown;
  venue: string;
  date: string;
  raceNumber: number;
  raceKey: string;
  predictionText: string;
  predictionJson?: ReviewPredictionJsonLike;
  hasPrediction: boolean;
  savedAt?: string;
  recordedSavedAt?: string | null;
  saveState?: PredictionSlotSaveState;
  saveEvidence?: LocalPaperSaveEvidence;
  publicPredictionEvidence?: boolean;
  predictionSummary: string;
  feedRace?: PredictionRaceItem;
  resultRecord?: PredictionResultRecord;
  performance: ReviewRacePerformanceView;
  numericPerformance?: NumericReview;
};

type VenueReviewGroup = {
  venue: string;
  venueSlug?: string;
  date: string;
  races: VenueReviewRace[];
  grade?: string;
  session?: string;
  title?: string;
  startDate?: string;
  endDate?: string;
  performance: ReviewPerformanceSummary;
};

type ReviewCopySection = {
  raceNumber: number;
  text: string;
};

const PAGE_MAX_WIDTH = "2040px";
const PREDICTION_SLOT_STORAGE_KEY = "kurari-data-labo-prediction-slots";
const PREDICTION_RESULT_STORAGE_KEY = "kurari-data-labo-prediction-results";

const toPublicPath = (path: string) => {
  const base = import.meta.env.BASE_URL || "/";
  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  return `${normalizedBase}${path.replace(/^\/+/, "")}`;
};

const PREDICTION_TODAY_DATA_URL = toPublicPath("/data/races/today.generated.json");
const REVIEW_CURRENT_OFFICIAL_RESULTS_URL = toPublicPath("/data/races/keirin-jp-results.generated.json");
const PREDICTION_SAVED_DATA_URL = toPublicPath("/data/predictions/saved-predictions.generated.json");
const REVIEW_FILE_INDEX_URL = toPublicPath("/data/reviews/index.json");
const REVIEW_OFFICIAL_RESULTS_URL = (date: string) =>
  toPublicPath(`/data/review-page/official-results/${date}.generated.json`);
const REVIEW_PAGE_BACKGROUND_URL = toPublicPath("/review-page/backgrounds/review-page-bg-sky-water.png");

async function fetchReviewTodayFeed(cacheMode: RequestCache = "no-cache") {
  const suffix = cacheMode === "no-store" ? `?v=${Date.now()}` : "";
  const response = await fetch(`${PREDICTION_TODAY_DATA_URL}${suffix}`, { cache: cacheMode });
  if (!response.ok) throw new Error(`review-feed-${response.status}`);
  const feed = await response.json() as PredictionTodayFeed;
  try {
    const official = await fetch(`${REVIEW_CURRENT_OFFICIAL_RESULTS_URL}${suffix}`, { cache: cacheMode, signal: AbortSignal.timeout(8_000) });
    if (official.ok) {
      const snapshot = await official.json();
      return attachReviewConflictMaterial(attachOfficialConflictHolds(attachReviewOfficialRefundEvidence(attachOfficialReviewResults(feed, snapshot), snapshot), snapshot), snapshot);
    }
  } catch { /* Unverified refund claims stay on hold; normal results remain available. */ }
  return feed;
}

async function fetchReviewOfficialResults(date: string): Promise<PredictionTodayFeed | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const response = await fetch(REVIEW_OFFICIAL_RESULTS_URL(date), { cache: "no-cache" });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`review-official-results-${response.status}`);
  const payload = await response.json();
  const feed = attachReviewOfficialRefundEvidence(buildReviewOfficialResultsFeed(payload, date), payload);
  try {
    const registryResponse = await fetch(REVIEW_CURRENT_OFFICIAL_RESULTS_URL, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
    if (registryResponse.ok) { const registry=await registryResponse.json(); return attachReviewConflictMaterial(attachOfficialConflictHolds(feed,registry),registry); }
  } catch { /* Existing cached holds remain fail-closed when registry retrieval is unavailable. */ }
  return feed;
}

type SavedPredictionPayload = {
  records?: Record<string, Partial<PredictionSlotRecord>>;
  recordList?: Array<Partial<PredictionSlotRecord>>;
};

async function fetchReviewSavedPredictions(cacheMode: RequestCache = "no-cache") {
  const suffix = cacheMode === "no-store" ? `?v=${Date.now()}` : "";
  const response = await fetch(`${PREDICTION_SAVED_DATA_URL}${suffix}`, { cache: cacheMode });
  if (!response.ok) throw new Error(`review-saved-predictions-${response.status}`);
  const payload = await response.json() as SavedPredictionPayload;
  const sourceRecords = Array.isArray(payload.recordList)
    ? payload.recordList
    : Object.values(payload.records ?? {});
  return Object.fromEntries(
    sourceRecords
      .map((record) => normalizeReviewPredictionSlotRecord(record, true))
      .filter((record) => record.date && record.venue && record.raceNumber > 0)
      .map((record) => [record.raceKey, record]),
  ) as Record<string, PredictionSlotRecord>;
}


const sessionLabelMap: Record<string, string> = {
  day: "🌞 デイ",
  night: "🌙 ナイター",
  midnight: "🌟 ミッドナイト",
  morning: "🐣 モーニング",
};

const venueColorMap: Record<string, { border: string; chip: string; text: string; accent: string }> = {
  別府: { border: "#d6c1fa", chip: "rgba(126, 91, 227, 0.12)", text: "#6a43c3", accent: "#7b5be3" },
  豊橋: { border: "#c6d8ff", chip: "rgba(103, 148, 255, 0.12)", text: "#2d5fc4", accent: "#5a8dff" },
  熊本: { border: "#f6c6d8", chip: "rgba(244, 122, 164, 0.12)", text: "#c14f7f", accent: "#ef6aa4" },
  大宮: { border: "#ffe0b4", chip: "rgba(255, 170, 54, 0.14)", text: "#b46a00", accent: "#f59e0b" },
  岐阜: { border: "#d2f1da", chip: "rgba(56, 167, 98, 0.13)", text: "#2e8751", accent: "#22c55e" },
  奈良: { border: "#e8ddfb", chip: "rgba(140, 104, 214, 0.12)", text: "#7857bc", accent: "#8b5cf6" },
  函館: { border: "#d4e6ff", chip: "rgba(110, 165, 255, 0.12)", text: "#376cc3", accent: "#3b82f6" },
};

function shiftReviewIsoDateByDays(isoDate: string, days: number) {
  const base = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return isoDate;
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

function formatDateLabel(iso: string) {
  if (!iso) return "--";
  const date = new Date(`${iso}T00:00:00+09:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).format(date);
}

function formatDateShort(iso: string) {
  if (!iso) return "--";
  const date = new Date(`${iso}T00:00:00+09:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "numeric",
    day: "numeric",
  }).format(date);
}

function formatYen(value?: number) {
  if (value === undefined || Number.isNaN(value)) return "--";
  return `${value.toLocaleString()}円`;
}

function formatProfit(value?: number) {
  if (value === undefined || Number.isNaN(value)) return "--";
  if (value === 0) return "0円";
  return `${value > 0 ? "+" : "-"}${Math.abs(value).toLocaleString()}円`;
}

function formatRate(value?: number) {
  if (value === undefined || Number.isNaN(value)) return "--";
  return `${value.toFixed(1)}%`;
}

function extractReviewSummaryValue(source: string, label: string) {
  const normalized = source.replace(/\*\*/g, "");
  const pattern = new RegExp(`${label}[:：]\\s*([^\n\r]+)`);
  const match = normalized.match(pattern);
  return match?.[1]?.trim() || undefined;
}

function extractReviewSummaryNumber(source: string, label: string) {
  const raw = extractReviewSummaryValue(source, label);
  if (!raw) return undefined;
  const match = raw.match(/-?[0-9,]+(?:\.[0-9]+)?/);
  if (!match) return undefined;
  const value = Number(match[0].replace(/,/g, ""));
  return Number.isFinite(value) ? value : undefined;
}

function extractReviewSummaryPercentage(source: string, label: string) {
  const raw = extractReviewSummaryValue(source, label);
  if (!raw) return undefined;
  const match = raw.match(/([0-9]+(?:\.[0-9]+)?)\s*%?/);
  if (!match) return undefined;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : undefined;
}

function extractReviewHitRatePercentage(source: string) {
  const directValue = extractReviewSummaryPercentage(source, "的中率");
  if (directValue !== undefined) return directValue;
  const normalized = source.replace(/\*\*/g, "");
  const match = normalized.match(/3連単的中[:：][^\n\r]*?([0-9]+(?:\.[0-9]+)?)\s*%/);
  if (!match) return undefined;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : undefined;
}
type ReviewFileCalculatedMetrics = {
  hitRateValue?: number;
  roiValue?: number;
  profit?: number;
  checkedCount?: number;
  investment?: number;
  payout?: number;
};

const REVIEW_FILE_FINAL_JUDGEMENT_LABEL = "\u6700\u7d42\u5224\u5b9a";
const REVIEW_FILE_HIT_TEXT = "\u7684\u4e2d";
const REVIEW_FILE_MISS_TEXT = "\u4e0d\u7684\u4e2d";
const REVIEW_FILE_ALL_REFUND_TEXT = "\u5168\u8fd4\u9084";
const REVIEW_FILE_PURCHASE_VOID_TEXT = "\u8cfc\u5165\u7121\u52b9";
const REVIEW_FILE_INVESTMENT_LABEL = "\u6295\u8cc7";
const REVIEW_FILE_PAYOUT_LABEL = "\u6255\u623b";
const REVIEW_FILE_PROFIT_LABEL = "\u53ce\u652f";

function normalizeReviewFileMetricNumber(value: string) {
  const normalized = value.replace(/,/g, "").replace(/\u2212/g, "-").trim();
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function extractReviewFileNumbersByLabel(source: string, label: string) {
  const values: number[] = [];
  for (const line of source.split(/\n+/u)) {
    const index = line.indexOf(label);
    if (index < 0) continue;
    const tail = line.slice(index + label.length);
    const match = tail.match(/[:?]\s*([+\-\u2212]?[\d,]+)/u);
    const parsed = normalizeReviewFileMetricNumber(match?.[1] ?? "");
    if (parsed !== undefined) values.push(parsed);
  }
  return values;
}

function sumReviewFileMetricNumbers(values: number[]) {
  return values.reduce((total, value) => total + value, 0);
}

function calculateReviewFileMetricsFromResultText(source: string): ReviewFileCalculatedMetrics {
  const lines = source.split(/\n+/u);
  let hitCount = 0;
  let settledCount = 0;

  for (const line of lines) {
    if (!line.includes(REVIEW_FILE_FINAL_JUDGEMENT_LABEL)) continue;
    if (line.includes(REVIEW_FILE_ALL_REFUND_TEXT) || line.includes(REVIEW_FILE_PURCHASE_VOID_TEXT)) continue;

    const normalized = line.toLowerCase();
    if (line.includes(REVIEW_FILE_MISS_TEXT) || normalized.includes("miss")) {
      settledCount += 1;
      continue;
    }

    if (line.includes(REVIEW_FILE_HIT_TEXT) || normalized.includes("hit")) {
      hitCount += 1;
      settledCount += 1;
    }
  }

  const investmentValues = extractReviewFileNumbersByLabel(source, REVIEW_FILE_INVESTMENT_LABEL);
  const payoutValues = extractReviewFileNumbersByLabel(source, REVIEW_FILE_PAYOUT_LABEL);
  const profitValues = extractReviewFileNumbersByLabel(source, REVIEW_FILE_PROFIT_LABEL);

  const investment = investmentValues.length > 0 ? sumReviewFileMetricNumbers(investmentValues) : undefined;
  const payout = payoutValues.length > 0 ? sumReviewFileMetricNumbers(payoutValues) : undefined;
  const directProfit = profitValues.length > 0 ? sumReviewFileMetricNumbers(profitValues) : undefined;
  const profit = directProfit ?? (investment !== undefined && payout !== undefined ? payout - investment : undefined);

  return {
    hitRateValue: settledCount > 0 ? (hitCount / settledCount) * 100 : undefined,
    roiValue: investment !== undefined && investment > 0 && payout !== undefined ? (payout / investment) * 100 : undefined,
    profit,
    checkedCount: settledCount > 0 ? settledCount : undefined,
    investment,
    payout,
  };
}


function buildReviewFileCardMetrics(group: ReviewFileVenueGroup): ReviewFileCardMetrics {
  const summarySource = group.summaryText;
  const calculated = summarySource.trim()
    ? {}
    : calculateReviewFileMetricsFromResultText(group.resultText);

  const summaryHitRateValue = extractReviewHitRatePercentage(summarySource);
  const summaryRoiValue = extractReviewSummaryPercentage(summarySource, "\u56de\u53ce\u7387");
  const summaryCheckedCount = extractReviewSummaryNumber(summarySource, "\u7167\u5408\u6570");
  const summaryInvestment = extractReviewSummaryNumber(summarySource, "\u6295\u8cc7");
  const summaryPayout =
    extractReviewSummaryNumber(summarySource, "\u6255\u623b") ??
    extractReviewSummaryNumber(summarySource, "\u56de\u53ce");
  const summaryProfit = extractReviewSummaryNumber(summarySource, "\u53ce\u652f") ?? (
    summaryInvestment !== undefined && summaryPayout !== undefined
      ? summaryPayout - summaryInvestment
      : undefined
  );

  const hitRateValue = summaryHitRateValue ?? calculated.hitRateValue;
  const roiValue = summaryRoiValue ?? calculated.roiValue;
  const checkedCount = summaryCheckedCount ?? calculated.checkedCount;
  const profit = summaryProfit ?? calculated.profit;

  const hitSource = summaryHitRateValue !== undefined ? "summary" : calculated.hitRateValue !== undefined ? "\u7d50\u679cTXT" : "\u672a\u767b\u9332";
  const roiSource = summaryRoiValue !== undefined ? "summary" : calculated.roiValue !== undefined ? "\u7d50\u679cTXT" : "\u672a\u767b\u9332";
  const profitSource = summaryProfit !== undefined ? "summary" : calculated.profit !== undefined ? "\u7d50\u679cTXT" : "\u672a\u767b\u9332";
  const checkedSource = summaryCheckedCount !== undefined ? "\u7167\u5408\u30ec\u30fc\u30b9\u6570" : calculated.checkedCount !== undefined ? "\u7d50\u679cTXT\u304b\u3089\u7b97\u51fa" : "\u307e\u3068\u3081TXT\u672a\u767b\u9332";

  return {
    hitRate: hitRateValue !== undefined ? hitRateValue.toFixed(1) + "%" : "--",
    hitSub: hitSource,
    roi: roiValue !== undefined ? roiValue.toFixed(1) + "%" : "--",
    roiSub: roiSource,
    profit: profit !== undefined ? formatProfit(profit) : "--",
    profitSub: profitSource,
    checkedCount: checkedCount !== undefined ? String(checkedCount) + "R" : "--",
    checkedSub: checkedSource,
    predictionReady: Boolean(group.predictionFile),
    resultReady: Boolean(group.resultFile),
    summaryReady: Boolean(group.summaryFile && group.summaryText.trim()),
  };
}

function safeJsonParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function getReviewFallbackSavedAt(date?: string, savedAt?: string) {
  if (savedAt) return savedAt;
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return `${date}T08:00:00+09:00`;
  }
  return new Date().toISOString();
}

function normalizeReviewPredictionSlotRecord(record: Partial<PredictionSlotRecord>, publicRecord = false): PredictionSlotRecord {
  const date = record.date ?? "";
  const venue = record.venue ?? "";
  const raceNumber =
    typeof record.raceNumber === "number" && Number.isFinite(record.raceNumber)
      ? record.raceNumber
      : Number(record.raceNumber ?? 0);

  return {
    raceKey: record.raceKey ?? `prediction-slot:${date}:${normalizeVenueName(venue)}:${raceNumber || 0}`,
    raceId: record.raceId ?? "",
    venue,
    date,
    raceNumber: Number.isFinite(raceNumber) ? raceNumber : 0,
    predictionText: record.predictionText ?? "",
    predictionClearedAt: record.predictionClearedAt,
    predictionJson: record.predictionJson,
    saveState: record.saveState,
    saveEvidence: record.saveEvidence,
    ...(publicRecord && hasPublicPredictionEvidence({
      predictionText: record.predictionText,
      predictionJson: record.predictionJson,
      savedAt: record.savedAt,
    }) ? { publicPredictionEvidence: true } : {}),
    idbQaFinalPairReadbackAt: record.idbQaFinalPairReadbackAt,
    idbPublicationEvidence: record.idbPublicationEvidence,
    recordedSavedAt: record.recordedSavedAt !== undefined ? record.recordedSavedAt : record.savedAt && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/u.test(record.savedAt) && Number.isFinite(Date.parse(record.savedAt)) ? record.savedAt : null,
    savedAt: getReviewFallbackSavedAt(date, record.savedAt),
  };
}

function buildReviewSlotFallbackIdentity(record: PredictionSlotRecord) {
  return `${record.date}:${normalizeVenueName(record.venue)}:${record.raceNumber}`;
}

function mergeReviewPredictionSlots(
  publicRecords: Record<string, PredictionSlotRecord>,
  localRecords: Record<string, PredictionSlotRecord>,
) {
  const merged = new Map<string, PredictionSlotRecord>();
  const identityKeys = new Map<string, string>();
  const add = (record: PredictionSlotRecord, preferIncoming: boolean) => {
    const identities = [
      record.raceId ? `race-id:${record.raceId}` : "",
      `fallback:${buildReviewSlotFallbackIdentity(record)}`,
    ].filter(Boolean);
    const existingKey = identities.map((identity) => identityKeys.get(identity)).find(Boolean);
    const existing = existingKey ? merged.get(existingKey) : undefined;
    const next = isPredictionSlotCleared(record) ? record : existing && preferIncoming
      ? {
          ...existing,
          ...record,
          predictionText: record.predictionText.trim() ? record.predictionText : existing.predictionText,
          predictionJson: record.predictionJson ?? existing.predictionJson,
        }
      : existing ?? record;
    const nextKey = next.raceKey || existingKey || buildReviewSlotFallbackIdentity(next);
    if (existingKey && existingKey !== nextKey) merged.delete(existingKey);
    merged.set(nextKey, next);
    identities.forEach((identity) => identityKeys.set(identity, nextKey));
    if (next.raceId) identityKeys.set(`race-id:${next.raceId}`, nextKey);
    identityKeys.set(`fallback:${buildReviewSlotFallbackIdentity(next)}`, nextKey);
  };

  Object.values(publicRecords).forEach((record) => add(record, false));
  Object.values(localRecords).forEach((record) => add(record, true));
  return Object.fromEntries(merged);
}

function normalizeReviewPredictionResultRecord(record: Partial<PredictionResultRecord>): PredictionResultRecord {
  const hitStatus = record.hitStatus ?? "pending";
  const raceNumber =
    typeof record.raceNumber === "number" && Number.isFinite(record.raceNumber)
      ? record.raceNumber
      : Number(record.raceNumber ?? 0);
  const normalizedInvestment =
    typeof record.investment === "number" && Number.isFinite(record.investment)
      ? record.investment
      : undefined;

  let normalizedPayout =
    typeof record.payout === "number" && Number.isFinite(record.payout)
      ? record.payout
      : undefined;

  if (hitStatus === "miss") {
    normalizedPayout = 0;
  }

  const profitLoss =
    normalizedInvestment !== undefined && normalizedPayout !== undefined
      ? normalizedPayout - normalizedInvestment
      : record.profitLoss;

  const roi =
    normalizedInvestment && normalizedPayout !== undefined
      ? (normalizedPayout / normalizedInvestment) * 100
      : undefined;

  return {
    ...record,
    raceKey: record.raceKey ?? "",
    raceId: record.raceId ?? "",
    venue: record.venue ?? "",
    date: record.date ?? "",
    raceNumber: Number.isFinite(raceNumber) ? raceNumber : 0,
    resultOrder: record.resultOrder ?? "",
    autoHitStatus: record.autoHitStatus ?? "pending",
    hitStatus,
    memo: record.memo ?? "",
    savedAt: getReviewFallbackSavedAt(record.date, record.savedAt),
    investment: normalizedInvestment,
    payout: normalizedPayout,
    profitLoss,
    roi,
  };
}

export function loadPredictionSlots(readSource?: Pick<Storage,"getItem">) {
  if (!readSource && typeof window === "undefined") return {} as Record<string, PredictionSlotRecord>;
  const source=readSource??predictionWorkReadSource();
  const parsed = safeJsonParse<Record<string, Partial<PredictionSlotRecord>>>(source.getItem(PREDICTION_SLOT_STORAGE_KEY), {});
  const normalized = Object.fromEntries(
    Object.entries(visiblePredictionRecords(parsed, source)).map(([key, value]) => [
      key,
      normalizeReviewPredictionSlotRecord(value),
    ]),
  ) as Record<string, PredictionSlotRecord>;
  return normalized;
}

export function loadPredictionResults(readSource?: Pick<Storage,"getItem">) {
  if (!readSource && typeof window === "undefined") return {} as Record<string, PredictionResultRecord>;
  const source=readSource??predictionWorkReadSource();
  const parsed = safeJsonParse<Record<string, Partial<PredictionResultRecord>>>(source.getItem(PREDICTION_RESULT_STORAGE_KEY), {});
  const normalized = Object.fromEntries(
    Object.entries(visiblePredictionRecords(parsed, source)).map(([key, value]) => [key, normalizeReviewPredictionResultRecord(value)]),
  ) as Record<string, PredictionResultRecord>;
  return normalized;
}

function normalizeReviewFileIndexItem(record: Partial<ReviewFileIndexItem>): ReviewFileIndexItem | null {
  const date = typeof record.date === "string" ? record.date : "";
  const venue = typeof record.venue === "string" ? record.venue : "";

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !venue) return null;

  return {
    date,
    venue,
    predictionFile: typeof record.predictionFile === "string" ? record.predictionFile : undefined,
    resultFile: typeof record.resultFile === "string" ? record.resultFile : undefined,
    summaryFile: typeof record.summaryFile === "string" ? record.summaryFile : undefined,
  };
}

async function fetchReviewTextFile(path?: string) {
  if (!path) return "";

  try {
    const response = await fetch(toPublicPath(path), { cache: "no-cache" });
    if (!response.ok) return "";

    const contentType = response.headers.get("content-type") ?? "";
    const text = await response.text();
    const normalized = text.trim().toLowerCase();

    if (contentType.includes("text/html")) return "";
    if (normalized.startsWith("<!doctype html") || normalized.startsWith("<html")) return "";

    return text;
  } catch {
    return "";
  }
}

function normalizeVenueName(value: string) {
  return value.normalize("NFKC").replace(/競輪場|競輪/g, "").trim();
}

function parseReviewRaceTimeMinutes(value?: string) {
  if (!value) return null;

  const match = value.match(/(\d{1,2}):(\d{2})/);
  if (!match) return null;

  const hour = Number(match[1]);
  const minute = Number(match[2]);

  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;

  return hour * 60 + minute;
}

function resolveReviewSessionFromTimes(times: Array<string | undefined>) {
  const minutes = times
    .map((time) => parseReviewRaceTimeMinutes(time))
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b);

  if (minutes.length === 0) return undefined;

  const first = minutes[0];
  const last = minutes[minutes.length - 1];

  // 20時台以降に始まる / 23時前後まで続くものはミッドナイト扱い
  if (first >= 20 * 60 || last >= 22 * 60 + 30) return "midnight";

  // 15時台以降に始まるものはナイター扱い
  if (first >= 15 * 60) return "night";

  // 10:30より前に始まるものはモーニング扱い
  if (first < 10 * 60 + 30) return "morning";

  return "day";
}

function resolveReviewVenueSession(
  feedSession: string | undefined,
  times: Array<string | undefined>,
) {
  const timeSession = resolveReviewSessionFromTimes(times);

  // 発走時刻から分かる場合は、そちらを優先する
  return timeSession ?? feedSession;
}

function buildReviewRaceResultSnapshotKey(date: string, venue: string, raceNumber: number) {
  return `${date}:${normalizeVenueName(venue)}:${raceNumber}`;
}

function compactReviewRaceResultSnapshot(race: PredictionRaceItem): PredictionRaceItem {
  return {
    raceNo: race.raceNo,
    time: race.time,
    title: race.title,
    lineup: race.lineup,
    raceOperationStatus: race.raceOperationStatus,
    isGirls: race.isGirls,
    sourceNote: race.sourceNote,
    resultNote: race.resultNote,
    oddsNote: race.oddsNote,
    oddsPreview: normalizeReviewOddsPreviewList(race.oddsPreview),
    oddsTrifecta: normalizeReviewTrifectaOddsList(race.oddsTrifecta),
    finalTrifectaFavorite: race.finalTrifectaFavorite ?? null,
    topOdds: race.topOdds,
    topTrifectaOdds: race.topTrifectaOdds,
    favoriteOdds: race.favoriteOdds,
    favoriteCombination: race.favoriteCombination,
    resultStatus: race.resultStatus,
    officialResultConflict: race.officialResultConflict ? conflictSummary(race.officialResultConflict) : undefined,
    resultTop3: race.resultTop3,
    payouts: race.payouts,
    result: race.result,
    riders: race.riders,
    officialResultSource: race.officialResultSource,
    sourceName: race.sourceName,
    sourceType: race.sourceType,
    sourceFetchedAt: race.sourceFetchedAt,
    sourceHash: race.sourceHash,
  };
}

function loadReviewRaceResultSnapshots() {
  if (typeof window === "undefined") return {} as ReviewRaceResultSnapshotMap;

  cleanupLegacyReviewSnapshotStorage();

  return {} as ReviewRaceResultSnapshotMap;
}

function saveReviewRaceResultSnapshots(records: ReviewRaceResultSnapshotMap) {
  const activeDate = getJstOperationalDate();
  return Object.fromEntries(
    Object.entries(records)
      .filter(([key]) => {
        const [snapshotDate] = key.split(":");
        return snapshotDate === activeDate;
      })
      .filter(([key, race]) => Boolean(key) && Boolean(race?.raceNo)),
  ) as ReviewRaceResultSnapshotMap;
}

function mergePredictionRaceResult(
  feedResult?: PredictionRaceResult,
  snapshotResult?: PredictionRaceResult,
): PredictionRaceResult | undefined {
  if (!feedResult && !snapshotResult) return undefined;
  if (!feedResult) return snapshotResult;
  if (!snapshotResult) return feedResult;

  return {
    ...snapshotResult,
    ...feedResult,
    finishOrder: feedResult.finishOrder?.length ? feedResult.finishOrder : snapshotResult.finishOrder,
    payout2tan: feedResult.payout2tan ?? snapshotResult.payout2tan,
    payout2fuku: feedResult.payout2fuku?.length ? feedResult.payout2fuku : snapshotResult.payout2fuku,
    payout3tan: feedResult.payout3tan ?? snapshotResult.payout3tan,
    payout3fuku: feedResult.payout3fuku ?? snapshotResult.payout3fuku,
    payoutWide: feedResult.payoutWide?.length ? feedResult.payoutWide : snapshotResult.payoutWide,
    weatherActual: feedResult.weatherActual ?? snapshotResult.weatherActual,
    sLeaderCarNo: feedResult.sLeaderCarNo || snapshotResult.sLeaderCarNo,
    hLeaderCarNo: feedResult.hLeaderCarNo || snapshotResult.hLeaderCarNo,
    bLeaderCarNo: feedResult.bLeaderCarNo || snapshotResult.bLeaderCarNo,
  };
}

function mergeReviewRaceWithSnapshot(
  feedRace: PredictionRaceItem | undefined,
  snapshotRace: PredictionRaceItem | undefined,
): PredictionRaceItem | undefined {
  if (!feedRace && !snapshotRace) return undefined;
  if (!feedRace) return snapshotRace;
  if (!snapshotRace) return feedRace;
  if (isOfficialResultOnHold(feedRace)) return feedRace;
  if (isOfficialResultOnHold(snapshotRace) && !feedRace.officialResultConflict) {
    return withOfficialResultHold({ ...snapshotRace, ...feedRace }, snapshotRace.officialResultConflict);
  }

  const officialPublication=feedRace.officialResultDisplayOnly || (feedRace.result?.status==="confirmed" && (feedRace.result.officialResultSource??feedRace.officialResultSource)==="KEIRIN.JP");
  return {
    ...snapshotRace,
    ...feedRace,
    reviewRefundEvidence: feedRace.reviewRefundEvidence,
    time: feedRace.time || snapshotRace.time,
    title: feedRace.title || snapshotRace.title,
    lineup: feedRace.lineup || snapshotRace.lineup,
    raceOperationStatus: feedRace.raceOperationStatus || snapshotRace.raceOperationStatus,
    isGirls: feedRace.isGirls ?? snapshotRace.isGirls,
    oddsPreview: pickReviewOddsPreview(feedRace, snapshotRace),
    oddsTrifecta: pickReviewTrifectaOdds(feedRace, snapshotRace),
    finalTrifectaFavorite: feedRace.finalTrifectaFavorite ?? snapshotRace.finalTrifectaFavorite ?? null,
    topOdds: feedRace.topOdds ?? snapshotRace.topOdds ?? null,
    topTrifectaOdds: feedRace.topTrifectaOdds ?? snapshotRace.topTrifectaOdds ?? null,
    favoriteOdds: feedRace.favoriteOdds ?? snapshotRace.favoriteOdds,
    favoriteCombination: feedRace.favoriteCombination || snapshotRace.favoriteCombination,
    resultStatus: feedRace.resultStatus || snapshotRace.resultStatus,
    resultTop3: isReviewAllRefundRace(feedRace) ? [] : officialPublication ? feedRace.resultTop3 : feedRace.resultTop3?.length ? feedRace.resultTop3 : snapshotRace.resultTop3,
    payouts: feedRace.payouts ?? snapshotRace.payouts,
    result: isReviewAllRefundRace(feedRace) || officialPublication ? feedRace.result : mergePredictionRaceResult(feedRace.result, snapshotRace.result),
    riders: feedRace.riders?.length ? feedRace.riders : snapshotRace.riders,
    officialResultSource: feedRace.officialResultSource || snapshotRace.officialResultSource,
    sourceName: feedRace.sourceName || snapshotRace.sourceName,
    sourceType: feedRace.sourceType || snapshotRace.sourceType,
    sourceFetchedAt: feedRace.sourceFetchedAt || snapshotRace.sourceFetchedAt,
    sourceHash: feedRace.sourceHash || snapshotRace.sourceHash,
    sourceNote: feedRace.sourceNote || snapshotRace.sourceNote,
    resultNote: feedRace.resultNote || snapshotRace.resultNote,
    oddsNote: feedRace.oddsNote || snapshotRace.oddsNote,
  };
}

function extractPredictionSummary(text: string) {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) return "予想本文なし";
  const lines = trimmed.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const lineup = extractLineup(trimmed);
  const target =
    lines.find((line) => /本線|展開予想|狙い|想定|主導権/.test(line)) ??
    (lineup ? `並び ${lineup}` : undefined) ??
    lines.find((line) => /^【/.test(line) === false) ??
    lines[0] ??
    "予想本文なし";
  return target.slice(0, 96);
}

function extractTextSection(source: string, labels: string[]) {
  const text = String(source ?? "").replace(/\r\n/g, "\n");
  const lines = text.split("\n");
  let startIndex = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const plain = lines[i].replace(/[【】]/g, "").trim();
    if (labels.some((label) => plain.startsWith(label))) {
      startIndex = i;
      break;
    }
  }
  if (startIndex < 0) return "";

  const bucket: string[] = [];
  for (let i = startIndex + 1; i < lines.length; i += 1) {
    const plain = lines[i].replace(/[【】]/g, "").trim();
    if (/^(タグ|結果|メモ|振り返り|買い目|読み込み証跡|選手情報|想定並び|ライン|展開予想|天候|天候\/風|読み込み証跡)$/.test(plain)) {
      if (bucket.length > 0) break;
      continue;
    }
    bucket.push(lines[i]);
  }
  return bucket.join("\n").trim();
}

function extractLineup(text: string) {
  return extractTextSection(text, ["ライン", "想定並び", "並び（仮）"]);
}

function cleanReviewRiderName(value?: string) {
  const cleaned = (value ?? "")
    .replace(/\s*お気に入り選手\s*(?:-->|→|＞|->)?\s*/g, "")
    .replace(/\s+/g, " ")
    .trim();

  return cleaned || "選手名未取得";
}

function getResultOrder(record?: PredictionResultRecord, feedRace?: PredictionRaceItem) {
  if (feedRace?.result?.reviewSettlementEligible === false) return "--";
  if (record?.resultOrder) return record.resultOrder;
  const finish = (feedRace?.result?.finishOrder ?? [])
    .map((item) => typeof item === "string" ? item : item?.carNo)
    .filter(Boolean);
  if (finish.length >= 3) return finish.slice(0, 3).join("-");
  const top3 = feedRace?.resultTop3?.map((item) => item.carNo).filter(Boolean) ?? [];
  if (top3.length >= 3) return top3.slice(0, 3).join("-");
  return "--";
}

function getReviewFinishOrderRows(feedRace?: PredictionRaceItem) {
  const items = feedRace?.result?.finishOrder ?? [];
  const rows = items
    .map((item, index): PredictionRaceResultEntry | null => {
      if (!item) return null;
      if (typeof item === "string") {
        return {
          place: String(index + 1),
          carNo: item,
        };
      }
      return {
        place: item.rank || item.status || "",
        status: item.status,
        carNo: item.carNo,
        name: item.name,
        margin: item.gap,
        agari: item.agari,
        kimarite: item.kimarite,
        sMark: String(item.mark ?? "").includes("S"),
        hMark: String(item.mark ?? "").includes("H"),
        bMark: String(item.mark ?? "").includes("B"),
        registrationNo: item.registrationNo,
        registration: item.registration,
        registrationNumber: item.registrationNumber,
        registrationNoSource: item.registrationNoSource,
        registrationNoTrustStatus: item.registrationNoTrustStatus,
        prefecture: item.prefecture,
        age: item.age,
        term: item.term,
        grade: item.grade,
        className: item.className,
      };
    })
    .filter((item): item is PredictionRaceResultEntry => item !== null);

  return rows.length > 0 ? rows : (feedRace?.resultTop3 ?? []);
}

function getKimarite(record?: PredictionResultRecord, feedRace?: PredictionRaceItem) {
  const memoKimarite = record?.memo?.match(/決まり手[:：]\s*([^\n]+)/)?.[1]?.trim();
  return memoKimarite || feedRace?.result?.kimarite || feedRace?.resultTop3?.[0]?.kimarite || "接続待ち";
}

function getSecondKimarite(feedRace?: PredictionRaceItem) {
  return feedRace?.result?.secondKimarite || feedRace?.resultTop3?.[1]?.kimarite || "";
}

function findReviewResultEntryByCarNo(feedRace: PredictionRaceItem | undefined, carNo?: string) {
  if (!carNo) return undefined;
  return (feedRace?.resultTop3 ?? []).find((entry) => entry.carNo === carNo);
}

function formatReviewLeaderMark(
  label: "S" | "H" | "B",
  carNo?: string,
  entry?: PredictionRaceResultEntry
) {
  if (!carNo) return "";

  const riderName = entry?.name ? ` ${cleanReviewRiderName(entry.name)}` : "";
  return `${label}: ${carNo}${riderName}`;
}

function getReviewLeaderCarNoFromEntries(
  entries: PredictionRaceResultEntry[],
  mark: "sMark" | "hMark" | "bMark"
) {
  return entries.find((entry) => entry[mark])?.carNo;
}

function getSBMarkText(feedRace?: PredictionRaceItem) {
  const entries = feedRace?.resultTop3 ?? [];

  const sLeaderCarNo =
    feedRace?.result?.sLeaderCarNo || getReviewLeaderCarNoFromEntries(entries, "sMark");
  const hLeaderCarNo =
    feedRace?.result?.hLeaderCarNo || getReviewLeaderCarNoFromEntries(entries, "hMark");
  const bLeaderCarNo =
    feedRace?.result?.bLeaderCarNo || getReviewLeaderCarNoFromEntries(entries, "bMark");

  const parts = [
    formatReviewLeaderMark("S", sLeaderCarNo, findReviewResultEntryByCarNo(feedRace, sLeaderCarNo)),
    formatReviewLeaderMark("H", hLeaderCarNo, findReviewResultEntryByCarNo(feedRace, hLeaderCarNo)),
    formatReviewLeaderMark("B", bLeaderCarNo, findReviewResultEntryByCarNo(feedRace, bLeaderCarNo)),
  ].filter(Boolean);

  return parts.join(" / ");
}

function formatReviewPayoutItem(item?: {
  combination?: string | null;
  payout?: string | null;
  popularity?: string | null;
} | null) {
  if (!item) return "";
  const combination = item.combination ?? "--";
  const payout = item.payout ?? "--";
  const popularity = item.popularity ? ` / ${item.popularity}` : "";
  return `${combination} ${payout}${popularity}`;
}

function dedupeReviewPayoutItems(items?: Array<{
  combination?: string | null;
  payout?: string | null;
  popularity?: string | null;
}> | null) {
  if (!Array.isArray(items) || items.length === 0) return [];

  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item?.combination ?? ""}|${item?.payout ?? ""}|${item?.popularity ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function getReviewFullResultScopeNote(feedRace?: PredictionRaceItem) {
  return String(feedRace?.sourceNote ?? feedRace?.resultNote ?? "").includes("KDreamsでは3着まで")
    ? "注記: KDreamsでは3着まで"
    : "";
}

function decodeReviewHtmlEntities(value?: string) {
  const text = String(value ?? "");

  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#xFF5E;/gi, "〜")
    .replace(/&#xFFE5;/gi, "￥")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const codePoint = Number.parseInt(hex, 16);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : "";
    })
    .replace(/&#(\d+);/g, (_, decimal) => {
      const codePoint = Number.parseInt(decimal, 10);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : "";
    });
}

function cleanReviewOddsText(value?: string) {
  return decodeReviewHtmlEntities(value)
    .replace(/\s+/g, " ")
    .replace(/[▲△▼▽]/g, "")
    .replace(/^\s*[\d０-９]+[.)．、]\s*/, "")
    .trim();
}

function normalizeReviewOddsPreviewItem(
  item?: Partial<PredictionOddsPreviewItem> | null
): PredictionOddsPreviewItem | null {
  if (!item) return null;

  const combo = cleanReviewOddsText(item.combo);
  const odds = cleanReviewOddsText(item.odds);
  const tag = cleanReviewOddsText(item.tag);

  if (!combo || !odds) return null;

  const looksBroken =
    /&[#a-zA-Z0-9]+;/.test(`${combo} ${odds} ${tag}`) ||
    combo.length > 32 ||
    odds.length > 24;

  if (looksBroken) return null;

  const normalized: PredictionOddsPreviewItem = {
    combo,
    odds,
  };

  if (tag) {
    normalized.tag = tag;
  }

  return normalized;
}

function normalizeReviewOddsPreviewList(
  oddsPreview?: Array<Partial<PredictionOddsPreviewItem> | null>
): PredictionOddsPreviewItem[] {
  const seen = new Set<string>();
  const normalizedItems: PredictionOddsPreviewItem[] = [];

  (oddsPreview ?? []).forEach((rawItem) => {
    const item = normalizeReviewOddsPreviewItem(rawItem);
    if (!item) return;

    const key = `${item.combo}:${item.odds}:${item.tag ?? ""}`;
    if (seen.has(key)) return;

    seen.add(key);
    normalizedItems.push(item);
  });

  return normalizedItems.slice(0, 20);
}

function normalizeReviewPopularity(value: unknown) {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? value : undefined;
  }

  const text = String(value ?? "").replace(/[^\d]/g, "");
  if (!text) return undefined;

  const parsed = Number(text);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function normalizeReviewTrifectaOddsList(
  oddsTrifecta?: Array<Partial<PredictionTrifectaItem> | null>
): PredictionTrifectaItem[] {
  const seen = new Set<string>();

  return (oddsTrifecta ?? [])
    .map((item): PredictionTrifectaItem | null => {
      if (!item) return null;

      const combination = cleanReviewOddsText(item.combination).replace(/[>＞→]/g, "-");

      const oddsText = parseOddsText(item.odds);
      const odds = oddsText ? Number(oddsText.replace("倍", "")) : Number.NaN;

      const popularity = normalizeReviewPopularity(item.popularity);

      if (!combination || !Number.isFinite(odds) || odds <= 0) {
        return null;
      }

      const key = `${combination}:${odds}`;
      if (seen.has(key)) return null;
      seen.add(key);

      const normalizedItem: PredictionTrifectaItem = {
        combination,
        odds,
      };

      if (popularity !== undefined) {
        normalizedItem.popularity = popularity;
      }

      const source = cleanReviewOddsText(item.source);
      if (source) {
        normalizedItem.source = source;
      }

      return normalizedItem;
    })
    .filter((item): item is PredictionTrifectaItem => item !== null)
    .sort((a, b) => {
      const popularityA = a.popularity ?? 9999;
      const popularityB = b.popularity ?? 9999;

      if (popularityA !== popularityB) {
        return popularityA - popularityB;
      }

      return a.odds - b.odds;
    })
    .slice(0, 120);
}

function normalizeTrifectaCombination(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;

  const text = String(value)
    .replace(/[０-９]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .trim();

  const separated = text.match(/(?:^|[^\d])([1-9])\s*[-‐‑‒–—―ー=－>＞]\s*([1-9])\s*[-‐‑‒–—―ー=－>＞]\s*([1-9])(?:[^\d]|$)/);
  if (separated) return `${separated[1]}-${separated[2]}-${separated[3]}`;

  const compact = text.match(/(?:^|[^\d])([1-9]{3})(?:[^\d]|$)/);
  if (compact) return compact[1].split("").join("-");

  return null;
}

function parseOddsText(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return `${value.toFixed(1)}倍`;
  }

  if (typeof value !== "string") return null;
  if (value.includes("円")) return null;

  const match = value.match(/(\d+(?:\.\d+)?)\s*倍/);
  if (match) return `${match[1]}倍`;

  const numeric = value.trim().match(/^(\d+(?:\.\d+)?)$/);
  if (numeric) return `${numeric[1]}倍`;

  return null;
}

function normalizeReviewStructuredTrifectaCandidate(
  item: unknown,
  source: string,
): ReviewFinalTrifectaFavoriteOdds | null {
  if (!item || typeof item !== "object") return null;
  const record = item as Record<string, unknown>;
  const popularity = normalizeReviewPopularity(record.popularity ?? record.rank ?? record.popularRank ?? record.ninki);
  const labelText = String(record.tag ?? record.label ?? record.name ?? "");
  const isFavorite = popularity === 1 || /(?:人気|rank|Rank|RANK)\s*1|1\s*(?:人気|番人気)/.test(labelText);
  if (!isFavorite) return null;

  const combination = normalizeTrifectaCombination(
    record.combination ?? record.combo ?? record.line ?? record.numbers ?? record.ticket,
  );
  const oddsText = parseOddsText(record.odds ?? record.oddsText ?? record.value ?? record.payout);

  if (!combination || !oddsText) return null;

  return { combination, oddsText, source };
}

function resolveFinalTrifectaFavoriteOdds(
  race?: PredictionRaceItem,
): ReviewFinalTrifectaFavoriteOdds | null {
  if (!race) return null;

  const raceRecord = race as PredictionRaceItem & Record<string, unknown>;
  const finalFavorite = normalizeReviewStructuredTrifectaCandidate(
    raceRecord.finalTrifectaFavorite,
    "finalTrifectaFavorite",
  );
  if (finalFavorite) return finalFavorite;

  const nestedOdds = raceRecord.odds && typeof raceRecord.odds === "object"
    ? raceRecord.odds as Record<string, unknown>
    : {};
  const structuredSources: Array<[string, unknown]> = [
    ["oddsTrifecta", raceRecord.oddsTrifecta],
    ["oddsTrifectaPopular", raceRecord.oddsTrifectaPopular],
    ["trifectaOdds", raceRecord.trifectaOdds],
    ["odds.trifecta", nestedOdds.trifecta],
  ];

  for (const [source, value] of structuredSources) {
    if (!Array.isArray(value)) continue;
    for (const item of value) {
      const candidate = normalizeReviewStructuredTrifectaCandidate(item, source);
      if (candidate) return candidate;
    }
  }

  const favoriteCombination = normalizeTrifectaCombination(raceRecord.favoriteCombination);
  const favoriteOdds = parseOddsText(raceRecord.favoriteOdds);
  if (favoriteCombination && favoriteOdds) {
    return {
      combination: favoriteCombination,
      oddsText: favoriteOdds,
      source: "favoriteCombination/favoriteOdds",
    };
  }

  const topTrifecta = parseReviewLooseFavoriteOdds(raceRecord.topTrifectaOdds, "topTrifectaOdds");
  if (topTrifecta) return topTrifecta;

  const topOdds = parseReviewLooseFavoriteOdds(raceRecord.topOdds, "topOdds");
  if (topOdds) return topOdds;

  const oddsPreview = raceRecord.oddsPreview;
  if (Array.isArray(oddsPreview)) {
    for (const item of oddsPreview) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      const combinedText = `${String(record.tag ?? "")} ${String(record.combo ?? "")} ${String(record.odds ?? "")}`;
      if (!/3\s*連\s*単/.test(combinedText) || !/(人気\s*1|1\s*(?:人気|番人気))/.test(combinedText)) continue;

      const combination = normalizeTrifectaCombination(record.combo ?? combinedText);
      const oddsText = parseOddsText(record.odds ?? combinedText);
      if (combination && oddsText) {
        return { combination, oddsText, source: "oddsPreview" };
      }
    }
  }

  return null;
}

function parseReviewLooseFavoriteOdds(
  value: unknown,
  source: string,
): ReviewFinalTrifectaFavoriteOdds | null {
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const combination = normalizeTrifectaCombination(
      record.combination ?? record.combo ?? record.line ?? record.numbers ?? record.ticket,
    );
    const oddsText = parseOddsText(record.odds ?? record.oddsText ?? record.value);
    if (combination && oddsText) return { combination, oddsText, source };
    return null;
  }

  if (typeof value !== "string") return null;

  const combination = normalizeTrifectaCombination(value);
  const oddsText = parseOddsText(value);
  if (!combination || !oddsText) return null;

  return { combination, oddsText, source };
}

function pickReviewOddsPreview(
  feedRace?: PredictionRaceItem,
  snapshotRace?: PredictionRaceItem
): PredictionOddsPreviewItem[] {
  const feedOdds = normalizeReviewOddsPreviewList(feedRace?.oddsPreview);
  const snapshotOdds = normalizeReviewOddsPreviewList(snapshotRace?.oddsPreview);

  if (feedOdds.length > 0) return feedOdds;
  if (snapshotOdds.length > 0) return snapshotOdds;

  return [];
}

function pickReviewTrifectaOdds(
  feedRace?: PredictionRaceItem,
  snapshotRace?: PredictionRaceItem
): PredictionTrifectaItem[] {
  const feedOdds = normalizeReviewTrifectaOddsList(feedRace?.oddsTrifecta);
  const snapshotOdds = normalizeReviewTrifectaOddsList(snapshotRace?.oddsTrifecta);

  if (feedOdds.length > 0) return feedOdds;
  if (snapshotOdds.length > 0) return snapshotOdds;

  return [];
}

function buildReviewPayoutLines(feedRace?: PredictionRaceItem) {
  const result = feedRace?.result;
  const fallbackPayouts = feedRace?.payouts ?? [];
  const byType = (betType: string, single?: PredictionRaceResultPayoutItem | null) => {
    const items = dedupeReviewPayoutItems(
      fallbackPayouts.filter((item) => normalizeBetTypeLabel(item.betType) === betType),
    );
    return items.length ? items : single ? [single] : [];
  };
  const payout2fuku = dedupeReviewPayoutItems(
    result?.payout2fuku?.length
      ? result.payout2fuku
      : fallbackPayouts.filter((item) => normalizeBetTypeLabel(item.betType) === "2車複"),
  );
  const payoutWide = dedupeReviewPayoutItems(
    result?.payoutWide?.length
      ? result.payoutWide
      : fallbackPayouts.filter((item) => normalizeBetTypeLabel(item.betType) === "ワイド"),
  );
  const formatItems = (items: Array<{
    combination?: string | null;
    payout?: string | null;
    popularity?: string | null;
  }>) =>
    items.map(formatReviewPayoutItem).filter(Boolean).join(" / ") || "未取得";

  return [
    `2車単: ${formatItems(byType("2車単", result?.payout2tan))}`,
    `2車複: ${formatItems(payout2fuku)}`,
    `3連単: ${formatItems(byType("3連単", result?.payout3tan))}`,
    `3連複: ${formatItems(byType("3連複", result?.payout3fuku))}`,
    `ワイド: ${formatItems(payoutWide)}`,
  ];
}

const REVIEW_ALL_REFUND_TEXT = "\u5168\u8fd4\u9084";
const REVIEW_ALL_REFUND_STATUS_LABEL = "\u30ec\u30fc\u30b9\u4e2d\u6b62\u30fb\u5168\u8fd4\u9084";
const REVIEW_ALL_REFUND_ORDER_LABEL = "\u5168\u8fd4\u9084\uff08\u7740\u9806\u7167\u5408\u306a\u3057\uff09";
const REVIEW_ALL_REFUND_HIT_LABEL = "\u5168\u8fd4\u9084\uff08\u8cfc\u5165\u7121\u52b9\uff09";
const verifiedReviewRefundEvidence = new WeakSet<ReviewRefundEvidence>();

function reviewRefundObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function isReviewRefundTimestamp(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === (value.includes(".") ? value : value.replace("Z", ".000Z"));
}

function attachReviewOfficialRefundEvidence(feed: PredictionTodayFeed, payload: unknown): PredictionTodayFeed {
  const root = reviewRefundObject(payload), source = reviewRefundObject(root?.source);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(feed.date) || !Number.isFinite(Date.parse(feed.date)) || new Date(feed.date).toISOString().slice(0, 10) !== feed.date
    || root?.schemaVersion !== 1 || root.date !== feed.date || source?.provider !== "KEIRIN.JP"
    || source.listType !== "JSJ048" || source.expectedDate !== feed.date || root.errorCount !== 0
    || !Array.isArray(root.venues) || !Array.isArray(feed.venues)) return feed;
  try {
    const url = new URL(String(source.listUrl));
    if (url.origin !== "https://keirin.jp" || url.pathname !== "/pc/json" || url.username || url.password
      || url.searchParams.get("type") !== "JSJ048" || !isReviewRefundTimestamp(source.fetchCompletedAt)
      || Date.parse(source.fetchCompletedAt) < Date.parse(`${feed.date}T00:00:00+09:00`)
      || Date.parse(source.fetchCompletedAt) > Date.now() + 120_000) return feed;
  } catch { return feed; }
  const keys = new Set<string>();
  const refunds = new Map<string, { evidence: ReviewRefundEvidence; payouts: PredictionRaceResultPayoutItem[] }>();
  const labels = { bracketQuinella: "枠複", bracketExacta: "枠単", quinella: "2車複", exacta: "2車単", trio: "3連複", trifecta: "3連単", wide: "ワイド" };
  for (const rawVenue of root.venues) {
    const venue = reviewRefundObject(rawVenue);
    if (!venue || venue.date !== feed.date || !/^\d{2}$/.test(String(venue.venueCode)) || typeof venue.venueName !== "string" || !normalizeVenueName(venue.venueName) || !Array.isArray(venue.races)) return feed;
    for (const rawRace of venue.races) {
      const race = reviewRefundObject(rawRace);
      const raceNumber = Number(race?.raceNumber), key = `${venue.venueCode}:${raceNumber}`;
      if (!race || !Number.isInteger(raceNumber) || raceNumber < 1 || raceNumber > 12 || keys.has(key)) return feed;
      keys.add(key);
      if (race.operationStatus !== "cancelled") continue;
      const state = reviewRefundObject(race.officialPublicationState), payouts = reviewRefundObject(race.payouts);
      if (race.resultStatus !== "pending" || race.resultCode !== 0 || race.resultVisible !== false
        || !Array.isArray(race.finishOrder) || race.finishOrder.length || race.payout2tan !== null || race.payout3tan !== null
        || state?.kind !== "cancelled" || !payouts || Object.keys(payouts).some(key => !Object.hasOwn(labels, key))) return feed;
      const cancelled = [...String(state.note ?? "").normalize("NFKC").matchAll(/(\d+(?:\s*[,、・]\s*\d+)*)\s*(?:レース|R)\s*は中止(?:となりました|となります|です)?[。.]?/gu)]
        .some(match => match[1].split(/\s*[,、・]\s*/).map(Number).includes(raceNumber));
      if (!cancelled) return feed;
      const items: PredictionRaceResultPayoutItem[] = [];
      for (const [key, betType] of Object.entries(labels)) {
        const rows = payouts[key];
        const row = Array.isArray(rows) && rows.length === 1 ? reviewRefundObject(rows[0]) : null;
        if (!row || row.combination !== "" || row.payoutYen !== null || !["【全返還】", "【未発売】"].includes(String(row.payoutDisplay))) return feed;
        if (row.payoutDisplay === "【全返還】") items.push({ betType, combination: REVIEW_ALL_REFUND_TEXT, payout: REVIEW_ALL_REFUND_TEXT });
      }
      if (!items.length) return feed;
      refunds.set(key, { evidence: { date: feed.date, venueCode: String(venue.venueCode), venueName: venue.venueName, raceNumber }, payouts: items });
    }
  }
  return { ...feed, venues: feed.venues.map(venue => ({ ...venue, races: venue.races.map(race => {
    const match = refunds.get(`${venue.venueCode}:${race.raceNo}`);
    if (!match || normalizeVenueName(venue.venue) !== normalizeVenueName(match.evidence.venueName)) return race;
    verifiedReviewRefundEvidence.add(match.evidence);
    return { ...race, reviewRefundEvidence: match.evidence, resultStatus: "pending", resultTop3: [],
      raceOperationStatus: "cancelled", resultNote: REVIEW_ALL_REFUND_STATUS_LABEL, payouts: match.payouts,
      officialResultSource: "KEIRIN.JP", sourceName: "KEIRIN.JP", sourceType: "OFFICIAL", sourceFetchedAt: String(source.fetchCompletedAt),
      result: { ...race.result, status: "pending", reviewSettlementEligible: false, finishOrder: [],
        officialResultSource: "KEIRIN.JP", sourceName: "KEIRIN.JP", sourceType: "OFFICIAL", sourceFetchedAt: String(source.fetchCompletedAt),
        payout2tan: match.payouts.find(item => item.betType === "2車単") ?? null,
        payout3tan: match.payouts.find(item => item.betType === "3連単") ?? null,
        payout2fuku: match.payouts.filter(item => item.betType === "2車複"), payout3fuku: match.payouts.find(item => item.betType === "3連複") ?? null,
        payoutWide: match.payouts.filter(item => item.betType === "ワイド") } };
  }) })) };
}

function isReviewAllRefundRace(feedRace?: PredictionRaceItem) {
  const evidence = feedRace?.reviewRefundEvidence;
  return Boolean(evidence && verifiedReviewRefundEvidence.has(evidence) && evidence.raceNumber === feedRace?.raceNo);
}

function hasUnverifiedReviewRefund(feedRace?: PredictionRaceItem) {
  if (isReviewAllRefundRace(feedRace)) return false;
  const items = [...(Array.isArray(feedRace?.payouts) ? feedRace.payouts : []), feedRace?.result?.payout2tan, feedRace?.result?.payout3tan,
    ...(Array.isArray(feedRace?.result?.payout2fuku) ? feedRace.result.payout2fuku : []), feedRace?.result?.payout3fuku,
    ...(Array.isArray(feedRace?.result?.payoutWide) ? feedRace.result.payoutWide : [])];
  return items.some(item => /返還/.test(String(item?.payout ?? "")) || /返還/.test(String(item?.combination ?? "")));
}

function resolveReviewRefundSettlement(performance: ReviewRacePerformance, record: PredictionResultRecord | undefined, race: PredictionRaceItem): ReviewRefundSettlement {
  const recordedInvestmentYen = typeof record?.investment === "number" && Number.isFinite(record.investment) && record.investment >= 0 ? record.investment : undefined;
  const pending: ReviewRefundSettlement = { status: "pending", recordedInvestmentYen, plannedInvestmentYen: performance.classification.declaredInvestmentYen };
  const confirmation = record?.refundConfirmation, evidence = race.reviewRefundEvidence;
  if (!confirmation || !evidence || record?.date !== evidence.date || normalizeVenueName(record.venue) !== normalizeVenueName(evidence.venueName)
    || record.raceNumber !== evidence.raceNumber || record.investmentSource !== "manual" || confirmation.status !== "confirmed"
    || confirmation.sourceType !== "OFFICIAL" || typeof confirmation.sourceName !== "string" || !confirmation.sourceName.trim()
    || typeof confirmation.purchaseId !== "string" || !confirmation.purchaseId.trim()
    || confirmation.date !== evidence.date || confirmation.venueCode !== evidence.venueCode || confirmation.raceNumber !== evidence.raceNumber
    || !Number.isSafeInteger(confirmation.purchaseAmountYen) || confirmation.purchaseAmountYen <= 0
    || confirmation.purchaseAmountYen !== recordedInvestmentYen || confirmation.refundAmountYen !== confirmation.purchaseAmountYen
    || !isReviewRefundTimestamp(confirmation.refundedAt) || Date.parse(confirmation.refundedAt) < Date.parse(`${evidence.date}T00:00:00+09:00`)
    || Date.parse(confirmation.refundedAt) > Date.now() + 120_000) return pending;
  try { const url = new URL(confirmation.sourceUrl); if (url.protocol !== "https:" || url.username || url.password) return pending; }
  catch { return pending; }
  return { ...pending, status: "confirmed", refundAmountYen: confirmation.refundAmountYen, netProfitYen: 0 };
}

function getReviewRefundLabel(performance: ReviewRacePerformanceView) {
  return performance.refund?.status === "confirmed" ? "レース中止・全返還／購入無効／返還後収支0円（通常集計対象外）" : "レース中止・全返還／購入無効／精算保留（返還額未確認）";
}

const EMPTY_REVIEW_VALUES = new Set([
  "",
  "-",
  "--",
  "---",
  "pending",
  "未保存",
  "未入力",
  "未反映",
  "保留",
  "接続待ち",
  "未取得",
  "情報なし",
]);

function normalizeReviewValue(value: unknown): string {
  return String(value ?? "").trim();
}

function hasRealReviewValue(value: unknown): boolean {
  const text = normalizeReviewValue(value);
  return text.length > 0 && !EMPTY_REVIEW_VALUES.has(text.toLowerCase());
}

function parseReviewCopySections(copyText: string): ReviewCopySection[] {
  const matches = Array.from(copyText.matchAll(/^(?:■[^\S\r\n]+.*?[^\S\r\n]+(\d{1,2})R|【(\d{1,2})R】)[^\S\r\n]*\r?$/gm));

  return matches.flatMap((match, index) => {
    const raceNumber = Number(match[1] ?? match[2]);
    if (!Number.isFinite(raceNumber)) return [];

    const contentStart = (match.index ?? 0) + match[0].length;
    const contentEnd = matches[index + 1]?.index ?? copyText.length;
    return [{
      raceNumber,
      text: copyText.slice(contentStart, contentEnd).trim(),
    }];
  });
}

function filterClearedReviewFilePrediction(group: ReviewFileVenueGroup, slots: Record<string, PredictionSlotRecord>) {
  const cleared = new Set(Object.values(slots).filter(record => isPredictionSlotCleared(record)
    && record.date === group.date && normalizeVenueName(record.venue) === normalizeVenueName(group.venue)).map(record => record.raceNumber));
  if (!cleared.size || !group.predictionText.trim()) return group;
  const sections = parseReviewCopySections(group.predictionText);
  if (!sections.length) return {...group,predictionText:""};
  if (!sections.some(section => cleared.has(section.raceNumber))) return group;
  const kept = sections.filter(section => !cleared.has(section.raceNumber));
  return {...group,predictionText:kept.map(section => `■ ${group.venue} ${section.raceNumber}R\n${section.text}`).join("\n\n")};
}

function isPredictionTextReady(value: unknown): boolean {
  const text = normalizeReviewValue(value);
  if (!hasRealReviewValue(text)) return false;

  return text.split(/\r?\n/).some((line) => {
    const normalizedLine = line.trim();
    if (!normalizedLine || /^【[^】]+】$/.test(normalizedLine)) return false;

    const labelAndValue = normalizedLine.match(/^[^:：]+[:：]\s*(.*)$/);
    return hasRealReviewValue(labelAndValue ? labelAndValue[1] : normalizedLine);
  });
}

function isPredictionReviewReady(race?: VenueReviewRace, fallbackText = ""): boolean {
  return hasReviewPrediction(race) || isPredictionTextReady(fallbackText);
}

function isResultTextReady(value: unknown): boolean {
  const text = normalizeReviewValue(value);
  if (!hasRealReviewValue(text)) return false;
  if (/^(?:結果確定|結果ステータス)\s*[:：]\s*(?:pending|接続待ち)\s*$/im.test(text)) return false;
  if (/^(?:結果確定|結果ステータス)\s*[:：]\s*confirmed\s*$/im.test(text)) return true;

  return Array.from(
    text.matchAll(/^(?:着順|3連単(?:照合キー|結果|組合せキー)|払戻)\s*[:：]\s*(.+)$/gim),
  ).some((match) => hasRealReviewValue(match[1]));
}

function isResultReviewReady(race?: VenueReviewRace, fallbackText = ""): boolean {
  if (isOfficialResultOnHold(race?.feedRace)) return false;
  const feedRace = race?.feedRace;
  if (isReviewAllRefundRace(feedRace)) return true;
  if (hasUnverifiedReviewRefund(feedRace)) return false;
  if (feedRace?.officialResultDisplayOnly && feedRace.result?.finishOrder?.length) return true;
  const resultStatus = feedRace?.result?.status ?? feedRace?.resultStatus;
  if (resultStatus === "pending") return false;
  if (resultStatus === "confirmed") return true;

  if (hasRealReviewValue(race?.resultRecord?.resultOrder)) return true;

  const hasFinishOrder = Boolean(
    feedRace?.result?.finishOrder?.some((item) =>
      typeof item === "string"
        ? hasRealReviewValue(item)
        : hasRealReviewValue(item.rank) || hasRealReviewValue(item.carNo)
    ) ||
    feedRace?.resultTop3?.some((item) =>
      hasRealReviewValue(item.place) || hasRealReviewValue(item.carNo)
    )
  );
  if (hasFinishOrder) return true;

  const payoutItems = [
    ...(feedRace?.payouts ?? []),
    feedRace?.result?.payout2tan,
    ...(feedRace?.result?.payout2fuku ?? []),
    feedRace?.result?.payout3tan,
    feedRace?.result?.payout3fuku,
    ...(feedRace?.result?.payoutWide ?? []),
  ].filter((item): item is PredictionRaceResultPayoutItem => Boolean(item));
  if (payoutItems.some((item) =>
    hasRealReviewValue(item.combination) || hasRealReviewValue(item.payout)
  )) return true;

  const resultRecord = race?.resultRecord;
  if (
    (resultRecord?.hitStatus === "hit" || resultRecord?.hitStatus === "miss") &&
    (typeof resultRecord.payout === "number" || typeof resultRecord.investment === "number")
  ) {
    return true;
  }

  return isResultTextReady(fallbackText);
}

function getReviewConflictMaterial(race?:PredictionRaceItem) {
  const material=race?.reviewConflictMaterial;
  return isOfficialResultOnHold(race)&&material&&material.conflictId===race?.officialResultConflict?.conflictId?material:undefined;
}

export function isReviewResultMaterialReady(race?:VenueReviewRace,fallbackText="") {
  return Boolean(getReviewConflictMaterial(race?.feedRace))||isResultReviewReady(race,fallbackText);
}

function getReviewResultStatusLabel(feedRace?: PredictionRaceItem) {
  if (isOfficialResultOnHold(feedRace)) return OFFICIAL_CONFLICT_HOLD_LABEL;
  if (isReviewAllRefundRace(feedRace)) return REVIEW_ALL_REFUND_STATUS_LABEL;
  if (feedRace?.officialResultDisplayOnly) return "partial（公式着順・払戻あり／精算保留）";
  return feedRace?.result?.status ?? feedRace?.resultStatus ?? "\u63a5\u7d9a\u5f85\u3061";
}

function getReviewResultOrderLabel(feedRace?: PredictionRaceItem, resultOrder?: string) {
  if (isReviewAllRefundRace(feedRace)) return REVIEW_ALL_REFUND_ORDER_LABEL;
  const deadHeat=simulationOfficial(feedRace).winningCombinations;
  if(deadHeat)return "同着（公式成立組: "+deadHeat.join(" / ")+"）";
  if (feedRace?.result?.reviewSettlementEligible === false && !isOfficialResultOnHold(feedRace)) {
    const combinations = (feedRace.payouts ?? []).filter(item => normalizeBetTypeLabel(item.betType) === "3連単").map(item=>item.combination).filter(Boolean);
    if(combinations.length) return "精算保留（公式成立組: " + [...new Set(combinations)].join(" / ") + "）";
  }
  return resultOrder || "--";
}

function buildReviewFullResultLines(feedRace?: PredictionRaceItem) {
  if (isReviewAllRefundRace(feedRace)) return ["\u5168\u7740\u9806: \u30ec\u30fc\u30b9\u4e2d\u6b62\u30fb\u5168\u8fd4\u9084\uff08\u7740\u9806\u7167\u5408\u306a\u3057\uff09"];

  const entries = getReviewFinishOrderRows(feedRace);
  if (entries.length === 0) return ["全着順: 接続待ち"];

  const lines = entries.map((entry) => {
    const rider = feedRace?.riders?.find((item) => String(item.carNo ?? "") === String(entry.carNo ?? ""));
    const marks = [
     entry.sMark || feedRace?.result?.sLeaderCarNo === entry.carNo ? "S" : "",
     entry.hMark || feedRace?.result?.hLeaderCarNo === entry.carNo ? "H" : "",
     entry.bMark || feedRace?.result?.bLeaderCarNo === entry.carNo ? "B" : "",
     ].filter(Boolean);

    const markText = marks.length > 0 ? ` ${marks.join("")}` : "";
    const place = entry.place ? (/^\d+$/.test(entry.place) ? `${entry.place}着` : entry.place) : "着順不明";
    const registrationNo =
      entry.registrationNo
      ?? entry.registration
      ?? entry.registrationNumber
      ?? rider?.registrationNo
      ?? rider?.registration
      ?? rider?.registrationNumber
      ?? rider?.registrationId;
    const fields = [
      `車番 ${entry.carNo ?? "未取得"}${markText}`,
      `選手名 ${cleanReviewRiderName(entry.name || rider?.fullName || rider?.name)}`,
      `登録番号 ${hasRealReviewValue(registrationNo) ? String(registrationNo) : "未取得"}`,
      `府県 ${entry.prefecture || rider?.prefecture || "未取得"}`,
      `年齢 ${entry.age ?? rider?.age ?? "未取得"}`,
      `期 ${entry.term ?? rider?.term ?? "未取得"}`,
      `級班 ${entry.className || entry.grade || rider?.className || rider?.grade || "未取得"}`,
      `上がり ${entry.agari || "未取得"}`,
      `着差 ${entry.margin || "未取得"}`,
      `決まり手 ${entry.kimarite || "未取得"}`,
      ...(entry.status ? [`状態 ${entry.status}`] : []),
    ];

    return `${place}: ${fields.join(" / ")}`;
  });

  const scopeNote = getReviewFullResultScopeNote(feedRace);
  if (scopeNote) lines.push(scopeNote);

  return lines;
}

function convertReviewWeatherToActual(weather: PredictionWeatherData): PredictionRaceResultWeatherActual {
  return {
    weather: weather.weatherLabel,
    windDirection: weather.windDirectionText,
    windSpeed: weather.windSpeedText,
    temperature: weather.temperatureText,
    precipitation: weather.precipitationText,
    fetchedAt: weather.sourceFetchedAt || undefined,
    referenceText: `${weather.referenceText ?? ""} / 対象時刻JST: ${weather.forecastTargetJst ?? "未確認"} / 場外モデル予報・場内実測ではない`,
    source: "review-open-meteo",
  };
}

function hasReviewWeatherActual(
  weatherActual?: PredictionRaceResultWeatherActual | null,
): weatherActual is PredictionRaceResultWeatherActual {
  return Boolean(
    weatherActual?.weather ||
      weatherActual?.windDirection ||
      weatherActual?.windSpeed ||
      weatherActual?.temperature ||
      weatherActual?.precipitation ||
      weatherActual?.referenceText
  );
}

function formatReviewWeatherActualLines(weatherActual: PredictionRaceResultWeatherActual) {
  return [
    "区分: WEATHER ACTUAL",
    `天候: ${weatherActual.weather ?? "--"}`,
    `風向: ${weatherActual.windDirection ?? "--"}`,
    `風速: ${weatherActual.windSpeed ?? "--"}`,
    `気温: ${weatherActual.temperature ?? "--"}`,
    `降水: ${weatherActual.precipitation ?? "--"}`,
    `基準時刻: ${weatherActual.referenceText ?? "--"}`,
    `採用情報: ${weatherActual.source ?? "未取得"}`,
    `取得日時: ${weatherActual.fetchedAt ?? "未取得"}`,
  ];
}

function buildReviewWeatherLines(
  feedRace?: PredictionRaceItem,
  record?: PredictionResultRecord,
  fallbackWeatherActual?: PredictionRaceResultWeatherActual,
) {
  const weatherActual =
    record?.weatherActual ??
    feedRace?.result?.weatherActual ??
    fallbackWeatherActual;

  if (hasReviewWeatherActual(weatherActual)) {
    return formatReviewWeatherActualLines(weatherActual);
  }

  const memoWeatherText = getResultWeatherText(record);

  if (memoWeatherText && memoWeatherText !== "接続待ち") {
    return [`実天気/実風: ${memoWeatherText}`];
  }

  const resultStatus = feedRace?.result?.status ?? feedRace?.resultStatus;
  const finalizedAt = feedRace?.result?.finalizedAt;

  if (resultStatus === "confirmed") {
    return [
      "実天気/実風: 結果確定済み・天気スナップショット未保存",
      finalizedAt ? `確定時刻: ${finalizedAt}` : "",
    ].filter(Boolean);
  }

  return ["実天気/実風: 結果待ち / 天気取得待ち"];
}

function resolveReviewFinalOddsReference(
  latestFeedRace?: PredictionRaceItem,
  snapshotRace?: PredictionRaceItem,
): ReviewFinalOddsReference {
  const latestFavorite = resolveFinalTrifectaFavoriteOdds(latestFeedRace);
  if (latestFavorite) {
    return {
      favorite: latestFavorite,
      source: "feed",
      oddsNote: latestFeedRace?.oddsNote,
    };
  }

  const snapshotFavorite = resolveFinalTrifectaFavoriteOdds(snapshotRace);
  if (snapshotFavorite) {
    return {
      favorite: snapshotFavorite,
      source: "snapshot",
      oddsNote: snapshotRace?.oddsNote,
    };
  }

  return {
    favorite: null,
    source: "none",
    oddsNote: latestFeedRace?.oddsNote ?? snapshotRace?.oddsNote,
  };
}

function buildReviewFinalOddsLines(reference: ReviewFinalOddsReference) {
  if (reference.source === "feed" && reference.favorite) {
    return [
      "※結果確定後に取得したKDreams 3連単人気順1位です。",
      `最終1番人気オッズ: ${reference.favorite.combination} ${reference.favorite.oddsText}`,
    ];
  }

  if (reference.source === "snapshot" && reference.favorite) {
    return [
      "※KDreams最終人気順を取得できなかったため、保存済みスナップショットを参考表示しています。",
      `最終1番人気オッズ: ${reference.favorite.combination} ${reference.favorite.oddsText}`,
    ];
  }

  return [
    "※KDreams最終3連単オッズは未取得です。",
    "最終1番人気オッズ: 未取得",
    getPredictionOddsUnavailableLabel(reference.oddsNote),
  ];
}

function getResultWeatherText(record?: PredictionResultRecord) {
  const memo = record?.memo ?? "";
  const weather = memo.match(/(?:実天気|天気)[:：]\s*([^\n]+)/)?.[1]?.trim();
  const wind = memo.match(/(?:実風|風)[:：]\s*([^\n]+)/)?.[1]?.trim();
  if (!weather && !wind) return "接続待ち";
  return [weather, wind].filter(Boolean).join(" / ");
}

function sortRaces(a: VenueReviewRace, b: VenueReviewRace) {
  return a.raceNumber - b.raceNumber;
}

function getReviewSessionSortOrder(session?: string) {
  const value = String(session ?? "");

  if (value === "morning" || value.includes("モーニング")) return 0;
  if (value === "day" || value.includes("デイ")) return 1;
  if (value === "night" || value.includes("ナイター")) return 2;
  if (value === "midnight" || value.includes("ミッドナイト")) return 3;

  return 9;
}

function getReviewGroupFirstRaceTimeMinutes(group: VenueReviewGroup) {
  const minutes = group.races
    .map((race) => parseReviewRaceTimeMinutes(race.feedRace?.time))
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b);

  return minutes[0] ?? 9999;
}

function sortReviewVenueGroupsForCards(a: VenueReviewGroup, b: VenueReviewGroup) {
  const sessionDiff = getReviewSessionSortOrder(a.session) - getReviewSessionSortOrder(b.session);
  if (sessionDiff !== 0) return sessionDiff;

  const timeDiff = getReviewGroupFirstRaceTimeMinutes(a) - getReviewGroupFirstRaceTimeMinutes(b);
  if (timeDiff !== 0) return timeDiff;

  return a.venue.localeCompare(b.venue, "ja");
}

function hasReviewPrediction(record?: Pick<PredictionSlotRecord, "predictionText" | "predictionJson">) {
  return Boolean(
    record?.predictionText?.trim() ||
    record?.predictionJson?.tickets?.length ||
    record?.predictionJson?.preRaceSnapshot?.ticketSnapshot?.tickets?.length ||
    record?.predictionJson?.ticketSnapshot?.tickets?.length
  );
}

// Independent, display-only settlements; official source and payout combination
// must agree, even when all saved combinations miss. No actual/DB/export changes.
function simulationOfficial(feedRace:PredictionRaceItem|undefined):SimulationOfficial{
 const result=feedRace?.result;
 if(isReviewAllRefundRace(feedRace)||feedRace?.raceOperationStatus==="cancelled")return {state:"excluded"};
 if(isOfficialResultOnHold(feedRace)||hasUnverifiedReviewRefund(feedRace)||!result||result.status!=="confirmed"||(result.officialResultSource??feedRace?.officialResultSource)!=="KEIRIN.JP"||String(result.sourceType??feedRace?.sourceType??"").toUpperCase()!=="OFFICIAL")return {state:"pending"};
 if(result.reviewSettlementEligible!==true){
  if(feedRace?.officialResultDisplayOnly)return {state:"excluded"};
  const payoutRows=(type:"3連単"|"2車単")=>(feedRace?.payouts??[]).filter(row=>normalizeBetTypeLabel(row.betType)===type).map(row=>({combination:row.combination??"",amount:parsePayoutAmountYen(row)??NaN}));
  return verifiedDeadHeat(result.finishOrder??[],{"3連単":payoutRows("3連単"),"2車単":payoutRows("2車単")})??{state:"excluded"};
 }
 const combo=getResultOrder(undefined,feedRace);
 const payout=(row:typeof result.payout3tan)=>{
  const amount=parsePayoutAmountYen(row);
  return row?.combination&&amount!==undefined?{combination:row.combination,amount}:undefined;
 };
 return {state:"confirmed",combo,payouts:{"3連単":payout(result.payout3tan),"2車単":payout(result.payout2tan)}};
}
function numericSimulationTickets(raw:string){
 const parsed=parseNumericComparison(raw);
 return !parsed.errors.length&&parsed.comparison?.status==="AVAILABLE"?parsed.comparison.top.map(t=>({betType:"3連単" as const,combination:t.combination})):[];
}
// Planned purchase total from classified tickets, shown before results settle
// so the venue cards and summary are not blank while races are pending. It is
// the prediction plan at the declared unit stake, not proof of actual betting.
function plannedPurchaseTotals(races:readonly VenueReviewRace[]){
  const planned=races.filter(race=>race.hasPrediction&&
    (race.saveState==="validated"||race.publicPredictionEvidence===true)&&
    race.performance.classification.status==="classified"&&
    !race.performance.classification.explicitSkip&&
    race.performance.classification.purchaseTickets.length>0&&
    !isReviewAllRefundRace(race.feedRace)&&race.feedRace?.raceOperationStatus!=="cancelled");
  return {
    raceCount:planned.length,
    investment:planned.reduce((sum,race)=>sum+race.performance.classification.purchaseTickets.length*(race.performance.classification.unitStakeYen??100),0),
  };
}
function getReviewSimulations(races:readonly VenueReviewRace[]){
 const shadow: (SimulationRow|undefined)[]=[],numeric:(SimulationRow|undefined)[]=[];
 for(const race of races){
  if(!race.hasPrediction)continue;
  const c=race.performance.classification,official=simulationOfficial(race.feedRace);
  if(c.status==="classified"&&c.purchaseDecision!=="hold"&&!c.warnings.includes("manual-investment-skip-conflict")){
    const raw=race.predictionText.normalize("NFKC");
    const eligible=(race.saveState==="validated"||race.publicPredictionEvidence===true)&&/^evaluationEligibility:\s*PRE_ELIGIBLE\s*$/m.test(raw)&&/^analysisTimeClass:\s*PRE_START\s*$/m.test(raw);
    shadow.push(simulateReviewTickets(c.shadowTickets,eligible?official:{state:"excluded"}));
  }
  const status=race.numericPerformance?.status;
  if(status==="hit"||status==="miss"||status==="pending"||status==="excluded"){
   numeric.push(simulateReviewTickets(numericSimulationTickets(race.predictionText),status==="excluded"?{state:"excluded"}:status==="pending"?{state:"pending"}:official));
  }
 }
 return {shadow:aggregateReviewSimulation(shadow),numeric:aggregateReviewSimulation(numeric)};
}

// One coverage contract for the daily workbench and venue cards. Performance
// aggregates must remain independent of reference-only saved coverage.
function getVenuePredictionCoverage(group:VenueReviewGroup, fileGroup:ReviewFileVenueGroup|undefined, records:readonly PredictionReferenceRecord[]) {
  const matchingFile = fileGroup?.date === group.date && normalizeVenueName(fileGroup.venue) === normalizeVenueName(group.venue) ? fileGroup : undefined;
  const sections = new Map(parseReviewCopySections(matchingFile?.predictionText ?? "").map(section=>[section.raceNumber,section.text]));
  const normalReadyRaces = group.races.filter(race=>isPredictionReviewReady(race,sections.get(race.raceNumber))).map(race=>race.raceNumber);
  return getPredictionSavedCoverage(group.races.map(race=>race.raceNumber),normalReadyRaces,selectPredictionReferenceRecords(records,group.date,group.venue));
}

// Display-only reference comparisons: no change to formal performance, NC1 or stored originals.
function getReferenceCardCounts(group:VenueReviewGroup, records:readonly PredictionReferenceRecord[], normalRaceNumbers:readonly number[]) {
  const latest=new Map<number,PredictionReferenceRecord>();
  for(const r of selectPredictionReferenceRecords(records,group.date,group.venue)){
    const old=latest.get(r.raceNumber);
    if(!old||Date.parse(r.savedAt)>=Date.parse(old.savedAt))latest.set(r.raceNumber,r);
  }
  const counts={main:{hit:0,total:0},alternate:{hit:0,total:0},numeric:{hit:0,total:0}};
  const referenceShadow:(SimulationRow|undefined)[]=[],referenceNumeric:(SimulationRow|undefined)[]=[];
  const zeroSkip=new Set<number>();
  const heldRaces=new Set<number>();
  const paper={planned:0,plannedR:0,investment:0,payout:0,settledR:0,paidR:0,hitR:0};
  const diagnostics={saved:0,held:0,invalid:0,noShadow:0,numericUnavailable:0};
  const raceComparisons=new Map<number,{main:boolean|null;alternate:boolean|null;numeric:boolean|null;complete:boolean;hasCandidates:boolean}>();
  for(const [n,r] of latest){
    if(normalRaceNumbers.includes(n))continue;
    const plan=readArchivedPaperPlan(r.raw);
    if(plan){paper.planned+=plan.investment;paper.plannedR++;if(plan.investment===0)zeroSkip.add(n);}
    const feedRace=group.races.find(race=>race.raceNumber===n)?.feedRace;
    const result=feedRace?.result;
    const parsedReference=parseKeirinCanonicalPredictionBlock(r.raw);
    const official=simulationOfficial(feedRace);
    diagnostics.saved++;
    if(parsedReference.holdStatus){diagnostics.held++;heldRaces.add(n);}
    if(!parsedReference.isValid)diagnostics.invalid++;
    if(parsedReference.isValid&&!parsedReference.holdStatus&&!parsedReference.shadowTickets.length)diagnostics.noShadow++;
    if(parsedReference.isValid&&!parsedReference.holdStatus&&!numericSimulationTickets(r.raw).length)diagnostics.numericUnavailable++;
    if(parsedReference.isValid&&!parsedReference.holdStatus)referenceShadow.push(simulateReviewTickets(parsedReference.shadowTickets,official));
    if(parsedReference.isValid&&!parsedReference.holdStatus)referenceNumeric.push(simulateReviewTickets(numericSimulationTickets(r.raw),official));
    if(!result||result.status!=="confirmed"||isOfficialResultOnHold(feedRace)||hasUnverifiedReviewRefund(feedRace)||isReviewAllRefundRace(feedRace))continue;
    if(official.winningCombinations){
      if(plan&&plan.investment>0){
        const settled=simulateReviewTickets(plan.tickets,official);
        if(settled?.status==="settled"&&settled.investment===plan.investment){paper.investment+=settled.investment;paper.payout+=settled.payout??0;paper.settledR++;paper.paidR++;if(settled.hit)paper.hitR++;}
      }
      const all=official.winningCombinations.map(combo=>compareArchivedPredictionCandidates(r.raw,combo));
      const any=(key:"main"|"alternate")=>all.some(x=>x[key]===true)?true:all.every(x=>x[key]===false)?false:null;
      const numeric=parseNumericComparison(r.raw);
      const top=!numeric.errors.length&&numeric.comparison?.status==="AVAILABLE"?numeric.comparison.top:[];
      const matches={main:any("main"),alternate:any("alternate"),complete:all.every(x=>x.complete),hasCandidates:all.some(x=>x.hasCandidates),numeric:top.length?top.some(t=>official.winningCombinations!.includes(t.combination)):null};
      for(const key of ["main","alternate","numeric"] as const){if(matches[key]!==null){counts[key].total++;if(matches[key])counts[key].hit++;}}
      raceComparisons.set(n,matches);continue;
    }
    if(result.reviewSettlementEligible!==true)continue;
    if((result.officialResultSource??feedRace?.officialResultSource)!=="KEIRIN.JP"||String(result.sourceType??feedRace?.sourceType??"").toUpperCase()!=="OFFICIAL")continue;
    const combo=result.payout3tan?.combination;
    if(!combo||! /^[1-9]-[1-9]-[1-9]$/.test(combo)||new Set(combo.split("-")).size!==3||getResultOrder(undefined,feedRace)!==combo)continue;
    if(plan){
      const officialPayout=(row:typeof result.payout3tan)=>{
        const amount=parsePayoutAmountYen(row);
        return row?.combination&&amount!==undefined?{combination:row.combination,amount}:undefined;
      };
      const settled=settleArchivedPaperPlan(plan,combo,{"3連単":officialPayout(result.payout3tan),"2車単":officialPayout(result.payout2tan)});
      if(settled){paper.investment+=settled.investment;paper.payout+=settled.payout;paper.settledR++;if(settled.investment>0){paper.paidR++;if(settled.payout>0)paper.hitR++;}}
    }
    const candidates=compareArchivedPredictionCandidates(r.raw,combo);
    const numeric=parseNumericComparison(r.raw);
    const numericTop=!numeric.errors.length&&numeric.comparison?.status==="AVAILABLE"?numeric.comparison.top:[];
    const matches={...candidates,numeric:numericTop.length?numericTop.some(t=>t.combination===combo):null};
    for(const key of ["main","alternate","numeric"] as const){
      if(matches[key]!==null){counts[key].total++;if(matches[key])counts[key].hit++;}
    }
    raceComparisons.set(n,matches);
  }
  return {counts,zeroSkip,heldRaces,raceComparisons,paper,diagnostics,simulation:{shadow:aggregateReviewSimulation(referenceShadow),numeric:aggregateReviewSimulation(referenceNumeric)}};
}

function getReviewPredictionExportText(race: Pick<VenueReviewRace, "predictionText" | "predictionJson">) {
  if (race.predictionText.trim()) return race.predictionText;
  return race.predictionJson ? JSON.stringify(race.predictionJson, null, 2) : "";
}

function resolveReviewRacePerformance(
  slot: Pick<PredictionSlotRecord, "predictionText" | "predictionJson" | "saveState" | "publicPredictionEvidence"> | undefined,
  resultRecord: PredictionResultRecord | undefined,
  feedRace: PredictionRaceItem | undefined,
): ReviewRacePerformanceView {
  if (isOfficialResultOnHold(feedRace)) return evaluateReviewRacePerformance({
    predictionJson: slot?.predictionJson, predictionText: slot?.predictionText, settled: false });
  if (isReviewAllRefundRace(feedRace) || hasUnverifiedReviewRefund(feedRace)) {
    const performance = evaluateReviewRacePerformance({ predictionJson: slot?.predictionJson, predictionText: slot?.predictionText, settled: false });
    return isReviewAllRefundRace(feedRace) && feedRace
      ? { ...performance, refund: resolveReviewRefundSettlement(performance, resultRecord, feedRace) }
      : performance;
  }
  if (feedRace?.raceOperationStatus === "cancelled") return evaluateReviewRacePerformance({
    predictionJson: slot?.predictionJson, predictionText: slot?.predictionText, settled: false });
  const resultOrder = getResultOrder(resultRecord, feedRace);
  const officialSettlement=simulationOfficial(feedRace);
  const settled = (feedRace?.result?.reviewSettlementEligible !== false || Boolean(officialSettlement.winningCombinations)) && isResultReviewReady({
    venue: "",
    date: "",
    raceNumber: feedRace?.raceNo ?? resultRecord?.raceNumber ?? 0,
    raceKey: "",
    predictionText: slot?.predictionText ?? "",
    predictionJson: slot?.predictionJson,
    hasPrediction: hasReviewPrediction(slot),
    predictionSummary: "",
    feedRace,
    resultRecord,
    performance: {} as ReviewRacePerformance,
  });
  const payoutByBetType = {
    "3連単": parsePayoutAmountYen(resolveRacePayoutByBetType(feedRace, "3連単")),
    "2車単": parsePayoutAmountYen(resolveRacePayoutByBetType(feedRace, "2車単")),
  };
  return evaluateReviewRacePerformance({
    predictionJson: slot?.predictionJson,
    predictionText: slot?.predictionText,
    settled,
    resultOrder,
    payoutByBetType,
    manualActualInvestment: resultRecord?.investmentSource === "manual" ? resultRecord.investment : undefined,
    validatedPrediction: slot?.saveState === "validated" || slot?.publicPredictionEvidence === true,
    officialSettlement,
  });
}

function buildVenueGroups(
  date: string,
  slotMap: Record<string, PredictionSlotRecord>,
  resultMap: Record<string, PredictionResultRecord>,
  feed: PredictionTodayFeed | null,
  raceResultSnapshotMap: ReviewRaceResultSnapshotMap,
  fileGroups: ReviewFileVenueGroup[],
  referenceRecords: readonly PredictionReferenceRecord[] = [],
): VenueReviewGroup[] {
  feed = feed?.date === date ? feed : null;
  fileGroups = fileGroups.filter(group=>group.date===date);
  const slots = Object.values(slotMap).filter((item) => item.date === date && hasReviewPrediction(item));
  const feedVenueMap = new Map((feed?.venues ?? []).map((venue) => [normalizeVenueName(venue.venue), venue]));
  const resultValues = Object.values(resultMap).filter((item) => item.date === date);
  const groups = new Map<string, VenueReviewGroup>();

  const latestResults = new Map<string, PredictionResultRecord>();
  [...resultValues]
    .sort((a, b) => (a.savedAt ?? "").localeCompare(b.savedAt ?? ""))
    .forEach((result) => {
      latestResults.set(
        `${normalizeVenueName(result.venue)}:${result.raceNumber}`,
        result,
      );
    });

  const fileGroupMap = new Map(
    fileGroups.map((fileGroup) => [normalizeVenueName(fileGroup.venue), fileGroup]),
  );
  const reviewPredictions = fileGroups.flatMap((fileGroup) =>
    parseReviewCopySections(fileGroup.predictionText).map((section) => ({
      venueKey: normalizeVenueName(fileGroup.venue),
      raceNumber: section.raceNumber,
    })),
  );
  const reviewResults = fileGroups.flatMap((fileGroup) =>
    parseReviewCopySections(fileGroup.resultText).map((section) => ({
      venueKey: normalizeVenueName(fileGroup.venue),
      raceNumber: section.raceNumber,
    })),
  );
  const raceSources = buildReviewRaceSourceUnion({
    predictions: slots.map((slot) => ({
      venueKey: normalizeVenueName(slot.venue),
      raceNumber: slot.raceNumber,
      value: slot,
    })),
    feedRaces: (feed?.venues ?? []).flatMap((venue) =>
      (venue.races ?? []).map((race) => ({
        venueKey: normalizeVenueName(venue.venue),
        raceNumber: race.raceNo,
        value: race,
      })),
    ),
    results: [...latestResults.values()].map((result) => ({
      venueKey: normalizeVenueName(result.venue),
      raceNumber: result.raceNumber,
      value: result,
    })),
    reviewPredictions,
    reviewResults,
    referenceRaces: selectPredictionReferenceRecords(referenceRecords,date).map(r=>({venueKey:normalizeVenueName(r.venue),raceNumber:r.raceNumber})),
  });

  for (const source of raceSources) {
    const slot = source.prediction;
    const resultRecord = source.result;
    const feedVenue = feedVenueMap.get(source.venueKey);
    const fileGroup = fileGroupMap.get(source.venueKey);
    const venue = feedVenue?.venue ?? slot?.venue ?? resultRecord?.venue ?? fileGroup?.venue ?? source.venueKey;
    const snapshotKey = buildReviewRaceResultSnapshotKey(date, venue, source.raceNumber);
    let feedRace = mergeReviewRaceWithSnapshot(
      source.feed,
      raceResultSnapshotMap[snapshotKey],
    );
    const refundEvidence = feedRace?.reviewRefundEvidence;
    if (feedRace && refundEvidence && (refundEvidence.date !== date || refundEvidence.venueCode !== feedVenue?.venueCode
      || normalizeVenueName(refundEvidence.venueName) !== normalizeVenueName(venue))) {
      feedRace = { ...feedRace, reviewRefundEvidence: undefined };
    }
    const current = groups.get(source.venueKey) ?? {
      venue,
      venueSlug: feedVenue?.slug ?? getReviewVenueSlugFromSourceFiles(
        fileGroup?.predictionFile,
        fileGroup?.resultFile,
        fileGroup?.summaryFile,
      ) ?? undefined,
      date,
      races: [],
      grade: feedVenue?.grade,
      session: resolveReviewVenueSession(
        feedVenue?.session,
        feedVenue?.races?.map((race) => race.time) ?? [],
      ),
      title: feedVenue?.title,
      startDate: feedVenue?.startDate,
      endDate: feedVenue?.endDate,
      performance: aggregateReviewPerformance([]),
    };
    const hasPrediction = Boolean(slot && hasReviewPrediction(slot));

    current.races.push({
      venue,
      date,
      raceNumber: source.raceNumber,
      raceKey: slot?.raceKey ?? resultRecord?.raceKey ?? `feed:${date}:${source.venueKey}:${source.raceNumber}`,
      predictionText: slot?.predictionText ?? "",
      predictionJson: slot?.predictionJson,
      hasPrediction,
      savedAt: slot?.savedAt,
      recordedSavedAt: slot?.recordedSavedAt,
      saveState: slot?.saveState,
      saveEvidence: slot?.saveEvidence,
      publicPredictionEvidence: slot?.publicPredictionEvidence,
      idbQaFinalPairReadbackAt: slot?.idbQaFinalPairReadbackAt,
      idbPublicationEvidence: slot?.idbPublicationEvidence,
      predictionSummary: slot ? extractPredictionSummary(slot.predictionText) : "",
      feedRace,
      resultRecord,
      performance: resolveReviewRacePerformance(slot, resultRecord, feedRace),
      numericPerformance: evaluateNumericReview({
        comparison:slot?.predictionJson?.numericComparison ?? (slot?.publicPredictionEvidence ? parseNumericComparison(slot.predictionText).comparison : undefined),
        predictionText:slot?.predictionText,
        validated:slot?.saveState==="validated"||slot?.publicPredictionEvidence===true,
        declaredComparisonAccepted:slot?.publicPredictionEvidence===true,
        blocked:isOfficialResultOnHold(feedRace)||hasUnverifiedReviewRefund(feedRace),
        cancelled:isReviewAllRefundRace(feedRace)||feedRace?.raceOperationStatus==="cancelled",
        official:(feedRace?.result?.officialResultSource??feedRace?.officialResultSource)==="KEIRIN.JP"&&String(feedRace?.result?.sourceType??feedRace?.sourceType??"").toUpperCase()==="OFFICIAL",
        confirmed:feedRace?.result?.status==="confirmed", settlementEligible:feedRace?.result?.reviewSettlementEligible===true||Boolean(simulationOfficial(feedRace).winningCombinations),
        resultCombinations:simulationOfficial(feedRace).winningCombinations,
        finish:feedRace?.result?.finishOrder, resultCombination:feedRace?.result?.payout3tan?.combination,
      }),
    });
    groups.set(source.venueKey, current);
  }

  for (const fileGroup of fileGroups) {
    const key = normalizeVenueName(fileGroup.venue);
    const venueSlug = getReviewVenueSlugFromSourceFiles(
      fileGroup.predictionFile,
      fileGroup.resultFile,
      fileGroup.summaryFile,
    ) ?? undefined;
    const existingGroup = groups.get(key);
    if (existingGroup) {
      if (!existingGroup.venueSlug && venueSlug) existingGroup.venueSlug = venueSlug;
      continue;
    }

    groups.set(key, {
      venue: fileGroup.venue,
      venueSlug,
      date,
      races: [],
      performance: aggregateReviewPerformance([]),
    });
  }

  return Array.from(groups.values())
    .map((group) => {
      const races = [...group.races].sort(sortRaces);
      return { ...group, races, performance: aggregateReviewPerformance(races) };
    })
    .sort((a, b) => a.venue.localeCompare(b.venue, "ja"));
}

// Export persisted metadata separately from GPT text; no reconstructed timestamps or seals.
export function buildReviewStoredPredictionEvidence(race: Pick<VenueReviewRace,"raceKey"|"recordedSavedAt"|"saveState"|"saveEvidence"|"predictionJson"|"idbQaFinalPairReadbackAt"|"idbPublicationEvidence">) {
  const comparison=race.predictionJson?.numericComparison;
  const numeric=reviewRefundObject(comparison);
  return ["■Web保存証拠（予想原文とは別・独立封印ではない）",
    "recordLocator: "+race.raceKey,
    "recordedSaveState: "+(race.saveState??"未取得"),
    "recordedSavedAt: "+(race.recordedSavedAt??"未取得"),
    "recordedCutoffJst: "+(race.saveEvidence?.deadlineJst??"未取得"),
    "recordedSaveEvidence: "+(race.saveEvidence?JSON.stringify(race.saveEvidence):"未取得"),
    ...(typeof race.idbQaFinalPairReadbackAt==="string"?["recordedIdbFinalPairReadbackAt: "+JSON.stringify(race.idbQaFinalPairReadbackAt)]:[]),
    ...(race.idbPublicationEvidence!==undefined?["recordedIdbPublicationEvidence: "+JSON.stringify(race.idbPublicationEvidence)]:[]),
    "recordedNumericComparison: "+(comparison?JSON.stringify(comparison):"未取得"),
    "recordedNumericSourceStatus: "+(numeric?.status==="AVAILABLE" && typeof numeric.sourceStatus==="string"?numeric.sourceStatus:"未取得／対象外"),
    "■Web保存証拠終了"];
}

export function buildPredictionCopy(group: VenueReviewGroup) {
  const predictionRaces = group.races.filter((race) => isPredictionReviewReady(race));
  if (predictionRaces.length === 0) return "";

  const lines = [`${group.venue}｜${formatDateLabel(group.date)}｜予想まとめ`];
  lines.push("");
  predictionRaces.forEach((race) => {
    lines.push(`■ ${group.venue} ${race.raceNumber}R`);
    lines.push(getReviewPredictionExportText(race));
    lines.push("", ...buildReviewStoredPredictionEvidence(race), "");
  });
  return lines.join("\n").trim();
}

function findReviewFeedRace(
  feed: PredictionTodayFeed | null | undefined,
  race: VenueReviewRace,
): PredictionRaceItem | undefined {
  if (!feed || feed.date !== race.date) return undefined;

  const venue = (feed.venues ?? []).find((item) => normalizeVenueName(item.venue) === normalizeVenueName(race.venue));
  return venue?.races?.find((item) => item.raceNo === race.raceNumber);
}

// Export provenance separately from official-result readiness and formal settlement.
export function buildResultCopy(
  group: VenueReviewGroup,
  reviewWeatherActualMap: ReviewWeatherActualMap = {},
  latestFeed?: PredictionTodayFeed | null,
  referenceRecords: readonly PredictionReferenceRecord[] = [],
  referenceReadError = false,
) {
  const latestReference=new Map<number,PredictionReferenceRecord>();
  for(const record of selectPredictionReferenceRecords(referenceRecords,group.date,group.venue)){
    const previous=latestReference.get(record.raceNumber);
    if(!previous||Date.parse(record.savedAt)>=Date.parse(previous.savedAt))latestReference.set(record.raceNumber,record);
  }
  const referenceComparison=getReferenceCardCounts(group,referenceRecords,group.races.filter(r=>r.hasPrediction).map(r=>r.raceNumber)).raceComparisons;
  const savedScope=(race:VenueReviewRace)=>{
    if(race.hasPrediction)return {label:race.performance.classification.purchaseDecision==="hold"?"正式HOLD・通常保存原本あり・正式成績外":"通常予想保存済み",referenceOnly:false};
    const record=latestReference.get(race.raceNumber);
    if(record)return {label:parseKeirinCanonicalPredictionBlock(record.raw).holdStatus?"正式HOLD・参考原本保存済み・正式成績外":"参考原本保存済み・正式成績外",referenceOnly:true};
    return {label:referenceReadError?"参考保管領域読取不能・保存状態未確認":"予想未保存",referenceOnly:false};
  };
  const resultRaces = [...group.races].sort((a,b)=>a.raceNumber-b.raceNumber);
  if (resultRaces.length === 0) return "";

  const raceNumbers = resultRaces.map((race) => race.raceNumber);
  const targetRaceLabel = raceNumbers.length > 0
    ? raceNumbers.map((raceNumber) => `${raceNumber}R`).join(", ")
    : "対象なし";
  const lines = [
    "====================",
    "【Review結果まとめ】",
    `対象日: ${group.date || "未取得"}`,
    `対象会場: ${group.venue || "未取得"}`,
    `対象R: ${targetRaceLabel}`,
    `結果資料収録R: ${resultRaces.filter(race=>isReviewResultMaterialReady(race)).length}/${resultRaces.length}（精算適格とは別）`,
    ...group.races.filter(race => isOfficialResultOnHold(race.feedRace))
      .map(race => `保留R: ${race.raceNumber}R ${OFFICIAL_CONFLICT_HOLD_LABEL}（精算・的中判定対象外）`),
    "用途: summary作成用",
    "fake補完禁止: 素材にない結果・登録番号・source情報は未取得のまま扱う",
    "====================",
    "",
  ];

  resultRaces.forEach((race) => {
    const scope=savedScope(race);
    const scopeLine="予想保存区分: "+scope.label;
    const conflict=getReviewConflictMaterial(race.feedRace);
    if(conflict){
      lines.push("====================",`【${race.raceNumber}R】`,"【結果判定】",`日付: ${race.date}`,`会場: ${race.venue}`,`R: ${race.raceNumber}R`,
        scopeLine,"結果確定ステータス: 公式結果資料あり／公式差分・精算保留","最終判定: 精算・的中判定保留","3連単照合キー: 判定保留","投資・払戻・収支・回収率: 未判定",
        "【公式結果の変更証拠】",`conflictId: ${conflict.conflictId}`,`変更項目: ${conflict.changedFields.join(", ")}`,`初回検知: ${conflict.firstDetectedAt}`,`最終観測: ${conflict.lastObservedAt}`,`evidenceSha256: ${conflict.evidenceSha256}`,
        "下記は公式取得値の更新候補と旧版。正式採用未承認・精算対象外。");
      const observationLines=(observation:ReviewConflictObservation)=>{
        const rows=getReviewFinishOrderRows(observation);
        const out=[`公式更新時刻: ${observation.officialUpdatedAt||"未取得"}`,"【実際の結果】",
          `着順: ${getReviewResultOrderLabel(observation)}`,
          ...[1,2,3].map(rank=>`${rank}着: ${rows.filter(row=>row.place===String(rank)).map(row=>row.carNo+" "+row.name).join(" / ")||"未取得"}`),
          `決まり手: ${observation.result?.kimarite||"未取得"}`,`2着決まり手: ${observation.result?.secondKimarite||"未取得"}`,
          `S/H/B: ${observation.result?.sLeaderCarNo||"未取得"}/${observation.result?.hLeaderCarNo||"未取得"}/${observation.result?.bLeaderCarNo||"未取得"}`,
          "【全着順】",...buildReviewFullResultLines(observation),"【払戻】",...buildReviewPayoutLines(observation)];
        for(const [key,rows] of Object.entries(observation.rawPayouts??{})){
          out.push("公式払戻原文("+key+"): "+rows.map(row=>[row.combination||"組なし",row.payoutDisplay??row.payoutYen??"未取得",row.popularity==null?"人気未取得":row.popularity+"人気"].join(" / ")).join(" ; "));
        }
        out.push("【天気・風 / WEATHER ACTUAL】",...buildReviewWeatherLines(observation,undefined,observation.result?.weatherActual),
          "【source】","source名: KEIRIN.JP","source取得日時: 個別取得時刻未取得",`公式結果スナップショット取得完了: ${observation.result?.sourceFetchedAt||"未取得"}`,"source種別: official","精算適格: false");
        return out;
      };
      lines.push("■最新公式取得候補（採用保留）",...observationLines(conflict.candidate));
      lines.push("■以前の公式取得値（履歴）",...observationLines(conflict.previous).map(line=>"旧版 | "+line));
      lines.push("====================","");
      return;
    }
    if(!isResultReviewReady(race)) {
      lines.push("====================",`【${race.raceNumber}R】`,"【結果判定】",`日付: ${race.date}`,`会場: ${race.venue}`,`R: ${race.raceNumber}R`,
        scopeLine,"結果確定ステータス: "+getReviewResultStatusLabel(race.feedRace),"最終判定: 結果未取得／精算保留","3連単照合キー: 未取得","投資・払戻・収支・回収率: 未判定",
        "【実際の結果】","着順: 未取得","【全着順】","全着順: 未取得","【払戻】","3連単: 未取得","2車単: 未取得",
        "【天気・風 / WEATHER ACTUAL】","実気象: 未取得","【source】","結果source: 未確認",`保留理由: ${race.feedRace?.resultNote||getReviewResultStatusLabel(race.feedRace)}`,"====================","");
      return;
    }
    const resolvedMetrics = race.performance;
    const resultOrder = getResultOrder(race.resultRecord, race.feedRace);
    const hitStatus = resolvedMetrics.status;
    const refund = resolvedMetrics.refund;
    const investment = refund ? "通常集計対象外（購入無効）" : formatYen(resolvedMetrics.actualInvestment);
    const payout = refund ? "通常集計対象外（返還は別記）" : formatYen(resolvedMetrics.actualPayout);
    const profit = refund ? "通常集計対象外" : formatProfit(resolvedMetrics.actualProfit);
    const roi = refund ? "対象外（購入無効）" : formatRate(resolvedMetrics.actualRoi);
    const kimarite = getKimarite(race.resultRecord, race.feedRace);
    const secondKimarite = getSecondKimarite(race.feedRace);
    const sbText = getSBMarkText(race.feedRace);
    const raceWeatherKey = buildReviewRaceResultSnapshotKey(race.date, race.venue, race.raceNumber);
    const raceWeatherActual =
      race.resultRecord?.weatherActual ??
      race.feedRace?.result?.weatherActual ??
      reviewWeatherActualMap[raceWeatherKey];    
    const latestFeedRace = findReviewFeedRace(latestFeed, race);
    const finalOddsReference = resolveReviewFinalOddsReference(latestFeedRace, race.feedRace);
    const resultStatusLabel = getReviewResultStatusLabel(race.feedRace);
    const resultOrderLabel = getReviewResultOrderLabel(race.feedRace, resultOrder);
    const deadHeat=simulationOfficial(race.feedRace).winningCombinations;
    const hitStatusLabel = refund ? getReviewRefundLabel(resolvedMetrics) : race.feedRace?.result?.reviewSettlementEligible === false && !deadHeat ? "公式結果あり・購入／影目照合保留" : !race.hasPrediction
      ? scope.referenceOnly ? scope.label+"／通常精算対象外" : referenceReadError ? "保存状態未確認／的中・収支未判定" : "予想未保存 / 的中・収支未判定"
      : isReviewAllRefundRace(race.feedRace)
      ? REVIEW_ALL_REFUND_HIT_LABEL
      : resolvedMetrics.classification.purchaseDecision === "hold" ? "予想保留・通常精算対象外"
      : resolvedMetrics.classification.warnings.includes("manual-investment-skip-conflict") || resolvedMetrics.classification.warnings.some(w=>w.startsWith("settlement-")) ? "購入記録・公式結果・時点の確認待ち／精算保留"
      : hitStatus === "purchase-hit"
        ? "買い目的中（記録ベース・実投票未確認）"
        : hitStatus === "shadow-hit"
          ? "影目のみHIT"
                          : resolvedMetrics.classification.explicitSkip
            ? "SKIP / 購入なし"
          : hitStatus === "miss"
            ? "不的中"
            : hitStatus === "unknown"
              ? "購入/影目分類なし"
              : "結果待ち";
    const matchedTickets = resolvedMetrics.matchedPurchaseTickets.length?resolvedMetrics.matchedPurchaseTickets:resolvedMetrics.matchedShadowTickets;
    const hitBetTypeLabel = isReviewAllRefundRace(race.feedRace) ? "対象外（購入無効）" : [...new Set(matchedTickets.map(t=>t.betType))].join(" / ")||"--";
    const hitCombinationLabel = isReviewAllRefundRace(race.feedRace) ? "対象外（着順照合なし）" : matchedTickets.map(t=>t.combination).join(" / ")||"--";
    const finishRows = getReviewFinishOrderRows(race.feedRace);
    const topResultLabel = (rank: number) => {
      if (refund) return "該当なし（レース中止）";
      const entries = finishRows.filter((entry) => entry.place === String(rank));
      if (!entries.length) return race.feedRace?.result?.status === "confirmed" && finishRows.length
        ? "該当なし（公式着順）" : "未取得";
      return entries.map((entry) => {
        const rider = race.feedRace?.riders?.find((item) => String(item.carNo ?? "") === String(entry.carNo ?? ""));
        return `${entry.carNo ?? "未取得"} ${cleanReviewRiderName(entry.name || rider?.fullName || rider?.name)}`;
      }).join(" / ");
    };
    const officialResultSource =
      race.feedRace?.result?.officialResultSource
      ?? race.feedRace?.officialResultSource;
    const sourceName =
      race.feedRace?.result?.sourceName
      ?? race.feedRace?.sourceName;
    const sourceType =
      race.feedRace?.result?.sourceType
      ?? race.feedRace?.sourceType;
    const sourceFetchedAt =
      race.feedRace?.result?.sourceFetchedAt
      ?? race.feedRace?.sourceFetchedAt;

    lines.push("====================");
    lines.push(`【${race.raceNumber}R】`);
    lines.push("【結果判定】");
    lines.push(`日付: ${race.date || "未取得"}`);
    lines.push(`会場: ${race.venue || "未取得"}`);
    lines.push(`R: ${race.raceNumber}R`);
    lines.push(`race_id: ${race.resultRecord?.raceId || "未取得"}`);
    lines.push(`レース名: ${race.feedRace?.title ?? group.title ?? "未取得"}`);
    lines.push(`発走: ${race.feedRace?.time ?? "未取得"}`);
    lines.push(scopeLine);
    lines.push("結果確定ステータス: " + resultStatusLabel);
    lines.push(`最終判定: ${hitStatusLabel}`);
    lines.push("的中券種: " + hitBetTypeLabel);
    lines.push("的中組み合わせ: " + hitCombinationLabel);
    lines.push("3連単照合キー: " + (isReviewAllRefundRace(race.feedRace) ? REVIEW_ALL_REFUND_TEXT : resultOrderLabel));
    lines.push(`投資: ${investment}`);
    lines.push(`払戻: ${payout}`);
    lines.push(`収支: ${profit}`);
    lines.push(`回収率: ${roi}`);
    if (refund) {
      lines.push(`記録済み投資額（履歴）: ${formatYen(refund.recordedInvestmentYen)}`);
      lines.push(`予想の購入予定額（実購入未確認）: ${formatYen(refund.plannedInvestmentYen)}`);
      lines.push(`返還額: ${refund.status === "confirmed" ? formatYen(refund.refundAmountYen) : "未確認・精算保留"}`);
      lines.push(`返還後の正味収支: ${refund.status === "confirmed" ? "0円（購入・全額返還確認済み）" : "精算保留"}`);
    }
    lines.push(`購入/影目分類source: ${resolvedMetrics.classification.source}`);
    lines.push("投資・払戻・収支の記載は記録ベースであり実投票の証拠ではない。影目・数値比較は加算しない。");
    lines.push("数値比較結果（Web参考）: "+(race.numericPerformance?.status??"not-recorded"));
    if(scope.referenceOnly){
      const matches=referenceComparison.get(race.raceNumber);
      const comparisonLabel=(value:boolean|null|undefined)=>value===true?"一致":value===false?"不一致":"判定保留／候補なし";
      lines.push("参考原本照合（正式成績外・金額加算なし）: 本線="+comparisonLabel(matches?.main)+" / 別展開="+comparisonLabel(matches?.alternate)+" / 数値="+comparisonLabel(matches?.numeric));
    }
    if(race.numericPerformance?.status==="hit") {
      const top=reviewRefundObject(race.predictionJson?.numericComparison)?.top;
      const actual=race.feedRace?.result?.payout3tan?.combination;
      const winning=deadHeat??(actual?[actual]:[]);
      const indices=Array.isArray(top)?top.flatMap((row,index)=>winning.some(combo=>reviewRefundObject(row)?.combination===combo)?[index+1]:[]):[];
      lines.push("数値比較の一致順位（Web参考）: "+(indices.length?indices.join(" / "):"未取得"));
    }
    if (resolvedMetrics.shadowOnlyHit) {
      lines.push(`影目参考払戻（実収支対象外）: ${formatYen(resolvedMetrics.shadowReferencePayout)}`);
    }
    lines.push("");

    lines.push("【実際の結果】");
    lines.push(`着順: ${resultOrderLabel}`);
    if (race.feedRace?.result?.reviewSettlementEligible === false) lines.push("公式順位・選手状態および全成立組は下記の全着順・払戻を参照。単一組への変換禁止。");
    lines.push(`1着: ${topResultLabel(1)}`);
    lines.push(`2着: ${topResultLabel(2)}`);
    lines.push(`3着: ${topResultLabel(3)}`);
    lines.push(`決まり手: ${kimarite}`);
    lines.push(`1着の決まり手: ${kimarite}`);
    lines.push(`2着の決まり手: ${secondKimarite || "未取得"}`);
    lines.push(`S/H/B/SB: ${sbText || "未取得"}`);
    lines.push("");

    lines.push("【全着順】");
    buildReviewFullResultLines(race.feedRace).forEach((line) => lines.push(line));
    lines.push("");

    lines.push("【払戻】");
    buildReviewPayoutLines(race.feedRace).forEach((line) => lines.push(line));
    lines.push("");

    lines.push("【天気・風 / WEATHER ACTUAL】");
    buildReviewWeatherLines(
      race.feedRace,
      race.resultRecord,
      raceWeatherActual
    ).forEach((line) => lines.push(line));
    lines.push("");

    lines.push("【source】");
    lines.push(`source名: ${sourceName || "未取得"}`);
    lines.push(`source取得日時: ${sourceFetchedAt || "未取得"}`);
    lines.push(`source種別: ${sourceType || "unknown"}`);
    lines.push(`official source: ${officialResultSource || "未取得"}`);
    lines.push(`公式結果一覧URL: ${race.feedRace?.officialResultListUrl || "未取得"}`);
    lines.push(`精算適格: ${deadHeat||race.feedRace?.result?.reviewSettlementEligible === true ? "true" : race.feedRace?.result?.reviewSettlementEligible === false ? "false" : "未確認"}`);
    if(deadHeat)lines.push("精算方式: 同着・全公式成立組照合（単一組への変換なし）");
    lines.push("");

    lines.push("【最終オッズ参考】");
    buildReviewFinalOddsLines(finalOddsReference).forEach((line) => lines.push(line));
    lines.push("");

    if (race.resultRecord?.memo?.trim()) {
      lines.push("【結果メモ】");
      lines.push(race.resultRecord.memo.trim());
      lines.push("");
    }

    lines.push("====================");
    lines.push("");
  });

  return lines.join("\n").trim();
}

async function copyText(value: string) {
  const text = value.trim();
  if (!text) throw new Error("empty-copy");
  await navigator.clipboard.writeText(text);
}

function downloadTextFile(filename: string, text: string) {
  if (typeof window === "undefined") return;

  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");

  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  window.URL.revokeObjectURL(url);
}

function StatCard({ label, value, sub }: { label: string; value: string; sub: string }) {
  const valueFontSize = Array.from(value).length >= 13 ? "18px" : Array.from(value).length >= 9 ? "20px" : "24px";
  return (
    <article
      style={{
        borderRadius: "22px",
        border: "1px solid rgba(223, 210, 245, 0.96)",
        background: "linear-gradient(180deg, rgba(255,255,255,0.98) 0%, rgba(247,242,252,0.98) 100%)",
        boxShadow: "0 16px 34px rgba(40, 32, 76, 0.06)",
        padding: "13px 14px",
        minHeight: "96px",
        overflow: "hidden",
      }}
    >
      <div style={{ fontSize: "10px", fontWeight: 900, letterSpacing: "0.18em", color: "#9475d3", marginBottom: "6px" }}>{label}</div>
      <div style={{ minWidth: 0, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: valueFontSize, fontWeight: 900, fontVariantNumeric: "tabular-nums", color: "#0f172a", marginBottom: "4px", lineHeight: 1.06, letterSpacing: 0 }}>{value}</div>
      <div style={{ fontSize: "12px", lineHeight: 1.7, color: "#687385", overflowWrap: "anywhere" }}>{sub}</div>
    </article>
  );
}

function SummaryChip({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{
        borderRadius: "18px",
        border: "1px solid rgba(226, 216, 242, 0.95)",
        background: "linear-gradient(180deg, rgba(255,255,255,0.96) 0%, rgba(248,244,252,0.92) 100%)",
        boxShadow: "inset 0 1px 0 rgba(255,255,255,0.65)",
        padding: "10px 12px",
      }}
    >
      <div style={{ fontSize: "10px", fontWeight: 900, letterSpacing: "0.18em", color: "#9a7ad9", marginBottom: "6px" }}>{label}</div>
      <div style={{ fontSize: "13px", fontWeight: 800, color: "#111827", lineHeight: 1.6 }}>{value}</div>
    </div>
  );
}

function ReviewSimulationMetrics({summary,tone,compact=false,reference=false}:{summary:ReviewSimulationSummary;tone:"shadow"|"numeric";compact?:boolean;reference?:boolean}){
 const label=tone==="shadow"?"影目":"数値";
 const prefix=reference?"参考"+label:label;
 const empty=summary.pending||summary.payoutPending?"未確定":"対象外";
 const money=(value:number)=>summary.settled?formatYen(value):empty;
 const sub="1組100円・仮想";
 return <div aria-label={prefix+"仮想成績"} style={{display:"grid",gridTemplateColumns:compact?"repeat(2,minmax(0,1fr))":"repeat(auto-fit,minmax(min(100%, 116px),1fr))",gap:compact?"6px":"8px",minWidth:0}}>
  {!compact&&<><ReviewVenueMetric tone={tone} label={prefix+"予想R"} value={summary.predicted+"R"} sub="候補保存済みR" />
  <ReviewVenueMetric tone={tone} label={prefix+"結果確定R"} value={summary.settled+"R"} sub={summary.pending+"R 結果待ち / "+summary.payoutPending+"R 払戻待ち / "+summary.excluded+"R 対象外"} /></>}
  <ReviewVenueMetric compact={compact} tone={tone} label={prefix+"的中"} value={summary.settled?summary.hit+"/"+summary.settled+"R":empty} sub="仮想精算可能R" />
  <ReviewVenueMetric compact={compact} tone={tone} label={prefix+"仮想投資"} value={money(summary.investment)} sub={sub} />
  <ReviewVenueMetric compact={compact} tone={tone} label={prefix+"仮想払戻"} value={money(summary.payout)} sub={sub} />
  <ReviewVenueMetric compact={compact} tone={tone} label={prefix+"仮想収支"} value={summary.settled?formatProfit(summary.profit):empty} sub={sub} />
  <ReviewVenueMetric compact={compact} tone={tone} label={prefix+"的中率"} value={formatRate(summary.hitRate)} sub="仮想精算可能R母数" />
  <ReviewVenueMetric compact={compact} tone={tone} label={prefix+"仮想回収率"} value={formatRate(summary.roi)} sub="仮想払戻 ÷ 仮想投資" />
 </div>;
}

function ReviewVenueMetric({ label, value, sub, tone, compact = false }: { label: string; value: string; sub?: string; tone?: "purchase" | "shadow" | "numeric"; compact?: boolean }) {
  const valueFontSize = getReviewMetricValueFontSize(value);
  const palette = tone === "purchase" ? {border:"#bbdfcc",background:"#f0faf4",text:"#166534"} : tone === "shadow" ? {border:"#e1d2f5",background:"#faf5ff",text:"#6d28d9"} : tone === "numeric" ? {border:"#bfd8fa",background:"#f3f8ff",text:"#234b83"} : undefined;
  return (
    <div
      style={{
        borderRadius: "18px",
        border: "1px solid " + (palette?.border ?? "rgba(225, 214, 242, 0.96)"),
        background: palette?.background ?? "linear-gradient(180deg, rgba(255,255,255,0.95) 0%, rgba(247,242,252,0.94) 100%)",
        boxShadow: compact ? "none" : "0 10px 24px rgba(27, 33, 52, 0.04)",
        padding: compact ? "8px 9px" : "12px 8px 11px",
        minHeight: compact ? "72px" : "88px",
        minWidth: 0,
        maxWidth: "100%",
        boxSizing: "border-box",
        overflowWrap: "anywhere",
      }}
    >
      <div style={{ fontSize: "10px", fontWeight: 900, letterSpacing: "0.04em", color: palette?.text ?? "#7962a6", marginBottom: compact ? "4px" : "7px" }}>{label}</div>
      <div
        data-review-metric-value={label}
        style={{
          minWidth: 0,
          maxWidth: "100%",
          overflowWrap: "anywhere",
          whiteSpace: "normal",
          fontSize: valueFontSize,
          fontWeight: 900,
          fontVariantNumeric: "tabular-nums",
          color: "#111827",
          lineHeight: 1.3,
          letterSpacing: 0,
        }}
      >
        {value}
      </div>
      {sub ? <div style={{ marginTop: "7px", minWidth: 0, fontSize: "10px", lineHeight: 1.45, color: "#6d7687" }}>{sub}</div> : null}
    </div>
  );
}

export default function ReviewPage() {
  const [operationalToday, setOperationalToday] = useState(() => getJstOperationalDate());
  useEffect(() => {
    let timer: number | undefined;
    const refreshDay = () => {
      window.clearTimeout(timer);
      const now = new Date();
      setOperationalToday(getJstOperationalDate(now));
      timer = window.setTimeout(refreshDay, Math.max(1, nextJstRetentionBoundary(now) - now.getTime()));
    };
    refreshDay();
    window.addEventListener("focus", refreshDay);
    document.addEventListener("visibilitychange", refreshDay);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", refreshDay);
      document.removeEventListener("visibilitychange", refreshDay);
    };
  }, []);
  const yesterdayReviewDate = shiftReviewIsoDateByDays(operationalToday, -1);
  const [localSlotMap, setLocalSlotMap] = useState<Record<string, PredictionSlotRecord>>({});
  const [publicSlotMap, setPublicSlotMap] = useState<Record<string, PredictionSlotRecord>>({});
  const [resultMap, setResultMap] = useState<Record<string, PredictionResultRecord>>({});
  const [todayFeed, setTodayFeed] = useState<PredictionTodayFeed | null>(null);
  const [historicalOfficialFeed, setHistoricalOfficialFeed] = useState<PredictionTodayFeed | null>(null);
  const [raceResultSnapshotMap, setRaceResultSnapshotMap] = useState<ReviewRaceResultSnapshotMap>({});
  const [reviewWeatherActualMap, setReviewWeatherActualMap] = useState<ReviewWeatherActualMap>({});
  const [reviewFileIndexItems, setReviewFileIndexItems] = useState<ReviewFileIndexItem[]>([]);
  const [reviewSourceFileGroups, setReviewFileGroups] = useState<ReviewFileVenueGroup[]>([]);
  const [reviewFileLoadStatus, setReviewFileLoadStatus] = useState<"idle" | "loading" | "ready">("idle");
  const [venueCardMode, setVenueCardMode] = useState<"purchase"|"shadow"|"numeric">("purchase");
  const [venueCardScope, setVenueCardScope] = useState<"normal"|"reference">("normal");
  const [venueQuery, setVenueQuery] = useState("");
  const [playerQuery, setPlayerQuery] = useState("");
  const [keywordQuery, setKeywordQuery] = useState("");
  const [selectedVenueName, setSelectedVenueName] = useState("");
  const venueCardsRef = useRef<HTMLElement>(null);
  const exportMaterialRef = useRef<HTMLElement>(null);
  const scrollToReviewSection = (section: HTMLElement | null) => {
    if (!section) return;
    section.focus({ preventScroll: true });
    section.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  };
  const openVenueExport = (venue: string) => {
    setSelectedVenueName(venue);
    setCopyStatus("");
    requestAnimationFrame(() => scrollToReviewSection(exportMaterialRef.current));
  };
  const [copyStatus, setCopyStatus] = useState("");
  // Daily workbench: no navigation to expired operational dates.
  const selectedDate = operationalToday;
  const [referenceArchiveState, setReferenceArchive] = useState<{date:string;records:PredictionReferenceRecord[];error:boolean}>({date:"",records:[],error:false});
  const referenceArchive = useMemo(() => referenceArchiveState.date === selectedDate
    ? referenceArchiveState : {date:selectedDate,records:[],error:false},[referenceArchiveState,selectedDate]);
  useEffect(()=>{
    const refresh=()=>{
      try { setReferenceArchive({date:selectedDate,records:readPredictionReferenceArchive(predictionWorkReadSource()).filter(r=>r.date===selectedDate),error:false}); }
      catch { setReferenceArchive({date:selectedDate,records:[],error:true}); }
    };
    refresh();
    window.addEventListener("storage",refresh);
    window.addEventListener("focus",refresh);
    window.addEventListener("kurari:prediction-slots-updated",refresh);
    return ()=>{window.removeEventListener("storage",refresh);window.removeEventListener("focus",refresh);window.removeEventListener("kurari:prediction-slots-updated",refresh);};
  },[selectedDate]);
  const referenceArchiveText = () => buildPredictionReferenceArchiveText(referenceArchive.records,selectedDate);
  const isExportDateCurrent = () => selectedDate === getJstOperationalDate();
  const isTodaySelected = selectedDate === operationalToday;
  const isYesterdaySelected = selectedDate === yesterdayReviewDate;
  const selectedFeed = isTodaySelected && todayFeed?.date === selectedDate
    ? todayFeed
    : (historicalOfficialFeed?.date === selectedDate ? historicalOfficialFeed : null);
  const isLocalReviewSelected = isTodaySelected || isYesterdaySelected || historicalOfficialFeed?.date === selectedDate || referenceArchive.records.some(r=>r.date===selectedDate);
  const reviewModeLabel = isLocalReviewSelected
    ? (isTodaySelected ? "TODAY REVIEW" : isYesterdaySelected ? "YESTERDAY REVIEW" : "HISTORICAL REVIEW")
    : "FILE REVIEW";
  const workbenchLabel = isLocalReviewSelected
    ? (isTodaySelected ? "LIVE WORKBENCH" : isYesterdaySelected ? "YESTERDAY WORKBENCH" : "HISTORICAL WORKBENCH")
    : "FILE ARCHIVE";
  const slotMap = useMemo(
    () => {
      const merged = mergeReviewPredictionSlots(publicSlotMap, localSlotMap);
      return typeof window === "undefined" ? merged : visiblePredictionRecords(merged, predictionWorkReadSource());
    },
    [localSlotMap, publicSlotMap],
  );
  const reviewFileGroups = useMemo(() => reviewSourceFileGroups.filter(group=>group.date===selectedDate).map(group => filterClearedReviewFilePrediction(group,slotMap)),[reviewSourceFileGroups,slotMap,selectedDate]);

  useEffect(() => {
    setLocalSlotMap(loadPredictionSlots());
    setResultMap(loadPredictionResults());
    setRaceResultSnapshotMap(loadReviewRaceResultSnapshots());

    const handleStorage = () => {
  setOperationalToday(getJstOperationalDate());
  setLocalSlotMap(loadPredictionSlots());
  setResultMap(loadPredictionResults());
  setRaceResultSnapshotMap(loadReviewRaceResultSnapshots());
};

    window.addEventListener("storage", handleStorage);
    window.addEventListener("kurari:prediction-slots-updated", handleStorage);
    window.addEventListener(PREDICTION_RETENTION_EVENT,handleStorage);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("kurari:prediction-slots-updated", handleStorage);
      window.removeEventListener(PREDICTION_RETENTION_EVENT,handleStorage);
    };
  }, []);

  useEffect(() => {
    if (!isTodaySelected) return;
    let active = true;
    const refresh = async () => {
      const [feedResult, predictionsResult] = await Promise.allSettled([
        fetchReviewTodayFeed("no-store"),
        fetchReviewSavedPredictions("no-store"),
      ]);
      if (!active) return;
      if (feedResult.status === "fulfilled") setTodayFeed(feedResult.value);
      if (predictionsResult.status === "fulfilled") setPublicSlotMap(predictionsResult.value);
    };
    const handleFocus = () => void refresh();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    void refresh();
    const intervalId = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [isTodaySelected,selectedDate]);

  useEffect(() => {
    let active = true;
    void fetchReviewOfficialResults(selectedDate)
      .then((feed) => { if (active) setHistoricalOfficialFeed(feed); })
      .catch(() => { if (active) setHistoricalOfficialFeed(null); });
    return () => { active = false; };
  }, [selectedDate]);

  useEffect(() => {
    let cancelled = false;

    fetch(REVIEW_FILE_INDEX_URL, { cache: "no-cache" })
      .then((response) => {
        if (!response.ok) throw new Error(`review-file-index-${response.status}`);
        return response.json() as Promise<ReviewFileIndex>;
      })
      .then((payload) => {
        if (cancelled) return;
        const items = Array.isArray(payload?.items)
          ? payload.items
              .map((item) => normalizeReviewFileIndexItem(item))
              .filter((item): item is ReviewFileIndexItem => item !== null)
              .sort((a, b) => `${a.date}:${a.venue}`.localeCompare(`${b.date}:${b.venue}`, "ja"))
          : [];
        setReviewFileIndexItems(items);
      })
      .catch(() => {
        if (!cancelled) setReviewFileIndexItems([]);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isTodaySelected) return;
  if (!todayFeed?.date || !todayFeed.venues?.length) return;

  setRaceResultSnapshotMap((current) => {
    const next: ReviewRaceResultSnapshotMap = { ...current };

    todayFeed.venues.forEach((venue) => {
      venue.races?.forEach((race) => {
        const hasUsefulResultData =
          Boolean(race.title) ||
          Boolean(race.time) ||
          Boolean(race.result) ||
          Boolean(race.resultTop3?.length) ||
          Boolean(race.payouts?.length) ||
          Boolean(race.oddsPreview?.length) ||
          Boolean(race.oddsTrifecta?.length);

        if (!hasUsefulResultData) return;

        const key = buildReviewRaceResultSnapshotKey(todayFeed.date, venue.venue, race.raceNo);
        const existing = next[key];

        next[key] =
          mergeReviewRaceWithSnapshot(
            compactReviewRaceResultSnapshot(race),
            existing,
          ) ?? compactReviewRaceResultSnapshot(race);
      });
    });

    return saveReviewRaceResultSnapshots(next);
  });
}, [isTodaySelected, todayFeed]);

  useEffect(() => {
    if (!copyStatus) return;
    const timer = window.setTimeout(() => setCopyStatus(""), 1800);
    return () => window.clearTimeout(timer);
  }, [copyStatus]);

  const venueGroups = useMemo(
  () =>
    buildVenueGroups(
      selectedDate,
      slotMap,
      resultMap,
      selectedFeed,
      raceResultSnapshotMap,
      reviewFileGroups,
      referenceArchive.records,
    ),
  [selectedDate, slotMap, resultMap, selectedFeed, raceResultSnapshotMap, reviewFileGroups, referenceArchive.records],
);

  useEffect(() => {
    const targets = reviewFileIndexItems.filter((item) => item.date === selectedDate);

    if (targets.length === 0) {
      setReviewFileGroups([]);
      setReviewFileLoadStatus("ready");
      return;
    }

    let cancelled = false;
    setReviewFileLoadStatus("loading");

    Promise.all(
      targets.map(async (item) => ({
        ...item,
        predictionText: await fetchReviewTextFile(item.predictionFile),
        resultText: await fetchReviewTextFile(item.resultFile),
        summaryText: await fetchReviewTextFile(item.summaryFile),
      }))
    )
      .then((groups) => {
        if (cancelled) return;

        const visibleGroups = groups
          .filter((group) =>
            Boolean(
              group.predictionText.trim() ||
              group.resultText.trim() ||
              group.summaryText.trim()
            )
          )
          .sort((a, b) => a.venue.localeCompare(b.venue, "ja"));

        setReviewFileGroups(visibleGroups);
        setReviewFileLoadStatus("ready");
      })
      .catch(() => {
        if (cancelled) return;
        setReviewFileGroups([]);
        setReviewFileLoadStatus("ready");
      });

    return () => {
      cancelled = true;
    };
  }, [reviewFileIndexItems, selectedDate]);

  useEffect(() => {
    if (venueGroups.length === 0) return;

    let cancelled = false;

    const targets = venueGroups.flatMap((group) =>
      group.races
        .map((race) => {
          const key = buildReviewRaceResultSnapshotKey(race.date, race.venue, race.raceNumber);
          const alreadyHasWeather =
            hasReviewWeatherActual(race.resultRecord?.weatherActual) ||
            hasReviewWeatherActual(race.feedRace?.result?.weatherActual) ||
            hasReviewWeatherActual(reviewWeatherActualMap[key]);

          if (alreadyHasWeather) return null;
          // Only auto-fill outdoor model weather when the actual venue identity is resolved.
          const feedVenue = selectedFeed?.date === race.date ? selectedFeed.venues.find(item => normalizeVenueName(item.venue) === normalizeVenueName(race.venue)) : undefined;
          if (!feedVenue || resolvePhysicalBank(feedVenue, race.date).weatherApplicability !== "OUTDOOR") return null;
          if (!race.feedRace?.time) return null;

          return {
            key,
            venue: race.venue,
            date: race.date,
            time: race.feedRace?.time,
          };
        })
        .filter(
          (item): item is {
            key: string;
            venue: string;
            date: string;
            time: string;
          } => item !== null
        )
    );

    if (targets.length === 0) return;

    Promise.allSettled(
      targets.map(async (target) => {
        const weather = await fetchPredictionVenueWeather(target.venue, {
          isoDate: target.date,
          raceTime: target.time,
        });

        return {
          key: target.key,
          weatherActual: convertReviewWeatherToActual(weather),
        };
      })
    ).then((results) => {
      if (cancelled) return;

      const fulfilled = results
        .filter(
          (
            result
          ): result is PromiseFulfilledResult<{
            key: string;
            weatherActual: PredictionRaceResultWeatherActual;
          }> => result.status === "fulfilled"
        )
        .map((result) => result.value);

      if (fulfilled.length === 0) return;

      setReviewWeatherActualMap((current) => {
        const next = { ...current };
        fulfilled.forEach((item) => {
          if (!hasReviewWeatherActual(next[item.key])) {
            next[item.key] = item.weatherActual;
          }
        });
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [reviewWeatherActualMap, venueGroups, selectedFeed]);

  const filteredVenueGroups = useMemo(() => {
    const venueNeedle = venueQuery.trim();
    const playerNeedle = playerQuery.trim();
    const keywordNeedle = keywordQuery.trim();

    return venueGroups.filter((group) => {
      if (venueNeedle && !group.venue.includes(venueNeedle)) return false;
      const joinedPrediction = group.races.map((race) => race.predictionText).join("\n");
      const joinedResultMemo = group.races.map((race) => race.resultRecord?.memo ?? "").join("\n");
      const haystack = `${group.venue}\n${group.title ?? ""}\n${joinedPrediction}\n${joinedResultMemo}`;
      if (playerNeedle && !haystack.includes(playerNeedle)) return false;
      if (keywordNeedle && !haystack.includes(keywordNeedle)) return false;
      return true;
    });
  }, [keywordQuery, playerQuery, venueGroups, venueQuery]);

  const filteredReviewFileGroups = useMemo(() => {
    const venueNeedle = venueQuery.trim();
    const playerNeedle = playerQuery.trim();
    const keywordNeedle = keywordQuery.trim();

    return reviewFileGroups.filter((group) => {
      if (venueNeedle && !group.venue.includes(venueNeedle)) return false;
      const haystack = `${group.venue}\n${group.predictionText}\n${group.resultText}`;
      if (playerNeedle && !haystack.includes(playerNeedle)) return false;
      if (keywordNeedle && !haystack.includes(keywordNeedle)) return false;
      return true;
    });
  }, [keywordQuery, playerQuery, reviewFileGroups, venueQuery]);

  const sortedVenueGroupsForCards = useMemo(
  () => [...filteredVenueGroups].sort(sortReviewVenueGroupsForCards),
  [filteredVenueGroups],
);

  useEffect(() => {
    const targetGroups = isLocalReviewSelected ? filteredVenueGroups.map((group) => group.venue) : filteredReviewFileGroups.map((group) => group.venue);

    if (targetGroups.length === 0) {
      setSelectedVenueName("");
      return;
    }
    if (!selectedVenueName || !targetGroups.includes(selectedVenueName)) {
      const preferredVenue = isLocalReviewSelected
        ? filteredVenueGroups.find((group) => group.performance.predictionRaceCount > 0)?.venue
        : undefined;
      setSelectedVenueName(preferredVenue ?? targetGroups[0]);
    }
  }, [filteredReviewFileGroups, filteredVenueGroups, isLocalReviewSelected, selectedVenueName]);

  const selectedVenueGroup = useMemo(
    () => filteredVenueGroups.find((group) => group.venue === selectedVenueName) ?? filteredVenueGroups[0] ?? null,
    [filteredVenueGroups, selectedVenueName],
  );

  const selectedReviewFileGroup = useMemo(
    () => {
      const matched = filteredReviewFileGroups.find(
        (group) => normalizeVenueName(group.venue) === normalizeVenueName(selectedVenueName),
      );
      if (matched) return matched;
      return isLocalReviewSelected ? null : filteredReviewFileGroups[0] ?? null;
    },
    [filteredReviewFileGroups, isLocalReviewSelected, selectedVenueName],
  );

  const selectedFileFallbackVenueGroup = useMemo(
    () => {
      const targetVenue = selectedReviewFileGroup?.venue ?? selectedVenueName;
      if (!targetVenue) return null;
      return filteredVenueGroups.find((group) => normalizeVenueName(group.venue) === normalizeVenueName(targetVenue)) ?? null;
    },
    [filteredVenueGroups, selectedReviewFileGroup?.venue, selectedVenueName],
  );

  const selectedDisplayVenueName = isLocalReviewSelected
    ? selectedVenueGroup?.venue
    : selectedReviewFileGroup?.venue;
  const selectedDisplayVenueSlug = isLocalReviewSelected
    ? selectedVenueGroup?.venueSlug
    : getReviewVenueSlugFromSourceFiles(
        selectedReviewFileGroup?.predictionFile,
        selectedReviewFileGroup?.resultFile,
        selectedReviewFileGroup?.summaryFile,
      );

  const selectedReferenceRecords = useMemo(()=>selectedDisplayVenueName ? selectPredictionReferenceRecords(referenceArchive.records,selectedDate,selectedDisplayVenueName) : [],[referenceArchive.records,selectedDate,selectedDisplayVenueName]);
  const selectedPredictionCopy = useMemo(
    () => {
      const fileCopy=selectedReviewFileGroup?.predictionText??"";
      if(!selectedDisplayVenueName)return fileCopy;
      const sourceGroup=isLocalReviewSelected?selectedVenueGroup:selectedFileFallbackVenueGroup;
      const byRace=new Map(parseReviewCopySections(fileCopy).filter(section=>isPredictionTextReady(section.text)).map(section=>[section.raceNumber,section.text]));
      if(isLocalReviewSelected&&sourceGroup)for(const race of sourceGroup.races){
        if(isPredictionReviewReady(race))byRace.set(race.raceNumber,getReviewPredictionExportText(race)+"\n\n"+buildReviewStoredPredictionEvidence(race).join("\n"));
      }
      const merged=mergePredictionAnalysisSections([...byRace].map(([raceNumber,text])=>({raceNumber,text})),selectedReferenceRecords,selectedDate,selectedDisplayVenueName);
      if(!merged.length)return fileCopy;
      return [`${selectedDisplayVenueName}｜${formatDateLabel(selectedDate)}｜予想まとめ`,"",...merged.flatMap(section=>[`■ ${selectedDisplayVenueName} ${section.raceNumber}R`,section.text,""])].join("\n").trimEnd();
    },
    [isLocalReviewSelected,selectedReviewFileGroup,selectedVenueGroup,selectedFileFallbackVenueGroup,selectedReferenceRecords,selectedDisplayVenueName,selectedDate],
  );
  const selectedResultCopy = useMemo(
    () => {
      if (isLocalReviewSelected) {
        const structuredCopy = selectedVenueGroup
          ? buildResultCopy(selectedVenueGroup, reviewWeatherActualMap, selectedFeed, selectedReferenceRecords, referenceArchive.error)
          : "";
        const fileCopy = selectedReviewFileGroup?.resultText ?? "";
        return structuredCopy || fileCopy;
      }

      const fileResultText = selectedReviewFileGroup?.resultText ?? "";
      if (fileResultText.trim()) return fileResultText;

      return selectedFileFallbackVenueGroup
        ? buildResultCopy(
            selectedFileFallbackVenueGroup,
            reviewWeatherActualMap,
            selectedFeed,
            selectedReferenceRecords,
            referenceArchive.error,
          )
        : fileResultText;
    },
    [isLocalReviewSelected, reviewWeatherActualMap, selectedFileFallbackVenueGroup, selectedReviewFileGroup, selectedVenueGroup, selectedFeed, selectedReferenceRecords, referenceArchive.error],
  );

  const selectedReviewReadiness = useMemo(() => {
    const sourceGroup = isLocalReviewSelected ? selectedVenueGroup : selectedFileFallbackVenueGroup;
    const sourceRaces = sourceGroup?.races ?? [];
    const predictionSections = parseReviewCopySections(selectedReviewFileGroup?.predictionText ?? "");
    const resultSections = parseReviewCopySections(selectedReviewFileGroup?.resultText ?? "");
    const targetVenue = selectedDisplayVenueName ?? sourceGroup?.venue;
    const feedVenue = selectedFeed && targetVenue
      ? selectedFeed.venues.find((venue) => normalizeVenueName(venue.venue) === normalizeVenueName(targetVenue))
      : undefined;
    const savedResultRecords = targetVenue
      ? Object.values(resultMap).filter(
          (record) =>
            record.date === selectedDate &&
            normalizeVenueName(record.venue) === normalizeVenueName(targetVenue),
        )
      : [];
    const targetRaceNumbers = new Set<number>();

    sourceRaces.forEach((race) => targetRaceNumbers.add(race.raceNumber));
    feedVenue?.races?.forEach((race) => targetRaceNumbers.add(race.raceNo));
    savedResultRecords.forEach((record) => targetRaceNumbers.add(record.raceNumber));
    predictionSections.forEach((section) => targetRaceNumbers.add(section.raceNumber));
    resultSections.forEach((section) => targetRaceNumbers.add(section.raceNumber));
    selectedReferenceRecords.forEach(record=>targetRaceNumbers.add(record.raceNumber));

    const predictionSectionMap = new Map(
      predictionSections.map((section) => [section.raceNumber, section.text]),
    );
    const resultSectionMap = new Map(
      resultSections.map((section) => [section.raceNumber, section.text]),
    );
    const racesByNumber = new Map(sourceRaces.map((race) => [race.raceNumber, race]));
    const feedRacesByNumber = new Map((feedVenue?.races ?? []).map((race) => [race.raceNo, race]));
    const resultRecordsByNumber = new Map(
      [...savedResultRecords]
        .sort((a, b) => (a.savedAt ?? "").localeCompare(b.savedAt ?? ""))
        .map((record) => [record.raceNumber, record]),
    );
    const raceNumbers = [...targetRaceNumbers].sort((a, b) => a - b);
    const predictionMissingRaceNumbers: number[] = [];
    const resultMissingRaceNumbers: number[] = [];
    const predictionRaceNumbers: number[] = [];
    const resultRaceNumbers: number[] = [];
    let predictionReadyCount = 0;
    let resultReadyCount = 0;
    const resultConflictRaceNumbers:number[]=[];

    raceNumbers.forEach((raceNumber) => {
      const sourceRace = racesByNumber.get(raceNumber);
      const latestFeedRace = feedRacesByNumber.get(raceNumber);
      const savedResultRecord = resultRecordsByNumber.get(raceNumber);
      const race = sourceRace
        ? {
            ...sourceRace,
            feedRace: mergeReviewRaceWithSnapshot(latestFeedRace, sourceRace.feedRace),
            resultRecord: savedResultRecord ?? sourceRace.resultRecord,
          }
        : targetVenue
          ? {
              venue: targetVenue,
              date: selectedDate,
              raceNumber,
              raceKey: `readiness:${selectedDate}:${normalizeVenueName(targetVenue)}:${raceNumber}`,
              predictionText: "",
              hasPrediction: false,
              predictionSummary: "",
              feedRace: latestFeedRace,
              resultRecord: savedResultRecord,
              performance: resolveReviewRacePerformance(undefined, savedResultRecord, latestFeedRace),
            }
          : undefined;

      if (isPredictionReviewReady(race, predictionSectionMap.get(raceNumber))) {
        predictionReadyCount += 1;
        predictionRaceNumbers.push(raceNumber);
      } else {
        predictionMissingRaceNumbers.push(raceNumber);
      }

      if(getReviewConflictMaterial(race?.feedRace))resultConflictRaceNumbers.push(raceNumber);
      if (isReviewResultMaterialReady(race, resultSectionMap.get(raceNumber))) {
        resultReadyCount += 1;
        resultRaceNumbers.push(raceNumber);
      } else {
        resultMissingRaceNumbers.push(raceNumber);
      }
    });

    const savedCoverage=getPredictionSavedCoverage(raceNumbers,predictionRaceNumbers,selectedReferenceRecords);
    const comparison = compareReviewRaceReadiness(raceNumbers, savedCoverage.savedRaceNumbers, resultRaceNumbers);
    return {
      totalRaceCount: raceNumbers.length,
      savedCoverage,
      predictionReadyCount,
      resultReadyCount,
      predictionMissingRaceNumbers,
      resultMissingRaceNumbers,
      resultConflictRaceNumbers,
      predictionRaceNumbers: comparison.predictionRaceNumbers,
      resultRaceNumbers: comparison.resultRaceNumbers,
      predictionOnlyRaceNumbers: comparison.predictionOnlyRaceNumbers,
      resultOnlyRaceNumbers: comparison.resultOnlyRaceNumbers,
      raceNumbersMatch: comparison.raceNumbersMatch,
    };
  }, [
    isLocalReviewSelected,
    resultMap,
    selectedDate,
    selectedDisplayVenueName,
    selectedFileFallbackVenueGroup,
    selectedReviewFileGroup,
    selectedVenueGroup,
    selectedFeed,
    selectedReferenceRecords,
  ]);

  // Use the same venue/date/R union and original priority as the unified export.
  // These are display-only labels; reference matches never enter formal metrics.
  const selectedRaceStatusChips=useMemo(()=>{
    const group=isLocalReviewSelected?selectedVenueGroup:selectedFileFallbackVenueGroup;
    const coverage=selectedReviewReadiness.savedCoverage;
    const comparisons=group?getReferenceCardCounts(group,selectedReferenceRecords,coverage.normalRaceNumbers).raceComparisons:new Map<number,{main:boolean|null;alternate:boolean|null;numeric:boolean|null;complete:boolean;hasCandidates:boolean}>();
    return coverage.targetRaceNumbers.map(n=>{
      const race=group?.races.find(r=>r.raceNumber===n);
      const ref=coverage.referenceOnlyRaceNumbers.includes(n);
      const saved=coverage.savedRaceNumbers.includes(n);
      const resultReady=selectedReviewReadiness.resultRaceNumbers.includes(n);
      const m=comparisons.get(n);
      const neutral=(label:string)=>({label,color:"#687080",background:"rgba(119,128,145,0.07)",border:"rgba(119,128,145,0.2)"});
      const purple=(label:string)=>({label,color:"#6b4bb7",background:"rgba(123,91,227,0.11)",border:"rgba(123,91,227,0.28)"});
      const green=(label:string)=>({label,color:"#166b4f",background:"rgba(38,153,106,0.11)",border:"rgba(38,153,106,0.3)"});
      const red=(label:string)=>({label,color:"#a24646",background:"rgba(194,82,82,0.09)",border:"rgba(194,82,82,0.24)"});
      const presentation=isOfficialResultOnHold(race?.feedRace)?neutral(getReviewConflictMaterial(race?.feedRace)?"結果資料あり・精算保留":OFFICIAL_CONFLICT_HOLD_LABEL)
        : isReviewAllRefundRace(race?.feedRace)&&race?neutral(getReviewRefundLabel(race.performance))
        : hasUnverifiedReviewRefund(race?.feedRace)?neutral("返還情報未照合・精算保留")
        : !saved?neutral("予想未保存")
        : ref
          ? !resultReady?neutral("参考予想・結果待ち")
            : !m?neutral("参考予想・照合保留")
            : m.main===true?green("参考本線HIT")
            : m.alternate===true?purple("参考別展開HIT")
            : m.complete&&m.hasCandidates?red("参考予想・不的中")
            : m.complete?neutral("参考候補なし")
            : neutral("参考候補・判定不能")
        : !race?.hasPrediction?neutral("予想保存済み・照合保留")
        : race.performance.classification.purchaseDecision==="hold"?neutral("予想保留")
        : (race.performance.classification.warnings.includes("manual-investment-skip-conflict")||race.performance.classification.warnings.some(w=>w.startsWith("settlement-")))?neutral("購入記録・公式結果・時点の確認待ち／精算保留")
        : race.performance.status==="purchase-hit"?green("買い目HIT")
        : race.performance.status==="shadow-hit"?purple("影目のみHIT")
        : race.performance.classification.explicitSkip?purple("SKIP / 購入なし")
        : race.performance.status==="miss"?red("不的中")
        : race.performance.status==="unknown"?neutral("分類不明")
        : neutral("結果待ち");
      return {raceNumber:n,presentation,warning:race?.performance.classification.warnings.join(", ")??""};
    });
  },[isLocalReviewSelected,selectedVenueGroup,selectedFileFallbackVenueGroup,selectedReviewReadiness,selectedReferenceRecords]);

  const todaySummary = useMemo(() => {
    const groups = venueGroups;
    const performance = aggregateReviewPerformance(groups.flatMap((group) => group.races));
    const refundCount = groups.flatMap(group => group.races).filter(race => race.hasPrediction && isReviewAllRefundRace(race.feedRace)).length;
    const numeric = aggregateNumericReview(groups.flatMap(group=>group.races));
    const simulation=getReviewSimulations(groups.flatMap(group=>group.races));
    const predicted=groups.flatMap(group=>group.races).filter(r=>r.hasPrediction);
    const purchasePending=predicted.filter(r=>r.performance.status==="pending"&&r.performance.classification.status==="classified"&&!r.performance.classification.explicitSkip&&r.performance.classification.purchaseTickets.length>0&&!isReviewAllRefundRace(r.feedRace)&&r.feedRace?.raceOperationStatus!=="cancelled").length;
    const skipSettled=predicted.filter(r=>r.performance.status!=="pending"&&r.performance.classification.status==="classified"&&r.performance.classification.explicitSkip).length;
    const plannedPurchase = plannedPurchaseTotals(groups.flatMap(group=>group.races));
    const coverage = groups.map(group=>getVenuePredictionCoverage(group,reviewFileGroups.find(file=>file.date===group.date&&normalizeVenueName(file.venue)===normalizeVenueName(group.venue)),referenceArchive.records));
    const savedPredictionRaceCount = coverage.reduce((sum,c)=>sum+c.savedRaceNumbers.length,0);
    const normalSavedRaceCount = coverage.reduce((sum,c)=>sum+c.normalRaceNumbers.length,0);
    const referenceOnlyRaceCount = coverage.reduce((sum,c)=>sum+c.referenceOnlyRaceNumbers.length,0);
    return { plannedPurchase,purchasePending,skipSettled,venueCount: groups.length, raceCount: groups.reduce((sum, group) => sum + group.races.length, 0), refundCount, ...performance, numeric,simulation,savedPredictionRaceCount,normalSavedRaceCount,referenceOnlyRaceCount };
  }, [venueGroups,reviewFileGroups,referenceArchive.records]);

  const reviewFileSummary = useMemo(() => {
    const fileCount = reviewFileGroups.reduce((sum, group) => {
      let count = sum;
      if (group.predictionFile) count += 1;
      if (group.resultFile) count += 1;
      if (group.summaryFile) count += 1;
      return count;
    }, 0);

    const loadedTextCount = reviewFileGroups.reduce((sum, group) => {
      let count = sum;
      if (group.predictionText.trim()) count += 1;
      if (group.resultText.trim()) count += 1;
      if (group.summaryText.trim()) count += 1;
      return count;
    }, 0);

    return {
      venueCount: reviewFileGroups.length,
      fileCount,
      loadedTextCount,
    };
  }, [reviewFileGroups]);

  const workbenchResultReadyCount = useMemo(
    () => venueGroups.reduce(
      (total, group) => total + group.races.filter((race) => isReviewResultMaterialReady(race)).length,
      0,
    ),
    [venueGroups],
  );
  const heroTone =
    venueColorMap[selectedDisplayVenueName ?? ""] ?? {
      border: "#d8c9f5",
      chip: "rgba(126, 91, 227, 0.12)",
      text: "#6a43c3",
      accent: "#7b5be3",
    };

  return (
    <div
      style={{
        minHeight: "100vh",
        color: "#111827",
        backgroundColor: "#f6fbff",
        backgroundImage: `
          linear-gradient(180deg, rgba(255,255,255,0.18) 0%, rgba(255,246,251,0.30) 44%, rgba(246,251,255,0.54) 100%),
          url("${REVIEW_PAGE_BACKGROUND_URL}")
        `,
        backgroundSize: "cover",
        backgroundPosition: "center top",
        backgroundRepeat: "no-repeat",
        backgroundAttachment: "fixed",
      }}
    >
<SiteHeader activeKey="review" />


      <main style={{ width: "100%", maxWidth: PAGE_MAX_WIDTH, margin: "0 auto", padding: "18px 24px 96px", boxSizing: "border-box" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))", gap: "22px", alignItems: "stretch", marginBottom: "22px" }}>
          <article
            style={{
              borderRadius: "36px",
              border: `1px solid ${heroTone.border}`,
              background: "linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(252,246,252,0.98) 42%, rgba(243,247,255,0.98) 100%)",
              boxShadow: "0 28px 54px rgba(17,24,39,0.07)",
              padding: "28px 30px",
              position: "relative",
              overflow: "hidden",
            }}
          >
            <div
              aria-hidden="true"
              style={{
                position: "absolute",
                inset: "auto -80px -120px auto",
                width: "300px",
                height: "300px",
                borderRadius: "999px",
                background: "radial-gradient(circle, rgba(198,177,250,0.22) 0%, rgba(198,177,250,0) 72%)",
                pointerEvents: "none",
              }}
            />
            <div style={{ fontSize: "11px", letterSpacing: "0.24em", fontWeight: 900, color: "#9a7ad9", marginBottom: "14px" }}>
              {reviewModeLabel}
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))",
                alignItems: "stretch",
                gap: "24px",
                marginBottom: "6px",
                position: "relative",
              }}
            >
              <div style={{ minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "flex-start", gap: "16px", paddingTop: "4px" }}>
                <div>
                  <h1 style={{ margin: 0, fontSize: "40px", lineHeight: 1.08, fontWeight: 900, color: "#111827", marginBottom: "16px", letterSpacing: "-0.05em" }}>
                    {workbenchLabel}
                  </h1>
                  <div style={{ marginBottom: "10px", fontSize: "14px", fontWeight: 900, color: "#6f52b2" }}>
                    対象日: {selectedDate.replaceAll("-", "/")}
                    <span style={{ marginLeft: "8px", fontSize: "11px", fontWeight: 700, color: "#8b8495" }}>JST 2:00切替</span>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", marginBottom: "10px" }}>
                    <span style={{fontSize:"12px",color:"#6d7687"}}>当日専用・午前2時に前日分の表示を終了します。</span>
                  </div>
                  <p style={{ margin: 0, maxWidth: "560px", fontSize: "15px", lineHeight: 1.95, color: "#5f6676" }}>
                    {isTodaySelected
                      ? "今日予想した会場を、見やすいカードで振り返る"
                      : isYesterdaySelected
                        ? "昨日予想した会場を、朝に振り返る"
                        : "保存ファイルがある会場を、見やすいカードで振り返る"}
                  </p>
                </div>

                <div style={{ display: "grid", gap: "12px" }}>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
                    <span style={{ borderRadius: "999px", border: "1px solid rgba(231, 220, 242, 0.95)", background: "rgba(255,255,255,0.82)", color: "#6f5bb0", padding: "8px 12px", fontSize: "11px", fontWeight: 900, letterSpacing: "0.12em" }}>
                      {isTodaySelected ? "TODAY MODE" : isYesterdaySelected ? "YESTERDAY MODE" : "FILE MODE"}
                    </span>
                    <span style={{ borderRadius: "999px", border: `1px solid ${heroTone.border}`, background: heroTone.chip, color: heroTone.text, padding: "8px 12px", fontSize: "11px", fontWeight: 900, letterSpacing: "0.12em" }}>
                      {isTodaySelected ? "LOCAL STORAGE + TODAY FEED + REVIEW FILES" : isYesterdaySelected ? "REVIEW FILES + SUMMARY" : "INDEX JSON + TXT + SUMMARY"}
                    </span>
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "12px", marginTop: "260px" }}>
                  <StatCard label="OPERATION DAY" value={formatDateShort(selectedDate)} sub={isTodaySelected ? "本日のレビュー対象日" : isYesterdaySelected ? "昨日のレビュー対象日" : "表示中の保存レビュー日付"} />
                  <StatCard label="TARGETS" value={isLocalReviewSelected ? `${todaySummary.venueCount}会場 / 予想${todaySummary.savedPredictionRaceCount}R` : `${reviewFileSummary.venueCount}会場`} sub={isTodaySelected ? "public Johnson・local保存・当日フィードを統合" : isYesterdaySelected ? "昨日の予想素材・スナップショット・保存ファイルから構成" : "index.json に登録された会場ファイルを表示"} />
                  <StatCard label="PERFORMANCE" value={isLocalReviewSelected ? `${todaySummary.purchaseHitCount}的中 / ${todaySummary.purchasedSettledRaceCount}購入R` : `${reviewFileSummary.loadedTextCount}件読込`} sub={isLocalReviewSelected ? "明示SKIPを除く購入済み確定R" : `登録ファイル ${reviewFileSummary.fileCount}件`} />
                  <StatCard label="MODE" value={isLocalReviewSelected ? "MERGED SOURCES" : "TXT / FETCH"} sub={isTodaySelected ? "localStorage・today.generated.json・review TXTを統合" : isYesterdaySelected ? "review TXT・summaryを参照" : "過去レビューは localStorage に保存しません"} />
                </div>
              </div>

              <div
                style={{
                  borderRadius: "0px",
                  border: "none",
                  background: "transparent",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  minHeight: "600px",
                  maxHeight: "600px",
                  padding: "0px",
                  minWidth: 0,
                  overflow: "visible",
                }}
              >
                <div
                  aria-hidden="true"
                  style={{
                    position: "relative",
                    width: "100%",
                    height: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    overflow: "hidden",
                    borderRadius: "26px",
                    background: "radial-gradient(circle at 18% 18%, rgba(243, 232, 255, 0.95) 0%, rgba(248, 244, 252, 0.72) 38%, rgba(255,255,255,0) 72%), radial-gradient(circle at 82% 24%, rgba(255, 233, 241, 0.86) 0%, rgba(255,255,255,0) 54%), linear-gradient(180deg, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0.02) 100%)",
                    pointerEvents: "none",
                  }}
                >
<img
  src={toPublicPath("/review-page/review-page-hero-kurari-charigon-thinking.png")}
  alt=""
  style={{
    width: "min(900px, 108%)",
    maxHeight: "500px",
    objectFit: "contain",
    objectPosition: "center bottom",
    filter: "drop-shadow(0 24px 28px rgba(122, 103, 184, 0.16))",
    transform: "translateY(10px)",
  }}
/>
                </div>
              </div>
            </div>
          </article>

          <article
            style={{
              borderRadius: "32px",
              border: "1px solid rgba(223, 209, 244, 0.98)",
              background: "linear-gradient(180deg, rgba(255,255,255,0.98) 0%, rgba(247,242,252,0.98) 56%, rgba(255,248,250,0.98) 100%)",
              boxShadow: "0 24px 48px rgba(32, 30, 67, 0.06)",
              padding: "20px",
              position: "relative",
              overflow: "hidden",
            }}
          >
            <div
              aria-hidden="true"
              style={{
                position: "absolute",
                top: "-48px",
                right: "-52px",
                width: "170px",
                height: "170px",
                borderRadius: "999px",
                background: "radial-gradient(circle, rgba(209,189,250,0.24) 0%, rgba(209,189,250,0) 74%)",
                pointerEvents: "none",
              }}
            />
            <div style={{ marginBottom: "16px" }}>
              <div style={{ fontSize: "10px", fontWeight: 900, letterSpacing: "0.18em", color: "#9a7ad9", marginBottom: "8px" }}>REVIEW WORKBENCH</div>
              <div style={{ fontSize: "26px", fontWeight: 900, color: "#101828" }}>今日の結果整理</div>
              <div style={{ marginTop: "8px", fontSize: "12px", lineHeight: 1.75, color: "#6b7280" }}>
                summary作成に使う結果素材を整理・コピーします。
              </div>
            </div>

            <div style={{ fontSize: "11px", fontWeight: 900, letterSpacing: "0.12em", color: "#8065bd", marginBottom: "10px" }}>今日のレビュー状況</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(132px, 1fr))", gap: "9px", marginBottom: "16px" }}>
              {[
                { label: "対象日", value: formatDateLabel(selectedDate) },
                { label: "読込モード", value: "MERGED SOURCES" },
                { label: "対象会場", value: `${todaySummary.venueCount}会場` },
                { label: "対象R", value: `${todaySummary.raceCount}R` },
                { label: "予想R（全保存）", value: `${todaySummary.savedPredictionRaceCount}R` },
                { label: "通常原本R", value: `${todaySummary.normalSavedRaceCount}R` },
                { label: "参考のみR", value: `${todaySummary.referenceOnlyRaceCount}R` },
                { label: "結果R", value: `${workbenchResultReadyCount}R` },
                { label: "購入対象R", value: `${todaySummary.purchasedSettledRaceCount}R` },
                { label: "分類不明R", value: `${todaySummary.unknownCount}R` },
              ].map((item) => (
                <div key={item.label} style={{ borderRadius: "17px", border: "1px solid rgba(225,216,240,0.95)", background: "rgba(255,255,255,0.9)", padding: "11px 12px", minWidth: 0 }}>
                  <div style={{ fontSize: "9px", fontWeight: 900, letterSpacing: "0.1em", color: "#9384ae", marginBottom: "5px" }}>{item.label}</div>
                  <div style={{ fontSize: "13px", fontWeight: 900, color: "#172033", lineHeight: 1.45, overflowWrap: "anywhere" }}>{item.value}</div>
                </div>
              ))}
            </div>

            <div style={{ display: "grid", gap: "10px" }}>
              <div style={{ borderRadius: "20px", border: "1px solid rgba(213,201,239,0.92)", background: "linear-gradient(135deg, rgba(250,247,255,0.96) 0%, rgba(247,250,255,0.96) 100%)", padding: "14px" }}>
                <div style={{ fontSize: "11px", fontWeight: 900, color: "#6f52b2", marginBottom: "8px" }}>コピー素材</div>
                <div style={{ fontSize: "12px", lineHeight: 1.8, color: "#5f6676" }}>
                  予想・結果まとめコピー / TXT保存 / R対応確認
                  <br />
                  払戻・全着順・上がり・着差・決まり手・天気・source情報を保持
                </div>
              </div>
              <div style={{ borderRadius: "20px", border: "1px solid rgba(231,211,222,0.92)", background: "rgba(255,250,252,0.92)", padding: "14px" }}>
                <div style={{ fontSize: "11px", fontWeight: 900, color: "#a44f76", marginBottom: "8px" }}>保護ルール</div>
                <div style={{ fontSize: "12px", lineHeight: 1.8, color: "#685e67" }}>
                  過去レビュー日付フォルダは削除禁止
                  <br />
                  public/data/reviews/** は保護対象
                  <br />
                  fake補完禁止 / source不明は unknown・未取得のまま扱う
                </div>
              </div>
              <div style={{ borderRadius: "16px", background: "rgba(244,240,252,0.72)", padding: "10px 12px", fontSize: "10px", fontWeight: 800, lineHeight: 1.6, color: "#76658f" }}>
                FILE ARCHIVE / INDEX JSON + TXT + SUMMARY の読み込み機能は維持
              </div>
            </div>
          </article>
        </div>

        {isLocalReviewSelected ? (
          <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))", gap: "14px", marginBottom: "24px", alignItems:"stretch" }}>
            <article style={{ borderRadius: "30px", border: "1px solid rgba(211,228,220,0.95)", background: "linear-gradient(145deg, rgba(250,255,252,0.98), rgba(246,250,255,0.98))", padding: "22px", boxShadow: "0 18px 38px rgba(20,45,38,0.05)" }}>
              <div style={{ marginBottom: "16px" }}>
                <div style={{ fontSize: "10px", fontWeight: 900, letterSpacing: "0.18em", color: "#27815f", marginBottom: "6px" }}>PERFORMANCE</div>
                <div style={{ fontSize: "24px", fontWeight: 900, color: "#12261f" }}>実購入成績</div>
                <div style={{ marginTop: "6px", fontSize: "11px", lineHeight: 1.6, color: "#65766f" }}>購入分類が確認できた結果確定Rのみ収支集計。結果待ちの予定購入額は含みません。保存予想に基づく集計であり、実投票の証明ではありません。</div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 116px), 1fr))", gap: "8px" }}>
                <ReviewVenueMetric label="通常予想R" value={`${todaySummary.predictionRaceCount}R`} sub="成績集計側・参考原本除外" />
                <ReviewVenueMetric label="結果確定R" value={`${todaySummary.settledRaceCount}R`} sub={todaySummary.refundCount ? `${todaySummary.pendingCount - todaySummary.refundCount}R 結果待ち / ${todaySummary.refundCount}R 中止・全返還（通常集計対象外）` : `${todaySummary.pendingCount}R 結果待ち`} />
                <ReviewVenueMetric label="実購入的中" value={`${todaySummary.purchaseHitCount}/${todaySummary.purchasedSettledRaceCount}R`} sub="SKIP除外" />
                <ReviewVenueMetric label="実投資" value={todaySummary.purchasedSettledRaceCount > 0 ? formatYen(todaySummary.actualInvestment) : todaySummary.plannedPurchase.investment > 0 ? formatYen(todaySummary.plannedPurchase.investment) : "--"} sub={todaySummary.purchasedSettledRaceCount > 0 ? `確定分のみ／予定総額 ${formatYen(todaySummary.plannedPurchase.investment)}` : todaySummary.plannedPurchase.investment > 0 ? `予定額・結果待ち ${todaySummary.plannedPurchase.raceCount}R` : "購入済み確定分のみ"} />
                <ReviewVenueMetric label="実払戻" value={todaySummary.purchasedSettledRaceCount > 0 ? formatYen(todaySummary.actualPayout) : "--"} sub="購入HITのみ" />
                <ReviewVenueMetric label="実収支" value={todaySummary.purchasedSettledRaceCount > 0 ? formatProfit(todaySummary.actualProfit) : "--"} sub="影目・SKIPを除外" />
                <ReviewVenueMetric label="実的中率" value={formatRate(todaySummary.actualHitRate)} sub="購入済み確定R母数" />
                <ReviewVenueMetric label="実回収率" value={formatRate(todaySummary.actualRoi)} sub="実払戻 ÷ 実投資" />
              </div>
              <div aria-label="購入集計の内訳" style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:"10px",marginTop:"8px"}}>
                <ReviewVenueMetric label="購入不的中" value={`${todaySummary.purchasedSettledRaceCount-todaySummary.purchaseHitCount}R`} sub="購入対象・確定R" />
                <ReviewVenueMetric label="購入結果・精算待ち" value={`${todaySummary.purchasePending}R`} sub="中止・全返還を除く" />
                <ReviewVenueMetric label="見送り・確定" value={`${todaySummary.skipSettled}R`} sub="通常SKIP・購入集計外" />
                <ReviewVenueMetric label="購入分類不明" value={`${todaySummary.unknownCount}R`} sub="結果確定・収支集計外" />
              </div>
            </article>

            <article style={{ borderRadius: "30px", border: "1px solid rgba(216,205,244,0.96)", background: "linear-gradient(145deg, rgba(251,248,255,0.98), rgba(246,249,255,0.98))", padding: "22px", boxShadow: "0 18px 38px rgba(50,35,95,0.05)" }}>
              <div style={{ marginBottom: "16px" }}>
                <div style={{ fontSize: "10px", fontWeight: 900, letterSpacing: "0.18em", color: "#7959c7", marginBottom: "6px" }}>SHADOW ANALYSIS</div>
                <div style={{ fontSize: "24px", fontWeight: 900, color: "#251b42" }}>影目の効果</div>
                <div style={{ marginTop: "6px", fontSize: "11px", lineHeight: 1.6, color: "#736a83" }}>事前適格・検証済みの影目全組を1組100円で仮想精算。通常C/SKIPの影目も対象。実投資・実払戻・実収支には加えません。</div>
              </div>
              <ReviewSimulationMetrics tone="shadow" summary={todaySummary.simulation.shadow} />
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "10px",marginTop:"8px" }}>
                <ReviewVenueMetric label="影目のみHIT" value={`${todaySummary.shadowHitCount}R`} sub="参考捕捉" />
                <ReviewVenueMetric label="購入＋影目捕捉" value={`${todaySummary.capturedHitCount}R`} sub="実的中と影目HIT" />
                <ReviewVenueMetric label="影目込み捕捉率" value={formatRate(todaySummary.shadowCoverageRate)} sub="分類済確定R母数" />
                <ReviewVenueMetric label="分類不明" value={`${todaySummary.unknownCount}R`} sub="収支集計対象外" />
              </div>
            </article>
            <article aria-label="数値予想成績" style={{minWidth:0,borderRadius:"30px",border:"1px solid #bfd8fa",background:"linear-gradient(145deg,#f5faff,#f4f7ff)",padding:"22px",boxShadow:"0 18px 38px rgba(35,75,131,0.05)"}}>
              <div style={{marginBottom:"16px"}}>
                <div style={{fontSize:"10px",fontWeight:900,letterSpacing:"0.18em",color:"#3464a5",marginBottom:"6px"}}>NUMERIC COMPARISON</div>
                <div style={{fontSize:"24px",fontWeight:900,color:"#234b83"}}>数値予想成績</div>
                <div style={{marginTop:"6px",fontSize:"11px",lineHeight:1.6,color:"#526a88"}}>PL_SCORE・非購入。保存済み上位10組を1組100円で仮想精算。未記録・保留・非適格は対象外。実購入と独立。</div>
              </div>
              <ReviewSimulationMetrics tone="numeric" summary={todaySummary.simulation.numeric} />
              <div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:"10px",marginTop:"8px"}}>
                <ReviewVenueMetric label="数値一致" value={`${todaySummary.numeric.hit}/${todaySummary.numeric.evaluated}R`} sub="評価可能な確定R" />
                <ReviewVenueMetric label="数値一致率" value={formatRate(todaySummary.numeric.hitRate)} sub="上位10組の一致率" />
                <ReviewVenueMetric label="不一致" value={`${todaySummary.numeric.miss}R`} sub="評価済みのみ" />
                <ReviewVenueMetric label="結果確認待ち" value={`${todaySummary.numeric.pending}R`} sub="公式結果・照合待ち" />
              </div>
              <div style={{marginTop:"10px",fontSize:"11px",color:"#526a88",lineHeight:1.6,overflowWrap:"anywhere"}}>未記録 {todaySummary.numeric["not-recorded"]}R ／ 素材未取得・不整合 {todaySummary.numeric.unavailable}R ／ 評価対象外 {todaySummary.numeric.excluded}R。実購入・影目とは母数が異なる場合があります。</div>
            </article>
          </section>
        ) : null}

        <section
          style={{
            borderRadius: "34px",
            border: "1px solid rgba(229,221,241,0.92)",
            background: "linear-gradient(180deg, rgba(252,249,255,0.96) 0%, rgba(246,249,255,0.96) 100%)",
            boxShadow: "0 24px 46px rgba(20, 28, 44, 0.05)",
            padding: "26px",
            marginBottom: "24px",
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: "20px", marginBottom: "18px" }}>
            <div>
              <div style={{ fontSize: "10px", fontWeight: 900, letterSpacing: "0.18em", color: "#9a7ad9", marginBottom: "8px" }}>SEARCH & FILTER</div>
              <h2 style={{ margin: 0, fontSize: "30px", fontWeight: 900, color: "#101828" }}>{isLocalReviewSelected ? "レビュー対象の会場とメモを絞り込む" : "保存ファイルの会場と文面を絞り込む"}</h2>
            </div>
            <div style={{ fontSize: "12px", color: "#6d7687", lineHeight: 1.7, textAlign: "right" }}>
              <div>{isLocalReviewSelected ? "予想素材・当日フィード・保存レビューTXTを対象に、" : "選択日付の保存レビューTXTだけを対象に、"}</div>
              <div>{isLocalReviewSelected ? "会場カードとコピー素材を切り替えます。" : "会場カードと表示テキストを切り替えます。"}</div>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: "14px" }}>
            <label style={{ display: "grid", gap: "8px" }}>
              <span style={{ fontSize: "11px", fontWeight: 900, letterSpacing: "0.14em", color: "#8f72ca" }}>会場検索</span>
              <input value={venueQuery} onChange={(event) => setVenueQuery(event.target.value)} placeholder="例：別府 / 熊本 / 豊橋" style={{ borderRadius: "18px", border: "1px solid rgba(224,216,238,0.92)", padding: "16px 18px", fontSize: "14px", outline: "none", background: "rgba(255,255,255,0.95)" }} />
            </label>
            <label style={{ display: "grid", gap: "8px" }}>
              <span style={{ fontSize: "11px", fontWeight: 900, letterSpacing: "0.14em", color: "#8f72ca" }}>選手検索</span>
              <input value={playerQuery} onChange={(event) => setPlayerQuery(event.target.value)} placeholder="例：荒川 / 中川 / 室井" style={{ borderRadius: "18px", border: "1px solid rgba(224,216,238,0.92)", padding: "16px 18px", fontSize: "14px", outline: "none", background: "rgba(255,255,255,0.95)" }} />
            </label>
            <label style={{ display: "grid", gap: "8px" }}>
              <span style={{ fontSize: "11px", fontWeight: 900, letterSpacing: "0.14em", color: "#8f72ca" }}>キーワード</span>
              <input value={keywordQuery} onChange={(event) => setKeywordQuery(event.target.value)} placeholder="例：差し / 横風 / 3着荒れ / ガールズ" style={{ borderRadius: "18px", border: "1px solid rgba(224,216,238,0.92)", padding: "16px 18px", fontSize: "14px", outline: "none", background: "rgba(255,255,255,0.95)" }} />
            </label>
          </div>
        </section>

        <section ref={venueCardsRef} id="review-venue-cards" tabIndex={-1} aria-label="会場カード一覧" style={{ marginBottom: "24px", scrollMarginTop: "100px", outline: "none" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "20px", marginBottom: "16px" }}>
            <div>
              <div style={{ fontSize: "10px", fontWeight: 900, letterSpacing: "0.18em", color: "#9a7ad9", marginBottom: "8px" }}>VENUE REVIEW CARDS</div>
              <h2 style={{ margin: 0, fontSize: "30px", fontWeight: 900, color: "#101828" }}>{isTodaySelected ? "今日予想した会場を、見やすいカードで振り返る" : isYesterdaySelected ? "昨日予想した会場を、朝に振り返る" : "保存ファイルがある会場を、見やすいカードで振り返る"}</h2>
            </div>
            <div style={{ fontSize: "12px", color: "#6d7687", lineHeight: 1.7, textAlign: "right" }}>
              <div>会場カードを押すと、その会場のエクスポート素材へ移動します。</div>
              <div>コピー・TXT保存後は、最下部からカード一覧に戻れます。</div>
            </div>
          </div>

{isLocalReviewSelected&&(
  <div aria-label="会場カード表示切替" style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:"10px 18px",marginBottom:"16px"}}>
    <div role="group" aria-label="全会場の予想方式" style={{display:"flex",flexWrap:"wrap",gap:"6px",padding:"5px",borderRadius:"16px",background:"rgba(255,255,255,0.95)",border:"1px solid #e1d8f2"}}>
      {([{key:"purchase",label:"買い目",color:"#166534",bg:"#e1f3e8"},{key:"shadow",label:"影目",color:"#6d28d9",bg:"#eee6fc"},{key:"numeric",label:"数値予想",color:"#234b83",bg:"#e3efff"}] as const).map(mode=>(
        <label key={mode.key} style={{display:"flex",alignItems:"center",gap:"7px",cursor:"pointer",padding:"9px 15px",borderRadius:"11px",fontSize:"13px",fontWeight:800,color:venueCardMode===mode.key?mode.color:"#536174",background:venueCardMode===mode.key?mode.bg:"transparent"}}>
          <input type="radio" name="review-venue-mode" value={mode.key} checked={venueCardMode===mode.key} onChange={()=>{setVenueCardMode(mode.key);setVenueCardScope("normal");}} style={{accentColor:mode.color,margin:0}} />{mode.label}
        </label>
      ))}
    </div>
    {venueCardMode!=="purchase"&&<div role="group" aria-label="仮想収支の集計区分" style={{display:"flex",flexWrap:"wrap",gap:"12px",fontSize:"12px",fontWeight:800,color:"#536174"}}>
      <label style={{display:"flex",alignItems:"center",gap:"5px",cursor:"pointer"}}><input type="radio" name="review-venue-scope" checked={venueCardScope==="normal"} onChange={()=>setVenueCardScope("normal")} />通常予想</label>
      <label style={{display:"flex",alignItems:"center",gap:"5px",cursor:"pointer"}}><input type="radio" name="review-venue-scope" checked={venueCardScope==="reference"} onChange={()=>setVenueCardScope("reference")} />参考原文（正式成績外）</label>
    </div>}
    <span style={{fontSize:"12px",color:"#536174"}}>全会場を一括切替・影目と数値は1組100円の仮想収支</span>
  </div>
)}
{(isLocalReviewSelected
  ? sortedVenueGroupsForCards.length === 0
  : reviewFileLoadStatus !== "loading" && filteredReviewFileGroups.length === 0) ? (
  <div
    style={{
      borderRadius: "24px",
      border: "1px dashed rgba(220,211,237,0.96)",
      padding: "22px",
      background: "rgba(255,255,255,0.7)",
      color: "#6c7687",
      fontSize: "14px",
    }}
  >
    <div style={{ fontWeight: 900, color: "#4b5563", marginBottom: "8px" }}>{isLocalReviewSelected ? "この日付の対象会場データはまだありません" : "この日付の保存レビューTXTはまだ登録されていません"}</div>
    <div>{isLocalReviewSelected ? "予想・公式feed・保存結果のいずれかが入ると、ここにレビュー素材が表示されます。" : "public/data/reviews/index.json に対象日付と TXT ファイルを登録すると表示されます。"}</div>
  </div>
) : (
  <div
    style={{
      display: "grid",
      gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 380px), 1fr))",
      gap: "14px",
      alignItems: "start",
    }}
  >
    {isLocalReviewSelected
      ? sortedVenueGroupsForCards.map((group) => {
          const tone = venueColorMap[group.venue] ?? heroTone;
          const selected = selectedVenueGroup?.venue === group.venue;
          const fileGroup = reviewFileGroups.find(
            (item) => normalizeVenueName(item.venue) === normalizeVenueName(group.venue),
          );
          const resultSectionMap = new Map(
            parseReviewCopySections(fileGroup?.resultText ?? "").map((section) => [section.raceNumber, section.text]),
          );
          const coverage=getVenuePredictionCoverage(group,fileGroup,referenceArchive.records);
          const normalReadyRaces=coverage.normalRaceNumbers;
          const predictionReadyCount=coverage.savedRaceNumbers.length;
          const resultReadyCount = group.races.filter((race) =>
            isReviewResultMaterialReady(race, resultSectionMap.get(race.raceNumber)),
          ).length;
          const predictionReady =
            predictionReadyCount > 0 || Boolean(fileGroup?.predictionText.trim());
          const resultReady =
            resultReadyCount > 0 || Boolean(fileGroup?.resultText.trim());
          const performance = group.performance;
          const numeric = aggregateNumericReview(group.races);
          const simulation=getReviewSimulations(group.races);
          const reference=getReferenceCardCounts(group,referenceArchive.records,normalReadyRaces);
          const normalZero=group.races.filter(r=>normalReadyRaces.includes(r.raceNumber)&&r.performance.classification.explicitSkip&&r.performance.classification.status==="classified");
          const normalHeld=group.races.filter(r=>normalReadyRaces.includes(r.raceNumber)&&r.performance.classification.purchaseDecision==="hold");
          const holdCount=normalHeld.length+reference.heldRaces.size;
          const referenceSkipCount=[...reference.zeroSkip].filter(n=>!reference.heldRaces.has(n)).length;
          const allSkip=predictionReadyCount>0&&holdCount===0&&coverage.savedRaceNumbers.every(n=>normalReadyRaces.includes(n)?normalZero.some(r=>r.raceNumber===n):reference.zeroSkip.has(n));
          const zeroStateSub=[normalZero.length?`通常SKIP ${normalZero.length}R`:"",referenceSkipCount?`参考原文SKIP ${referenceSkipCount}R・正式成績外`:"",holdCount?`正式HOLD ${holdCount}R・正式成績外`:""].filter(Boolean).join(" ／ ");
          const noPurchaseState=holdCount>0?(normalZero.length||referenceSkipCount?"SKIP・正式HOLD":"正式HOLD"):allSkip?"見送り":predictionReadyCount===0?"予想なし":"未確定";
          const plannedPurchase=plannedPurchaseTotals(group.races);
          const formalMoney=performance.purchasedSettledRaceCount>0;
          const refMoney=reference.paper.paidR>0;
          const useReferenceMoney=!formalMoney&&refMoney;
          const showPaperMoney=formalMoney||refMoney||allSkip||normalZero.length>0||reference.zeroSkip.size>0;
          const money=useReferenceMoney?{investment:reference.paper.investment,payout:reference.paper.payout,profit:reference.paper.payout-reference.paper.investment,roi:reference.paper.investment>0?reference.paper.payout/reference.paper.investment*100:undefined}:{investment:performance.actualInvestment,payout:performance.actualPayout,profit:performance.actualProfit,roi:performance.actualRoi};
          const moneySub=useReferenceMoney?"参考原文・確定分（正式成績外）":formalMoney?"通常予想・確定分":zeroStateSub||"購入なし・精算対象外";
          const purchaseCandidateOnly=!formalMoney&&!refMoney&&reference.counts.main.total>0;
          const purchaseLabel=formalMoney?"買い目":refMoney?"参考券面的中":purchaseCandidateOnly?"参考本線一致":"買い目";
          const purchaseRateLabel=formalMoney?"買い目的中率":refMoney?"参考券面的中率":purchaseCandidateOnly?"参考本線一致率":"買い目的中率";
          const purchaseEmptySub=holdCount>0?zeroStateSub:allSkip?"購入対象なし・通常／参考SKIP":"購入対象なし・未確定";
          const referenceValue=(v:{hit:number;total:number})=>v.total?`${v.hit}/${v.total}R`:"";
          const refSub=(v:{hit:number;total:number})=>v.total?`参考一致率 ${formatRate(v.hit/v.total*100)}`:"";
          const referenceLabel=(v:{hit:number;total:number})=>v.total?`参考 ${v.hit}/${v.total}R`:"";
          const stageLabel = getPredictionVenueStageLabel(group, group.date);
          const virtualMode=venueCardMode==="numeric"?"numeric":"shadow";
          const referenceMode=venueCardScope==="reference";
          const virtual=referenceMode?reference.simulation[virtualMode]:simulation[virtualMode];
          const virtualLabel=virtualMode==="shadow"?"影目":"数値";
          const virtualPrefix=(referenceMode?"参考":"")+virtualLabel;
          const virtualSub=referenceMode?"参考原文・1組100円":"通常予想・1組100円";
          const referenceComparison=virtualMode==="shadow"?reference.counts.alternate:reference.counts.numeric;
          const scopeSaved=referenceMode?reference.diagnostics.saved:performance.predictionRaceCount;
          const candidateOnly=referenceMode&&virtual.settled===0&&referenceComparison.total>0;
          const virtualEmpty=virtual.pending||virtual.payoutPending?"未確定":scopeSaved===0?(referenceMode?"参考原文なし":"通常予想なし"):"対象外";
          const virtualReason=scopeSaved===0?(referenceMode?"この会場の参考原文なし":`通常予想なし・参考原文 ${reference.diagnostics.saved}R（集計区分を切替）`):referenceMode?
            [reference.diagnostics.held?`正式HOLD ${reference.diagnostics.held}R`:"",reference.diagnostics.invalid?`原文形式未検証 ${reference.diagnostics.invalid}R`:"",virtualMode==="shadow"&&reference.diagnostics.noShadow?`影目券面なし ${reference.diagnostics.noShadow}R`:"",virtualMode==="numeric"&&reference.diagnostics.numericUnavailable?`数値未取得・未記録 ${reference.diagnostics.numericUnavailable}R`:""].filter(Boolean).join(" ／ "):
            virtualMode==="shadow"?`通常保存 ${scopeSaved}R中、仮想精算候補 ${virtual.predicted}R・券面なし等 ${Math.max(0,scopeSaved-virtual.predicted)}R`:`通常保存 ${scopeSaved}R中、数値未取得・不整合 ${numeric.unavailable}R ／ 未記録 ${numeric["not-recorded"]}R`;
          const emptyMoneySub=scopeSaved===0?virtualEmpty:virtual.pending||virtual.payoutPending?virtualSub:candidateOnly?"候補照合のみ・仮想金額なし":virtualSub;

          return (
            <button
              key={`${group.date}:${group.venue}`}
              onClick={() => openVenueExport(group.venue)}
              data-review-venue-card={group.venue}
              data-review-venue-mode={venueCardMode}
              style={{
                display:"flex",
                flexDirection:"column",
                alignItems:"stretch",
                justifyContent:"flex-start",
                minWidth:0,
                boxSizing:"border-box",
                textAlign: "left",
                width: "100%",
                minHeight: "220px",
                borderRadius: "24px",
                border: `1px solid ${selected ? tone.border : "rgba(229,221,241,0.9)"}`,
                background: selected
                  ? `linear-gradient(180deg, ${tone.chip} 0%, rgba(255,255,255,0.99) 100%)`
                  : "linear-gradient(180deg, rgba(255,255,255,0.99) 0%, rgba(248,245,252,0.96) 100%)",
                boxShadow: selected
                  ? "0 18px 34px rgba(17,24,39,0.08)"
                  : "0 12px 28px rgba(17,24,39,0.05)",
                padding: "18px 18px 16px",
                cursor: "pointer",
              }}
            >
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px", marginBottom: "14px" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: "11px", fontWeight: 900, letterSpacing: "0.16em", color: tone.text, marginBottom: "8px" }}>
                    {formatDateShort(group.date)}
                  </div>
                  <div style={{ fontSize: "22px", fontWeight: 900, color: "#111827", lineHeight: 1.08 }}>
                    {group.venue}
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "9px" }}>
                    <span style={{ fontSize: "10px", fontWeight: 900, color: predictionReady ? "#7b5be3" : "#8a8fa1", background: predictionReady ? "rgba(123,91,227,0.1)" : "rgba(238, 240, 245, 0.9)", border: `1px solid ${predictionReady ? "rgba(196, 181, 253, 0.8)" : "rgba(219, 223, 232, 0.92)"}`, borderRadius: "999px", padding: "4px 8px" }}>
                      {predictionReady ? `予想 ${predictionReadyCount}/${coverage.targetRaceNumbers.length}` : referenceArchive.error ? "参考保存状態未確認" : "予想未登録"}
                    </span>
                    <span style={{ fontSize: "10px", fontWeight: 900, color: resultReady ? "#7b5be3" : "#8a8fa1", background: resultReady ? "rgba(123,91,227,0.1)" : "rgba(238, 240, 245, 0.9)", border: `1px solid ${resultReady ? "rgba(196, 181, 253, 0.8)" : "rgba(219, 223, 232, 0.92)"}`, borderRadius: "999px", padding: "4px 8px" }}>
                      {resultReady ? `結果 ${resultReadyCount}/${group.races.length}` : "結果なし"}
                    </span>
                    <span style={{ fontSize: "10px", fontWeight: 900, color: performance.predictionRaceCount === 0 ? "#8a8fa1" : performance.unknownCount === 0 ? "#16835b" : "#8a6b20", background: performance.predictionRaceCount === 0 ? "rgba(238,240,245,0.9)" : performance.unknownCount === 0 ? "rgba(22,131,91,0.09)" : "rgba(245,191,72,0.12)", border: `1px solid ${performance.predictionRaceCount === 0 ? "rgba(219,223,232,0.92)" : performance.unknownCount === 0 ? "rgba(22,131,91,0.24)" : "rgba(205,153,42,0.28)"}`, borderRadius: "999px", padding: "4px 8px" }}>
                      {performance.predictionRaceCount === 0 ? "分類対象なし" : performance.unknownCount === 0 ? "購入分類OK" : `分類不明 ${performance.unknownCount}R`}
                    </span>
                  </div>
                  <div style={{ fontSize: "12px", color: "#6d7687", marginTop: "7px", lineHeight: 1.6 }}>
                    {group.title ?? "Prediction保存データ読み込み"}
                  </div>
                </div>

                <div style={{ display: "grid", gap: "8px", justifyItems: "end", flexShrink: 0 }}>
                  <span
                    style={{
                      fontSize: "10px",
                      fontWeight: 900,
                      color: tone.text,
                      background: tone.chip,
                      border: `1px solid ${tone.border}`,
                      padding: "6px 9px",
                      borderRadius: "999px",
                    }}
                  >
                    {group.grade ?? "--"}
                  </span>

                  <span
                    style={{
                      fontSize: "10px",
                      fontWeight: 900,
                      color: "#6d4fc2",
                      background: "rgba(250,247,255,0.96)",
                      border: "1px solid rgba(196, 181, 253, 0.75)",
                      padding: "6px 9px",
                      borderRadius: "999px",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {stageLabel}
                  </span>
                  <span style={{ fontSize: "10px", fontWeight: 900, color: "#748092" }}>
                    {sessionLabelMap[group.session ?? ""] ?? group.session ?? "接続待ち"}
                  </span>
                </div>
              </div>

              {venueCardMode==="purchase"?<>
                <div aria-label="会場別3方式成績" style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:"6px",minWidth:0}}>
                  <ReviewVenueMetric compact tone="purchase" label={purchaseLabel} value={performance.purchasedSettledRaceCount ? `${performance.purchaseHitCount}/${performance.purchasedSettledRaceCount}R` : refMoney?`${reference.paper.hitR}/${reference.paper.paidR}R`:referenceValue(reference.counts.main)||noPurchaseState} sub={performance.purchasedSettledRaceCount?[`予想一致率 ${formatRate(performance.actualHitRate)}`,referenceLabel(reference.counts.main)].filter(Boolean).join(" / "):refMoney?"参考券面・仮想精算（正式成績外）":reference.counts.main.total?`${refSub(reference.counts.main)}・候補照合のみ・正式成績外`:purchaseEmptySub} />
                  <ReviewVenueMetric compact tone="purchase" label={purchaseRateLabel} value={performance.purchasedSettledRaceCount?formatRate(performance.actualHitRate):refMoney?formatRate(reference.paper.hitR/reference.paper.paidR*100):reference.counts.main.total?formatRate(reference.counts.main.hit/reference.counts.main.total*100):"対象外"} sub={performance.purchasedSettledRaceCount?"通常予想・確定R":refMoney?"参考券面・仮想精算（正式成績外）":reference.counts.main.total?"参考本線一致率・購入なし・正式成績外":purchaseEmptySub} />
                </div>
              <div aria-label="会場別予想収支" style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:"6px",marginTop:"6px",minWidth:0}}>
                <ReviewVenueMetric compact tone="purchase" label="予想投資" value={showPaperMoney ? formatYen(money.investment) : plannedPurchase.investment>0 ? formatYen(plannedPurchase.investment) : "未確定"} sub={showPaperMoney?moneySub:plannedPurchase.investment>0?`通常予想・予定総額 ${plannedPurchase.raceCount}R・結果待ち`:undefined} />
                <ReviewVenueMetric compact tone="purchase" label="予想払戻" value={showPaperMoney ? formatYen(money.payout) : "未確定"} sub={showPaperMoney?moneySub:undefined} />
                <ReviewVenueMetric compact tone="purchase" label="予想収支" value={showPaperMoney ? formatProfit(money.profit) : "未確定"} sub={showPaperMoney?moneySub:undefined} />
                <ReviewVenueMetric compact tone="purchase" label="予想回収率" value={money.roi===undefined?"対象外":formatRate(money.roi)} sub={money.roi===undefined?(showPaperMoney?moneySub:"精算未確定"):moneySub} />
              </div>
              <div style={{fontSize:"10px",color:"#64748b",marginTop:"6px"}}>予想上の集計分。実投票の証明ではありません。{zeroStateSub&&<div data-review-purchase-scope>{zeroStateSub}</div>}{formalMoney&&refMoney? ` 参考原文別計：投資 ${formatYen(reference.paper.investment)}／払戻 ${formatYen(reference.paper.payout)}／収支 ${formatProfit(reference.paper.payout-reference.paper.investment)}／回収率 ${formatRate(reference.paper.payout/reference.paper.investment*100)}。`:""}{formalMoney&&plannedPurchase.investment>money.investment?` 通常予想の未精算予定額 ${formatYen(plannedPurchase.investment-money.investment)}。`:""}{reference.paper.plannedR>reference.paper.settledR&&reference.paper.planned>reference.paper.investment?` 参考原文の未精算予定額 ${formatYen(reference.paper.planned-reference.paper.investment)}。`:""}</div>

              </>:<>
                <div aria-label="会場別3方式成績" style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:"6px",minWidth:0}}>
                  <ReviewVenueMetric compact tone={virtualMode} label={candidateOnly?virtualPrefix+"候補一致":virtualPrefix+"的中"} value={virtual.settled?`${virtual.hit}/${virtual.settled}R`:candidateOnly?`${referenceComparison.hit}/${referenceComparison.total}R`:virtualEmpty} sub={candidateOnly?"参考照合のみ・正式成績外":referenceMode?"参考原文・仮想精算R":"通常予想・仮想精算R"} />
                  <ReviewVenueMetric compact tone={virtualMode} label={candidateOnly?virtualPrefix+"候補一致率":virtualPrefix+"的中率"} value={virtual.settled?formatRate(virtual.hitRate):candidateOnly?formatRate(referenceComparison.hit/referenceComparison.total*100):virtualEmpty} sub={candidateOnly?"参考候補照合R母数":"仮想精算可能R母数"} />
                </div>
                <div aria-label={virtualPrefix+"仮想成績"} style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:"6px",marginTop:"6px",minWidth:0}}>
                  <ReviewVenueMetric compact tone={virtualMode} label={virtualPrefix+"仮想投資"} value={virtual.settled?formatYen(virtual.investment):virtualEmpty} sub={virtual.settled?virtualSub:emptyMoneySub} />
                  <ReviewVenueMetric compact tone={virtualMode} label={virtualPrefix+"仮想払戻"} value={virtual.settled?formatYen(virtual.payout):virtualEmpty} sub={virtual.settled?virtualSub:emptyMoneySub} />
                  <ReviewVenueMetric compact tone={virtualMode} label={virtualPrefix+"仮想収支"} value={virtual.settled?formatProfit(virtual.profit):virtualEmpty} sub={virtual.settled?virtualSub:emptyMoneySub} />
                  <ReviewVenueMetric compact tone={virtualMode} label={virtualPrefix+"仮想回収率"} value={virtual.settled?formatRate(virtual.roi):virtualEmpty} sub={virtual.settled?virtualSub:emptyMoneySub} />
                </div>
                <div style={{fontSize:"11px",lineHeight:1.5,color:"#64748b",marginTop:"6px",overflowWrap:"anywhere"}}>
                  仮想精算候補 {virtual.predicted}R ／ 精算 {virtual.settled}R ／ 結果待ち {virtual.pending}R ／ 払戻待ち {virtual.payoutPending}R ／ 対象外 {virtual.excluded}R
                  {virtualReason&&<div data-review-scope-reason>{virtualReason}</div>}
                  {referenceMode?<><div>参考原文・仮想比較（正式成績対象外）。{referenceComparison.total?`候補一致 ${referenceComparison.hit}/${referenceComparison.total}R。`:""}参考別展開候補は金額計算しません。</div></>:virtualMode==="numeric"?<div>数値：未取得・対象外 {numeric.unavailable+numeric.excluded}R ／ 未記録 {numeric["not-recorded"]}R</div>:<div>影目のみHIT {performance.shadowHitCount}R（従来の捕捉指標）</div>}
                </div>
              </>}
            </button>
          );
        })
      : filteredReviewFileGroups.map((group) => {
          const tone = venueColorMap[group.venue] ?? heroTone;
          const selected = selectedReviewFileGroup?.venue === group.venue;
          const metrics = buildReviewFileCardMetrics(group);

          return (
            <button
              key={`${group.date}:${group.venue}`}
              onClick={() => openVenueExport(group.venue)}
              style={{
                textAlign: "left",
                width: "100%",
                minHeight: "220px",
                borderRadius: "24px",
                border: `1px solid ${selected ? tone.border : "rgba(229,221,241,0.9)"}`,
                background: selected
                  ? `linear-gradient(180deg, ${tone.chip} 0%, rgba(255,255,255,0.99) 100%)`
                  : "linear-gradient(180deg, rgba(255,255,255,0.99) 0%, rgba(248,245,252,0.96) 100%)",
                boxShadow: selected
                  ? "0 18px 34px rgba(17,24,39,0.08)"
                  : "0 12px 28px rgba(17,24,39,0.05)",
                padding: "18px 18px 16px",
                cursor: "pointer",
              }}
            >
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px", marginBottom: "14px" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: "11px", fontWeight: 900, letterSpacing: "0.16em", color: tone.text, marginBottom: "8px" }}>
                    {formatDateShort(group.date)}
                  </div>
                  <div style={{ fontSize: "22px", fontWeight: 900, color: "#111827", lineHeight: 1.08 }}>
                    {group.venue}
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "9px" }}>
                    {metrics.predictionReady ? <span style={{ fontSize: "10px", fontWeight: 900, color: "#7b5be3", background: "rgba(123,91,227,0.1)", border: "1px solid rgba(196, 181, 253, 0.8)", borderRadius: "999px", padding: "4px 8px" }}>予想あり</span> : null}
                    {metrics.resultReady ? <span style={{ fontSize: "10px", fontWeight: 900, color: "#7b5be3", background: "rgba(123,91,227,0.1)", border: "1px solid rgba(196, 181, 253, 0.8)", borderRadius: "999px", padding: "4px 8px" }}>結果あり</span> : null}
                    <span style={{ fontSize: "10px", fontWeight: 900, color: metrics.summaryReady ? "#bf4f7f" : "#8a8fa1", background: metrics.summaryReady ? "rgba(244, 122, 164, 0.1)" : "rgba(238, 240, 245, 0.9)", border: `1px solid ${metrics.summaryReady ? "rgba(244, 122, 164, 0.26)" : "rgba(219, 223, 232, 0.92)"}`, borderRadius: "999px", padding: "4px 8px" }}>
                      {metrics.summaryReady ? "まとめあり" : "まとめTXT未登録"}
                    </span>
                  </div>
                </div>

                <div style={{ display: "grid", gap: "8px", justifyItems: "end", flexShrink: 0 }}>
                  <span
                    style={{
                      fontSize: "10px",
                      fontWeight: 900,
                      color: tone.text,
                      background: tone.chip,
                      border: `1px solid ${tone.border}`,
                      padding: "6px 9px",
                      borderRadius: "999px",
                    }}
                  >
                    --
                  </span>

                  <span
                    style={{
                      fontSize: "10px",
                      fontWeight: 900,
                      color: "#6d4fc2",
                      background: "rgba(250,247,255,0.96)",
                      border: "1px solid rgba(196, 181, 253, 0.75)",
                      padding: "6px 9px",
                      borderRadius: "999px",
                      whiteSpace: "nowrap",
                    }}
                  >
                    保存ファイル
                  </span>
                  <span style={{ fontSize: "10px", fontWeight: 900, color: "#748092" }}>
                    file mode
                  </span>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "10px" }}>
                <ReviewVenueMetric label="的中率" value={metrics.hitRate} sub={metrics.hitSub} />
                <ReviewVenueMetric label="回収率" value={metrics.roi} sub={metrics.roiSub} />
                <ReviewVenueMetric label="収支" value={metrics.profit} sub={metrics.profitSub} />
              </div>
            </button>
          );
        })}
  </div>
)}

        </section>

        <section ref={exportMaterialRef} id="review-export-material" tabIndex={-1} aria-label="会場エクスポート素材" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "22px", alignItems: "start", marginBottom: "24px", scrollMarginTop: "100px", outline: "none" }}>
          <article style={{ borderRadius: "32px", border: `1px solid ${heroTone.border}`, background: "linear-gradient(180deg, rgba(255,255,255,0.98) 0%, rgba(248,245,252,0.98) 100%)", boxShadow: "0 20px 40px rgba(17,24,39,0.05)", padding: "26px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "16px", marginBottom: "18px" }}>
              <div>
                <div style={{ fontSize: "10px", fontWeight: 900, letterSpacing: "0.18em", color: "#9a7ad9", marginBottom: "8px" }}>COPY MATERIAL</div>
                <h2 style={{ margin: 0, fontSize: "30px", fontWeight: 900, color: "#101828" }}>{isTodaySelected ? "会場ごとのエクスポート素材" : isYesterdaySelected ? "昨日のエクスポート素材" : "保存ファイルのエクスポート"}</h2>
              </div>
              <div style={{ fontSize: "12px", color: "#6d7687", lineHeight: 1.7, textAlign: "right" }}>
                <div>本文は内部生成し、画面には件数とR対応だけを表示します。</div>
                <div>コピー / TXT は従来どおり利用できます。</div>
              </div>
            </div>

            {(isLocalReviewSelected ? selectedVenueGroup : selectedReviewFileGroup) ? (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "12px", marginBottom: "18px" }}>
                  <SummaryChip label="対象会場" value={`${selectedDisplayVenueName ?? "--"} / ${formatDateShort(selectedDate)}`} />
                  <SummaryChip label={isLocalReviewSelected ? "対象R数" : "表示モード"} value={isLocalReviewSelected ? `${selectedVenueGroup?.races.length ?? 0}R` : "FILE ARCHIVE"} />
                  <SummaryChip label={isLocalReviewSelected ? "R対応" : "保存方式"} value={isLocalReviewSelected ? selectedReviewReadiness.raceNumbersMatch ? "予想・結果一致" : "要確認" : "fetch only"} />
                </div>

                {selectedFeed && selectedFeed === historicalOfficialFeed && selectedVenueGroup ? (
                  <div style={{ borderTop: "1px solid #e5e7eb", paddingTop: "14px", marginBottom: "18px" }}>
                    <h3 style={{ margin: "0 0 8px", fontSize: "16px" }}>公式結果</h3>
                    {selectedVenueGroup.races.map((race) => {
                      const payout = resolveRacePayoutByBetType(race.feedRace, "3連単");
                      const confirmed = race.feedRace?.resultStatus === "confirmed";
                      return (
                        <details key={race.raceKey} style={{ borderBottom: "1px solid #e5e7eb", padding: "8px 0" }}>
                          <summary style={{ cursor: "pointer", fontWeight: 700 }}>
                            {race.raceNumber}R · {isOfficialResultOnHold(race.feedRace) ? OFFICIAL_CONFLICT_HOLD_LABEL : isReviewAllRefundRace(race.feedRace) ? getReviewRefundLabel(race.performance) : confirmed ? "公式結果確定" : "公式結果未取得"}
                            {confirmed && payout ? ` · 3連単 ${payout.combination} ${formatYen(Number(payout.payout))}` : ""}
                            {race.feedRace?.resultNote ? ` · ${race.feedRace.resultNote}` : ""}
                          </summary>
                          <div style={{ padding: "8px 0", fontSize: "12px", lineHeight: 1.8 }}>
                            <div>{race.hasPrediction ? "保存予想あり" : "予想未保存・的中/投資/収支/ROI未判定"}</div>
                            {confirmed || isReviewAllRefundRace(race.feedRace) ? buildReviewFullResultLines(race.feedRace).map((line, index) => (
                              <div key={`${race.raceKey}:${index}`}>{line}</div>
                            )) : <div>着順・払戻は未取得</div>}
                            <div>出典: {race.feedRace?.sourceName ?? "未取得"} / 取得完了: {race.feedRace?.sourceFetchedAt ?? "未取得"}</div>
                          </div>
                        </details>
                      );
                    })}
                  </div>
                ) : null}

                {selectedRaceStatusChips.length > 0 ? (
                  <div aria-label="会場別R判定一覧" style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "16px", minWidth:0 }}>
                    {selectedRaceStatusChips.map(({raceNumber,presentation,warning})=>(
                      <span key={raceNumber} data-review-race-status={raceNumber} title={warning} style={{ borderRadius: "999px", border: `1px solid ${presentation.border}`, background: presentation.background, color: presentation.color, padding: "7px 11px", fontSize: "11px", fontWeight: 900 }}>
                        {raceNumber}R · {presentation.label}
                      </span>
                    ))}
                  </div>
                ) : null}

                <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: "16px" }}>
                  <div style={{ borderRadius: "24px", border: "1px solid rgba(229,221,241,0.95)", background: "rgba(255,255,255,0.92)", padding: "18px" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "10px" }}>
                      <div>
                        <div style={{ fontSize: "10px", fontWeight: 900, letterSpacing: "0.16em", color: "#9a7ad9", marginBottom: "8px" }}>PREDICTION COPY</div>
                        <div style={{ fontSize: "22px", fontWeight: 900, color: "#111827" }}>
                          予想まとめをコピー（{selectedReviewReadiness.savedCoverage.savedRaceNumbers.length}/{selectedReviewReadiness.totalRaceCount}）
                        </div>
                        {selectedReviewReadiness.savedCoverage.missingRaceNumbers.length > 0 ? (
                          <div style={{ marginTop: "6px", fontSize: "12px", fontWeight: 700, color: "#b76a12" }}>
                            未保存: {selectedReviewReadiness.savedCoverage.missingRaceNumbers.map((raceNumber) => `${raceNumber}R`).join(", ")}
                          </div>
                        ) : null}
                        {selectedReviewReadiness.totalRaceCount > 0 && selectedReviewReadiness.savedCoverage.missingRaceNumbers.length === 0 ? (
                          <div style={{ marginTop: "6px", fontSize: "12px", fontWeight: 700, color: "#16835b" }}>全Rあり</div>
                        ) : null}
                        {referenceArchive.error && <div style={{fontSize:"12px",color:"#b76a12"}}>参考保管領域読取不能。保存数は下限です。</div>}
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", justifyContent: "flex-end" }}>
  <button
    disabled={!selectedPredictionCopy.trim()}
    onClick={() =>
      (isExportDateCurrent() ? copyText(selectedPredictionCopy) : Promise.reject(new Error("OPERATION_DAY_CHANGED")))
        .then(() => setCopyStatus("予想まとめをコピーしました"))
        .catch(() => setCopyStatus("コピーできませんでした"))
    }
    style={{
      border: "none",
      cursor: selectedPredictionCopy.trim() ? "pointer" : "not-allowed",
      opacity: selectedPredictionCopy.trim() ? 1 : 0.5,
      borderRadius: "999px",
      padding: "12px 18px",
      background: "linear-gradient(135deg, #15233b 0%, #0a1330 100%)",
      color: "white",
      fontWeight: 900,
    }}
  >
    コピー
  </button>

  <button
    disabled={!selectedPredictionCopy.trim()}
    onClick={() => {
      if (!isExportDateCurrent()) { setCopyStatus("運用日が切り替わりました"); return; }
      if (!selectedDisplayVenueSlug) {
        setCopyStatus("会場slugを取得できませんでした");
        return;
      }
      downloadTextFile(
        buildReviewTextFilename({ date: selectedDate, venueSlug: selectedDisplayVenueSlug, type: "predictions" }),
        selectedPredictionCopy
      );
      setCopyStatus("予想まとめTXTをダウンロードしました");
    }}
    style={{
      border: "1px solid rgba(122,96,194,0.24)",
      cursor: selectedPredictionCopy.trim() ? "pointer" : "not-allowed",
      opacity: selectedPredictionCopy.trim() ? 1 : 0.5,
      borderRadius: "999px",
      padding: "12px 18px",
      background: "white",
      color: "#6542be",
      fontWeight: 900,
    }}
  >
    TXT
  </button>
</div>
                    </div>
                    <ReviewTxtVerification key={selectedDate+"|"+selectedDisplayVenueSlug+"|predictions"} kind="予想" expected={selectedPredictionCopy} date={selectedDate} venue={selectedDisplayVenueName??""}/>

                  </div>

                  <div style={{ borderRadius: "24px", border: "1px solid rgba(229,221,241,0.95)", background: "rgba(255,255,255,0.92)", padding: "18px" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "10px" }}>
                      <div>
                        <div style={{ fontSize: "10px", fontWeight: 900, letterSpacing: "0.16em", color: "#9a7ad9", marginBottom: "8px" }}>RESULT COPY</div>
                        <div style={{ fontSize: "22px", fontWeight: 900, color: "#111827" }}>
                          結果まとめをコピー
                          <span style={{
                            marginLeft: "4px",
                            color: selectedReviewReadiness.totalRaceCount === 0
                              ? "#8a8fa1"
                              : selectedReviewReadiness.resultReadyCount === selectedReviewReadiness.totalRaceCount
                                ? "#16835b"
                                : selectedReviewReadiness.resultReadyCount === 0
                                  ? "#c2415d"
                                  : "#b76a12",
                          }}>
                            （{selectedReviewReadiness.resultReadyCount}/{selectedReviewReadiness.totalRaceCount}）
                          </span>
                        </div>
                        {selectedReviewReadiness.resultMissingRaceNumbers.length > 0 ? (
                          <div style={{ marginTop: "6px", fontSize: "12px", fontWeight: 700, color: "#b76a12" }}>
                            未反映: {selectedReviewReadiness.resultMissingRaceNumbers.map((raceNumber) => `${raceNumber}R`).join(", ")}
                          </div>
                        ) : null}
                        {selectedReviewReadiness.totalRaceCount > 0 && selectedReviewReadiness.resultMissingRaceNumbers.length === 0 ? (
                          <div style={{ marginTop: "6px", fontSize: "12px", fontWeight: 700, color: "#16835b" }}>全Rあり</div>
                        ) : null}
                        {selectedReviewReadiness.resultConflictRaceNumbers.length>0 && <div style={{marginTop:"6px",fontSize:"11px",color:"#8a6b20"}}>公式変更・精算保留: {selectedReviewReadiness.resultConflictRaceNumbers.map(n=>n+"R").join(", ")}（旧版・更新候補をTXTに収録済み）</div>}
                        <div style={{ marginTop: "6px", fontSize: "11px", lineHeight: 1.6, color: "#6d7687" }}>
                          summary用・重要結果情報を保持。内部JSONを除外し、払戻・全着順・上がり・天気を残します。
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", justifyContent: "flex-end" }}>
  <button
    data-review-result-copy="clipboard"
    disabled={!selectedResultCopy.trim()}
    onClick={async () => {
      try {
        let copyValue = selectedResultCopy;
        const latestFeed = isTodaySelected ? await fetchReviewTodayFeed("no-store").catch(() => null) : null;
        const matchingLatestFeed = latestFeed?.date === selectedDate ? latestFeed : null;
        if (matchingLatestFeed) setTodayFeed(matchingLatestFeed);

        if (matchingLatestFeed && isLocalReviewSelected && selectedVenueGroup) {
          const freshGroup = buildVenueGroups(selectedDate,slotMap,resultMap,matchingLatestFeed,raceResultSnapshotMap,reviewFileGroups,referenceArchive.records)
            .find(group=>normalizeVenueName(group.venue)===normalizeVenueName(selectedVenueGroup.venue));
          if (freshGroup) copyValue = buildResultCopy(freshGroup,reviewWeatherActualMap,matchingLatestFeed,selectedReferenceRecords,referenceArchive.error);
        } else if (!copyValue.trim() && selectedFileFallbackVenueGroup) {
          copyValue = buildResultCopy(selectedFileFallbackVenueGroup, reviewWeatherActualMap, selectedFeed, selectedReferenceRecords, referenceArchive.error);
        }

        if (!isExportDateCurrent()) { setCopyStatus("運用日が切り替わりました"); return; }
        await copyText(copyValue);
        setCopyStatus("結果まとめをコピーしました");
      } catch {
        setCopyStatus("コピーできませんでした");
      }
    }}
    style={{
      border: "1px solid rgba(122,96,194,0.24)",
      cursor: selectedResultCopy.trim() ? "pointer" : "not-allowed",
      opacity: selectedResultCopy.trim() ? 1 : 0.5,
      borderRadius: "999px",
      padding: "12px 18px",
      background: "white",
      color: "#6542be",
      fontWeight: 900,
    }}
  >
    コピー
  </button>

  <button
    data-review-result-copy="txt"
    disabled={!selectedResultCopy.trim()}
    onClick={async () => {
      if (!selectedDisplayVenueSlug) {
        setCopyStatus("会場slugを取得できませんでした");
        return;
      }
      let value=selectedResultCopy;
      if(isTodaySelected&&isLocalReviewSelected&&selectedVenueGroup){
        const latest=await fetchReviewTodayFeed("no-store").catch(()=>null);
        if(latest?.date===selectedDate){
          setTodayFeed(latest);
          const fresh=buildVenueGroups(selectedDate,slotMap,resultMap,latest,raceResultSnapshotMap,reviewFileGroups,referenceArchive.records).find(group=>normalizeVenueName(group.venue)===normalizeVenueName(selectedVenueGroup.venue));
          if(fresh)value=buildResultCopy(fresh,reviewWeatherActualMap,latest,selectedReferenceRecords,referenceArchive.error);
        }
      }
      if (!isExportDateCurrent()) { setCopyStatus("運用日が切り替わりました"); return; }
      downloadTextFile(
        buildReviewTextFilename({ date: selectedDate, venueSlug: selectedDisplayVenueSlug, type: "results" }),
        value
      );
      setCopyStatus("結果まとめTXTをダウンロードしました");
    }}
    style={{
      border: "none",
      cursor: selectedResultCopy.trim() ? "pointer" : "not-allowed",
      opacity: selectedResultCopy.trim() ? 1 : 0.5,
      borderRadius: "999px",
      padding: "12px 18px",
      background: "linear-gradient(135deg, #15233b 0%, #0a1330 100%)",
      color: "white",
      fontWeight: 900,
    }}
  >
    TXT
  </button>
</div>
                    </div>
                    <ReviewTxtVerification key={selectedDate+"|"+selectedDisplayVenueSlug+"|results"} kind="結果" expected={selectedResultCopy} date={selectedDate} venue={selectedDisplayVenueName??""}/>
                  </div>
                </div>
                <div style={{ marginTop: "14px", borderRadius: "18px", border: `1px solid ${selectedReviewReadiness.raceNumbersMatch ? "rgba(22,131,91,0.24)" : "rgba(205,153,42,0.3)"}`, background: selectedReviewReadiness.raceNumbersMatch ? "rgba(236,250,244,0.78)" : "rgba(255,248,230,0.78)", padding: "13px 15px", fontSize: "12px", lineHeight: 1.7, color: "#4b5563" }}>
                  <div style={{ fontWeight: 900, color: selectedReviewReadiness.raceNumbersMatch ? "#16835b" : "#9a6817" }}>
                    {selectedReviewReadiness.raceNumbersMatch ? "予想と結果のRが一致" : "予想と結果のRを確認"}
                  </div>
                  <div>予想R: {selectedReviewReadiness.savedCoverage.savedRaceNumbers.map(r=>`${r}R`).join(", ")||"なし"}</div>
                  <div>結果R: {selectedReviewReadiness.resultRaceNumbers.map((raceNumber) => `${raceNumber}R`).join(", ") || "なし"}</div>
                  {selectedReviewReadiness.savedCoverage.missingRaceNumbers.length > 0 ? <div>予想未保存: {selectedReviewReadiness.savedCoverage.missingRaceNumbers.map((raceNumber) => `${raceNumber}R`).join(", ")}</div> : null}
                  {selectedReviewReadiness.resultMissingRaceNumbers.length > 0 ? <div>結果不足: {selectedReviewReadiness.resultMissingRaceNumbers.map((raceNumber) => `${raceNumber}R`).join(", ")}</div> : null}
                </div>
              </>
            ) : (
              <div style={{ borderRadius: "24px", border: "1px dashed rgba(219,211,236,0.95)", padding: "22px", color: "#6d7687", background: "rgba(255,255,255,0.7)" }}>
                会場を選ぶとコピー素材が表示されます。
              </div>
            )}

            <details aria-label="参考保存原本（正式成績外）" style={{marginTop:"12px",border:"1px solid #e7def3",borderRadius:"20px",padding:"14px",overflowWrap:"anywhere"}}>
              <summary style={{cursor:"pointer"}}>保存履歴（必要な場合のみ）</summary>
              <p style={{fontSize:"12px"}}>履歴は保全しています。会場別の予想まとめには各Rの保存原本を収録します。参考原本の保存時刻は事前証拠ではありません。</p>
              {referenceArchive.error ? <p>参考保管領域を読み取れません。原本は変更していません。</p> :
                <><div>{referenceArchive.records.length}件</div>
                {referenceArchive.records.length>0 && <><button type="button" onClick={()=>void (isExportDateCurrent()?copyText(referenceArchiveText()):Promise.reject(new Error("OPERATION_DAY_CHANGED"))).then(()=>setCopyStatus("参考原本まとめをコピーしました（正式成績外）")).catch(()=>setCopyStatus("参考原本のコピーに失敗しました"))}>参考原本まとめをコピー</button>{" "}
                <button type="button" onClick={()=>{if(!isExportDateCurrent()){setCopyStatus("運用日が切り替わりました");return;}try{downloadTextFile(selectedDate+"-reference-archive-only.txt",referenceArchiveText());setCopyStatus("参考原本TXTを出力しました（正式成績外）");}catch{setCopyStatus("参考原本TXT出力に失敗しました");}}}>参考原本TXT（手動）</button>
                {[...referenceArchive.records].reverse().map((r,i)=><details key={r.savedAt+"-"+i} style={{marginTop:"8px"}}><summary>{r.venue} {r.raceNumber}R ／ {r.savedAt} ／ {r.kind}</summary><pre style={{whiteSpace:"pre-wrap",maxHeight:"360px",overflow:"auto",fontSize:"11px"}}>{r.raw}</pre></details>)}</>}
                </>}
            </details>
            {copyStatus ? <div style={{ marginTop: "12px", fontSize: "13px", fontWeight: 800, color: heroTone.text }}>{copyStatus}</div> : null}
            <div style={{display:"flex",justifyContent:"center",marginTop:"22px"}}>
              <button type="button" onClick={() => scrollToReviewSection(venueCardsRef.current)} style={{border:"1px solid #d8c9f5",background:"#f7f3ff",color:"#6542be",borderRadius:"999px",padding:"12px 24px",fontSize:"13px",fontWeight:900,cursor:"pointer"}}>↑ 会場カード一覧に戻る</button>
            </div>
          </article>

        </section>

        <div style={{ fontSize: "12px", lineHeight: 1.8, color: "#6d7687", textAlign: "center" }}>
          {isTodaySelected ? "過去レビューはTXT/Markdownで別保存してください。このページは当日作業用です。" : isYesterdaySelected ? "昨日レビューは review / summary / archive 側を参照します。localStorageは当日作業用です。" : "この日付はファイル保存レビューです。過去レビューは public/data/reviews 配下のTXTを参照します。"}
        </div>

      </main>
    </div>
  );
}
