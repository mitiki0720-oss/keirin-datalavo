export const PREDICTION_SLOT_STORAGE_KEY = "kurari-data-labo-prediction-slots";
export const PREDICTION_RESULT_STORAGE_KEY = "kurari-data-labo-prediction-results";
export const PREDICTION_RETENTION_KEY = "kurari-data-labo-prediction-retention-v1";
export const PREDICTION_RETENTION_JOURNAL = "kurari-data-labo-prediction-retention-journal-v1";
export const PREDICTION_RETENTION_ENABLED = "kurari-data-labo-prediction-retention-enabled-v1";
export const PREDICTION_RETENTION_EVENT = "kurari:prediction-retention-updated";
export const DAILY_WORK_METRICS_KEY = "keirin-quartet-daily-metrics";
export const DAILY_WORK_HITS_KEY = "kurari-data-labo-hit-notifications";
export const DAILY_WORK_FAVORITE_CACHE_KEY = "kurari-data-labo-favorite-rider-feed-cache";
const LOCK = "kurari-data-labo-prediction-writes";
const keys = [PREDICTION_SLOT_STORAGE_KEY, PREDICTION_RESULT_STORAGE_KEY, DAILY_WORK_METRICS_KEY,
  DAILY_WORK_HITS_KEY, DAILY_WORK_FAVORITE_CACHE_KEY] as const;
type Fields = Record<string, unknown>;
type Records = Record<string, unknown>;
const isObject = (x: unknown): x is Fields => x != null && typeof x === "object" && !Array.isArray(x);
const isDate = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x)
  && Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0,10) === x;
export const isDailyWorkDate = isDate;
const dateOf = (x: unknown) => isObject(x) && isDate(x.date) ? x.date : null;
const stable = (x: unknown): string => Array.isArray(x) ? "[" + x.map(stable).join(",") + "]"
  : isObject(x) ? "{" + Object.keys(x).sort().map(k=>JSON.stringify(k)+":"+stable(x[k])).join(",") + "}"
    : JSON.stringify(x) ?? "null";
export function getJstOperationalDate(now = new Date()) {
  return new Date(now.getTime()+7*3_600_000).toISOString().slice(0,10);
}
export function nextJstRetentionBoundary(now = new Date()) {
  return Date.parse(`${getJstOperationalDate(now)}T02:00:00+09:00`)+86_400_000;
}
function identity(x: unknown) {
  if (!isObject(x) || !isDate(x.date) || typeof x.venue !== "string" || !x.venue.trim()
    || !Number.isInteger(x.raceNumber) || Number(x.raceNumber)<1 || Number(x.raceNumber)>12) return null;
  return JSON.stringify([x.date,x.venue.normalize("NFKC").toLowerCase().replace(/競輪場|競輪|\s|[()（）]/gu,""),x.raceNumber]);
}
function raceDate(key: string, value: unknown, slot = false) {
  const cleared = isObject(value) && value.predictionText === "" && value.predictionJson == null
    && value.saveState === "validated" && typeof value.predictionClearedAt === "string"
    && Number.isFinite(Date.parse(value.predictionClearedAt));
  if (!isObject(value) || value.raceKey !== key || !identity(value)
    || (value.saveState != null && value.saveState !== "validated")
    || (slot && !cleared && (typeof value.predictionText !== "string" || !value.predictionText.trim()))) return null;
  const id = /^prediction-slot:(\d{16})$/.exec(key)?.[1];
  const ids = [id,value.raceId].filter(x=>x != null && x!=="");
  if (new Set(ids).size>1 || ids.some(x=>typeof x!=="string" || !/^\d{16}$/.test(x)
    || Number(x.slice(-2))!==value.raceNumber)) return null;
  const legacy = /^prediction-slot:(\d{4}-\d{2}-\d{2}):(.+):(\d+)$/.exec(key);
  if (!id && !legacy) return null;
  if (legacy && identity({date:legacy[1],venue:legacy[2],raceNumber:Number(legacy[3])})!==identity(value)) return null;
  return dateOf(value);
}
function parse(raw: string | null): unknown { try { return raw === null ? null : JSON.parse(raw); } catch { return undefined; } }
function snapshot(store: Pick<Storage,"getItem">) {
  const raw = keys.map(key=>store.getItem(key)), values = raw.map(parse);
  if (values.slice(0,2).some(x=>x!==null && !isObject(x))) throw Error("Invalid prediction map");
  return {raw,slots:(values[0]??{}) as Records,results:(values[1]??{}) as Records,
    daily:values[2],hits:values[3],favorite:values[4]};
}
const favoriteId = (x: unknown) => isObject(x) && typeof x.rider==="string" && typeof x.venue==="string"
  && isDate(x.startDate) && isDate(x.endDate) && x.startDate<=x.endDate
  ? stable([x.rider,x.venue,x.startDate,x.endDate,x.raceNumber??null]) : null;
function duplicateIds(values: unknown[], id: (x: unknown)=>string|null) {
  const counts = new Map<string,number>();
  for (const value of values) { const key=id(value); if(key) counts.set(key,(counts.get(key)??0)+1); }
  return new Set([...counts].filter(([,n])=>n>1).map(([key])=>key));
}
export const predictionRetentionBlocked = (store: Pick<Storage,"getItem">) => store.getItem(PREDICTION_RETENTION_JOURNAL)!==null;
// Legacy opt-in is NOT deletion authorization.
export const predictionRetentionEnabled = (store: Pick<Storage,"getItem">) => store.getItem(PREDICTION_RETENTION_ENABLED)==="true";
// Caller holds the common Web Lock. Only remove the obsolete ON flag, never the journal.
export function pauseLegacyPredictionRetention(store: Pick<Storage,"getItem"|"removeItem">) {
  if (!predictionRetentionEnabled(store)) return false;
  store.removeItem(PREDICTION_RETENTION_ENABLED);
  if (store.getItem(PREDICTION_RETENTION_ENABLED)!==null) throw Error("Legacy retention pause not verified");
  return true;
}
// Fence is shared with the candidate activation. Check after acquiring the lock,
// including work queued before activation. No original data is modified here.
export function assertLegacyPredictionBackendWritable(){
  if(typeof window!=="undefined"&&window.localStorage.getItem("kurari-data-labo-prediction-backend-v1")!==null)
    throw Error("LEGACY_BACKEND_FENCED");
}
export async function withPredictionWriteLock<T>(action:()=>T|Promise<T>,scope:"work"|"auxiliary"="work"): Promise<T> {
  const guarded=()=>{if(scope==="work")assertLegacyPredictionBackendWritable();return action();};
  if (!navigator.locks?.request) {
    if (window.localStorage.getItem(PREDICTION_RETENTION_KEY)!==null || predictionRetentionEnabled(window.localStorage)
      || predictionRetentionBlocked(window.localStorage)) throw Error("Prediction storage lock unavailable");
    return Promise.resolve().then(guarded);
  }
  return navigator.locks.request(LOCK,{mode:"exclusive"},guarded);
}
export async function previewPredictionRetention(store:Pick<Storage,"getItem">,now=new Date()) {
  const activeDay=getJstOperationalDate(now), s=snapshot(store);
  let legacyCandidates=0;
  const aliasKeys=new Map<string,Set<string>>();
  for(const map of [s.slots,s.results]) for(const [key,value] of Object.entries(map)) {
    const id=identity(value); if(id) {const set=aliasKeys.get(id)??new Set<string>();set.add(key);aliasKeys.set(id,set);}
  }
  let held=0,retained=0;
  for(const key of new Set([...Object.keys(s.slots),...Object.keys(s.results)])) {
    const slot=s.slots[key],result=s.results[key],hasSlot=Object.hasOwn(s.slots,key),hasResult=Object.hasOwn(s.results,key);
    const dates=[...(hasSlot?[dateOf(slot)]:[]),...(hasResult?[dateOf(result)]:[])];
    if(dates.every(d=>d && d>=activeDay)) {retained++;continue;}
    const date=hasSlot?raceDate(key,slot,true):raceDate(key,result);
    const id=identity(hasSlot?slot:result);
    if(!date || date>=activeDay || (hasResult && raceDate(key,result)!==date)
      || (hasSlot && hasResult && identity(slot)!==identity(result)) || (id && (aliasKeys.get(id)?.size??0)>1)) {held++;continue;}
    legacyCandidates++;
  }
  let auxiliaryHeld=0;
  if(isObject(s.daily)) for(const [key,value] of Object.entries(s.daily)) {
    if(isDate(key) && isObject(value) && value.date===key) {
      if(key<activeDay) legacyCandidates++;
    } else auxiliaryHeld++;
  } else if(s.daily!==null) auxiliaryHeld++;
  if(Array.isArray(s.hits)) {
    const duplicates=duplicateIds(s.hits,x=>isObject(x)&&typeof x.id==="string"?x.id:null);
    for(const value of s.hits) {
      if(!isObject(value) || typeof value.id!=="string" || !dateOf(value) || !identity(value) || duplicates.has(value.id)) {auxiliaryHeld++;continue;}
      if((value.date as string)<activeDay) legacyCandidates++;
    }
  } else if(s.hits!==null) auxiliaryHeld++;
  if(isObject(s.favorite) && Array.isArray(s.favorite.items)) {
    const duplicates=duplicateIds(s.favorite.items,favoriteId);
    for(const value of s.favorite.items) {
      const key=favoriteId(value);
      if(!key || duplicates.has(key)) {auxiliaryHeld++;continue;}
      const end=(value as Fields).endDate as string;
      if(end<activeDay) legacyCandidates++;
    }
    if(!s.favorite.items.length && isDate(s.favorite.cachedDate) && s.favorite.cachedDate<activeDay)
      legacyCandidates++;
  } else if(s.favorite!==null) auxiliaryHeld++;
  const bytes=s.raw.reduce((n,x)=>n+2*(x?.length??0),0);
  // C01: no deletion eligibility. Legacy candidates are informational only.
  return {activeDay,selected:[] as never[],pairCount:0,resultOnlyCount:0,slotOnlyCount:0,auxiliaryCount:0,
    legacyCandidates,held:held+auxiliaryHeld+legacyCandidates,retained,journal:predictionRetentionBlocked(store),
    beforeSlots:Object.keys(s.slots).length,beforeResults:Object.keys(s.results).length,
    nextSlots:Object.keys(s.slots).length,nextResults:Object.keys(s.results).length,beforeBytes:bytes,afterBytes:bytes};
}
// Compatibility guard: never expire anything or forward-replay a journal.
export async function runPredictionRetention(store:Pick<Storage,"getItem">,_now=new Date()) {
  if(predictionRetentionBlocked(store)) throw Error("Legacy retention journal requires independent recovery review");
  return 0;
}
export function canApplyPredictionSnapshot(current:Records,incoming:Records,activeDay:string) {
  return Object.entries(incoming).every(([key,value])=>
    !(isObject(current[key]) && current[key].predictionClearedAt && stable(current[key])!==stable(value))
    && (Object.hasOwn(current,key) || dateOf(value)===activeDay));
}
export function applyPredictionStorageDelta<T>(raw:Record<string,T>,freshestView:Record<string,T>,before:Record<string,T>,after:Record<string,T>,activeDay:string) {
  const next={...raw};
  for(const key of new Set([...Object.keys(before),...Object.keys(after)])) {
    if(stable(before[key])===stable(after[key])) continue;
    if(isObject(raw[key]) && raw[key].predictionClearedAt && Object.hasOwn(after,key)) return null;
    if(stable(freshestView[key])!==stable(before[key]) || dateOf(after[key]??before[key])!==activeDay) return null;
    if(Object.hasOwn(after,key)) next[key]=after[key];else delete next[key];
  }
  return next;
}
export function pruneExpiredSessionWorkData(store:Pick<Storage,"getItem"|"removeItem"|"length"|"key">,day=getJstOperationalDate()) {
  let removed=0;
  for(const key of Array.from({length:store.length},(_,i)=>store.key(i)).filter((x):x is string=>Boolean(x))) {
    if(!key.startsWith("kurari-weather-v1:")) continue;
    const date=/::(\d{4}-\d{2}-\d{2})::/.exec(key)?.[1];
    const value=parse(store.getItem(key));
    if(date && isDate(date) && date<day && isObject(value) && isObject(value.data) && Number.isFinite(value.fetchedAt)) {store.removeItem(key);removed++;}
  }
  const navigationKey="kurari-data-labo-prediction-navigation-target",navigation=parse(store.getItem(navigationKey));
  if(isObject(navigation) && isDate(navigation.date) && navigation.date<day) {
    for(const key of [navigationKey,"kurari-data-labo-selected-prediction-venue","kurari-data-labo-prediction-scroll-reset"]) store.removeItem(key);
  }
  return removed;
}

 // Current weather cache only. Never touch legacy originals, other
 // session keys, or unrecognized/corrupt entries.
export const PREDICTION_WEATHER_SESSION_CACHE_PREFIX = "kurari-weather-v2:";
export function predictionWeatherCacheDayMatch(cacheKey:string,fetchedAt:unknown,day=getJstOperationalDate()):boolean|null {
  const match=/^[^:]+::(current|\d{4}-\d{2}-\d{2})::(current|(?:[01]?\d|2[0-3]):[0-5]\d)$/.exec(cacheKey);
  if(!match || (match[1]!=="current"&&!isDate(match[1])) || !isDate(day) ||
      typeof fetchedAt!=="number" || !Number.isFinite(new Date(fetchedAt).getTime()))return null;
  // Check both the forecast target (if specified) and the acquisition day.
  return (match[1]==="current"||match[1]===day)&&getJstOperationalDate(new Date(fetchedAt))===day;
}
export function prunePredictionWeatherSessionCache(store:Pick<Storage,"getItem"|"removeItem"|"length"|"key">,day=getJstOperationalDate()) {
  let removed=0;
  for(const key of Array.from({length:store.length},(_,i)=>store.key(i)).filter((x):x is string=>Boolean(x))) {
    if(!key.startsWith(PREDICTION_WEATHER_SESSION_CACHE_PREFIX))continue;
    const value=parse(store.getItem(key));
    if(isObject(value)&&isObject(value.data)&&predictionWeatherCacheDayMatch(key.slice(PREDICTION_WEATHER_SESSION_CACHE_PREFIX.length),value.fetchedAt,day)===false){
      store.removeItem(key);removed++;
    }
  }
  return removed;
}
