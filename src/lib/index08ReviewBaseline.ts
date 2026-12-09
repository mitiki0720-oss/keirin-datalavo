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
