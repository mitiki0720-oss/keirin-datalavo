import { predictionStorageErrorCode, reportPredictionStorageIssue, type PredictionStorageReporter } from "./predictionStorageDiagnostics";
import { isKeirinPredictionHeld } from "./keirinPredictionCanonicalFormat";
import { getJstOperationalDate, predictionRetentionBlocked, PREDICTION_SLOT_STORAGE_KEY, PREDICTION_RESULT_STORAGE_KEY } from "./predictionRetention";
export { PREDICTION_SLOT_STORAGE_KEY, PREDICTION_RESULT_STORAGE_KEY };

type RaceIdentity = { date?: string; venue?: string; raceNumber?: number };
type ResultRecord = RaceIdentity & { hitStatus?: string; investment?: number; payout?: number };
export type PredictionSlotSaveState = "pending" | "validated";
type SaveSlot = RaceIdentity & {
  savedAt?: string;
  predictionClearedAt?: string;
  saveState?: PredictionSlotSaveState;
  predictionText?: string;
  predictionJson?: { betPlan?: { purchaseDecision?: unknown; holdStatus?: unknown } };
};

export function isPredictionSlotCleared(record: unknown): boolean {
  if (!record || typeof record !== "object") return false;
  const row = record as SaveSlot;
  return row.predictionText === "" && row.predictionJson == null && row.saveState === "validated"
    && typeof row.predictionClearedAt === "string" && Number.isFinite(Date.parse(row.predictionClearedAt));
}

// One atomic slot-map write removes the original and its aliases; result/manual values are never written.
export function clearSavedPredictionRace(
  storage: Pick<Storage, "getItem" | "setItem">,
  target: { raceKey: string; raceId: string; date: string; venue: string; raceNumber: number },
  expected: Record<string, SaveSlot>,
  now = new Date(),
): "saved" | "blocked" {
  try {
    if (predictionRetentionBlocked(storage) || target.date !== getJstOperationalDate(now)
      || !target.raceKey || !identity(target) || !Number.isInteger(target.raceNumber)
      || target.raceNumber < 1 || target.raceNumber > 12) return "blocked";
    const raw = storage.getItem(PREDICTION_SLOT_STORAGE_KEY);
    const slots = readMap<SaveSlot>(raw), id = identity(target);
    const matching = (key: string, value: SaveSlot) => key === target.raceKey || identity(value) === id;
    const rows = (map: Record<string, SaveSlot>) => Object.entries(map).filter(([key,value]) => matching(key,value)).sort(([a],[b]) => a.localeCompare(b));
    const current = rows(slots);
    if (JSON.stringify(current) !== JSON.stringify(rows(expected))) return "blocked";
    if (current.some(([,value]) => identity(value) !== id || value.saveState === "pending")) return "blocked";
    const guards = readPredictionSaveGuards(storage);
    if (guards.isBlocked(target.raceKey,target)) return "blocked";
    const next = {...slots};
    current.forEach(([key]) => { delete next[key]; });
    next[target.raceKey] = {...target, predictionText:"", savedAt:now.toISOString(), predictionClearedAt:now.toISOString(), saveState:"validated"};
    const value = JSON.stringify(next);
    if (storage.getItem(PREDICTION_SLOT_STORAGE_KEY) !== raw) return "blocked";
    storage.setItem(PREDICTION_SLOT_STORAGE_KEY,value);
    return storage.getItem(PREDICTION_SLOT_STORAGE_KEY) === value ? "saved" : "blocked";
  } catch { return "blocked"; }
}

function readMap<T>(raw: string | null): Record<string, T> {
  const value = raw === null ? {} : JSON.parse(raw);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid saved map");
  return value;
}

function identity(record?: RaceIdentity | null) {
  if (!record?.date || !record.venue || !record.raceNumber) return "";
  return JSON.stringify([record.date, record.venue.normalize("NFKC").replace(/競輪場|競輪|\s/gu, ""), record.raceNumber]);
}

export function readPredictionSaveGuards(storage: Pick<Storage, "getItem">) {
  if (predictionRetentionBlocked(storage)) throw new Error("Prediction retention recovery pending");
  const slots = readMap<SaveSlot>(storage.getItem(PREDICTION_SLOT_STORAGE_KEY));
  const pending = new Set<string>();
  const pendingIdentities = new Set<string>();
  const validated = new Map<string, string>();
  for (const [key, slot] of Object.entries(slots)) {
    const id = identity(slot);
    if (slot?.saveState === "pending") {
      pending.add(key);
      if (id) pendingIdentities.add(id);
    }
    if (id && slot?.saveState === "validated") validated.set(id, key);
  }
  return {
    pending,
    isBlocked: (key: string, record?: RaceIdentity | null) => pending.has(key) || pendingIdentities.has(identity(record)),
    isSuperseded: (key: string, record?: RaceIdentity | null) => {
      const selected = validated.get(identity(record));
      return selected !== undefined && selected !== key;
    },
    isHeld: buildPredictionResultHoldCheck(slots, validated),
  };
}

function buildPredictionResultHoldCheck(slots: Record<string, SaveSlot>, validated: Map<string, string>) {
  const heldKeys = new Set<string>();
  const heldIdentities = new Set<string>();
  for (const [key, slot] of Object.entries(slots)) {
    const id = identity(slot);
    if (validated.has(id) && validated.get(id) !== key) continue;
    if (!isKeirinPredictionHeld(slot?.predictionText, slot?.predictionJson?.betPlan)) continue;
    heldKeys.add(key);
    if (id) heldIdentities.add(id);
  }
  return (key: string, record?: RaceIdentity | null) => {
    const id = identity(record);
    return id ? heldIdentities.has(id) : heldKeys.has(key);
  };
}

export function withoutHeldPredictionResults<T extends RaceIdentity>(
  records: Record<string, T>,
  slots: Record<string, SaveSlot>,
) {
  const validated = new Map(Object.entries(slots).flatMap(([key, slot]) =>
    slot?.saveState === "validated" && identity(slot) ? [[identity(slot), key] as const] : []));
  const isHeld = buildPredictionResultHoldCheck(slots, validated);
  return Object.fromEntries(Object.entries(records).filter(([key, value]) => !isHeld(key, value)));
}

export function visiblePredictionResults<T extends ResultRecord>(records: Record<string, T>, storage: Pick<Storage, "getItem">) {
  try {
    const guards = readPredictionSaveGuards(storage);
    return Object.fromEntries(Object.entries(records).filter(([key, value]) =>
      !guards.isBlocked(key, value) && !guards.isSuperseded(key, value)
      && (!guards.isHeld(key, value) || (value.hitStatus === "pending"
        && !value.investment && value.payout === undefined))));
  } catch {
    return {};
  }
}

export function visiblePredictionRecords<T extends RaceIdentity>(records: Record<string, T>, storage: Pick<Storage, "getItem">) {
  try {
    const guards = readPredictionSaveGuards(storage);
    return Object.fromEntries(Object.entries(records).filter(([key, value]) =>
      !guards.isBlocked(key, value) && !guards.isSuperseded(key, value)));
  } catch {
    return {};
  }
}

export type PredictionWriteOutcome = "saved" | "unchanged" | "rolled-back" | "blocked";

export function writePredictionSlotAndResult<S extends SaveSlot, R extends RaceIdentity>(
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">,
  key: string,
  slot: S,
  updateResult: (current: R | undefined) => R | undefined,
  report?: PredictionStorageReporter,
): PredictionWriteOutcome {
  let stage = "formal-read";
  const fail = (outcome: PredictionWriteOutcome, code: string) => { reportPredictionStorageIssue(report,code,stage); return outcome; };
  try {
    if (predictionRetentionBlocked(storage)) return fail("blocked","RETENTION_PENDING");
    const slotsRaw = storage.getItem(PREDICTION_SLOT_STORAGE_KEY);
    const resultsRaw = storage.getItem(PREDICTION_RESULT_STORAGE_KEY);
    const slots = readMap<S>(slotsRaw);
    const results = readMap<R>(resultsRaw);
    const guards = readPredictionSaveGuards(storage);
    if (guards.isBlocked(key, slot)) return fail("blocked","PENDING_SLOT");

    const oldSlot = slots[key];
    if ((oldSlot && identity(oldSlot) !== identity(slot))
      || (results[key] && identity(results[key]) !== identity(slot))) return fail("unchanged","RACE_KEY_CONFLICT");
    const sameRaceResults = Object.entries(results)
      .filter(([resultKey, result]) => identity(result) === identity(slot) && !guards.isSuperseded(resultKey, result))
      .map(([, result]) => result);
    const resultFacts = (result: R) => JSON.stringify(Object.entries(result)
      .filter(([field]) => field !== "savedAt" && field !== "raceKey").sort(([a], [b]) => a.localeCompare(b)));
    // A copied legacy alias is safe; conflicting records require manual reconciliation.
    if (new Set(sameRaceResults.map(resultFacts)).size > 1) return fail("unchanged","RESULT_ALIAS_CONFLICT");
    const currentResult = results[key] ?? sameRaceResults[0];
    const nextResult = updateResult(currentResult);
    const finalSlots = JSON.stringify({ ...slots, [key]: { ...slot, saveState: "validated" } });
    stage = "formal-before-write";
    if (storage.getItem(PREDICTION_SLOT_STORAGE_KEY) !== slotsRaw || storage.getItem(PREDICTION_RESULT_STORAGE_KEY) !== resultsRaw) return fail("blocked","CONCURRENT_CHANGE");
    if (nextResult === results[key]) {
      stage = "formal-slot-write";
      storage.setItem(PREDICTION_SLOT_STORAGE_KEY, finalSlots);
      return storage.getItem(PREDICTION_SLOT_STORAGE_KEY) === finalSlots ? "saved" : fail("blocked","READBACK_MISMATCH");
    }
    const resultValue = JSON.stringify({ ...results, [key]: nextResult });
    // Keep the previous original under the marker until both writes can be finalized.
    const guardedSlots = JSON.stringify({ ...slots, [key]: { ...(oldSlot ?? slot), saveState: "pending" } });
    stage = "formal-pending-write";
    storage.setItem(PREDICTION_SLOT_STORAGE_KEY, guardedSlots);
    if (storage.getItem(PREDICTION_SLOT_STORAGE_KEY) !== guardedSlots) return fail("blocked","READBACK_MISMATCH");
    let resultWritten = false;
    const restore = (name: string, raw: string | null) => raw === null ? storage.removeItem(name) : storage.setItem(name, raw);
    try {
      stage = "formal-result-write";
      if (storage.getItem(PREDICTION_RESULT_STORAGE_KEY) !== resultsRaw) return fail("blocked","CONCURRENT_CHANGE");
      storage.setItem(PREDICTION_RESULT_STORAGE_KEY, resultValue);
      resultWritten = true;
      if (storage.getItem(PREDICTION_SLOT_STORAGE_KEY) !== guardedSlots
        || storage.getItem(PREDICTION_RESULT_STORAGE_KEY) !== resultValue) return fail("blocked","READBACK_MISMATCH");
      stage = "formal-final-write";
      storage.setItem(PREDICTION_SLOT_STORAGE_KEY, finalSlots);
      return storage.getItem(PREDICTION_SLOT_STORAGE_KEY) === finalSlots && storage.getItem(PREDICTION_RESULT_STORAGE_KEY) === resultValue ? "saved" : fail("blocked","READBACK_MISMATCH");
    } catch (error) {
      reportPredictionStorageIssue(report,predictionStorageErrorCode(error),stage);
      try {
        if (storage.getItem(PREDICTION_SLOT_STORAGE_KEY) !== guardedSlots) return "blocked";
        if (resultWritten) {
          if (storage.getItem(PREDICTION_RESULT_STORAGE_KEY) !== resultValue) return "blocked";
          restore(PREDICTION_RESULT_STORAGE_KEY, resultsRaw);
        }
        restore(PREDICTION_SLOT_STORAGE_KEY, slotsRaw);
        return "rolled-back";
      } catch {
        return "blocked";
      }
    }
  } catch (error) {
    return fail("unchanged",predictionStorageErrorCode(error));
  }
}
