import { predictionStorageErrorCode, reportPredictionStorageIssue, type PredictionStorageReporter } from "./predictionStorageDiagnostics";
import { parseKeirinCanonicalPredictionBlock } from "./keirinPredictionCanonicalFormat";
import type { PredictionArchiveKind } from "./predictionArchiveRouting";
import type { PredictionSaveTarget } from "./predictionSaveRouting";

// Separate local archive: never read by the formal slot, result settlement,
// numeric metrics, Slack or DB export paths. Records are not ASOF evidence.
export const PREDICTION_REFERENCE_ARCHIVE_KEY = "kurari:prediction-reference-archive:v1";
export type PredictionReferenceRecord = PredictionSaveTarget & {
  raceKey: string; raw: string; kind: PredictionArchiveKind; savedAt: string; reasons: string[];
};
type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "getItem" | "setItem">;
const kinds = ["reference","excluded","late-review","legacy-review","original-review","raw-draft"];
function isRecord(value:unknown): value is PredictionReferenceRecord {
  if (!value || typeof value !== "object") return false;
  const r = value as Partial<PredictionReferenceRecord>;
  return typeof r.raceKey === "string" && !!r.raceKey && typeof r.raw === "string" && !!r.raw.trim()
    && typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date)
    && typeof r.venue === "string" && !!r.venue.trim()
    && typeof r.raceNumber === "number" && Number.isInteger(r.raceNumber) && r.raceNumber >= 1 && r.raceNumber <= 12
    && typeof r.kind === "string" && kinds.includes(r.kind)
    && typeof r.savedAt === "string" && Number.isFinite(Date.parse(r.savedAt))
    && Array.isArray(r.reasons) && r.reasons.every(x => typeof x === "string");
}
function decode(raw:string|null):PredictionReferenceRecord[] {
  const data:unknown = raw === null ? [] : JSON.parse(raw);
  if (!Array.isArray(data) || !data.every(isRecord)) throw Error("INVALID_REFERENCE_ARCHIVE");
  return data;
}
export function readPredictionReferenceArchive(storage:ReadStorage):PredictionReferenceRecord[] {
  return decode(storage.getItem(PREDICTION_REFERENCE_ARCHIVE_KEY));
}
export function appendPredictionReferenceArchive(storage:WriteStorage, record:PredictionReferenceRecord, report?:PredictionStorageReporter):"saved"|"unchanged"|"blocked" {
  let stage = "reference-read";
  const fail = (code:string) => { reportPredictionStorageIssue(report,code,stage); return "blocked" as const; };
  try {
    if (!isRecord(record) || record.kind === "raw-draft") return fail("INVALID_REFERENCE_RECORD");
    const previous=storage.getItem(PREDICTION_REFERENCE_ARCHIVE_KEY);
    const records=decode(previous);
    if (records.some(r=>r.raceKey===record.raceKey && r.date===record.date && r.venue===record.venue && r.raceNumber===record.raceNumber && r.raw===record.raw && r.kind===record.kind)) return "unchanged";
    const next=JSON.stringify([...records,record]);
    if (storage.getItem(PREDICTION_REFERENCE_ARCHIVE_KEY)!==previous) return fail("CONCURRENT_CHANGE");
    stage = "reference-write";
    storage.setItem(PREDICTION_REFERENCE_ARCHIVE_KEY,next);
    return storage.getItem(PREDICTION_REFERENCE_ARCHIVE_KEY)===next?"saved":fail("READBACK_MISMATCH");
  } catch (error) { return fail(predictionStorageErrorCode(error)); }
}
// Explicit non-ticket lists inside the reference prose. Do not infer combinations
// from commentary, NC1 JSON or result text. The raw text is always preserved.
export function parsePredictionReferenceCandidates(raw:string) {
  const lines=raw.normalize("NFKC").replace(/\r\n?/g,"\n").split("\n").map(x=>x.trim());
  const memo=lines.slice(lines.indexOf("【設計メモ】")+1);
  const read=(key:string)=>memo.filter(l=>l.startsWith(key+":")).map(l=>l.slice(key.length+1).trim());
  if (read("evaluationEligibility").join("")!=="REFERENCE_ONLY" ||
    read("analysisTimeClass").some(x=>!["PRE_START","POST_START_REFERENCE"].includes(x)) ||
    read("analysisTimeClass").length!==1 || read("analysisStatus").includes("CANCELLED")) return {main:[],alternate:[]};
  const start=lines.indexOf("【展開】"),end=lines.indexOf("【買い目】");
  if(start<0||end<=start) return {main:[],alternate:[]};
  const section=lines.slice(start+1,end);
  const heading=section.indexOf("■参考分析(購入・正式成績対象外)");
  if(heading<0)return {main:[],alternate:[]};
  const rest=section.slice(heading+1);
  const boundary=rest.findIndex(l=>l.startsWith("■"));
  const block=boundary<0?rest:rest.slice(0,boundary);
  const list=(label:string):string[]=>{
    const values=block.filter(l=>l.startsWith(label+":")).map(l=>l.slice(label.length+1).trim());
    if(values.length!==1||values[0]==="なし"||values[0]==="判定不能")return [];
    const items=values[0].split(/[,、\s]+/u).filter(Boolean);
    return items.length<=30&&items.every(x=>/^[1-9]-[1-9]-[1-9]$/.test(x)&&new Set(x.split("-")).size===3)&&new Set(items).size===items.length?items:[];
  };
  const main=list("参考本線候補"),alternate=list("参考別展開候補");
  if(alternate.some(x=>main.includes(x)))return {main:[],alternate:[]};
  return {main,alternate};
}

 // Review coverage only. Never pass these records into formal prediction slots,
 // result settlement, numeric metrics, or Slack. The analysis TXT may include raw reference originals with evidence.
 export function selectPredictionReferenceRecords(records:readonly PredictionReferenceRecord[],date:string,venue?:string) {
   const key=(v:string)=>v.normalize("NFKC").replace(/競輪場|競輪/g,"").trim();
   return records.filter(r=>r.date===date && (venue===undefined || key(r.venue)===key(venue)));
 }
 export function getPredictionSavedCoverage(target:readonly number[],normal:readonly number[],records:readonly PredictionReferenceRecord[]) {
   const distinct=(values:readonly number[])=>[...new Set(values.filter(n=>Number.isInteger(n)&&n>=1&&n<=12))].sort((a,b)=>a-b);
   const normalRaceNumbers=distinct(normal);
   const referenceRaceNumbers=distinct(records.map(r=>r.raceNumber));
   const savedRaceNumbers=distinct([...normalRaceNumbers,...referenceRaceNumbers]);
   const targetRaceNumbers=distinct([...target,...savedRaceNumbers]);
   const referenceOnlyRaceNumbers=referenceRaceNumbers.filter(n=>!normalRaceNumbers.includes(n));
   const missingRaceNumbers=targetRaceNumbers.filter(n=>!savedRaceNumbers.includes(n));
   return {targetRaceNumbers,normalRaceNumbers,referenceRaceNumbers,referenceOnlyRaceNumbers,savedRaceNumbers,missingRaceNumbers};
 }
 export function buildPredictionReferenceArchiveText(records:readonly PredictionReferenceRecord[],date:string,venue?:string) {
   const selected=selectPredictionReferenceRecords(records,date,venue).sort((a,b)=>a.venue.localeCompare(b.venue,"ja")||a.raceNumber-b.raceNumber||a.savedAt.localeCompare(b.savedAt));
   return [
     "REFERENCE_ARCHIVE_ONLY｜参考・未検証の保存原本（非購入・正式成績外）",
     "対象日: "+date,
     "対象会場: "+(venue??"全会場"),
     "正式予想まとめ・NC1正式評価・実投票・DB取込の対象外。保存時刻は事前固定証拠ではない。",
     ...selected.flatMap((r,i)=>[
       "REFERENCE_RECORD_BEGIN "+(i+1),
       "対象: "+r.date+" "+r.venue+" "+r.raceNumber+"R",
       "保存時刻: "+r.savedAt+" / "+r.kind,
       "理由: "+r.reasons.join(" / "),
       "原文開始",r.raw,"原文終了","REFERENCE_RECORD_END",
     ]),
   ].join("\n");
 }

 // One analysis export per R: preserve the original ordinary prediction where it
 // exists, otherwise the newest saved reference original. History remains intact.
 export function mergePredictionAnalysisSections(normal:readonly {raceNumber:number;text:string}[],records:readonly PredictionReferenceRecord[],date:string,venue:string) {
   const byRace=new Map<number,string>();
   for(const n of normal)if(n.text.trim())byRace.set(n.raceNumber,n.text);
   const latest=new Map<number,PredictionReferenceRecord>();
   for(const r of selectPredictionReferenceRecords(records,date,venue)){
     const previous=latest.get(r.raceNumber);
     if(!previous || Date.parse(r.savedAt)>=Date.parse(previous.savedAt))latest.set(r.raceNumber,r);
   }
   for(const [n,r] of latest)if(!byRace.has(n)){
     byRace.set(n,r.raw+"\n\n"+[
       "■Web保存証拠（予想原文とは別・独立封印ではない）",
       "recordLocator: "+r.raceKey,
       "recordedSaveState: reference-archive",
       "recordedSavedAt: "+r.savedAt,
       "recordedCutoffJst: 未取得",
       "recordedSaveEvidence: 未取得",
       "recordedNumericComparison: 未取得",
       "recordedNumericSourceStatus: 未取得／対象外",
       "recordedArchiveKind: "+r.kind,
       "recordedArchiveReasons: "+r.reasons.join(" / "),
       "■Web保存証拠終了"
     ].join("\n"));
   }
   return [...byRace].sort((a,b)=>a[0]-b[0]).map(([raceNumber,text])=>({raceNumber,text}));
 }

 // Read-only result comparison of candidates already present in the saved raw.
 // Match the prediction preview's fallback to canonical purchase/shadow rows.
 // No new candidates, no promotion to a formal prediction or actual purchase.
 export function compareArchivedPredictionCandidates(raw:string,combo:string) {
   const parsed=parseKeirinCanonicalPredictionBlock(raw);
   if(!/^[1-9]-[1-9]-[1-9]$/.test(combo)||new Set(combo.split("-")).size!==3)
     return {main:null,alternate:null,complete:false,hasCandidates:false};
   const explicit=parsePredictionReferenceCandidates(raw);
   const hasExplicit=explicit.main.length>0||explicit.alternate.length>0;
   const match=(rows:typeof parsed.purchaseTickets)=>rows.length?rows.some(t=>t.combination===(t.betType==="2車単"?combo.split("-").slice(0,2).join("-"):combo)):null;
   if(hasExplicit) {
     // An unreadable or missing explicit list must not be silently treated as a miss.
     const main=explicit.main.length?explicit.main.includes(combo):null;
     const alternate=explicit.alternate.length?explicit.alternate.includes(combo):null;
     const explicitEmpty=(label:string)=>{
       const lines=raw.normalize("NFKC").replace(/\r\n?/g,"\n").split("\n").map(s=>s.trim());
       const start=lines.indexOf("■参考分析(購入・正式成績対象外)");
       if(start<0)return false;
       const end=lines.findIndex((s,i)=>i>start&&(s.startsWith("■")||/^【[^】]+】$/.test(s)));
       const values=lines.slice(start+1,end<0?lines.length:end).filter(s=>s.startsWith(label+":"));
       return values.length===1&&values[0].slice(label.length+1).trim()==="なし";
     };
     const complete=(main!==null||explicitEmpty("参考本線候補"))&&(alternate!==null||explicitEmpty("参考別展開候補"));
     return {main,alternate,complete,hasCandidates:true};
   }
   if(!parsed.isValid)return {main:null,alternate:null,complete:false,hasCandidates:false};
   const main=match(parsed.purchaseTickets),alternate=match(parsed.shadowTickets);
   // Canonical parser allows empty sections; require an explicit empty marker for a
   // complete negative comparison, rather than inferring absence from missing text.
   const lines=raw.normalize("NFKC").replace(/\r\n?/g,"\n").split("\n").map(s=>s.trim());
   const empty=(heading:string)=>{
     const start=lines.indexOf(heading);if(start<0)return false;
     const end=lines.findIndex((line,i)=>i>start&&/^【[^】]+】$/.test(line));
     const rows=lines.slice(start+1,end<0?lines.length:end).filter(Boolean);
     return rows.length===1&&rows[0]==="なし";
   };
   const hasCandidates=main!==null||alternate!==null;
   const hasReferenceDeclaration=lines.some(s=>s==="■参考分析(購入・正式成績対象外)"||/^(?:参考本線候補|参考別展開候補):/.test(s));
   const complete=(main!==null||empty("【買い目】"))&&(alternate!==null||empty("【影目】"))&&(!hasReferenceDeclaration||hasCandidates);
   return {main,alternate,complete,hasCandidates};
 }

 // Display-only monetary comparison of ORIGINAL declared purchase rows. No stake
 // is assigned to reference candidates, shadow rows or numeric top combinations.
 // Returns undefined rather than manufacturing an amount from incomplete records.
 export function readArchivedPaperPlan(raw:string) {
   const parsed=parseKeirinCanonicalPredictionBlock(raw);
   if(!parsed.isValid)return undefined;
   if(parsed.purchaseDecision==="SKIP"&&parsed.purchasePoints===0&&parsed.investmentYen===0&&parsed.purchaseTickets.length===0)
     return {investment:0,tickets:parsed.purchaseTickets,unitStake:0};
   if(parsed.holdStatus||!["BUY","VALUE_BUY"].includes(parsed.purchaseDecision??"")||
      !parsed.purchasePoints||!parsed.investmentYen||parsed.purchasePoints!==parsed.purchaseTickets.length||
      parsed.investmentYen!==parsed.purchasePoints*100)return undefined;
   return {investment:parsed.investmentYen,tickets:parsed.purchaseTickets,unitStake:100};
 }
 export function settleArchivedPaperPlan(plan:NonNullable<ReturnType<typeof readArchivedPaperPlan>>,combo:string,payouts:Partial<Record<"3連単"|"2車単",{combination:string;amount:number}>>) {
   if(!/^[1-9]-[1-9]-[1-9]$/.test(combo)||new Set(combo.split("-")).size!==3)return undefined;
   if(plan.investment===0)return {investment:0,payout:0,profit:0};
   let payout=0;
   for(const t of plan.tickets){
     const expected=t.betType==="2車単"?combo.split("-").slice(0,2).join("-"):combo;
     const official=payouts[t.betType];
     // Verify each used bet type's official winning combination, even for misses.
     if(!official||official.combination!==expected||!Number.isFinite(official.amount)||official.amount<=0)return undefined;
     if(t.combination===expected)payout+=official.amount*plan.unitStake/100;
   }
   return {investment:plan.investment,payout,profit:payout-plan.investment};
 }
