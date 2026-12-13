// Read-only estimates; never write, clear, export, or log storage values.
// localStorage is shared by all paths on the origin; sessionStorage is tab-local.
type ReadStore = Pick<Storage,"length"|"key"|"getItem">;
const SLOT = "kurari-data-labo-prediction-slots";
const RESULT = "kurari-data-labo-prediction-results";
const REFERENCE = "kurari:prediction-reference-archive:v1";
const DRAFT = "kurari-data-labo-unsaved-prediction-draft";
const isRecord = (x: unknown): x is Record<string,unknown> => x !== null && typeof x === "object" && !Array.isArray(x);
const isDate = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) &&
  Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0,10) === x;
const jsonBytes = (value: unknown) => 2 * (JSON.stringify(value)?.length ?? 0);
function classify(key: string) {
  if (key.startsWith("kurari-boat-data-labo-")) return "boat";
  if (key.startsWith("kurari-data-labo-") || key.startsWith("keirin-quartet-") ||
      key.startsWith("kurari-weather-v1:") || key === REFERENCE) return "keirin";
  return "other";
}
function details(key: string, raw: string, day: string) {
  if (![SLOT,RESULT,REFERENCE,DRAFT].includes(key)) return null;
  let data: unknown;
  try { data=JSON.parse(raw); } catch { return {status:"INVALID_JSON" as const}; }
  const list=key===REFERENCE ? (Array.isArray(data)?data:null) :
    key===DRAFT ? (isRecord(data)?[data]:null) : (isRecord(data)?Object.values(data):null);
  if (!list) return {status:"INVALID_SHAPE" as const};
  const counts={past:0,active:0,future:0,unknown:0};
  let rawBytes=0,structuredBytes=0,pending=0;
  for (const row of list) {
    const date=isRecord(row)?row.date:undefined;
    counts[!isDate(date)?"unknown":date<day?"past":date===day?"active":"future"]++;
    if (!isRecord(row)) continue;
    const original=key===REFERENCE?row.raw:key===DRAFT?row.text:row.predictionText;
    if (typeof original==="string") rawBytes+=jsonBytes(original);
    if (Object.hasOwn(row,"predictionJson")) structuredBytes+=jsonBytes(row.predictionJson);
    if (row.saveState==="pending") pending++;
  }
  return {status:"COUNTED" as const,count:list.length,counts,rawBytes,structuredBytes,pending};
}
export function auditPredictionStorage(store: ReadStore, day: string) {
  if (!isDate(day)) throw Error("Invalid operational day");
  const totals={keirin:0,boat:0,other:0};
  const rows: {key:string;bytes:number;detail:ReturnType<typeof details>}[]=[];
  const length=store.length, seen=new Set<string>();
  // Do not return or retain a copy of any unrelated storage value.
  for (let i=0;i<length;i++) {
    const key=store.key(i);
    if (key===null || seen.has(key)) throw Error("Storage changed during audit");
    seen.add(key);
    const raw=store.getItem(key);
    if (raw===null) throw Error("Storage changed during audit");
    const group=classify(key),bytes=2*(key.length+raw.length);
    totals[group]+=bytes;
    if (group==="keirin") rows.push({key,bytes,detail:details(key,raw,day)});
  }
  if (store.length!==length) throw Error("Storage changed during audit");
  return {day,totals,totalBytes:totals.keirin+totals.boat+totals.other,
    rows:rows.sort((a,b)=>b.bytes-a.bytes || a.key.localeCompare(b.key))};
}
