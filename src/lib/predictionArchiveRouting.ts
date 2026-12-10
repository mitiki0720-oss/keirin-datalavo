import { classifyPredictionSaveRoute, type PredictionSaveContext, type PredictionSaveTarget } from "./predictionSaveRouting";
import { parseKeirinCanonicalPredictionBlock } from "./keirinPredictionCanonicalFormat";

// STEP2-06: no guessing sale cutoff from planned start. A future acquisition
// adapter must verify source identity, current cutoff and operation status.
// The current feed does not carry that independent evidence.
export function derivePredictionSaveContext(input: {
  date:string; scheduledStart?:string; nowMs:number; resultKnown:boolean; cancelled:boolean;
}): PredictionSaveContext {
  const time = input.scheduledStart ?? "";
  const start = /^\d{4}-\d{2}-\d{2}$/.test(input.date) && /^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(time)
    ? Date.parse(input.date+"T"+time.padStart(5,"0")+":00+09:00") : NaN;
  return {
    timing:Number.isFinite(start)&&Number.isFinite(input.nowMs)&&input.nowMs>=start?"AT_OR_AFTER_CUTOFF":"UNKNOWN",
    resultKnown:input.resultKnown,
    cancelled:input.cancelled,
  };
}

export type PredictionArchiveKind = "reference"|"excluded"|"late-review"|"legacy-review"|"original-review"|"raw-draft";
export function makePredictionArchive(raw:string,target:PredictionSaveTarget,kind:PredictionArchiveKind,exportedAt:string,nonce:string) {
  if(!raw.trim()) throw Error("EMPTY_ARCHIVE");
  const date=/^\d{4}-\d{2}-\d{2}$/.test(target.date)?target.date:"date-unverified";
  const venue=target.venue.normalize("NFKC").replace(/[^a-zA-Z0-9_\p{L}]+/gu,"_").slice(0,40)||"venue-unverified";
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(exportedAt)||!Number.isFinite(Date.parse(exportedAt))||!/^[a-zA-Z0-9-]{8,80}$/.test(nonce)) throw Error("ARCHIVE_CLOCK_OR_ID_INVALID");
  const stamp=exportedAt.replace(/[:.]/g,"-");
  return {filename:date+"-"+venue+"-R"+String(target.raceNumber).padStart(2,"0")+"-"+kind+"-"+stamp+"-"+nonce+".txt",text:raw,kind};
}

export function planPredictionWrite(raw:string,target:PredictionSaveTarget,context:PredictionSaveContext,guard:{
  storageReadable:boolean; existingOriginal:boolean; exactOriginal:boolean; independentlyReviewed:boolean;
}) {
  const decision=classifyPredictionSaveRoute(raw,target,context);
  if(decision.route==="INVALID") return {action:"invalid" as const,reasons:decision.reasons};
  if(decision.route==="REFERENCE_ARCHIVE") return {action:"archive" as const,kind:"reference" as const,reasons:decision.reasons};
  if(decision.route==="EXCLUDED_ARCHIVE") return {action:"archive" as const,kind:"excluded" as const,reasons:decision.reasons};
  if(decision.route==="LEGACY_UNCHANGED") return {action:"archive" as const,kind:"legacy-review" as const,reasons:["NEW_LEGACY_IMPORT_NOT_AUTHORIZED"]};
  if(decision.route==="UNVERIFIED_ORIGINAL_REVIEW") return {action:"archive" as const,kind:"original-review" as const,reasons:decision.reasons};
  if(decision.route==="LATE_IMPORT_REVIEW") return {action:"archive" as const,kind:"late-review" as const,reasons:decision.reasons};
  if(!guard.storageReadable) return {action:"archive" as const,kind:"original-review" as const,reasons:["EXISTING_STORAGE_UNVERIFIED"]};
  if(guard.existingOriginal) {
    if(guard.exactOriginal) return {action:"unchanged" as const,reasons:["EXACT_ORIGINAL_ALREADY_PRESENT"]};
    return {action:"archive" as const,kind:"original-review" as const,reasons:["EXISTING_ORIGINAL_PROTECTED"]};
  }
  if(!guard.independentlyReviewed) return {action:"archive" as const,kind:"original-review" as const,reasons:["INDEPENDENT_QUALITY_REVIEW_REQUIRED"]};
  return {action:"formal" as const,reasons:decision.reasons};
}

// Existing saved legacy records remain readable. New v1.2 data is never eligible
// for ordinary export/preview solely because it contains ticket-like text.
export function isNonformalV12Text(raw:string) {
  const lines=raw.normalize("NFKC").replace(/\r\n?/g,"\n").split("\n").map(x=>x.trim());
  const hasNew=lines.some(x=>/^(?:projectRuleVersion\s*:\s*v1\.[23]\b|analysisStatus\s*:|analysisTimeClass\s*:|evaluationEligibility\s*:|analysisGrade\s*:)/i.test(x));
  if(!hasNew) return false;
  const parsed=parseKeirinCanonicalPredictionBlock(raw);
  if(!parsed.date||!parsed.venue||!parsed.metadataRaceNumber) return true;
  // Structural check only; synthetic context does not certify actual pre-start status.
  return classifyPredictionSaveRoute(raw,{date:parsed.date,venue:parsed.venue,raceNumber:parsed.metadataRaceNumber},
    {timing:"BEFORE_CUTOFF",resultKnown:false,cancelled:false}).route!=="FORMAL_SLOT";
}
