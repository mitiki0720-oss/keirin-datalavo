import { validateKeirinPredictionSave } from "./keirinPredictionCanonicalFormat";

// STEP2-05 design contract. No storage I/O; caller must implement STEP2-06 routing.
// PRE_ELIGIBLE is a declared quality/time classification, NOT independent proof.
export type PredictionSaveTarget = { date: string; venue: string; raceNumber: number };
export type PredictionSaveRoute = "LEGACY_UNCHANGED" | "FORMAL_SLOT" | "REFERENCE_ARCHIVE" | "EXCLUDED_ARCHIVE" | "LATE_IMPORT_REVIEW" | "UNVERIFIED_ORIGINAL_REVIEW" | "INVALID";
export type PredictionSaveContext = {
  // Independently resolved by the caller from current race and clock, not GPT text.
  timing: "BEFORE_CUTOFF" | "AT_OR_AFTER_CUTOFF" | "UNKNOWN";
  resultKnown: boolean;
  cancelled: boolean;
};
export type PredictionSaveRouting = {
  route: PredictionSaveRoute;
  reasons: string[];
  metadata?: Record<string,string>;
};

const fields = {
  analysisStatus: ["COMPLETE","PARTIAL","INSUFFICIENT","CANCELLED"],
  analysisTimeClass: ["PRE_START","POST_START_REFERENCE","RESULT_KNOWN","TIME_UNKNOWN"],
  evaluationEligibility: ["PRE_ELIGIBLE","REFERENCE_ONLY","EXCLUDED","UNVERIFIED"],
  analysisGrade: ["A","B","C","未確定"],
  DB_ACCESS: ["DB_READ_OK","DB_PARTIAL","HOLD_DB_ACCESS"],
  oddsQuality: ["VERIFIED_PRE","PARTIAL_PRE","UNAVAILABLE","ASOF_UNVERIFIED"],
  weatherApplicability: ["INDOOR_NA","OUTDOOR","UNKNOWN"],
} as const;

export function classifyPredictionSaveRoute(raw: string, target: PredictionSaveTarget, context: PredictionSaveContext): PredictionSaveRouting {
  const normalized = raw.replace(/\r\n?/g,"\n").normalize("NFKC").trim().replace(/^```(?:text)?[ \t]*\n([\s\S]*)\n```$/u,"$1");
  const lines = normalized.split("\n").map(line=>line.trim());
  const parsed = validateKeirinPredictionSave(raw,target);
  const invalid = (reasons:string[]): PredictionSaveRouting => ({route:"INVALID",reasons});
  if (!parsed.isValid) return invalid(parsed.errors);
  const memoIndex = lines.indexOf("【設計メモ】");
  const memo = lines.slice(memoIndex+1);
  const get = (key:string) => {
    const pattern = new RegExp("^"+key+"[ \\t]*:[ \\t]*(.*)$","iu");
    return {all:lines.flatMap(l=>{const m=l.match(pattern);return m?[m[1]]:[]}),memo:memo.flatMap(l=>{const m=l.match(pattern);return m?[m[1]]:[]})};
  };
  const version = get("projectRuleVersion");
  const newFields = ["analysisStatus","analysisTimeClass","evaluationEligibility","analysisGrade"];
  const hasNew = newFields.some(key=>get(key).all.length>0);
  if (!hasNew && (version.all.length===0 || (version.all.length===1 && ["v1.0","v1.1","v1.1.1"].includes(version.all[0])))) return {route:"LEGACY_UNCHANGED",reasons:["LEGACY_CONTRACT_NOT_MIGRATED"]};
  if (version.all.length!==1 || version.memo.length!==1 || !["v1.2","v1.3"].includes(version.memo[0])) return invalid(["VERSION_OR_NEW_METADATA_CONFLICT"]);
  const metadata:Record<string,string>={projectRuleVersion:version.memo[0]};
  const errors:string[]=[];
  for (const [key,allowed] of Object.entries(fields)) {
    const v=get(key);
    // v1.3 materials also show the weather key in the development section. A single identical echo is harmless; conflicting values and duplicate memo fields still fail.
    const weatherEcho=key==="weatherApplicability" && version.memo[0]==="v1.3" && v.all.length===2 && v.memo.length===1 && v.all.every(value=>value===v.memo[0]) && lines.slice(lines.indexOf("【展開】")+1,lines.indexOf("【買い目】")).filter(l=>/^weatherApplicability[ \t]*:/iu.test(l)).length===1;
    if((v.all.length!==1 && !weatherEcho) || v.memo.length!==1 || !(allowed as readonly string[]).includes(v.memo[0])) errors.push("INVALID_FIELD:"+key);
    else metadata[key]=v.memo[0];
  }
  for(const key of ["predictionStatus","candidateCount","reasonCodes"]) {
    const v=get(key);
    if(v.all.length!==1 || v.memo.length!==1 || !v.memo[0].trim()) errors.push("INVALID_FIELD:"+key);
    else metadata[key]=v.memo[0];
  }
  if(errors.length) return invalid(errors);
  const s=metadata;
  const actualCount=parsed.purchaseTickets.length+parsed.shadowTickets.length;
  if (!/^\d+$/.test(s.candidateCount) || Number(s.candidateCount)!==actualCount) errors.push("CANDIDATE_COUNT_MISMATCH");
  const shadow=get("shadowPoints");
  if(shadow.all.length && (shadow.all.length!==1 || shadow.memo.length!==1 || !/^\d+$/.test(shadow.memo[0]) || Number(shadow.memo[0])!==parsed.shadowTickets.length)) errors.push("SHADOW_COUNT_MISMATCH");
  if(parsed.purchaseTickets.some(t=>t.betType!=="3連単") || parsed.shadowTickets.some(t=>t.betType!=="3連単")) errors.push("V12_TRIFECTA_ONLY");
  const zero=parsed.raceSelectGrade==="C" && parsed.purchaseDecision==="SKIP" && parsed.purchasePoints===0 && parsed.investmentYen===0 && actualCount===0;
  const held=Boolean(parsed.holdStatus) || s.predictionStatus==="HOLD";
  const hardHold=s.DB_ACCESS==="HOLD_DB_ACCESS" || s.analysisTimeClass!=="PRE_START" || s.analysisStatus==="INSUFFICIENT";
  const excluded=s.analysisStatus==="CANCELLED" || s.evaluationEligibility==="EXCLUDED";
  const reference=s.evaluationEligibility!=="PRE_ELIGIBLE" || held || hardHold || excluded;
  if (hardHold && !excluded && (!held || s.predictionStatus!=="HOLD")) errors.push("REQUIRED_HOLD_MARKER_MISSING");
  if (s.evaluationEligibility==="PRE_ELIGIBLE" && (held || hardHold || excluded)) errors.push("INELIGIBLE_MARKED_PRE_ELIGIBLE");
  if (s.analysisStatus==="CANCELLED" && s.evaluationEligibility!=="EXCLUDED") errors.push("CANCELLED_NOT_EXCLUDED");
  if (s.analysisStatus==="CANCELLED" && !context.cancelled) errors.push("CANCELLATION_NOT_INDEPENDENTLY_CONFIRMED");
  const unverifiedOriginal=version.memo[0]==="v1.3" && s.evaluationEligibility==="UNVERIFIED" && !held && !hardHold && !excluded && actualCount>0;
  if (reference && !zero && !unverifiedOriginal) errors.push("NONFORMAL_TICKET_CONTAMINATION");
  if (unverifiedOriginal && parsed.purchasePoints!>0 && (s.analysisGrade!==parsed.raceSelectGrade || ["UNAVAILABLE","ASOF_UNVERIFIED"].includes(s.oddsQuality))) errors.push("UNVERIFIED_ORIGINAL_METADATA_CONFLICT");
  if (!reference && parsed.purchasePoints!>0 && s.analysisGrade!==parsed.raceSelectGrade) errors.push("FORMAL_GRADE_MISMATCH");
  if (!reference && parsed.purchasePoints!>0 && ["UNAVAILABLE","ASOF_UNVERIFIED"].includes(s.oddsQuality)) errors.push("PURCHASE_WITHOUT_VERIFIED_ODDS");
  if(errors.length) return invalid(errors);
  if(excluded) return {route:"EXCLUDED_ARCHIVE",reasons:[s.analysisStatus==="CANCELLED"?"CANCELLED_EXCLUDED":"DECLARED_EXCLUDED"],metadata};
  if(unverifiedOriginal) return {route:"UNVERIFIED_ORIGINAL_REVIEW",reasons:["DECLARED_UNVERIFIED_NOT_FORMAL"],metadata};
  if(reference) return {route:"REFERENCE_ARCHIVE",reasons:["NOT_FORMAL_STATISTICS",...(held?["FORMAL_HOLD_COMPAT"]:[])],metadata};
  // A late import is retained as the unmodified claimed original, never backdated
  // or silently converted into a fresh reference prediction. Manual evidence review required.
  if(context.cancelled || context.resultKnown || context.timing!=="BEFORE_CUTOFF") return {route:"LATE_IMPORT_REVIEW",reasons:["INDEPENDENT_TIME_OR_RESULT_REVIEW_REQUIRED"],metadata};
  return {route:"FORMAL_SLOT",reasons:["DECLARED_PRE_ELIGIBLE_NOT_INDEPENDENT_SEAL"],metadata};
}
