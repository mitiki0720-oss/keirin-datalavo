import { feedTime, updaterSlots } from "../race-data-watchdog-core.mjs";

const MINUTE = 60_000;
const jst = ms => new Date(ms + 9*60*MINUTE).toISOString();
const dateOf = ms => jst(ms).slice(0,10);
const at = (date,time) => Date.parse(date+"T"+time+":00+09:00");
const iso = t => Number.isFinite(t)?new Date(t).toISOString():null;
const scheduledFinals = new Set(["47 14 * * *","53 14 * * *"]);
const runTime = value => typeof value==="string" && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)?Date.parse(value):NaN;

// The event supplies the exact cron expression, not its intended occurrence.
// The latest possible occurrence is a lower bound for delivery delay.
export function schedulerReceipt({run, cron="", recoveryRunId="", observedAt=new Date()}={}) {
  const observed = observedAt.getTime(), created=runTime(run?.created_at), started=runTime(run?.run_started_at);
  if (!Number.isFinite(observed)) throw Error("Invalid observation time");
  let candidate=NaN;
  if(run?.event==="schedule" && typeof cron==="string" && /^[0-9 ,*\-]+$/.test(cron) && Number.isFinite(created) && created<=observed) {
    try {
      const day=dateOf(created), prev=dateOf(created-24*60*MINUTE);
      const yaml='  - cron: "'+cron+'"';
      candidate=[...updaterSlots(yaml,prev),...updaterSlots(yaml,day)].filter(t=>t<=created).at(-1)??NaN;
    } catch {}
  }
  return {schema:"scheduler-receipt-v1",runId:run?.id??null,attempt:run?.run_attempt??null,event:run?.event??null,
    exactCronExpression:run?.event==="schedule"&&Number.isFinite(candidate)?cron:null,
    origin:run?.event==="schedule"?"SCHEDULE":run?.event==="workflow_dispatch"&&/^[1-9]\d*$/.test(recoveryRunId)?"RECOVERY_REQUEST":"MANUAL_OR_OTHER",
    recoveryRunId:run?.event==="workflow_dispatch"&&/^[1-9]\d*$/.test(recoveryRunId)?recoveryRunId:null,
    runCreatedAt:iso(created),runStartedAt:iso(started),observedAt:iso(observed),
    latestPossibleSlotAt:iso(candidate),exactOccurrenceKnown:false,
    minimumDeliveryDelayMinutes:Number.isFinite(candidate)?Math.floor((created-candidate)/MINUTE):null,
    runnerQueueMinutes:Number.isFinite(started)&&Number.isFinite(created)&&started>=created&&started<=observed?Math.floor((started-created)/MINUTE):null,
    rerun:(run?.run_attempt??1)>1,
    finalOrBackfill:run?.event==="schedule"&&scheduledFinals.has(cron)};
}

// A stale queue is a diagnostic, never permission to ignore an active run.
export function isStaleQueued(run,ms) {
  const created=runTime(run?.created_at), updated=runTime(run?.updated_at);
  return run?.status==="queued" && Number.isFinite(created) && Number.isFinite(updated)
    && updated>=created && ms-updated>=24*60*MINUTE;
}

// Recovery is bounded, separate from scheduled heartbeat and does not certify data quality.
// Require a fresh complete run history from the trusted updater API. Never cancel active runs.
export function planSchedulerRecovery({now=new Date(),feed,entries,results,runs,workflowState,updaterYaml,historyComplete=false}={}) {
  const ms=now.getTime();
  if (!Number.isFinite(ms)) throw Error("Invalid now");
  const date=dateOf(ms), base={schema:"scheduler-recovery-v1",observedAt:iso(ms),date,dispatch:false};
  const finish=(reason,extra={})=>({...base,reason,...extra});
  if(ms<at(date,"06:32")||ms>=at(date,"23:25")) return finish("OUTSIDE_RECOVERY_WINDOW");
  if(workflowState!=="active") return finish("UPDATER_NOT_ACTIVE",{workflowState:workflowState??null});
  if(!Array.isArray(runs)||runs.some(r=>!Number.isSafeInteger(r.id)||r.id<=0||!Number.isFinite(runTime(r.created_at))||runTime(r.created_at)>ms||!["completed","queued","in_progress","pending","requested","waiting"].includes(r.status)))
    return finish("RUN_HISTORY_UNAVAILABLE_OR_INVALID");
  if(!runs.length&&!historyComplete) return finish("EMPTY_RUN_HISTORY_UNVERIFIED");
  const sorted=runs.slice().sort((a,b)=>runTime(b.created_at)-runTime(a.created_at));
  const active=sorted.filter(r=>r.status!=="completed");
  const staleQueued=active.filter(r=>isStaleQueued(r,ms)).map(r=>({id:r.id,status:r.status,createdAt:r.created_at,updatedAt:r.updated_at,ageMinutes:Math.floor((ms-runTime(r.updated_at))/MINUTE)}));
  const busy=active.find(r=>!isStaleQueued(r,ms));
  if(busy) return finish("UPDATER_ALREADY_ACTIVE",{activeRunId:busy.id,status:busy.status,staleQueued});
  if(staleQueued.length) return finish("STALE_QUEUED_RUN_HOLD",{staleQueued});
  const latest=sorted[0];
  if(latest&&ms-runTime(latest.created_at)<30*MINUTE) return finish("RECOVERY_COOLDOWN",{latestRunId:latest.id});
  // Reserve the next regular slot rather than creating a competing pending run.
  let slots;
  try { slots=updaterSlots(updaterYaml,date); } catch { return finish("CRON_CONTRACT_UNAVAILABLE"); }
  const next=slots.find(t=>t>ms);
  if(next!==undefined&&next-ms<5*MINUTE) return finish("NEXT_SCHEDULE_NEAR",{nextSlotAt:iso(next)});
  // Future snapshots are an integrity error, not a trigger for blind overwrite.
  for(const x of [feed,entries,results]) if(typeof x?.date==="string"&&x.date>date) return finish("FUTURE_SNAPSHOT_HOLD");
  const feedAt=feedTime(feed?.generatedAt), entryAt=feedTime(entries?.source?.fetchCompletedAt??entries?.generatedAt);
  const resultAt=feedTime(results?.source?.fetchCompletedAt??results?.generatedAt);
  if(feedAt>ms||entryAt>ms||resultAt>ms) return finish("FUTURE_TIMESTAMP_HOLD");
  const sameDay=feed?.date===date&&entries?.date===date&&results?.date===date;
  const feedFresh=sameDay&&Array.isArray(feed?.venues)&&feed.venues.length>0&&Number.isFinite(feedAt)&&dateOf(feedAt)===date&&ms-feedAt<45*MINUTE;
  // Same acquisition checkpoints and grace as the internal and external watchdogs.
  const entryDue=["06:17","07:13","08:13","10:13","12:17","14:13","15:17","17:13","18:17","20:13","21:17","23:47"].map(t=>at(date,t)).filter(t=>t+25*MINUTE<=ms).at(-1);
  const entryFresh=entries?.date===date&&entries?.source?.provider==="KEIRIN.JP"&&Array.isArray(entries?.venues)&&entries.venues.length>0&&Number.isFinite(entryAt)&&dateOf(entryAt)===date&&(entryDue===undefined||entryAt>=entryDue);
  const resultFresh=results?.date===date&&results?.source?.provider==="KEIRIN.JP"&&Array.isArray(results?.venues)&&results.venues.length>0&&Number.isFinite(resultAt)&&dateOf(resultAt)===date&&ms-resultAt<90*MINUTE;
  const facts={latestRunId:latest?.id??null,latestRunEvent:latest?.event??null,feedAt:iso(feedAt),entryAt:iso(entryAt),resultAt:iso(resultAt),entryDue:iso(entryDue??NaN),feedFresh,entryFresh,resultFresh};
  if(feedFresh&&entryFresh&&resultFresh) return finish("SNAPSHOTS_FRESH",facts);
  return finish("CURRENT_DAY_REFRESH_NEEDED",{...facts,dispatch:true,requestedPhase:"auto",targetDate:date});
}
