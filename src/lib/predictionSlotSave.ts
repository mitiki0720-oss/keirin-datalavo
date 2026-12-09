import { isKeirinPredictionHeld } from "./keirinPredictionCanonicalFormat";
import { predictionRetentionBlocked, PREDICTION_SLOT_STORAGE_KEY, PREDICTION_RESULT_STORAGE_KEY } from "./predictionRetention";
export { PREDICTION_SLOT_STORAGE_KEY, PREDICTION_RESULT_STORAGE_KEY };

type RaceIdentity = { date?: string; venue?: string; raceNumber?: number };
type ResultRecord = RaceIdentity & { hitStatus?: string; investment?: number; payout?: number };
export type PredictionSlotSaveState = "pending" | "validated";
type SaveSlot = RaceIdentity & {
  saveState?: PredictionSlotSaveState;
  predictionText?: string;
  predictionJson?: { betPlan?: { purchaseDecision?: unknown; holdStatus?: unknown } };
};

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
): PredictionWriteOutcome {
  try {
    if (predictionRetentionBlocked(storage)) return "blocked";
    const slotsRaw = storage.getItem(PREDICTION_SLOT_STORAGE_KEY);
    const resultsRaw = storage.getItem(PREDICTION_RESULT_STORAGE_KEY);
    const slots = readMap<S>(slotsRaw);
    const results = readMap<R>(resultsRaw);
    const guards = readPredictionSaveGuards(storage);
    if (guards.isBlocked(key, slot)) return "blocked";

    const oldSlot = slots[key];
    if ((oldSlot && identity(oldSlot) !== identity(slot))
      || (results[key] && identity(results[key]) !== identity(slot))) return "unchanged";
    const sameRaceResults = Object.entries(results)
      .filter(([resultKey, result]) => identity(result) === identity(slot) && !guards.isSuperseded(resultKey, result))
      .map(([, result]) => result);
    const resultFacts = (result: R) => JSON.stringify(Object.entries(result)
      .filter(([field]) => field !== "savedAt" && field !== "raceKey").sort(([a], [b]) => a.localeCompare(b)));
    // A copied legacy alias is safe; conflicting records require manual reconciliation.
    if (new Set(sameRaceResults.map(resultFacts)).size > 1) return "unchanged";
    const currentResult = results[key] ?? sameRaceResults[0];
    const nextResult = updateResult(currentResult);
    const finalSlots = JSON.stringify({ ...slots, [key]: { ...slot, saveState: "validated" } });
    if (nextResult === results[key]) {
      storage.setItem(PREDICTION_SLOT_STORAGE_KEY, finalSlots);
      return "saved";
    }
    const resultValue = JSON.stringify({ ...results, [key]: nextResult });
    // Keep the previous original under the marker until both writes can be finalized.
    const guardedSlots = JSON.stringify({ ...slots, [key]: { ...(oldSlot ?? slot), saveState: "pending" } });
    storage.setItem(PREDICTION_SLOT_STORAGE_KEY, guardedSlots);
    let resultWritten = false;
    const restore = (name: string, raw: string | null) => raw === null ? storage.removeItem(name) : storage.setItem(name, raw);
    try {
      if (storage.getItem(PREDICTION_RESULT_STORAGE_KEY) !== resultsRaw) return "blocked";
      storage.setItem(PREDICTION_RESULT_STORAGE_KEY, resultValue);
      resultWritten = true;
      if (storage.getItem(PREDICTION_SLOT_STORAGE_KEY) !== guardedSlots
        || storage.getItem(PREDICTION_RESULT_STORAGE_KEY) !== resultValue) return "blocked";
      storage.setItem(PREDICTION_SLOT_STORAGE_KEY, finalSlots);
      return "saved";
    } catch {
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
  } catch {
    return "unchanged";
  }
}
