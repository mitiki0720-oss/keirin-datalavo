import type { KeirinPredictionExportFeed } from "./keirinPredictionExport";
import { validateKeirinPredictionSave } from "./keirinPredictionCanonicalFormat";
import { classifyPredictionSaveRoute } from "./predictionSaveRouting";
import { verifyLocalPlanMetadata } from "./officialPredictionSaveTiming";

// Separate transport only. Never feed this document to the legacy daily importer,
// Monthly, EX or INDEX. No proof of an actual wager or independent time seal.
const object = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
const str = (value: unknown) => typeof value === "string" ? value : "";
const instant = (value: unknown) => {
  const s = str(value);
  return /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(s) && validDate(s.slice(0,10)) ? Date.parse(s) : NaN;
};
const day = (ms: number) => Number.isFinite(ms) ? new Date(ms + 9 * 3600000).toISOString().slice(0, 10) : "";
const validDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(Date.parse(s)).toISOString().slice(0,10) === s;
const venueKey = (v: unknown) => str(v).normalize("NFKC").replace(/競輪場|競輪|\s/gu, "");
const sameArray = (a: unknown, b: unknown[]) => Array.isArray(a) && a.length === b.length && a.every((x,i) => x === b[i]);
const identity = (slot: Record<string, unknown>) => JSON.stringify([str(slot.date),venueKey(slot.venue),Number(slot.raceNumber)]);
const evidenceKeys = ["source","sourceUrl","sourceFetchedAt","scheduledStartJst","deadlineJst","checkedAt","actualStart","actualSaleStatus","independentSeal","rosterMatched","oddsSnapshotMatched","dbDeclarationOnly","scope","finalWithdrawalStatus"];
export function validateLocalPaperSaveEvidence(value: unknown, date: string, savedAt: unknown, exportedAt: string) {
  const e = object(value);
  if (!e || !validDate(date) || Object.keys(e).length !== evidenceKeys.length || !evidenceKeys.every(k => Object.hasOwn(e,k))) return false;
  if (e.scope !== "LOCAL_PAPER_PLAN" || e.independentSeal !== false || e.actualStart !== "UNVERIFIED" ||
    e.actualSaleStatus !== "UNVERIFIED" || e.finalWithdrawalStatus !== "UNVERIFIED" ||
    e.rosterMatched !== true || e.oddsSnapshotMatched !== true || e.dbDeclarationOnly !== true ||
    e.source !== "KEIRIN.JP:JSJ001/JSJ006" ||
    !/^https:\/\/(?:www\.)?keirin\.jp\/pc\/json\?[^\s#]+$/.test(str(e.sourceUrl))) return false;
  const start = instant(e.scheduledStartJst), cutoff = instant(e.deadlineJst), checked = instant(e.checkedAt),
    fetched = instant(e.sourceFetchedAt), saved = instant(savedAt), exported = instant(exportedAt);
  return [start,cutoff,checked,fetched,saved,exported].every(Number.isFinite) &&
    [start,cutoff,checked,fetched,saved].every(t => day(t) === date) &&
    str(e.scheduledStartJst).endsWith("+09:00") && str(e.deadlineJst).endsWith("+09:00") &&
    fetched <= checked && checked === saved && checked < cutoff && cutoff < start && saved <= exported;
}

export function buildLocalPaperPlanSidecar(feed: KeirinPredictionExportFeed, input: unknown, exportedAt = new Date().toISOString()) {
  if (!validDate(feed.date) || !Number.isFinite(instant(exportedAt))) throw Error("SIDECAR_DATE_OR_CLOCK_INVALID");
  const map = object(input);
  if (!map) throw Error("SIDECAR_STORAGE_INVALID");
  const excluded: Record<string, number> = {};
  const reject = (reason: string) => { excluded[reason] = (excluded[reason] ?? 0) + 1; };
  // Count all same-day aliases (including pending/legacy) before selecting anything.
  const counts = new Map<string, number>();
  const raceIds = new Map<string, number>();
  for (const value of Object.values(map)) {
    const s = object(value);
    if (!s) { reject("INVALID_SLOT"); continue; }
    if (s.date !== feed.date) continue;
    const id = identity(s), rid = str(s.raceId);
    counts.set(id,(counts.get(id) ?? 0)+1);
    if (rid) raceIds.set(rid,(raceIds.get(rid) ?? 0)+1);
  }
  const records = Object.entries(map).flatMap(([key,value]) => {
    const s = object(value);
    if (!s || s.date !== feed.date) return [];
    const rid = str(s.raceId), venue = str(s.venue), raceNumber = Number(s.raceNumber), raw = str(s.predictionText), savedAt = str(s.savedAt);
    if (counts.get(identity(s)) !== 1 || (rid && raceIds.get(rid) !== 1)) { reject("DUPLICATE_OR_ALIAS"); return []; }
    if (s.saveState !== "validated") { reject("NOT_VALIDATED"); return []; }
    if (!/^\d{16}$/.test(rid) || key !== "prediction-slot:"+rid || s.raceKey !== key || typeof s.raceNumber !== "number" ||
        !Number.isInteger(raceNumber) || raceNumber < 1 || raceNumber > 12 || Number(rid.slice(-4)) !== raceNumber) {
      reject("RACE_IDENTITY_INVALID"); return [];
    }
    const matches = feed.venues.flatMap(v => v.races.flatMap((r,i) => v.raceIds?.[i] === rid ? [{v,r}] : []));
    const identityMatches = feed.venues.flatMap(v => v.races.filter(r => v.venueCode === rid.slice(0,2) && r.raceNo === raceNumber));
    const match = matches.length === 1 && identityMatches.length === 1 ? matches[0] : null;
    const eventDate = rid.slice(2,6)+"-"+rid.slice(6,8)+"-"+rid.slice(8,10);
    if (!match || match.r.raceNo !== raceNumber || venueKey(match.v.venue) !== venueKey(venue) ||
        match.v.venueCode !== rid.slice(0,2) || !validDate(eventDate) ||
        (Date.parse(feed.date)-Date.parse(eventDate))/86400000+1 !== Number(rid.slice(10,12))) { reject("FEED_IDENTITY_MISMATCH"); return []; }
    const target = {date:feed.date,venue,raceNumber};
    const parsed = validateKeirinPredictionSave(raw,target);
    const route = classifyPredictionSaveRoute(raw,target,{timing:"BEFORE_CUTOFF",resultKnown:false,cancelled:false});
    // This synthetic context checks structure only. Actual local save evidence is checked below.
    if (!parsed.isValid || route.route !== "FORMAL_SLOT" || !route.metadata || !verifyLocalPlanMetadata(raw)) { reject("NONFORMAL_OR_INVALID_TEXT"); return []; }
    if (!validateLocalPaperSaveEvidence(s.saveEvidence,feed.date,savedAt,exportedAt)) { reject("SAVE_EVIDENCE_INVALID_OR_MISSING"); return []; }
    const json = object(s.predictionJson), plan = object(json?.betPlan), meta = object(json?.raceMetadata);
    const purchase = parsed.purchaseTickets, shadow = parsed.shadowTickets, tickets = [...purchase,...shadow];
    const stored = json?.tickets;
    if (!json || json.version !== 1 || !plan || plan.version !== 1 || plan.status !== "structured" ||
      plan.source !== "manual-jsonize-explicit-bet-plan" || plan.actualStakeYen !== null || plan.unitStakeYen !== 100 ||
      plan.purchaseDecision !== parsed.purchaseDecision || plan.holdStatus !== undefined ||
      plan.declaredPurchasePoints !== parsed.purchasePoints || plan.declaredInvestmentYen !== parsed.investmentYen ||
      !sameArray(plan.purchaseTicketIndices,purchase.map(t=>t.structuredIndex)) ||
      !sameArray(plan.shadowTicketIndices,shadow.map(t=>t.structuredIndex)) ||
      !meta || meta.date !== parsed.date || meta.venue !== parsed.venue || meta.raceNumber !== raceNumber ||
      meta.raceSelectGrade !== parsed.raceSelectGrade || meta.purchaseDecision !== parsed.purchaseDecision ||
      meta.purchasePoints !== parsed.purchasePoints || meta.investmentYen !== parsed.investmentYen ||
      !Array.isArray(stored) || stored.length !== tickets.length || !stored.every((value,i) => {
        const t = object(value), original = tickets[i];
        return t?.index === original.structuredIndex && t.betType === original.betType &&
          t.combination === original.combination && t.note === original.role;
      })) { reject("STRUCTURED_PLAN_MISMATCH"); return []; }
    const classification = parsed.purchaseDecision === "SKIP" ?
      (tickets.length === 0 ? "C_SKIP_NO_TICKET" : "C_SKIP_WITH_SHADOW") : "PAPER_PLAN";
    return [{
      raceId:rid, raceKey:key, date:feed.date, venue, venueCode:match.v.venueCode, raceNumber,
      classification, predictionText:raw, savedAt,
      declaredAnalysisMetadata:{...route.metadata},
      raceSelectGrade:parsed.raceSelectGrade, purchaseDecision:parsed.purchaseDecision,
      purchasePoints:purchase.length, shadowPoints:shadow.length, candidateCount:tickets.length,
      plannedStakeYen:parsed.investmentYen, actualStakeYen:null,
      purchaseTickets:purchase.map(t=>({...t})), shadowTickets:shadow.map(t=>({...t})),
      oddsGateApplicability:purchase.length ? "PURCHASE_COMBINATIONS_CHECKED" : "NOT_REQUIRED_NO_PURCHASE",
      saveEvidence:{...object(s.saveEvidence)!},
      evidenceScope:"LOCAL_PAPER_PLAN", independentSeal:false, formalStatisticsAuthorized:false,
    }];
  });
  records.sort((a,b)=>a.raceId.localeCompare(b.raceId));
  return {format:"kurari-local-paper-plan-evidence",schemaVersion:1,date:feed.date,exportedAt,
    source:"prediction-page-local-evidence-export",scope:"LOCAL_PAPER_PLAN",
    importPolicy:"REVIEW_ONLY_NOT_LEGACY_DAILY_NOT_MONTHLY_EX_INDEX",
    recordCount:records.length,zeroTicketSkipCount:records.filter(r=>r.classification==="C_SKIP_NO_TICKET").length,
    excluded,records};
}

export function downloadLocalPaperPlanSidecar(payload: ReturnType<typeof buildLocalPaperPlanSidecar>) {
  if (!payload.recordCount) throw Error("NO_ELIGIBLE_LOCAL_PAPER_PLAN");
  const blob = new Blob([JSON.stringify(payload,null,2)+"\n"],{type:"application/json;charset=utf-8"});
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href=url;
  anchor.download="keirin-local-paper-plan-evidence-"+payload.date+"-"+payload.exportedAt.replace(/[^0-9]/g,"")+".json";
  try { document.body.appendChild(anchor); anchor.click(); }
  finally { anchor.remove(); window.setTimeout(()=>window.URL.revokeObjectURL(url),1000); }
}
