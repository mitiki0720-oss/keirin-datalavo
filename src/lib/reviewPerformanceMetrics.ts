import { isKeirinPredictionHeld } from "./keirinPredictionCanonicalFormat.ts";
import { officialWinningPayouts, type SimulationOfficial } from "./reviewSimulationMetrics.ts";

export type ReviewTicketLike = {
  index?: unknown;
  betType?: unknown;
  combination?: unknown;
};

export type ReviewPredictionJsonLike = {
  numericComparison?: unknown; // Independent, validated by numericReviewMetrics; never a purchase ticket.
  tickets?: ReviewTicketLike[];
  betPlan?: Record<string, unknown>;
  preRaceSnapshot?: {
    ticketSnapshot?: {
      purchaseClassification?: unknown;
      tickets?: ReviewTicketLike[];
      betPlan?: Record<string, unknown>;
    };
  };
  ticketSnapshot?: {
    purchaseClassification?: unknown;
    tickets?: ReviewTicketLike[];
    betPlan?: Record<string, unknown>;
  };
};

export type ReviewTicket = {
  index: string;
  betType: "3連単" | "2車単";
  combination: string;
};

export type ReviewTicketClassification = {
  status: "classified" | "unknown";
  source: "prediction-json-bet-plan" | "pre-race-ticket-snapshot" | "ticket-snapshot" | "prediction-text-explicit" | "unknown";
  purchaseDecision: "buy" | "value-buy" | "skip" | "hold" | "unknown";
  explicitSkip: boolean;
  purchaseTickets: ReviewTicket[];
  shadowTickets: ReviewTicket[];
  unitStakeYen?: number;
  declaredPurchasePoints?: number;
  declaredInvestmentYen?: number;
  warnings: string[];
};

export type ReviewRacePerformanceStatus = "purchase-hit" | "shadow-hit" | "miss" | "unknown" | "pending";

export type ReviewRacePerformance = {
  status: ReviewRacePerformanceStatus;
  classification: ReviewTicketClassification;
  actualInvestment?: number;
  actualPayout?: number;
  actualProfit?: number;
  actualRoi?: number;
  shadowReferencePayout?: number;
  purchaseHit: boolean;
  shadowOnlyHit: boolean;
  matchedPurchaseTickets: ReviewTicket[];
  matchedShadowTickets: ReviewTicket[];
};

export type ReviewPerformanceSummary = {
  predictionRaceCount: number;
  settledRaceCount: number;
  classifiedSettledRaceCount: number;
  purchasedSettledRaceCount: number;
  purchaseHitCount: number;
  shadowHitCount: number;
  capturedHitCount: number;
  unknownCount: number;
  pendingCount: number;
  actualInvestment: number;
  actualPayout: number;
  actualProfit: number;
  actualHitRate?: number;
  actualRoi?: number;
  shadowCoverageRate?: number;
};

export type ReviewRaceReadiness = {
  targetRaceNumbers: number[];
  predictionRaceNumbers: number[];
  resultRaceNumbers: number[];
  predictionMissingRaceNumbers: number[];
  resultMissingRaceNumbers: number[];
  predictionOnlyRaceNumbers: number[];
  resultOnlyRaceNumbers: number[];
  raceNumbersMatch: boolean;
};

const normalizeTicketIndex = (value: unknown) => {
  const text = String(value ?? "").trim();
  return /^\d+$/u.test(text) ? text.padStart(2, "0") : text;
};

const normalizeBetType = (value: unknown): ReviewTicket["betType"] | null => {
  const text = String(value ?? "").normalize("NFKC").replace(/\s+/g, "");
  if (text.includes("3連単")) return "3連単";
  if (text.includes("2車単")) return "2車単";
  return null;
};

const normalizeCombination = (value: unknown, betType: ReviewTicket["betType"]): string | null => {
  const parts = String(value ?? "")
    .normalize("NFKC")
    .replace(/[>＞→]/g, "-")
    .match(/[1-9]/g) ?? [];
  const expectedLength = betType === "3連単" ? 3 : 2;
  if (parts.length !== expectedLength || new Set(parts).size !== expectedLength) return null;
  return parts.join("-");
};

const normalizeTicket = (ticket: ReviewTicketLike, fallbackIndex: number): ReviewTicket | null => {
  const betType = normalizeBetType(ticket?.betType);
  if (!betType) return null;
  const combination = normalizeCombination(ticket?.combination, betType);
  if (!combination) return null;
  return {
    index: normalizeTicketIndex(ticket?.index) || String(fallbackIndex + 1).padStart(2, "0"),
    betType,
    combination,
  };
};

const normalizeTickets = (tickets: unknown): ReviewTicket[] => (
  (Array.isArray(tickets) ? tickets : [])
    .map((ticket, index) => normalizeTicket(ticket as ReviewTicketLike, index))
    .filter((ticket): ticket is ReviewTicket => ticket !== null)
);

const normalizeIndexList = (values: unknown) => [...new Set(
  (Array.isArray(values) ? values : [])
    .map(normalizeTicketIndex)
    .filter(Boolean),
)];

const resolveStructuredPlan = (
  plan: Record<string, unknown> | undefined,
  tickets: ReviewTicket[],
  source: ReviewTicketClassification["source"],
  fallback?: ExplicitPredictionMetadata,
): ReviewTicketClassification | null => {
  if (!plan || plan.status !== "structured") return null;
  const purchaseIndices = normalizeIndexList(plan.purchaseTicketIndices);
  const shadowIndices = normalizeIndexList(plan.shadowTicketIndices);
  const decisionText = String(plan.purchaseDecision ?? "").trim().toUpperCase().replace(/[ -]/g, "_");
  if (purchaseIndices.length === 0 && shadowIndices.length === 0 && decisionText !== "SKIP" && fallback?.purchaseDecision !== "skip") return null;

  const byIndex = new Map(tickets.map((ticket) => [ticket.index, ticket]));
  const missing = [...purchaseIndices, ...shadowIndices].filter((index) => !byIndex.has(index));
  if (missing.length > 0) return null;

  const purchaseTickets = purchaseIndices.map((index) => byIndex.get(index) as ReviewTicket);
  const purchaseKeys = new Set(purchaseTickets.map((ticket) => `${ticket.betType}:${ticket.combination}`));
  const shadowCandidates = shadowIndices.map((index) => byIndex.get(index) as ReviewTicket);
  const overlap = shadowCandidates.filter((ticket) => purchaseKeys.has(`${ticket.betType}:${ticket.combination}`));
  const shadowTickets = shadowCandidates.filter((ticket) => !purchaseKeys.has(`${ticket.betType}:${ticket.combination}`));
  const unitStake = Number(plan.unitStakeYen ?? 100);
  const normalizedUnitStake = Number.isFinite(unitStake) && unitStake > 0 ? unitStake : 100;
  const planDecision: ReviewTicketClassification["purchaseDecision"] = decisionText === "SKIP"
    ? "skip"
    : decisionText === "VALUE_BUY"
      ? "value-buy"
      : decisionText === "BUY"
        ? "buy"
        : "unknown";
  // Public prediction JSON generated outside the browser may omit the decision
  // and declared totals in betPlan. The prediction text carries the same
  // metadata, so use it only when the structured plan does not declare it.
  // An explicit plan decision still wins and conflicts stay detectable.
  const declaredDecision = planDecision !== "unknown"
    ? planDecision
    : fallback?.purchaseDecision ?? "unknown";
  const planPurchasePoints = Number(plan.declaredPurchasePoints);
  const planInvestmentYen = Number(plan.declaredInvestmentYen);
  const declaredPurchasePoints = Number.isFinite(planPurchasePoints)
    ? planPurchasePoints
    : fallback?.purchasePoints ?? NaN;
  const declaredInvestmentYen = Number.isFinite(planInvestmentYen)
    ? planInvestmentYen
    : fallback?.investmentYen ?? NaN;
  const warnings = overlap.length > 0 ? [`purchase-shadow-overlap:${overlap.map((ticket) => ticket.index).join(",")}`] : [];

  if (declaredDecision === "skip") {
    if (purchaseTickets.length > 0) warnings.push(`skip-has-purchase-tickets:${purchaseTickets.length}`);
    if (Number.isFinite(declaredPurchasePoints) && declaredPurchasePoints !== 0) warnings.push(`skip-purchase-points:${declaredPurchasePoints}`);
    if (Number.isFinite(declaredInvestmentYen) && declaredInvestmentYen !== 0) warnings.push(`skip-investment-yen:${declaredInvestmentYen}`);
  } else {
    if (Number.isFinite(declaredPurchasePoints) && declaredPurchasePoints !== purchaseTickets.length) {
      warnings.push(`purchase-count-mismatch:declared=${declaredPurchasePoints},parsed=${purchaseTickets.length}`);
    }
    if (Number.isFinite(declaredInvestmentYen) && declaredInvestmentYen !== purchaseTickets.length * normalizedUnitStake) {
      warnings.push(`investment-points-mismatch:investment=${declaredInvestmentYen},points=${purchaseTickets.length}`);
    }
  }
  const hasValidationError = warnings.some((warning) =>
    warning.startsWith("skip-") ||
    warning.startsWith("purchase-count-mismatch") ||
    warning.startsWith("investment-points-mismatch")
  );

  return {
    status: hasValidationError ? "unknown" : "classified",
    source,
    purchaseDecision: declaredDecision !== "unknown"
      ? declaredDecision
      : purchaseTickets.length > 0
        ? "buy"
        : "unknown",
    explicitSkip: declaredDecision === "skip",
    purchaseTickets: declaredDecision === "skip" ? [] : purchaseTickets,
    shadowTickets,
    unitStakeYen: normalizedUnitStake,
    declaredPurchasePoints: Number.isFinite(declaredPurchasePoints) ? declaredPurchasePoints : undefined,
    declaredInvestmentYen: Number.isFinite(declaredInvestmentYen) ? declaredInvestmentYen : undefined,
    warnings,
  };
};

type ExplicitPredictionMetadata = {
  purchaseDecision: ReviewTicketClassification["purchaseDecision"];
  purchasePoints?: number;
  investmentYen?: number;
};

const parseExplicitPredictionMetadata = (lines: string[]): ExplicitPredictionMetadata => {
  let purchaseDecision: ExplicitPredictionMetadata["purchaseDecision"] = "unknown";
  let purchasePoints: number | undefined;
  let investmentYen: number | undefined;

  lines.forEach((rawLine) => {
    const line = rawLine.trim().normalize("NFKC");
    const decisionMatch = line.match(/^purchaseDecision\s*:\s*(BUY|VALUE[_ -]?BUY|SKIP)\s*$/iu);
    if (decisionMatch) {
      const decision = decisionMatch[1].toUpperCase().replace(/[ -]/g, "_");
      purchaseDecision = decision === "SKIP" ? "skip" : decision === "VALUE_BUY" ? "value-buy" : "buy";
    }

    const pointsMatch = line.match(/^purchasePoints\s*:\s*([\d,]+)\s*(?:点)?\s*$/iu);
    if (pointsMatch) {
      const parsed = Number(pointsMatch[1].replaceAll(",", ""));
      if (Number.isInteger(parsed) && parsed >= 0) purchasePoints = parsed;
    }

    const investmentMatch = line.match(/^investmentYen\s*:\s*([\d,]+)\s*(?:円|YEN)?\s*$/iu);
    if (investmentMatch) {
      const parsed = Number(investmentMatch[1].replaceAll(",", ""));
      if (Number.isInteger(parsed) && parsed >= 0) investmentYen = parsed;
    }
  });

  return { purchaseDecision, purchasePoints, investmentYen };
};

const classifyExplicitTextResult = (
  metadata: ExplicitPredictionMetadata,
  purchaseTickets: ReviewTicket[],
  shadowTickets: ReviewTicket[],
  warnings: string[],
): ReviewTicketClassification => {
  const { purchaseDecision, purchasePoints, investmentYen } = metadata;
  const validationWarnings = [...warnings];

  if (purchaseDecision === "skip") {
    if (purchaseTickets.length > 0) validationWarnings.push(`skip-has-purchase-tickets:${purchaseTickets.length}`);
    if (purchasePoints !== undefined && purchasePoints !== 0) validationWarnings.push(`skip-purchase-points:${purchasePoints}`);
    if (investmentYen !== undefined && investmentYen !== 0) validationWarnings.push(`skip-investment-yen:${investmentYen}`);

    return {
      status: validationWarnings.length > warnings.length ? "unknown" : "classified",
      source: "prediction-text-explicit",
      purchaseDecision,
      explicitSkip: true,
      purchaseTickets: [],
      shadowTickets,
      unitStakeYen: 100,
      declaredPurchasePoints: purchasePoints,
      declaredInvestmentYen: investmentYen,
      warnings: validationWarnings,
    };
  }

  if (purchasePoints !== undefined && purchasePoints !== purchaseTickets.length) {
    validationWarnings.push(`purchase-count-mismatch:declared=${purchasePoints},parsed=${purchaseTickets.length}`);
  }

  const stakeDivisor = purchasePoints ?? purchaseTickets.length;
  let unitStakeYen = 100;
  if (investmentYen !== undefined) {
    if (stakeDivisor <= 0) {
      validationWarnings.push(`investment-without-purchase-points:${investmentYen}`);
    } else {
      const derivedUnitStake = investmentYen / stakeDivisor;
      if (!Number.isInteger(derivedUnitStake) || derivedUnitStake <= 0) {
        validationWarnings.push(`investment-points-mismatch:investment=${investmentYen},points=${stakeDivisor}`);
      } else {
        unitStakeYen = derivedUnitStake;
      }
    }
  }

  if ((purchaseDecision === "buy" || purchaseDecision === "value-buy") && purchaseTickets.length === 0) {
    validationWarnings.push("purchase-decision-without-tickets");
  }
  if (purchaseDecision === "unknown" && purchaseTickets.length === 0 && shadowTickets.length > 0) {
    validationWarnings.push("shadow-only-without-explicit-skip");
  }

  const hasValidationError = validationWarnings.some((warning) =>
    warning.startsWith("purchase-count-mismatch") ||
    warning.startsWith("investment-without-purchase-points") ||
    warning.startsWith("investment-points-mismatch") ||
    warning === "purchase-decision-without-tickets" ||
    warning === "shadow-only-without-explicit-skip"
  );

  return {
    status: hasValidationError ? "unknown" : "classified",
    source: "prediction-text-explicit",
    purchaseDecision,
    explicitSkip: false,
    purchaseTickets,
    shadowTickets,
    unitStakeYen,
    declaredPurchasePoints: purchasePoints,
    declaredInvestmentYen: investmentYen,
    warnings: validationWarnings,
  };
};

const parseExplicitTextTickets = (predictionText: string): ReviewTicketClassification | null => {
  const lines = String(predictionText ?? "").replace(/\r\n/g, "\n").split("\n");
  const metadata = parseExplicitPredictionMetadata(lines);
  let mode: "purchase" | "shadow" | null = null;
  const purchaseTickets: ReviewTicket[] = [];
  const shadowTickets: ReviewTicket[] = [];

  lines.forEach((rawLine, lineIndex) => {
    const line = rawLine.trim().normalize("NFKC");
    if (!line) return;
    const headerMatch = line.match(/^(?:【([^】]+)】|\[([^\]]+)\])(?:\s*:\s*)?$/u);
    if (headerMatch) {
      const header = String(headerMatch[1] ?? headerMatch[2] ?? "").replace(/\s+/g, "");
      if (header === "影目" || header.toUpperCase() === "SHADOW" || header.includes("影買い目") || header.includes("すべて影買い目")) {
        mode = "shadow";
      } else if (["買い目", "購入買い目", "実購入", "購入"].includes(header)) {
        mode = "purchase";
      } else {
        mode = null;
      }
      return;
    }
    if (/^(?:実購入|購入買い目|購入)(?:\s*:\s*)?$/u.test(line)) {
      mode = "purchase";
      return;
    }
    if (/^(?:影目|影買い目|SHADOW)(?:\s*:\s*)?$/iu.test(line)) {
      mode = "shadow";
      return;
    }

    const hasPurchaseToken = /(?:^|\|)\s*(?:実購入|購入)\s*(?:\||$)/u.test(line);
    const hasShadowToken = /(?:^|\|)\s*(?:影|影目|影買い目|SHADOW)\s*(?:\||$)/iu.test(line);
    const lineMode = hasPurchaseToken && !hasShadowToken
      ? "purchase"
      : hasShadowToken && !hasPurchaseToken
        ? "shadow"
        : mode;
    if (!lineMode) return;

    const explicitBetType = normalizeBetType(line);
    const combinationMatch = line.match(/([1-9])\s*[-=→>＞]\s*([1-9])(?:\s*[-=→>＞]\s*([1-9]))?/u);
    if (!combinationMatch) return;
    const betType = explicitBetType ?? (combinationMatch[3] ? "3連単" : "2車単");
    const combination = normalizeCombination(combinationMatch.slice(1).filter(Boolean).join("-"), betType);
    if (!combination) return;
    const indexMatch = line.match(/^\s*(\d{1,3})(?:[.)、|｜\s]|$)/u);
    const ticket: ReviewTicket = {
      index: normalizeTicketIndex(indexMatch?.[1] ?? lineIndex + 1),
      betType,
      combination,
    };
    (lineMode === "purchase" ? purchaseTickets : shadowTickets).push(ticket);
  });

  if (purchaseTickets.length === 0 && shadowTickets.length === 0 && metadata.purchaseDecision !== "skip") return null;
  const purchaseKeys = new Set(purchaseTickets.map((ticket) => `${ticket.betType}:${ticket.combination}`));
  const overlap = shadowTickets.filter((ticket) => purchaseKeys.has(`${ticket.betType}:${ticket.combination}`));
  return classifyExplicitTextResult(
    metadata,
    purchaseTickets,
    shadowTickets.filter((ticket) => !purchaseKeys.has(`${ticket.betType}:${ticket.combination}`)),
    overlap.length > 0 ? [`purchase-shadow-overlap:${overlap.map((ticket) => ticket.combination).join(",")}`] : [],
  );
};

export function classifyReviewTickets(
  predictionJson?: ReviewPredictionJsonLike | null,
  predictionText = "",
): ReviewTicketClassification {
  if (isKeirinPredictionHeld(predictionText, predictionJson?.betPlan)) {
    return {
      status: "unknown", source: "unknown", purchaseDecision: "hold", explicitSkip: false,
      purchaseTickets: [], shadowTickets: [], warnings: ["prediction-on-hold"],
    };
  }
  const fallback = parseExplicitPredictionMetadata(
    String(predictionText ?? "").replace(/\r\n/g, "\n").split("\n"),
  );
  const directTickets = normalizeTickets(predictionJson?.tickets);
  const direct = resolveStructuredPlan(
    predictionJson?.betPlan,
    directTickets,
    "prediction-json-bet-plan",
    fallback,
  );
  if (direct) return direct;

  const preRaceSnapshot = predictionJson?.preRaceSnapshot?.ticketSnapshot;
  if (preRaceSnapshot?.purchaseClassification === "structured") {
    const snapshot = resolveStructuredPlan(
      preRaceSnapshot.betPlan,
      normalizeTickets(preRaceSnapshot.tickets),
      "pre-race-ticket-snapshot",
      fallback,
    );
    if (snapshot) return snapshot;
  }

  const ticketSnapshot = predictionJson?.ticketSnapshot;
  if (ticketSnapshot?.purchaseClassification === "structured") {
    const snapshot = resolveStructuredPlan(
      ticketSnapshot.betPlan,
      normalizeTickets(ticketSnapshot.tickets),
      "ticket-snapshot",
      fallback,
    );
    if (snapshot) return snapshot;
  }

  return parseExplicitTextTickets(predictionText) ?? {
    status: "unknown",
    source: "unknown",
    purchaseDecision: "unknown",
    explicitSkip: false,
    purchaseTickets: [],
    shadowTickets: [],
    warnings: [],
  };
}

const reviewTicketKeys = (tickets: readonly ReviewTicket[]) => tickets.map(t => t.betType + ":" + t.combination).sort();

// Predictions published as public JSON were never saved through the browser,
// so they have no Web saveState. They can still settle when the public record
// itself proves it was published before the deadline: PRE_START/PRE_ELIGIBLE
// metadata, a savedAt earlier than the deadline declared in the text, and a
// structured ticket plan that exactly matches the prediction text. This does
// not fabricate a Web save; callers keep it distinct from saveState.
export function hasPublicPredictionEvidence(input: {
  predictionText?: string;
  predictionJson?: ReviewPredictionJsonLike | null;
  savedAt?: string;
}): boolean {
  const raw = String(input.predictionText ?? "").normalize("NFKC");
  if (!raw.trim() || !input.predictionJson) return false;
  const values = (key: string) => raw.split(/\r?\n/)
    .filter((line) => line.trim().startsWith(key + ":"))
    .map((line) => line.slice(line.indexOf(":") + 1).trim());
  if (JSON.stringify(values("analysisTimeClass")) !== '["PRE_START"]' ||
      JSON.stringify(values("evaluationEligibility")) !== '["PRE_ELIGIBLE"]') return false;
  const deadlines = [...new Set(
    [...raw.matchAll(/(?:KEIRIN\.JP掲載締切JST|公式投票締切JST|掲載締切JST)\s*:\s*(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))/gu)]
      .map((match) => match[1]),
  )];
  if (deadlines.length !== 1) return false;
  const savedAtMs = Date.parse(String(input.savedAt ?? ""));
  const deadlineMs = Date.parse(deadlines[0]);
  if (!Number.isFinite(savedAtMs) || !Number.isFinite(deadlineMs) || savedAtMs >= deadlineMs) return false;
  const classification = classifyReviewTickets(input.predictionJson, raw);
  const parsed = classifyReviewTickets(null, raw);
  if (classification.status !== "classified" || parsed.status !== "classified" ||
      classification.warnings.length || parsed.warnings.length ||
      !["buy", "value-buy", "skip"].includes(classification.purchaseDecision) ||
      classification.purchaseDecision !== parsed.purchaseDecision ||
      classification.unitStakeYen !== 100 || parsed.unitStakeYen !== 100) return false;
  const purchase = reviewTicketKeys(classification.purchaseTickets);
  const shadow = reviewTicketKeys(classification.shadowTickets);
  const rawPurchase = reviewTicketKeys(parsed.purchaseTickets);
  const rawShadow = reviewTicketKeys(parsed.shadowTickets);
  return new Set([...purchase, ...shadow]).size === purchase.length + shadow.length &&
    JSON.stringify(purchase) === JSON.stringify(rawPurchase) &&
    JSON.stringify(shadow) === JSON.stringify(rawShadow);
}

const ticketMatchesResult = (ticket: ReviewTicket, resultOrder: string) => {
  const expectedParts = ticket.betType === "3連単" ? 3 : 2;
  const parts = String(resultOrder ?? "").normalize("NFKC").match(/[1-9]/g) ?? [];
  if (parts.length < expectedParts) return false;
  return ticket.combination === parts.slice(0, expectedParts).join("-");
};

// Current-format records require official settlement evidence. Legacy records
// remain on their existing compatibility path; never rewrite stored tickets.
function isCurrentReviewRecord(raw: string) {
  return /^(?:projectRuleVersion:\s*v1\.[23]\s*$|analysisTimeClass:|evaluationEligibility:|analysisStatus:|analysisGrade:)/m.test(raw.normalize("NFKC"));
}
function currentSettlementReason(input: {
  predictionText?: string; validatedPrediction?: boolean; officialSettlement?: SimulationOfficial;
  resultOrder?: string; payoutByBetType?: Partial<Record<ReviewTicket["betType"], number>>;
  manualActualInvestment?: number;
}, classification: ReviewTicketClassification): string | undefined {
  const raw = (input.predictionText ?? "").normalize("NFKC");
  if (!isCurrentReviewRecord(raw)) return undefined;
  const values = (key: string) => raw.split(/\r?\n/).filter(line => line.trim().startsWith(key + ":")).map(line => line.slice(line.indexOf(":") + 1).trim());
  if (!input.validatedPrediction || JSON.stringify(values("analysisTimeClass")) !== '["PRE_START"]' ||
      JSON.stringify(values("evaluationEligibility")) !== '["PRE_ELIGIBLE"]') return "settlement-asof-unverified";
  const purchase = reviewTicketKeys(classification.purchaseTickets), shadow = reviewTicketKeys(classification.shadowTickets);
  const parsed = classifyReviewTickets(null, raw);
  const rawPurchase = reviewTicketKeys(parsed.purchaseTickets), rawShadow = reviewTicketKeys(parsed.shadowTickets);
  if (classification.status !== "classified" || parsed.status !== "classified" ||
      classification.warnings.length || parsed.warnings.length ||
      !["buy","value-buy","skip"].includes(classification.purchaseDecision) ||
      classification.purchaseDecision !== parsed.purchaseDecision ||
      new Set([...purchase, ...shadow]).size !== purchase.length + shadow.length ||
      new Set([...rawPurchase, ...rawShadow]).size !== rawPurchase.length + rawShadow.length ||
      JSON.stringify(purchase) !== JSON.stringify(rawPurchase) || JSON.stringify(shadow) !== JSON.stringify(rawShadow) ||
      classification.unitStakeYen !== 100 || parsed.unitStakeYen !== 100) return "settlement-ticket-conflict";
  if (input.manualActualInvestment !== undefined && input.manualActualInvestment !== purchase.length * 100)
    return "settlement-manual-investment-conflict";
  const official = input.officialSettlement;
  if (official?.winningCombinations) {
    const types = new Set<ReviewTicket["betType"]>(["3連単", ...[...classification.purchaseTickets, ...classification.shadowTickets].map(t=>t.betType)]);
    return [...types].every(type=>officialWinningPayouts(official,type)) ? undefined : "settlement-official-payout-unverified";
  }
  const combo = official?.combo ?? "";
  if (official?.state !== "confirmed" || !/^[1-9]-[1-9]-[1-9]$/.test(combo) ||
      new Set(combo.split("-")).size !== 3 || input.resultOrder !== combo) return "settlement-official-result-unverified";
  const betTypes = new Set<ReviewTicket["betType"]>(["3連単", ...[...classification.purchaseTickets, ...classification.shadowTickets].map(t => t.betType)]);
  for (const betType of betTypes) {
    const expected = betType === "3連単" ? combo : combo.split("-").slice(0, 2).join("-");
    const payout = official.payouts?.[betType];
    if (!payout || payout.combination !== expected || !Number.isSafeInteger(payout.amount) || payout.amount <= 0 ||
        input.payoutByBetType?.[betType] !== payout.amount) return "settlement-official-payout-unverified";
  }
  return undefined;
}
export function evaluateReviewRacePerformance(input: {
  predictionJson?: ReviewPredictionJsonLike | null;
  predictionText?: string;
  settled: boolean;
  resultOrder?: string;
  payoutByBetType?: Partial<Record<ReviewTicket["betType"], number>>;
  manualActualInvestment?: number;
  validatedPrediction?: boolean;
  officialSettlement?: SimulationOfficial;
}): ReviewRacePerformance {
  const classification = classifyReviewTickets(input.predictionJson, input.predictionText);
  const base = {
    classification,
    purchaseHit: false,
    shadowOnlyHit: false,
    matchedPurchaseTickets: [] as ReviewTicket[],
    matchedShadowTickets: [] as ReviewTicket[],
  };
  if (input.validatedPrediction && classification.explicitSkip && (input.manualActualInvestment ?? 0) > 0) {
    return { ...base, status: "pending",
      classification: { ...classification, warnings: [...classification.warnings, "manual-investment-skip-conflict"] } };
  }
  if (!input.settled || classification.purchaseDecision === "hold") return { ...base, status: "pending" };
  const settlementReason = currentSettlementReason(input, classification);
  if (settlementReason) return { ...base, status: "pending", classification: { ...classification, warnings: [...classification.warnings, settlementReason] } };
  if (classification.status === "unknown") return { ...base, status: "unknown" };

  const unitStakeYen = classification.unitStakeYen ?? 100;
  const calculatedInvestment = classification.purchaseTickets.length * unitStakeYen;
  const actualInvestment = classification.explicitSkip
    ? 0
    : Number.isFinite(input.manualActualInvestment) && Number(input.manualActualInvestment) >= 0
      ? Number(input.manualActualInvestment)
      : calculatedInvestment;
  const multi = input.officialSettlement?.winningCombinations ? input.officialSettlement : undefined;
  if (multi && (!officialWinningPayouts(multi,"3連単") || [...classification.purchaseTickets,...classification.shadowTickets].some(t=>!officialWinningPayouts(multi,t.betType)) || classification.warnings.length || new Set(reviewTicketKeys([...classification.purchaseTickets,...classification.shadowTickets])).size!==classification.purchaseTickets.length+classification.shadowTickets.length || (input.manualActualInvestment!==undefined && input.manualActualInvestment!==calculatedInvestment))) return { ...base, status:"pending", classification:{...classification,warnings:[...classification.warnings,"settlement-dead-heat-unverified"]} };
  const matches=(ticket:ReviewTicket)=>multi?Boolean(officialWinningPayouts(multi,ticket.betType)?.some(r=>r.combination===ticket.combination)):ticketMatchesResult(ticket,input.resultOrder??"");
  const matchedPurchaseTickets = classification.purchaseTickets.filter(matches);
  const matchedShadowTickets = matchedPurchaseTickets.length === 0 ? classification.shadowTickets.filter(matches) : [];
  if (!multi && [...matchedPurchaseTickets, ...matchedShadowTickets].some((ticket) =>
    !Number.isFinite(input.payoutByBetType?.[ticket.betType]))) {
    return { ...base, status: "pending" };
  }
  const payoutFor = (ticket: ReviewTicket) => {
    const payout = Number(multi?officialWinningPayouts(multi,ticket.betType)?.find(r=>r.combination===ticket.combination)?.amount:input.payoutByBetType?.[ticket.betType]);
    return Number.isFinite(payout) && payout >= 0 ? Math.round(payout * (unitStakeYen / 100)) : 0;
  };
  const actualPayout = matchedPurchaseTickets.reduce((sum, ticket) => sum + payoutFor(ticket), 0);
  const shadowReferencePayout = matchedShadowTickets.reduce((sum, ticket) => sum + payoutFor(ticket), 0);
  const actualProfit = actualPayout - actualInvestment;
  const actualRoi = actualInvestment > 0 ? (actualPayout / actualInvestment) * 100 : undefined;
  const status: ReviewRacePerformanceStatus = matchedPurchaseTickets.length > 0
    ? "purchase-hit"
    : matchedShadowTickets.length > 0
      ? "shadow-hit"
      : "miss";

  return {
    ...base,
    status,
    actualInvestment,
    actualPayout,
    actualProfit,
    actualRoi,
    shadowReferencePayout,
    purchaseHit: status === "purchase-hit",
    shadowOnlyHit: status === "shadow-hit",
    matchedPurchaseTickets,
    matchedShadowTickets,
  };
}

export function aggregateReviewPerformance(
  races: Array<{ hasPrediction: boolean; performance: ReviewRacePerformance }>,
): ReviewPerformanceSummary {
  const predictions = races.filter((race) => race.hasPrediction);
  const settled = predictions.filter((race) => race.performance.status !== "pending");
  const classified = settled.filter((race) => race.performance.classification.status === "classified");
  const purchased = classified.filter((race) =>
    !race.performance.classification.explicitSkip && race.performance.classification.purchaseTickets.length > 0
  );
  const purchaseHitCount = purchased.filter((race) => race.performance.status === "purchase-hit").length;
  const shadowHitCount = classified.filter((race) => race.performance.status === "shadow-hit").length;
  const actualInvestment = purchased.reduce((sum, race) => sum + (race.performance.actualInvestment ?? 0), 0);
  const actualPayout = purchased.reduce((sum, race) => sum + (race.performance.actualPayout ?? 0), 0);

  return {
    predictionRaceCount: predictions.length,
    settledRaceCount: settled.length,
    classifiedSettledRaceCount: classified.length,
    purchasedSettledRaceCount: purchased.length,
    purchaseHitCount,
    shadowHitCount,
    capturedHitCount: purchaseHitCount + shadowHitCount,
    unknownCount: settled.filter((race) => race.performance.status === "unknown").length,
    pendingCount: predictions.filter((race) => race.performance.status === "pending").length,
    actualInvestment,
    actualPayout,
    actualProfit: actualPayout - actualInvestment,
    actualHitRate: purchased.length > 0 ? (purchaseHitCount / purchased.length) * 100 : undefined,
    actualRoi: actualInvestment > 0 ? (actualPayout / actualInvestment) * 100 : undefined,
    shadowCoverageRate: classified.length > 0 ? ((purchaseHitCount + shadowHitCount) / classified.length) * 100 : undefined,
  };
}

export function getReviewMetricValueFontSize(value: string): string {
  const length = Array.from(String(value ?? "")).length;
  if (length >= 11) return "11px";
  if (length >= 9) return "12px";
  if (length >= 7) return "14px";
  if (length >= 5) return "16px";
  return "18px";
}

const sortedUniqueRaceNumbers = (values: Iterable<number>) => [...new Set([...values].filter(Number.isFinite))].sort((a, b) => a - b);

export function compareReviewRaceReadiness(
  targetRaceNumbers: Iterable<number>,
  predictionRaceNumbers: Iterable<number>,
  resultRaceNumbers: Iterable<number>,
): ReviewRaceReadiness {
  const target = sortedUniqueRaceNumbers(targetRaceNumbers);
  const predictions = sortedUniqueRaceNumbers(predictionRaceNumbers);
  const results = sortedUniqueRaceNumbers(resultRaceNumbers);
  const predictionSet = new Set(predictions);
  const resultSet = new Set(results);
  const targetSet = new Set(target);
  return {
    targetRaceNumbers: target,
    predictionRaceNumbers: predictions,
    resultRaceNumbers: results,
    predictionMissingRaceNumbers: target.filter((raceNumber) => !predictionSet.has(raceNumber)),
    resultMissingRaceNumbers: target.filter((raceNumber) => !resultSet.has(raceNumber)),
    predictionOnlyRaceNumbers: predictions.filter((raceNumber) => !resultSet.has(raceNumber)),
    resultOnlyRaceNumbers: results.filter((raceNumber) => !predictionSet.has(raceNumber)),
    raceNumbersMatch:
      predictions.length === results.length &&
      predictions.every((raceNumber) => resultSet.has(raceNumber)) &&
      predictions.every((raceNumber) => targetSet.has(raceNumber)),
  };
}
