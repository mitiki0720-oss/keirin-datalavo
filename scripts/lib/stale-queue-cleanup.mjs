import {isStaleQueued} from "./scheduler-recovery.mjs";

// Incident-scoped allowlist. No wildcard cancellation, no force, no source writes.
export const INCIDENT_REPO="mitiki0720-oss/keirin-datalavo";
export const INCIDENT_WORKFLOW_ID=270201360;
export const INCIDENT_EXPIRES="2026-12-14T00:00:00+09:00";
export const INCIDENT_RUNS=Object.freeze([
 Object.freeze({id:45414870392,event:"workflow_dispatch",created_at:"2026-11-24T14:30:34Z",head_sha:"c1b3f4bdc6de8dcd68b6a112e5492c70a3e32246"}),
 Object.freeze({id:34748581842,event:"schedule",created_at:"2026-09-13T08:50:47Z",head_sha:"c9ac0b10174a077db98b25acbf82d8b85d877a75"})
]);
function eligible(run,expected,ms) {
 return run?.id===expected.id && run.workflow_id===INCIDENT_WORKFLOW_ID &&
  run.path===".github/workflows/update-today-race-data.yml" &&
  run.repository?.full_name===INCIDENT_REPO && run.head_repository?.full_name===INCIDENT_REPO &&
  run.head_branch==="main" && run.head_sha===expected.head_sha && run.event===expected.event &&
  run.run_attempt===1 && run.conclusion===null && run.created_at===expected.created_at &&
  run.updated_at===expected.created_at && isStaleQueued(run,ms);
}
function emptyJobs(jobs) {
 return jobs?.total_count===0 && Array.isArray(jobs.jobs) && jobs.jobs.length===0;
}
// Adapter functions are injected so the exact control path can be tested without API writes.
export async function inspectIncidentQueue({repo,now=()=>new Date(),dryRun=true,getRun,getJobs,cancelRun,onRecord=()=>{}}={}) {
 const records=[];
 const record=(id,outcome,extra={})=>{const r={id,outcome,...extra};records.push(r);onRecord(r);return r;};
 const validWindow=()=>{const ms=now().getTime();return Number.isFinite(ms)&&ms>=Date.parse("2026-12-13T00:00:00+09:00")&&ms<Date.parse(INCIDENT_EXPIRES);};
 if(repo!==INCIDENT_REPO||!validWindow()) return [record(null,"INCIDENT_SCOPE_HOLD")].slice(0,1);
 for(const expected of INCIDENT_RUNS){
  const id=expected.id;
  try {
   const first=await getRun(id);
   if(first?.status==="completed"){record(id,"ALREADY_TERMINAL",{conclusion:first.conclusion});continue;}
   if(!eligible(first,expected,now().getTime())){record(id,"IDENTITY_OR_STATE_HOLD");continue;}
   if(!emptyJobs(await getJobs(id))){record(id,"JOB_EVIDENCE_HOLD");continue;}
   // Read run and job state again immediately before the ordinary cancel request.
   if(!emptyJobs(await getJobs(id))){record(id,"JOB_EVIDENCE_CHANGED_HOLD");continue;}
   const last=await getRun(id);
   if(!validWindow()||!eligible(last,expected,now().getTime())){record(id,"STATE_CHANGED_HOLD");continue;}
   if(dryRun){record(id,"DRY_RUN_ELIGIBLE");continue;}
   record(id,"CANCEL_REQUESTING",{createdAt:last.created_at,updatedAt:last.updated_at,headSha:last.head_sha,attempt:last.run_attempt});
   let status;
   try {status=await cancelRun(id);}catch(error){record(id,"CANCEL_OUTCOME_UNKNOWN",{error:String(error.message??error)});continue;}
   if(status!==202){record(id,"CANCEL_NOT_ACCEPTED",{httpStatus:status});continue;}
   record(id,"CANCEL_ACCEPTED_NOT_VERIFIED",{httpStatus:status});
   const after=await getRun(id);
   record(id,after?.status==="completed"&&after.conclusion==="cancelled"?"CANCELLED_READBACK":"TERMINAL_NOT_VERIFIED",{status:after?.status??null,conclusion:after?.conclusion??null});
  } catch(error) {record(id,"API_EVIDENCE_HOLD",{error:String(error.message??error)});}
 }
 return records;
}
