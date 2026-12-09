export const PREDICTION_SLOT_STORAGE_KEY = "kurari-data-labo-prediction-slots";
export const PREDICTION_RESULT_STORAGE_KEY = "kurari-data-labo-prediction-results";
export const PREDICTION_RETENTION_KEY = "kurari-data-labo-prediction-retention-v1";
export const PREDICTION_RETENTION_JOURNAL = "kurari-data-labo-prediction-retention-journal-v1";
export const PREDICTION_RETENTION_ENABLED = "kurari-data-labo-prediction-retention-enabled-v1";
export const PREDICTION_RETENTION_EVENT = "kurari:prediction-retention-updated";
const LOCK = "kurari-data-labo-prediction-writes";
const keys = [PREDICTION_SLOT_STORAGE_KEY, PREDICTION_RESULT_STORAGE_KEY] as const;
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Fields = Record<string, unknown>;
type Records = Record<string, unknown>;
type PairReceipt = { key: string; date: string; slot: string; result: string; kind?: "pair" };
type ResultReceipt = { key: string; date: string; result: string; kind: "result-only" };
type Receipt = PairReceipt | ResultReceipt;
type Settings = { version: 1; receipts: Receipt[] };
type Journal = { version: 1; selected: Receipt[] };
const isObject = (x: unknown): x is Fields => x != null && typeof x === "object" && !Array.isArray(x);

export function getJstOperationalDate(now = new Date()) {
  return new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
}

export function nextJstRetentionBoundary(now = new Date()) {
  const day = new Date(`${getJstOperationalDate(now)}T02:00:00+09:00`);
  return day.getTime() + 86_400_000;
}

const isDate = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x)
  && Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0, 10) === x;
const dateOf = (x: unknown) => isObject(x) && isDate(x.date) ? x.date : null;
function identity(x: unknown) {
  if (!isObject(x) || !isDate(x.date) || typeof x.venue !== "string"
    || typeof x.raceNumber !== "number" || !Number.isInteger(x.raceNumber) || x.raceNumber < 1 || x.raceNumber > 12) return null;
  const normalizedVenue = x.venue.normalize("NFKC").replace(/競輪場|競輪|\s/gu, "");
  return normalizedVenue ? JSON.stringify([x.date, normalizedVenue, x.raceNumber]) : null;
}

function parseMap(raw: string | null): Records {
  const parsed: unknown = raw == null ? {} : JSON.parse(raw);
  if (!isObject(parsed)) throw new Error("Invalid prediction map");
  return parsed;
}

function versionText(x: unknown): string {
  if (Array.isArray(x)) return "[" + x.map(versionText).join(",") + "]";
  if (isObject(x)) return "{" + Object.keys(x).sort().map(key => JSON.stringify(key) + ":" + versionText(x[key])).join(",") + "}";
  return JSON.stringify(x) ?? "null";
}

async function digest(x: unknown) {
  const hash = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(versionText(x)));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2,"0")).join("");
}

const isResultReceipt = (x: Receipt): x is ResultReceipt => x.kind === "result-only";
const validReceipt = (x: unknown): x is Receipt => isObject(x) && typeof x.key === "string"
  && isDate(x.date) && typeof x.result === "string" && /^[a-f0-9]{64}$/.test(x.result)
  && (x.kind === "result-only" ? !Object.hasOwn(x,"slot")
    : (x.kind === undefined || x.kind === "pair") && typeof x.slot === "string" && /^[a-f0-9]{64}$/.test(x.slot));
function readSettings(store: Pick<Store,"getItem">): Settings {
  const raw = store.getItem(PREDICTION_RETENTION_KEY);
  if (!raw) return { version: 1, receipts: [] };
  const x: unknown = JSON.parse(raw);
  if (!isObject(x) || x.version !== 1 || !Array.isArray(x.receipts) || !x.receipts.every(validReceipt)
    || new Set(x.receipts.map(x => x.key)).size !== x.receipts.length) throw new Error("Invalid retention receipts");
  return { version: 1, receipts: x.receipts };
}

function readPair(store: Pick<Store,"getItem">) {
  const raw = keys.map(key => store.getItem(key));
  const [slots,results] = raw.map(parseMap);
  return { raw, slots, results };
}

function pairDate(key: string, slot: unknown, result: unknown) {
  if (!isObject(slot) || !isObject(result) || slot.raceKey !== key || result.raceKey !== key
    || typeof slot.predictionText !== "string" || !slot.predictionText.trim()
    || (slot.saveState != null && slot.saveState !== "validated")
    || (result.saveState != null && result.saveState !== "validated")) return null;
  const idFromKey = /^prediction-slot:(\d{16})$/.exec(key)?.[1];
  const officialIds = [idFromKey,slot.raceId,result.raceId].filter(x=>x != null && x !== "");
  if (new Set(officialIds).size > 1 || officialIds.some(x=>typeof x!=="string" || !/^\d{16}$/.test(x))) return null;
  const id = identity(slot);
  return id && id === identity(result) ? dateOf(slot) : null;
}

function resultOnlyDate(key: string, result: unknown) {
  if (!isObject(result) || result.raceKey !== key || !identity(result)
    || (result.saveState != null && result.saveState !== "validated")) return null;
  const idFromKey = /^prediction-slot:(\d{16})$/.exec(key)?.[1];
  const ids = [idFromKey,result.raceId].filter(x=>x != null && x !== "");
  if (new Set(ids).size > 1 || ids.some(x=>typeof x!=="string" || !/^\d{16}$/.test(x))) return null;
  if (ids.some(x=>typeof x === "string" && Number(x.slice(-2)) !== result.raceNumber)) return null;
  const legacy = /^prediction-slot:(\d{4}-\d{2}-\d{2}):(.+):(\d+)$/.exec(key);
  const venueKey = (value: string) => value.normalize("NFKC").toLowerCase().replace(/競輪場|競輪|\s|[()（）]/gu, "");
  if (legacy && (legacy[1] !== result.date || Number(legacy[3]) !== result.raceNumber
    || venueKey(legacy[2]) !== venueKey(result.venue as string))) return null;
  if (!idFromKey && !legacy) return null;
  if (idFromKey && Number(idFromKey.slice(-2)) !== result.raceNumber) return null;
  return dateOf(result);
}

function receiptMatches(row: Receipt, slots: Records, results: Records) {
  const slot = slots[row.key], result = results[row.key];
  return isResultReceipt(row)
    ? !Object.hasOwn(slots,row.key) && resultOnlyDate(row.key,result) === row.date
    : pairDate(row.key,slot,result) === row.date;
}

function duplicateIdentities(slots: Records, results: Records) {
  const byId = new Map<string, Set<string>>();
  for (const map of [slots,results]) for (const [key,value] of Object.entries(map)) {
    const id = identity(value);
    if (id) {
      const aliases = byId.get(id) ?? new Set<string>();
      aliases.add(key); byId.set(id,aliases);
    }
  }
  return new Set([...byId].filter(([,aliases]) => aliases.size > 1).map(([id]) => id));
}

export function predictionRetentionBlocked(store: Pick<Store,"getItem">) {
  return store.getItem(PREDICTION_RETENTION_JOURNAL) !== null;
}

export function predictionRetentionEnabled(store: Pick<Store,"getItem">) {
  return store.getItem(PREDICTION_RETENTION_ENABLED) === "true";
}

function readJournal(store: Pick<Store,"getItem">): Journal | null {
  const raw = store.getItem(PREDICTION_RETENTION_JOURNAL);
  if (!raw) return null;
  const x: unknown = JSON.parse(raw);
  if (!isObject(x) || x.version !== 1 || !Array.isArray(x.selected) || !x.selected.length || !x.selected.every(validReceipt)
    || new Set(x.selected.map(x => x.key)).size !== x.selected.length) throw new Error("Invalid retention journal");
  return { version: 1, selected: x.selected };
}

export async function withPredictionWriteLock<T>(action: () => T | Promise<T>): Promise<T> {
  // Without Web Locks existing writes can continue only before retention has ever been enabled.
  if (!navigator.locks?.request) {
    if (window.localStorage.getItem(PREDICTION_RETENTION_KEY) !== null || predictionRetentionBlocked(window.localStorage)) {
      return Promise.reject(new Error("Prediction storage lock unavailable"));
    }
    return Promise.resolve().then(action);
  }
  return await navigator.locks.request(LOCK,{mode:"exclusive"},action);
}

export function makePredictionBackup(store: Pick<Store,"getItem">,origin: string) {
  if (predictionRetentionBlocked(store)) throw new Error("Retention requires recovery");
  return JSON.stringify({version:1,origin,savedAt:new Date().toISOString(),
    localStorage:Object.fromEntries(keys.map(key=>[key,store.getItem(key)]))});
}

export async function confirmPredictionBackup(store: Store, input: string, origin: string, day?: string) {
  if (predictionRetentionBlocked(store) || (day !== undefined && !isDate(day))) throw new Error("Invalid retention state");
  const parsed: unknown = JSON.parse(input);
  if (!isObject(parsed) || parsed.origin !== origin || parsed.version !== 1
    || typeof parsed.savedAt !== "string" || !Number.isFinite(Date.parse(parsed.savedAt))
    || !isObject(parsed.localStorage) || Object.keys(parsed.localStorage).length !== keys.length) throw new Error("Wrong backup source");
  const saved = parsed.localStorage;
  const raw = keys.map(key => {
    const x = saved[key];
    if (x !== null && typeof x !== "string") throw new Error("Missing backup map");
    return x;
  });
  const [backupSlots,backupResults] = raw.map(parseMap);
  const current = readPair(store);
  const aliases = duplicateIdentities(current.slots,current.results);
  const backupAliases = duplicateIdentities(backupSlots,backupResults);
  const matches: Receipt[] = [];
  for (const key of new Set([...Object.keys(current.slots),...Object.keys(current.results)])) {
    const slot = current.slots[key];
    const result = current.results[key];
    const resultOnly = !Object.hasOwn(current.slots,key);
    const date = resultOnly ? resultOnlyDate(key,result) : pairDate(key,slot,result);
    const id = identity(result);
    if (!date || (day !== undefined && date !== day) || aliases.has(id!) || backupAliases.has(id!)) continue;
    const row: Receipt = resultOnly ? {key,date,kind:"result-only",result:await digest(result)}
      : {key,date,slot:await digest(slot),result:await digest(result)};
    if (!receiptMatches(row,backupSlots,backupResults)
      || versionText(slot) !== versionText(backupSlots[key]) || versionText(result) !== versionText(backupResults[key])) continue;
    matches.push(row);
  }
  if (!matches.length) return 0;
  if (keys.some((key,i)=>store.getItem(key)!==current.raw[i])) throw new Error("Prediction maps changed before confirmation");
  const settings = readSettings(store);
  const selected = new Set(matches.map(match=>match.key));
  store.setItem(PREDICTION_RETENTION_KEY, JSON.stringify({version:1,receipts:[
    ...settings.receipts.filter(old=>!selected.has(old.key)),...matches,
  ]} satisfies Settings));
  return matches.length;
}

export async function previewPredictionRetention(store: Pick<Store,"getItem">, now = new Date()) {
  const activeDay = getJstOperationalDate(now), snapshot = readPair(store);
  const settings = readSettings(store);
  const receipts = new Map(settings.receipts.map(row=>[row.key,row]));
  const aliases = duplicateIdentities(snapshot.slots,snapshot.results);
  const nextSlots = {...snapshot.slots}, nextResults = {...snapshot.results};
  const selected: Receipt[] = [];
  let held = 0, retained = 0;
  for (const key of new Set([...Object.keys(snapshot.slots),...Object.keys(snapshot.results)])) {
    const slot = snapshot.slots[key], result = snapshot.results[key];
    const dates = [slot,result].filter(x=>x !== undefined).map(dateOf);
    if (dates.length && dates.every(date=>date && date>=activeDay)) { retained++; continue; }
    const ack = receipts.get(key);
    if (!ack || ack.date >= activeDay || !receiptMatches(ack,snapshot.slots,snapshot.results)
      || aliases.has(identity(result)!) || (!isResultReceipt(ack) && ack.slot !== await digest(slot))
      || ack.result !== await digest(result)) { held++; continue; }
    selected.push(ack);
    delete nextSlots[key];
    delete nextResults[key];
  }
  const projected = [JSON.stringify(nextSlots),JSON.stringify(nextResults)];
  const size = (raw: (string|null)[]) => raw.reduce((total,item)=>total+2*(item?.length ?? 0),0);
  const resultOnlyCount = selected.filter(isResultReceipt).length;
  return {activeDay,selected,resultOnlyCount,pairCount:selected.length-resultOnlyCount,held,retained,journal:predictionRetentionBlocked(store),beforeSlots:Object.keys(snapshot.slots).length,
    beforeResults:Object.keys(snapshot.results).length,nextSlots:Object.keys(nextSlots).length,nextResults:Object.keys(nextResults).length,
    beforeBytes:size(snapshot.raw),afterBytes:selected.length?size(projected):size(snapshot.raw),raw:snapshot.raw};
}

// Call under the same origin-wide lock used by every app writer.
export async function runPredictionRetention(store: Store,now = new Date()) {
  const running = readJournal(store);
  const plan = running ? null : await previewPredictionRetention(store,now);
  const selected = running?.selected ?? plan?.selected ?? [];
  if (!selected.length) return 0;
  const current = readPair(store), today = getJstOperationalDate(now);
  const aliases = duplicateIdentities(current.slots,current.results);
  if (plan && current.raw.some((raw,i)=>raw !== plan.raw[i])) throw new Error("Prediction maps changed during preview");
  for (const row of selected) {
    const slot = current.slots[row.key], result = current.results[row.key];
    if (row.date >= today || aliases.has(identity(slot) ?? "") || aliases.has(identity(result) ?? "")
      || (isResultReceipt(row) && Object.hasOwn(current.slots,row.key))
      || (!running && !receiptMatches(row,current.slots,current.results))
      || (!isResultReceipt(row) && Object.hasOwn(current.slots,row.key)
        && (dateOf(slot)!==row.date || await digest(slot)!==row.slot))
      || (Object.hasOwn(current.results,row.key) && (dateOf(result)!==row.date || await digest(result)!==row.result))) {
      throw new Error("Retention recovery requires the archived version");
    }
  }
  if (keys.some((key,i)=>store.getItem(key)!==current.raw[i])) throw new Error("Prediction maps changed before removal");
  const journal = JSON.stringify({ version:1,selected } satisfies Journal);
  if (!running) store.setItem(PREDICTION_RETENTION_JOURNAL,journal);
  const maps = [{...current.slots},{...current.results}];
  for(const row of selected) for(const map of maps) delete map[row.key];
  const next = maps.map(map=>JSON.stringify(map));
  try {
    for(let i=0;i<keys.length;i++) if (next[i]!==current.raw[i] && (current.raw[i] !== null || Object.keys(maps[i]).length)) {
      store.setItem(keys[i],next[i]);
    }
    store.removeItem(PREDICTION_RETENTION_JOURNAL);
  } catch(error) {
    if (!running) try {
      for(let i=0;i<keys.length;i++) {
        if(store.getItem(keys[i])===current.raw[i]) continue;
        if(store.getItem(keys[i])!==next[i]) throw new Error("Concurrent change");
        if(current.raw[i]===null) store.removeItem(keys[i]); else store.setItem(keys[i],current.raw[i]!);
      }
      store.removeItem(PREDICTION_RETENTION_JOURNAL);
    } catch {
      // Retain the journal and block aggregation/writes until exact recovery succeeds.
    }
    throw error;
  }
  const settings = readSettings(store), removed = new Set(selected.map(item=>item.key));
  try { store.setItem(PREDICTION_RETENTION_KEY,JSON.stringify({version:1,receipts:settings.receipts.filter(x=>!removed.has(x.key))})); }
  catch { /* Already removed; stale receipts cannot authorize a non-matching version. */ }
  return selected.length;
}

export function canApplyPredictionSnapshot(current: Records, incoming: Records, activeDay: string) {
  return Object.entries(incoming).every(([key,value]) => Object.hasOwn(current,key) || dateOf(value) === activeDay);
}

// Build a delta instead of replacing a map from a stale React snapshot in another tab.
export function applyPredictionStorageDelta<T>(
  raw: Record<string,T>, freshestView: Record<string,T>, before: Record<string,T>, after: Record<string,T>, activeDay: string,
) {
  const next = {...raw};
  for(const key of new Set([...Object.keys(before),...Object.keys(after)])) {
    if(versionText(before[key])===versionText(after[key])) continue;
    if(versionText(freshestView[key])!==versionText(before[key])) return null;
    const record = after[key] ?? before[key];
    if(dateOf(record)!==activeDay) return null;
    if(Object.hasOwn(after,key)) next[key]=after[key]; else delete next[key];
  }
  return next;
}
