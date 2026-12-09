// STEP2-05A: isolated research archive contract. No forecast generation, storage,
// vote, odds, or official-statistics integration. The original INDEX08 ZIP is authoritative.
export const INDEX08_VERSION = "KI-0.5-PILOT-FROZEN-20261207";
export const INDEX08_MODEL_SHA256 = "bad8f55e14d7cc5a472379a96a2d84a552baba5ac642726180545a7863e952af";
export const INDEX08_HISTORY_SHA256 = "1273604f0271c44e8c9ef3fd6fb194b1d7e41d86bae16c371c87b492947be266";
export const INDEX08_MODELS = Object.freeze(["STAGE_WIN1","INTERACT","PL_SCORE","STAGE_SCORE","FIXED05"]);
const sha = v => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const instant = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(v) && Number.isFinite(Date.parse(v));
const day = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(Date.parse(v)).toISOString().slice(0,10)===v;
const plain = v => v!==null && typeof v==="object" && !Array.isArray(v);
const only = (v,keys) => plain(v) && Object.keys(v).every(k=>keys.includes(k)) && keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
const fail = reasons => ({route:"HOLD_INDEX_SCHEMA",reasons,formalEligible:false,forwardVerified:false,officialAdopted:false});
const allowed = ["schemaVersion","researchOnly","modelVersion","modelSha256","historySha256","race","input","snapshot","models"];
const raceKeys = ["rKey","date","venue","raceNumber","classGroup","scheduledStartJst","riders"];
const inputKeys = ["originalName","originalSha256","sourceUrl","receivedAt","capturedAt"];
const snapshotKeys = ["snapshotSha256","createdAt","fileName"];
const modelKeys = ["name","branch","distribution"];
const riderKeys = ["carNo","registrationNo","score"];
const entryKeys = ["order","probability"];

// This is a proposed envelope for an independently obtained fixed-engine snapshot,
// NOT the original ZIP schema and NOT proof of hash bytes, model equivalence,
// roster, cohort completeness, source timestamps or independent seal.
// Caller must archive raw files separately, never synthesize absent probabilities.
export function inspectIndex08ResearchEnvelope(record, context) {
  if(!only(record,allowed)) return fail(["ENVELOPE_FIELDS_INVALID"]);
  const errors=[];
  if(record.schemaVersion!=="INDEX08_RESEARCH_ENVELOPE_1" || record.researchOnly!==true) errors.push("RESEARCH_ONLY_REQUIRED");
  if(record.modelVersion!==INDEX08_VERSION || record.modelSha256!==INDEX08_MODEL_SHA256 || record.historySha256!==INDEX08_HISTORY_SHA256) errors.push("FROZEN_IDENTITY_MISMATCH");
  const r=record.race,i=record.input,s=record.snapshot;
  if(!only(r,raceKeys)||!only(i,inputKeys)||!only(s,snapshotKeys)) return fail([...errors,"NESTED_FIELDS_INVALID"]);
  if(!day(r.date)||r.date<"2026-12-08"||typeof r.venue!=="string"||!r.venue.trim()||!Number.isInteger(r.raceNumber)||r.raceNumber<1||r.raceNumber>12||typeof r.rKey!=="string"||!r.rKey.trim()||typeof r.classGroup!=="string"||!r.classGroup.trim()) errors.push("RACE_IDENTITY_INVALID");
  if(!context||context.rKey!==r.rKey||context.date!==r.date||context.venue!==r.venue||context.raceNumber!==r.raceNumber) errors.push("SELECTED_RACE_MISMATCH");
  if(!instant(r.scheduledStartJst)||!r.scheduledStartJst.endsWith("+09:00")||r.scheduledStartJst.slice(0,10)!==r.date) errors.push("SCHEDULED_TIME_INVALID");
  if(!sha(i.originalSha256)||!sha(s.snapshotSha256)||typeof i.originalName!=="string"||!i.originalName.trim()||typeof s.fileName!=="string"||!s.fileName.trim()||typeof i.sourceUrl!=="string"||!/^https?:\/\/\S+$/.test(i.sourceUrl)) errors.push("ARTIFACT_PROVENANCE_INVALID");
  const times=[i.capturedAt,i.receivedAt,s.createdAt,r.scheduledStartJst];
  if(!times.every(instant)||!(Date.parse(times[0])<=Date.parse(times[1])&&Date.parse(times[1])<=Date.parse(times[2])&&Date.parse(times[2])<Date.parse(times[3]))) errors.push("DECLARED_TIME_ORDER_INVALID");
  const riders=r.riders;
  const n=Array.isArray(riders)?riders.length:0;
  if(![7,9].includes(n)||!riders.every(x=>only(x,riderKeys)&&Number.isInteger(x.carNo)&&x.carNo>=1&&x.carNo<=n&&typeof x.registrationNo==="string"&&/^\d{6}$/.test(x.registrationNo)&&typeof x.score==="number"&&Number.isFinite(x.score)&&x.score>=40&&x.score<=130)||new Set(riders.map(x=>x.carNo)).size!==n||new Set(riders.map(x=>x.registrationNo)).size!==n) errors.push("ROSTER_OR_SCORE_INVALID");
  const models=record.models;
  if(!Array.isArray(models)||models.length!==5||!models.every(m=>only(m,modelKeys)&&INDEX08_MODELS.includes(m.name)&&typeof m.branch==="string"&&m.branch.trim()&&Array.isArray(m.distribution))||new Set(models.map(m=>m.name)).size!==5) errors.push("FIVE_MODEL_ENVELOPE_REQUIRED");
  else if([7,9].includes(n)){
    const expected=n*(n-1)*(n-2);
    for(const m of models){
      const seen=new Set();let sum=0;
      for(const x of m.distribution){
        if(!only(x,entryKeys)||!Array.isArray(x.order)||x.order.length!==3||new Set(x.order).size!==3||!x.order.every(c=>Number.isInteger(c)&&c>=1&&c<=n)||typeof x.probability!=="number"||!Number.isFinite(x.probability)||x.probability<=0||x.probability>1){errors.push("DISTRIBUTION_VALUE_INVALID:"+m.name);break;}
        const key=x.order.join("-");if(seen.has(key)){errors.push("DISTRIBUTION_DUPLICATE:"+m.name);break;}seen.add(key);sum+=x.probability;
      }
      if(seen.size!==expected||m.distribution.length!==expected||Math.abs(sum-1)>1e-9) errors.push("DISTRIBUTION_COVERAGE_OR_SUM:"+m.name);
    }
  }
  if(errors.length) return fail(errors);
  // No input field (including matching hash strings) can grant verified status.
  // A result-known/late import may only be archived as a claimed existing artifact;
  // never generate or repair a forecast from its results.
  const pre=context.timing==="BEFORE_CUTOFF"&&context.resultKnown===false&&context.cancelled===false;
  return {route:pre?"INDEX_RESEARCH_REVIEW":"INDEX_LATE_ARTIFACT_REVIEW",reasons:["HOLD_ORIGINAL_BYTES_AND_ENGINE_REPLAY","HOLD_IDENTITY_COHORT_AND_INDEPENDENT_SEAL","HOLD_OFFICIAL_AND_FORWARD_EVALUATION"],formalEligible:false,forwardVerified:false,officialAdopted:false};
}
