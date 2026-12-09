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
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Fields = Record<string, unknown>;
type Records = Record<string, unknown>;
type Pair = { key: string; date: string; slot: string; result: string; kind?: "pair" };
type SoloResult = { key: string; date: string; result: string; kind: "result-only" };
type SoloSlot = { key: string; date: string; slot: string; kind: "slot-only" };
type Auxiliary = { key: string; date: string; value: string; kind: "daily" | "hit" | "favorite" | "empty-cache" };
type Receipt = Pair | SoloResult | SoloSlot | Auxiliary;
type Journal = { version: 1; selected: Receipt[] };
const isObject = (x: unknown): x is Fields => x != null && typeof x === "object" && !Array.isArray(x);
const isDate = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x)
  && Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0,10) === x;
export const isDailyWorkDate = isDate;
const dateOf = (x: unknown) => isObject(x) && isDate(x.date) ? x.date : null;
const stable = (x: unknown): string => Array.isArray(x) ? "[" + x.map(stable).join(",") + "]"
  : isObject(x) ? "{" + Object.keys(x).sort().map(k=>JSON.stringify(k)+":"+stable(x[k])).join(",") + "}"
    : JSON.stringify(x) ?? "null";
async function digest(x: unknown) {
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(stable(x)));
  return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join("");
}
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
function snapshot(store: Pick<Store,"getItem">) {
  const raw = keys.map(key=>store.getItem(key)), values = raw.map(parse);
  if (values.slice(0,2).some(x=>x!==null && !isObject(x))) throw Error("Invalid prediction map");
  return {raw,slots:(values[0]??{}) as Records,results:(values[1]??{}) as Records,
    daily:values[2],hits:values[3],favorite:values[4]};
}
type Snapshot = ReturnType<typeof snapshot>;
const favoriteId = (x: unknown) => isObject(x) && typeof x.rider==="string" && typeof x.venue==="string"
  && isDate(x.startDate) && isDate(x.endDate) && x.startDate<=x.endDate
  ? stable([x.rider,x.venue,x.startDate,x.endDate,x.raceNumber??null]) : null;
function duplicateIds(values: unknown[], id: (x: unknown)=>string|null) {
  const counts = new Map<string,number>();
  for (const value of values) { const key=id(value); if(key) counts.set(key,(counts.get(key)??0)+1); }
  return new Set([...counts].filter(([,n])=>n>1).map(([key])=>key));
}
function readJournal(store: Pick<Store,"getItem">): Journal | null {
  const raw=store.getItem(PREDICTION_RETENTION_JOURNAL); if(raw===null) return null;
  const value=parse(raw), hash=(x:unknown)=>typeof x==="string" && /^[a-f0-9]{64}$/.test(x);
  if (!isObject(value) || value.version!==1 || !Array.isArray(value.selected) || !value.selected.length
    || !value.selected.every(x=>isObject(x) && typeof x.key==="string" && isDate(x.date)
      && (x.kind==="result-only" ? hash(x.result) && !Object.hasOwn(x,"slot")
        : x.kind==="slot-only" ? hash(x.slot) && !Object.hasOwn(x,"result")
          : ["daily","hit","favorite","empty-cache"].includes(String(x.kind)) ? hash(x.value)
            : (x.kind===undefined || x.kind==="pair") && hash(x.slot) && hash(x.result)))
    || new Set(value.selected.map(x=>`${x.kind??"pair"}:${x.key}`)).size!==value.selected.length) throw Error("Invalid retention journal");
  return value as Journal;
}
export const predictionRetentionBlocked = (store: Pick<Store,"getItem">) => store.getItem(PREDICTION_RETENTION_JOURNAL)!==null;
export const predictionRetentionEnabled = (store: Pick<Store,"getItem">) => store.getItem(PREDICTION_RETENTION_ENABLED)==="true";
export async function withPredictionWriteLock<T>(action:()=>T|Promise<T>): Promise<T> {
  if (!navigator.locks?.request) {
    if (window.localStorage.getItem(PREDICTION_RETENTION_KEY)!==null || predictionRetentionEnabled(window.localStorage)
      || predictionRetentionBlocked(window.localStorage)) throw Error("Prediction storage lock unavailable");
    return Promise.resolve().then(action);
  }
  return navigator.locks.request(LOCK,{mode:"exclusive"},action);
}
export async function previewPredictionRetention(store:Pick<Store,"getItem">,now=new Date()) {
  const activeDay=getJstOperationalDate(now), s=snapshot(store), selected:Receipt[]=[];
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
    selected.push(hasSlot && hasResult ? {key,date,slot:await digest(slot),result:await digest(result)}
      : hasSlot ? {kind:"slot-only",key,date,slot:await digest(slot)}
        : {kind:"result-only",key,date,result:await digest(result)});
  }
  let auxiliaryHeld=0;
  if(isObject(s.daily)) for(const [key,value] of Object.entries(s.daily)) {
    if(isDate(key) && isObject(value) && value.date===key) {
      if(key<activeDay) selected.push({kind:"daily",key,date:key,value:await digest(value)});
    } else auxiliaryHeld++;
  } else if(s.daily!==null) auxiliaryHeld++;
  if(Array.isArray(s.hits)) {
    const duplicates=duplicateIds(s.hits,x=>isObject(x)&&typeof x.id==="string"?x.id:null);
    for(const value of s.hits) {
      if(!isObject(value) || typeof value.id!=="string" || !dateOf(value) || !identity(value) || duplicates.has(value.id)) {auxiliaryHeld++;continue;}
      if((value.date as string)<activeDay) selected.push({kind:"hit",key:value.id,date:value.date as string,value:await digest(value)});
    }
  } else if(s.hits!==null) auxiliaryHeld++;
  if(isObject(s.favorite) && Array.isArray(s.favorite.items)) {
    const duplicates=duplicateIds(s.favorite.items,favoriteId);
    for(const value of s.favorite.items) {
      const key=favoriteId(value);
      if(!key || duplicates.has(key)) {auxiliaryHeld++;continue;}
      const end=(value as Fields).endDate as string;
      if(end<activeDay) selected.push({kind:"favorite",key,date:end,value:await digest(value)});
    }
    if(!s.favorite.items.length && isDate(s.favorite.cachedDate) && s.favorite.cachedDate<activeDay)
      selected.push({kind:"empty-cache",key:DAILY_WORK_FAVORITE_CACHE_KEY,date:s.favorite.cachedDate,value:await digest(s.favorite)});
  } else if(s.favorite!==null) auxiliaryHeld++;
  const projected=await removeSelected(s,selected,false,activeDay), size=(raw:(string|null)[])=>raw.reduce((n,x)=>n+2*(x?.length??0),0);
  const resultOnlyCount=selected.filter(x=>x.kind==="result-only").length,slotOnlyCount=selected.filter(x=>x.kind==="slot-only").length;
  const pairCount=selected.filter(x=>x.kind===undefined || x.kind==="pair").length;
  return {activeDay,selected,pairCount,resultOnlyCount,slotOnlyCount,auxiliaryCount:selected.length-pairCount-resultOnlyCount-slotOnlyCount,
    held:held+auxiliaryHeld,retained,journal:predictionRetentionBlocked(store),beforeSlots:Object.keys(s.slots).length,beforeResults:Object.keys(s.results).length,
    nextSlots:Object.keys(projected.slots).length,nextResults:Object.keys(projected.results).length,beforeBytes:size(s.raw),afterBytes:size(projected.raw),raw:s.raw};
}
async function removeSelected(s:Snapshot,selected:Receipt[],recovering:boolean,today:string) {
  const slots={...s.slots},results={...s.results},daily=isObject(s.daily)?{...s.daily}:s.daily;
  let hits=Array.isArray(s.hits)?[...s.hits]:s.hits,favorite=isObject(s.favorite)?{...s.favorite}:s.favorite;
  const touched=new Set<number>();
  for(const row of selected) {
    if(row.date>=today) throw Error("Cannot expire active/future data");
    const check=async(value:unknown,hash:string,present:boolean)=>{
      if(!present) {if(!recovering) throw Error("Retention data missing");return;}
      if(await digest(value)!==hash) throw Error("Retention version changed");
    };
    if(row.kind==="daily") {
      if(!isObject(daily)) throw Error("Invalid daily metrics");
      if(Object.hasOwn(daily,row.key) && (row.key!==row.date || dateOf(daily[row.key])!==row.date)) throw Error("Daily metrics date changed");
      await check(daily[row.key],row.value,Object.hasOwn(daily,row.key));delete daily[row.key];touched.add(2);
    } else if(row.kind==="hit" || row.kind==="favorite") {
      const list=row.kind==="hit"?hits:isObject(favorite)?favorite.items:undefined;
      if(row.kind==="favorite" && favorite===null && recovering) continue;
      if(!Array.isArray(list)) throw Error("Invalid work cache");
      const matching=list.filter(x=>row.kind==="hit"?isObject(x)&&x.id===row.key:favoriteId(x)===row.key);
      if(matching.length>1) throw Error("Duplicate work cache identity");
      if(matching.length && (row.kind==="hit" ? dateOf(matching[0])!==row.date : (matching[0] as Fields).endDate!==row.date)) throw Error("Work cache date changed");
      await check(matching[0],row.value,matching.length===1);
      const next=list.filter(x=>!matching.includes(x));
      if(row.kind==="hit") {hits=next;touched.add(3);} else {favorite={...(favorite as Fields),items:next};touched.add(4);}
    } else if(row.kind==="empty-cache") {
      if(favorite!==null && (!isObject(favorite) || favorite.cachedDate!==row.date || !Array.isArray(favorite.items) || favorite.items.length)) throw Error("Cache state changed");
      await check(favorite,row.value,favorite!==null);favorite=null;touched.add(4);
    } else {
      const hasSlot=Object.hasOwn(slots,row.key),hasResult=Object.hasOwn(results,row.key);
      if((row.kind==="result-only" && hasSlot) || (row.kind==="slot-only" && hasResult)) throw Error("Retention shape changed");
      if((hasSlot && raceDate(row.key,slots[row.key],true)!==row.date) || (hasResult && raceDate(row.key,results[row.key])!==row.date)) throw Error("Race work date changed");
      const selectedIdentity=identity(slots[row.key]??results[row.key]);
      if(selectedIdentity && [s.slots,s.results].some(map=>Object.entries(map).some(([key,value])=>key!==row.key && identity(value)===selectedIdentity))) throw Error("Race work alias appeared");
      if("slot" in row) {await check(slots[row.key],row.slot,hasSlot);delete slots[row.key];touched.add(0);}
      if("result" in row) {await check(results[row.key],row.result,hasResult);delete results[row.key];touched.add(1);}
    }
  }
  if(isObject(favorite) && Array.isArray(favorite.items) && !favorite.items.length && isDate(favorite.cachedDate) && favorite.cachedDate<today) favorite=null;
  const values=[slots,results,daily,hits,favorite],raw=[...s.raw];
  for(const index of touched) raw[index]=values[index]===null?null:JSON.stringify(values[index]);
  return {raw,slots,results};
}
// All persistent writers share this lock. Fingerprints also recover existing P2 pair journals.
export async function runPredictionRetention(store:Store,now=new Date()) {
  const running=readJournal(store),plan=running?null:await previewPredictionRetention(store,now);
  const selected=running?.selected??plan?.selected??[];if(!selected.length) return 0;
  const current=snapshot(store);
  if(plan && current.raw.some((raw,i)=>raw!==plan.raw[i])) throw Error("Work data changed during preview");
  const next=await removeSelected(current,selected,Boolean(running),getJstOperationalDate(now));
  if(keys.some((key,i)=>store.getItem(key)!==current.raw[i])) throw Error("Work data changed before expiry");
  if(!running) store.setItem(PREDICTION_RETENTION_JOURNAL,JSON.stringify({version:1,selected} satisfies Journal));
  try {
    for(let i=0;i<keys.length;i++) if(next.raw[i]!==current.raw[i]) {
      if(store.getItem(keys[i])!==current.raw[i]) throw Error("Concurrent work data change");
      if(next.raw[i]===null) store.removeItem(keys[i]);else store.setItem(keys[i],next.raw[i]!);
    }
    store.removeItem(PREDICTION_RETENTION_JOURNAL);
  } catch(error) {
    if(!running) try {
      for(let i=0;i<keys.length;i++) {
        const actual=store.getItem(keys[i]);if(actual===current.raw[i]) continue;
        if(actual!==next.raw[i]) throw Error("Concurrent work data change");
        if(current.raw[i]===null) store.removeItem(keys[i]);else store.setItem(keys[i],current.raw[i]!);
      }
      store.removeItem(PREDICTION_RETENTION_JOURNAL);
    } catch { /* Keep journal and block writers until exact recovery succeeds. */ }
    throw error;
  }
  return selected.length;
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
