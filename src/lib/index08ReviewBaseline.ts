// STEP3-05: strictly read-only audited pre-start baseline, not an operational importer.
// Nonzero counts, actual metrics and new versions require a separately approved contract.
export const INDEX08_REVIEW_VERSION = "KI-0.5-RECOVERY-20261209";
export const INDEX08_REVIEW_MODELS = ["STAGE_WIN1", "INTERACT", "PL_SCORE", "STAGE_SCORE", "FIXED05"] as const;
export const INDEX08_REVIEW_TARGET = { races: 200, days: 20 } as const;
export const INDEX08_REVIEW_AUDIT = "https://github.com/mitiki0720-oss/keirin-datalavo/pull/17#issuecomment-7554463514";
const EXPECTED = {
  "schemaVersion": "INDEX08_REVIEW_BASELINE_1",
  "version": "KI-0.5-RECOVERY-20261209",
  "scope": "RESEARCH_ONLY",
  "operation": "REAL_OPERATION_HOLD",
  "asOfJst": "2026-12-09T23:34:59+09:00",
  "auditUrl": "https://github.com/mitiki0720-oss/keirin-datalavo/pull/17#issuecomment-7554463514",
  "forwardValidR": 0,
  "recordedDays": 0,
  "formalAdoptions": 0,
  "metrics": null
} as const;
export type Index08ReviewBaseline = typeof EXPECTED;
export type Index08ReviewState = { status: "loading" | "unavailable" | "invalid" } | { status: "baseline"; data: Index08ReviewBaseline };
export function inspectIndex08ReviewBaseline(value: unknown): Index08ReviewState {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { status: "invalid" };
  const record = value as Record<string, unknown>;
  const keys = Object.keys(EXPECTED) as (keyof typeof EXPECTED)[];
  if (Object.keys(record).length !== keys.length || !keys.every(key => Object.prototype.hasOwnProperty.call(record, key) && record[key] === EXPECTED[key])) return { status: "invalid" };
  return { status: "baseline", data: EXPECTED };
}
export async function loadIndex08ReviewBaseline(url: string, signal: AbortSignal, get: typeof fetch = fetch): Promise<Index08ReviewState> {
  try {
    const response = await get(url, { method: "GET", cache: "no-store", credentials: "same-origin", signal });
    if (!response.ok) return { status: "unavailable" };
    let value: unknown;
    try { value = await response.json(); } catch { return { status: "invalid" }; }
    return inspectIndex08ReviewBaseline(value);
  } catch { return { status: "unavailable" }; }
}

/** STEP3-06: projection of the audited empty baseline ONLY; no operational row admission. */
export const INDEX08_DETAIL_DIMENSIONS = ["venue", "race", "day", "grade", "history"] as const;
export type Index08DetailDimension = typeof INDEX08_DETAIL_DIMENSIONS[number];
export type Index08DetailModel = typeof INDEX08_REVIEW_MODELS[number];
export const INDEX08_GRADE_GROUPS = ["S級", "A級", "A級チャレンジ", "L級"] as const;
export const INDEX08_GRADE_TARGET = { races: 40, days: 10 } as const;
export const INDEX08_HISTORY_GROUPS = ["全車固定履歴あり", "FALLBACK（履歴欠損）", "履歴分岐未確認"] as const;
export type Index08DetailRow = {
  key: string; label: string; validR: 0 | null; days: 0 | null;
  targetR: null; holdR: null; holdRate: null; excludedR: null;
  jointLogLoss: null; jointBrier: null; winnerLogLoss: null; jointTop1: null;
};
export function projectIndex08EmptyDetails(state: Index08ReviewState, dimension: Index08DetailDimension, model: Index08DetailModel) {
  if (!INDEX08_DETAIL_DIMENSIONS.includes(dimension) || !INDEX08_REVIEW_MODELS.includes(model)) throw new Error("invalid detail selection");
  // Runtime revalidation: never accept nonzero/foreign baseline, even from a typed caller.
  const verified = state.status === "baseline" ? inspectIndex08ReviewBaseline(state.data).status === "baseline" : false;
  const status = verified ? "baseline" : state.status === "baseline" ? "invalid" : state.status;
  const groups = dimension === "grade" ? INDEX08_GRADE_GROUPS : dimension === "history" ? INDEX08_HISTORY_GROUPS : [];
  const rows: Index08DetailRow[] = groups.map(label => ({
    key: label, label, validR: verified ? 0 : null, days: verified ? 0 : null,
    targetR: null, holdR: null, holdRate: null, excludedR: null,
    jointLogLoss: null, jointBrier: null, winnerLogLoss: null, jointTop1: null,
  }));
  return {
    status, dimension, model, rows,
    // Registration ledger is not connected. Never derive total or HOLD from validR.
    targetR: null, holdR: null, holdRate: null, excludedR: null,
    validR: verified ? 0 : null, days: verified ? 0 : null,
    registeredRaceRows: [] as never[],
    adoptionAllowed: false as const,
    gradeTarget: INDEX08_GRADE_TARGET,
    cohortLedgerConnected: false as const,
  };
}
