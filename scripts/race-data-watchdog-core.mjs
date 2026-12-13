import {queueIssues} from "./lib/queue-observation.mjs";
import { lineupRosterMatches, verifiedKdreamsGroupedLineup, verifiedCorroboratedLineup, officialLineupReferenceRaw, officialLineupComparison } from "../src/lib/verifiedKdreamsLineup.mjs";
const minute = 60000;
const offset = 9 * 60 * minute;
const jstDate = ms => new Date(ms + offset).toISOString().slice(0, 10);
const timeAt = (date, time) => /^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(time ?? "") ? Date.parse(date + "T" + time.padStart(5, "0") + ":00+09:00") : NaN;
// Current writer uses ja-JP locale on the UTC GitHub runner. Explicit offsets preferred.
// Accept the legacy writer's exact format, never parse a locale time in host local timezone.
export function feedTime(value) {
  if (typeof value !== "string") return NaN;
  const m = value.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2}) (\d{1,2}):(\d{2}):(\d{2})$/);
  if (m) {
    const [,y,mo,d,h,mi,s] = m;
    const iso = y+"-"+mo.padStart(2,"0")+"-"+d.padStart(2,"0")+"T"+h.padStart(2,"0")+":"+mi+":"+s+"Z";
    const n = Date.parse(iso);
    return Number.isFinite(n) && new Date(n).toISOString().slice(0,19) === iso.slice(0,19) ? n : NaN;
  }
  return /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? Date.parse(value) : NaN;
}
function cronField(field, max) {
  const values = new Set();
  for (const part of field.split(",")) {
    const m = part.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) throw Error("Unsupported updater cron field: "+field);
    const a = Number(m[1]), b = Number(m[2] ?? m[1]);
    if (a > b || b > max) throw Error("Invalid updater cron field: "+field);
    for (let i=a;i<=b;i++) values.add(i);
  }
  return values;
}
export function updaterSlots(yaml, date) {
  const slots = new Set();
  // Only parse the actual updater's existing simple UTC daily cron expressions.
  const crons = [...yaml.matchAll(/^\s*-\s*cron:\s*["']([^"']+)["']/gm)].map(m=>m[1]);
  if (!crons.length || /^\s*timezone:/m.test(yaml)) throw Error("Updater cron contract changed");
  for (const cron of crons) {
    const [m,h,...rest] = cron.split(/\s+/);
    if (rest.join(" ") !== "* * *") throw Error("Unsupported updater cron: "+cron);
    for (const hh of cronField(h,23)) for (const mm of cronField(m,59)) {
      const jst = (hh+9)%24;
      slots.add(timeAt(date,String(jst).padStart(2,"0")+":"+String(mm).padStart(2,"0")));
    }
  }
  return [...slots].sort((a,b)=>a-b);
}
const isPass = s => s === "VERIFIED_KDREAMS" || s === "VERIFIED_CROSS_SOURCE";
const isHold = s => s === "HOLD_EVIDENCE" || s === "HOLD_NOT_ACQUIRED";
const operations = ["cancelled","postponed","suspended"];
function rowsFor(feed, entries) {
  const out = new Map(), issues = [], official = new Map();
  const feedValid = Array.isArray(feed?.venues) && feed.venues.length > 0;
  const officialValid = entries?.source?.provider === "KEIRIN.JP" && entries?.date === feed?.date && Array.isArray(entries?.venues) && entries.venues.length > 0;
  if (!feedValid) issues.push(["CRITICAL","EMPTY_FEED"]);
  if (!officialValid) issues.push(["CRITICAL","OFFICIAL_SCOPE_UNAVAILABLE"]);
  const collect = (venues, target, officialSide) => {
    const seen = new Set();
    for (const v of venues ?? []) {
      const code = v.venueCode;
      if (!/^\d{2}$/.test(code ?? "") || seen.has(code) || (officialSide && v.date !== feed.date)) {
        issues.push(["CRITICAL","INVALID_OR_DUPLICATE_VENUE",String(code)]); continue;
      }
      seen.add(code);
      if (!Array.isArray(v.races) || !v.races.length) issues.push(["CRITICAL","EMPTY_VENUE",code]);
      for (const q of v.races ?? []) {
        const n = officialSide ? q.raceNumber : q.raceNo, key=code+"|"+n;
        if (!Number.isInteger(n) || n<1 || n>12 || target.has(key)) { issues.push(["CRITICAL","INVALID_OR_DUPLICATE_RACE",key]); continue; }
        target.set(key,{v,q});
      }
    }
  };
  if (officialValid) collect(entries.venues,official,true);
  const actual = new Map();
  if (feedValid) collect(feed.venues,actual,false);
  for (const [key,{v,q}] of actual) {
    const o=official.get(key)?.q, riders=Array.isArray(q.riders)?q.riders:[];
    const context={date:feed.date,venueCode:v.venueCode};
    const girls=q.isGirls || /ガールズ|女子|[ＬL]級/u.test(String(q.title??"")) || riders.some(r=>/^L[12]$/iu.test(String(r.grade??r.raceClass??"")));
    const officialGirls=(o?.entries??[]).some(r=>/^L[12]$/iu.test(String(r.raceClass??r.grade??"")));
    const officialGradesKnown=Boolean(o?.entries?.length && o.entries.every(r=>/^[ASL][123]$/iu.test(String(r.raceClass??r.grade??""))));
    if (officialGradesKnown && girls!==officialGirls) issues.push(["CRITICAL","GIRLS_CLASS_MISMATCH",key]);
    const status=girls?"GIRLS_EXCLUDED":operations.includes(q.raceOperationStatus)?"EXCLUDED_OPERATION":
      verifiedKdreamsGroupedLineup(q,context)?"VERIFIED_KDREAMS":verifiedCorroboratedLineup(q,context)?"VERIFIED_CROSS_SOURCE":
      q.kdreamsLineupRaw?"HOLD_EVIDENCE":"HOLD_NOT_ACQUIRED";
    const officialReference = officialLineupReferenceRaw(q,context);
    const sourceComparison = officialLineupComparison(q,context);
    if (!girls && !operations.includes(q.raceOperationStatus) && sourceComparison==="DIFFERENT")
      issues.push(["WARNING","LINEUP_SOURCE_DISAGREEMENT",key]);
    const identity = Boolean(o && lineupRosterMatches(riders,o.entries));
    if (!o) issues.push(["CRITICAL","OFFICIAL_RACE_MISSING",key]);
    else if (!identity) issues.push(["CRITICAL","ROSTER_MISMATCH",key]);
    const start=timeAt(feed.date,o?.raceMeta?.startTime);
    const feedStart=timeAt(feed.date,q.time);
    if (Number.isFinite(start)&&Number.isFinite(feedStart)&&start!==feedStart) issues.push(["WARNING","START_TIME_MISMATCH",key]);
    if (!Number.isFinite(start) && isHold(status)) issues.push(["WARNING","START_TIME_UNKNOWN",key]);
    out.set(key,{key,venue:v.venue,session:v.session,raceNo:q.raceNo,status,officialReference:officialReference||null,sourceComparison,identity,riderCount:riders.length,
      officialRiderCount:o?.entries?.length??null,start:Number.isFinite(start)?start:null,
      operation:o?.operationStatus??null,ended:o?.raceEnded===true||q.resultStatus==="confirmed"||q.raceOperationStatus==="finished"});
  }
  for (const key of official.keys()) if (!actual.has(key)) issues.push(["CRITICAL","FEED_RACE_MISSING",key]);
  if (officialValid && (entries.raceCount!==undefined && entries.raceCount!==official.size ||
    entries.totalEntryCount!==undefined && entries.totalEntryCount!==[...official.values()].reduce((n,x)=>n+(x.q.entries?.length??0),0))) issues.push(["CRITICAL","OFFICIAL_TOTAL_MISMATCH"]);
  return {rows:out,issues,officialCount:official.size};
}
export function inspectRaceWatchdog({now,feed,entries,previousFeed,previousEntries,updaterYaml,runs,workflowState,publicReadback=null,queueObservation=undefined}) {
  const ms=now.getTime(), date=jstDate(ms);
  const slots=updaterSlots(updaterYaml,date), due=slots.filter(t=>t+15*minute<=ms).at(-1);
  const first=slots[0], active=ms>=first+15*minute;
  const currentScope=feed?.date===date&&entries?.date===date;
  const futureScope=[feed?.date,entries?.date].some(d=>typeof d==="string"&&d>date);
  const scopeState=currentScope?"CURRENT_DAY":!active&&!futureScope?"WAITING_INITIAL":"DATE_MISMATCH";
  // Previous-day files remain historical originals; never assign their R keys to today.
  const audit=currentScope?rowsFor(feed,entries):{rows:new Map(),issues:[],officialCount:0};
  const issues=audit.issues.slice();
  if(queueObservation!==undefined)issues.push(...queueIssues(queueObservation));
  const add=(severity,code,key=null,detail=null)=>issues.push([severity,code,key,detail]);
  if (scopeState==="WAITING_INITIAL") add("WARNING","AWAITING_INITIAL_UPDATE");
  if (scopeState==="DATE_MISMATCH" && feed?.date!==date) add("CRITICAL","FEED_DATE_MISMATCH",null,feed?.date??null);
  if (scopeState==="DATE_MISMATCH" && entries?.date!==date) add("CRITICAL","ENTRIES_DATE_MISMATCH",null,entries?.date??null);
  const generated=feedTime(feed?.generatedAt), entryTime=feedTime(entries?.source?.fetchCompletedAt??entries?.generatedAt);
  for (const [name,t] of [["FEED",generated],["ENTRIES",entryTime]]) {
    if ((scopeState!=="WAITING_INITIAL"&&!Number.isFinite(t))||t>ms) add("CRITICAL",name+"_TIMESTAMP_INVALID");
  }
  if (active && Number.isFinite(generated) && (jstDate(generated)!==date || generated<due-5*minute))
    add("WARNING","FEED_STALE",null,new Date(generated).toISOString());
  const entryDue=["06:17","07:13","08:13","10:13","12:17","14:13","15:17","17:13","18:17","20:13","21:17","23:47"].map(t=>timeAt(date,t)).filter(t=>t+25*minute<=ms).at(-1);
  if (entryDue!==undefined && Number.isFinite(entryTime)&&entryTime<entryDue) add("WARNING","ENTRIES_STALE");
  if (workflowState!=="active") add("CRITICAL","UPDATER_NOT_ACTIVE",null,workflowState??"unknown");
  let scheduleObservation=null;
  if (!Array.isArray(runs)) add("CRITICAL","RUN_HISTORY_UNAVAILABLE");
  else if (active) {
    // GitHub run list does not expose the originating cron. These are time-window
    // heartbeat observations, not proof of an exact scheduled slot.
    const valid=runs.filter(r=>r.event==="schedule"&&Number.isFinite(Date.parse(r.created_at))&&Date.parse(r.created_at)<=ms).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
    const latest=valid[0];
    const recent=valid.find(r=>Date.parse(r.created_at)>=due);
    // The run title is set from github.event.schedule by the updater. It identifies the
    // expression, not the intended occurrence or a successful data publication.
    const titleCron=typeof latest?.display_title==="string"&&latest.display_title.match(/^Update today race data \/ schedule \/ ([0-9 ,*\-]+)$/u)?.[1];
    const knownCrons=[...updaterYaml.matchAll(/^\s*-\s*cron:\s*["']([^"']+)["']/gm)].map(m=>m[1]);
    scheduleObservation={due:new Date(due).toISOString(),latestScheduleId:latest?.id??null,latestScheduleCreatedAt:latest?.created_at??null,matchingWindowRunId:recent?.id??null,exactCronAttribution:false,
      latestScheduleCronExpression:titleCron&&knownCrons.includes(titleCron)?titleCron:null,latestScheduleRunAttempt:latest?.run_attempt??null};
    if (!recent) add(ms-due>=45*minute?"CRITICAL":"WARNING","SCHEDULE_HEARTBEAT_MISSING");
    // A moving expected slot must not hide a prolonged absence of scheduled runs.
    const lastToday=latest && jstDate(Date.parse(latest.created_at))===date ? Date.parse(latest.created_at) : first;
    if (ms-lastToday>=90*minute) add("CRITICAL","SCHEDULE_HEARTBEAT_STOPPED",null,Math.floor((ms-lastToday)/minute));
    const latestSuccess=valid.find(r=>r.status==="completed"&&r.conclusion==="success");
    scheduleObservation.latestSuccessfulScheduleId=latestSuccess?.id??null;
    scheduleObservation.latestSuccessfulScheduleCreatedAt=latestSuccess?.created_at??null;
    if (!latestSuccess || Date.parse(latestSuccess.created_at)<due-60*minute) add("WARNING","SCHEDULE_SUCCESS_STALE");
    const latestUpdate=runs.filter(r=>["schedule","workflow_dispatch"].includes(r.event)&&Number.isFinite(Date.parse(r.created_at))&&Date.parse(r.created_at)<=ms).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at))[0];
    scheduleObservation.latestUpdate=latestUpdate?{id:latestUpdate.id,event:latestUpdate.event,status:latestUpdate.status,conclusion:latestUpdate.conclusion,createdAt:latestUpdate.created_at}:null;
    if (latestUpdate?.status==="completed"&&latestUpdate.conclusion!=="success") add("CRITICAL","UPDATE_RUN_FAILED",String(latestUpdate.id),latestUpdate.conclusion);
    if (latestUpdate&&latestUpdate.status!=="completed"&&ms-Date.parse(latestUpdate.created_at)>=20*minute) add("CRITICAL","UPDATE_RUN_STALLED",String(latestUpdate.id),latestUpdate.status);
    if (latest) {
      if (latest.status==="completed" && latest.conclusion!=="success") add("CRITICAL","SCHEDULE_FAILED",String(latest.id),latest.conclusion);
      if (latest.status!=="completed" && ms-Date.parse(latest.created_at)>=20*minute) add("CRITICAL","SCHEDULE_STALLED",String(latest.id),latest.status);
      if (Date.parse(latest.run_started_at)-Date.parse(latest.created_at)>=15*minute) add("WARNING","RUNNER_START_DELAY",String(latest.id));
    }
  }
  const rows=[...audit.rows.values()];
  const sameDate=currentScope&&previousFeed?.date===date&&previousEntries?.date===date;
  let previousAudit=sameDate?rowsFor(previousFeed,previousEntries):null;
  if (!previousAudit || previousAudit.issues.some(x=>x[0]==="CRITICAL")) {
    if(currentScope) add("WARNING","BASELINE_UNAVAILABLE_OR_INCOMPLETE");
    previousAudit=null;
  }
  // Publication window is an informational subset of HOLD, never PASS or excluded.
  const publicationAt=timeAt(date,"15:00");
  for (const row of rows) {
    row.awaitingMidnightPublication=row.session==="midnight" && row.status==="HOLD_NOT_ACQUIRED" && !row.officialReference && row.identity && row.operation==="scheduled" && !row.ended && row.start!==null && row.start>publicationAt && ms<publicationAt && row.start-ms>120*minute;
  }
  const transitions=[];
  for (const row of rows) {
    if (isHold(row.status)) {
      if (row.ended || (row.start!==null&&row.start<=ms)) add("WARNING","PAST_START_EVIDENCE_HOLD",row.key);
      else if (row.start!==null&&row.start-ms<=120*minute) add(row.start-ms<=30*minute?"CRITICAL":"WARNING","NEAR_START_LINEUP_HOLD",row.key,Math.ceil((row.start-ms)/minute));
    }
    const prev=previousAudit?.rows.get(row.key);
    if (prev && isPass(prev.status)&&isHold(row.status)) {add("CRITICAL","LINEUP_QUALITY_REGRESSION",row.key);transitions.push({key:row.key,from:prev.status,to:row.status});}
    if (prev && isHold(prev.status)&&isPass(row.status)) transitions.push({key:row.key,from:prev.status,to:row.status});
  }
  if (previousAudit) for (const key of previousAudit.rows.keys()) if (!audit.rows.has(key)) add("CRITICAL","PREVIOUS_RACE_DISAPPEARED",key);
  const byVenue=[...new Set(rows.map(r=>r.venue))].map(venue=>{
    const v=rows.filter(r=>r.venue===venue),pass=v.filter(r=>isPass(r.status)).length,hold=v.filter(r=>isHold(r.status)).length;
    return {venue,session:v[0].session,total:v.length,pass,hold,awaitingMidnightPublication:v.filter(r=>r.awaitingMidnightPublication).length,excluded:v.length-pass-hold,holdRate:pass+hold?hold/(pass+hold):null};
  });
  if (publicReadback && publicReadback.status!=="MATCH") add("WARNING","PUBLIC_READBACK_"+publicReadback.status);
  return {schema:"race-watchdog-v1",observedAt:now.toISOString(),date,feedDate:feed?.date??null,entriesDate:entries?.date??null,scopeState,generatedAt:feed?.generatedAt??null,entryFetchedAt:entries?.source?.fetchCompletedAt??null,
    state:issues.some(x=>x[0]==="CRITICAL")?"CRITICAL":issues.length?"WARNING":"NORMAL",
    scheduleObservation,...(queueObservation===undefined?{}:{queueObservation}),officialCount:audit.officialCount,counts:{races:rows.length,riders:rows.reduce((n,r)=>n+r.riderCount,0),matchedRiders:rows.filter(r=>r.identity).reduce((n,r)=>n+r.riderCount,0),pass:rows.filter(r=>isPass(r.status)).length,hold:rows.filter(r=>isHold(r.status)).length,excluded:rows.filter(r=>!isHold(r.status)&&!isPass(r.status)).length},
    awaitingMidnightPublication:rows.filter(r=>r.awaitingMidnightPublication).length,byVenue,rows,transitions,baselineCompared:Boolean(previousAudit),publicReadback,issues};
}
