// Standalone, read-only probe. Runs on Node 22+ outside GitHub Actions.
// No token required, no Slack POST, no file writes, no dispatch or cancellation.
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
const REPO="mitiki0720-oss/keirin-datalavo";
const API="https://api.github.com/repos/"+REPO+"/actions/";
const PAGES="https://mitiki0720-oss.github.io/keirin-datalavo/data/races/";
export const INCIDENT_IDS=[45414870392,34748581842];
const MIN=60000, JST=9*60*MIN;
const active=new Set(["queued","in_progress","pending","requested","waiting"]);
const date=ms=>new Date(ms+JST).toISOString().slice(0,10);
const at=(day,h)=>Date.parse(day+"T"+h+":00+09:00");
export function timestamp(s){
 if(typeof s!=="string")return NaN;
 const m=s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2}) (\d{1,2}):(\d{2}):(\d{2})$/);
 if(m){const [,y,mo,d,h,mi,se]=m;s=y+"-"+mo.padStart(2,"0")+"-"+d.padStart(2,"0")+"T"+h.padStart(2,"0")+":"+mi+":"+se+"Z";const n=Date.parse(s);return Number.isFinite(n)&&new Date(n).toISOString().slice(0,19)===s.slice(0,19)?n:NaN;}
 return /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(s)?Date.parse(s):NaN;
}
const sha=b=>createHash("sha256").update(b).digest("hex");
const goodRun=(r,ms)=>Number.isSafeInteger(r?.id)&&r.id>0&&r.head_branch==="main"&&r.head_repository?.full_name===REPO&&Number.isFinite(timestamp(r.created_at))&&timestamp(r.created_at)<=ms&&Number.isFinite(timestamp(r.updated_at))&&timestamp(r.updated_at)>=timestamp(r.created_at)&&timestamp(r.updated_at)<=ms&&(active.has(r.status)||r.status==="completed");
const errorCode=e=>e?.name==="TimeoutError"||e?.name==="AbortError"?"TIMEOUT":e?.code??"UNAVAILABLE";
const problem=code=>Object.assign(new Error(code),{code});
const read=async(fetcher,url,clock)=>{
 const observedAt=clock().toISOString();
 try{
  const r=await fetcher(url,{method:"GET",headers:{Accept:"application/json","User-Agent":"kurari-external-watchdog/1"},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw problem("HTTP_"+r.status);
  const bytes=Buffer.from(await r.arrayBuffer());if(bytes.length>20*1024*1024)throw problem("BODY_TOO_LARGE");
  const body=JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/,""));
  return {ok:true,observedAt,completedAt:clock().toISOString(),httpStatus:r.status,sha256:sha(bytes),body};
 }catch(e){return {ok:false,observedAt,completedAt:clock().toISOString(),error:errorCode(e)};}
};
export async function probe({fetcher=fetch,clock=()=>new Date()}={}){
 const startedAt=clock().toISOString(),nonce=encodeURIComponent(startedAt);
 const targets={
  feed:PAGES+"today.generated.json?external_watch="+nonce,
  entries:PAGES+"keirin-jp-entries.generated.json?external_watch="+nonce,
  results:PAGES+"keirin-jp-results.generated.json?external_watch="+nonce,
  updater:API+"workflows/update-today-race-data.yml/runs?branch=main&per_page=100",
  monitor:API+"workflows/monitor-today-race-data.yml/runs?branch=main&per_page=10",
  recovery:API+"workflows/recover-today-race-data.yml/runs?branch=main&per_page=10",
  queued:API+"workflows/update-today-race-data.yml/runs?branch=main&status=queued&per_page=100",
  ...Object.fromEntries(INCIDENT_IDS.map(id=>["incident_"+id,API+"runs/"+id]))
 };
 const pairs=await Promise.all(Object.entries(targets).map(async([key,url])=>[key,{url,...await read(fetcher,url,clock)}]));
 return {startedAt,observedAt:clock().toISOString(),sources:Object.fromEntries(pairs)};
}
export function evaluate(input){
 const ms=timestamp(input.observedAt);if(!Number.isFinite(ms))throw Error("Invalid observation timestamp");
 const day=date(ms),inWindow=ms>=at(day,"06:32")&&ms<at(day,"23:25"),monitorWindow=ms>=at(day,"07:07")&&ms<at(day,"23:59");
 const issues=[],add=(severity,code,scope,detail=null)=>issues.push({severity,code,scope,detail});
 const src=input.sources??{}, facts={};
 for(const key of ["feed","entries","results","updater","monitor","recovery","queued",...INCIDENT_IDS.map(id=>"incident_"+id)]){
  const r=src[key];if(r?.ok!==true)add("CRITICAL","SOURCE_UNAVAILABLE",key,r?.error??"MISSING");
 }
 for(const key of ["feed","entries","results"]){
  const r=src[key];if(r?.ok!==true)continue;
  const b=r.body,t=timestamp(key==="feed"?b?.generatedAt:b?.source?.fetchCompletedAt??b?.generatedAt);
  const valid=typeof b?.date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(b.date)&&Array.isArray(b.venues)&&b.venues.length>0&&(key==="feed"||b.source?.provider==="KEIRIN.JP")&&Number.isFinite(t)&&t<=ms&&date(t)===b.date;
  facts[key]={date:b?.date??null,at:Number.isFinite(t)?new Date(t).toISOString():null,ageMinutes:Number.isFinite(t)?Math.floor((ms-t)/MIN):null,venues:b?.venues?.length??null};
  if(!valid||b.date>day){add("CRITICAL","SNAPSHOT_INVALID_OR_FUTURE",key);continue;}
  if(b.date!==day){if(inWindow)add("CRITICAL","SNAPSHOT_DATE_MISMATCH",key,b.date);else add("WARNING","OUTSIDE_WINDOW_PREVIOUS_DATE",key,b.date);continue;}
  if(inWindow&&key==="feed"&&ms-t>=45*MIN)add("CRITICAL","FEED_STALE",key,facts[key].ageMinutes);
  if(inWindow&&key==="results"&&ms-t>=90*MIN)add("WARNING","RESULTS_AGE_WARNING",key,facts[key].ageMinutes);
  if(inWindow&&key==="entries"){
   const due=["06:17","07:13","08:13","10:13","12:17","14:13","15:17","17:13","18:17","20:13","21:17","23:47"].map(x=>at(day,x)).filter(x=>x+25*MIN<=ms).at(-1);
   if(due!==undefined&&t<due)add("WARNING","ENTRIES_CHECKPOINT_STALE",key,new Date(due).toISOString());
  }
 }
 const history=key=>{
  const r=src[key];if(r?.ok!==true)return null;
  const b=r.body,a=b?.workflow_runs;
  if(!Array.isArray(a)||!Number.isSafeInteger(b.total_count)||b.total_count<a.length||!a.every(x=>goodRun(x,ms))||new Set(a.map(x=>x.id)).size!==a.length){add("CRITICAL","RUN_HISTORY_INVALID",key);return null;}
  return a.slice().sort((x,y)=>timestamp(y.created_at)-timestamp(x.created_at));
 };
 const u=history("updater"),m=history("monitor"),re=history("recovery"),q=history("queued");
 if(u){
  const sched=u.find(x=>x.event==="schedule"),latest=u[0];
  facts.updater={latestId:latest?.id??null,latestStatus:latest?.status??null,latestConclusion:latest?.conclusion??null,latestScheduleId:sched?.id??null,latestScheduleAt:sched?.created_at??null};
  if(inWindow&&ms-(sched&&date(timestamp(sched.created_at))===day?timestamp(sched.created_at):at(day,"06:17"))>=90*MIN)add("CRITICAL","SCHEDULE_HEARTBEAT_STOPPED","updater");
  if(inWindow&&latest?.status==="completed"&&latest.conclusion!=="success")add("CRITICAL","LATEST_UPDATE_FAILED","updater",latest.id);
  if(inWindow&&latest&&active.has(latest.status)&&ms-timestamp(latest.created_at)>=35*MIN)add("CRITICAL","LATEST_UPDATE_STALLED","updater",latest.id);
 }
 if(m){
  const latest=m.find(x=>x.status==="completed");
  facts.monitor={latestCompletedId:latest?.id??null,latestCompletedAt:latest?.updated_at??null,conclusion:latest?.conclusion??null};
  if(monitorWindow&&(!latest||ms-timestamp(latest.updated_at)>=75*MIN))add("CRITICAL","MONITOR_HEARTBEAT_STALE","monitor");
  // failure can be an intentionally reported CRITICAL: never call it a monitor outage solely by conclusion.
  if(latest?.conclusion==="failure")add("WARNING","MONITOR_REPORTED_FAILURE","monitor",latest.id);
 }
 if(re){
  const latest=re.find(x=>x.status==="completed");
  facts.recovery={latestCompletedId:latest?.id??null,latestCompletedAt:latest?.updated_at??null,conclusion:latest?.conclusion??null};
  // The first controller slot is 06:43 JST. Allow a full interval and 15 minutes grace.
  // A failed completed run is evidence of execution, not successful recovery.
  if(ms>=at(day,"07:58")&&inWindow&&(!latest||date(timestamp(latest.updated_at))!==day||ms-timestamp(latest.updated_at)>=75*MIN))
    add("CRITICAL","RECOVERY_HEARTBEAT_STALE","recovery",latest?.id??null);
  if(inWindow&&latest&&date(timestamp(latest.updated_at))===day&&latest.conclusion!=="success")
    add("WARNING","RECOVERY_REPORTED_FAILURE","recovery",latest.id);
 }
 const queuedIds=new Set(),known=[];
 if(q){
  if(src.queued.body.total_count!==q.length||q.some(x=>x.status!=="queued"))add("CRITICAL","QUEUE_LIST_INCOMPLETE","queued");
  for(const r of q){
   queuedIds.add(r.id);
   if(ms-timestamp(r.updated_at)>=1440*MIN)add("CRITICAL","STALE_QUEUED_RUN_HOLD",String(r.id),Math.floor((ms-timestamp(r.updated_at))/MIN));
  }
 }
 for(const id of INCIDENT_IDS){
  const a=src["incident_"+id];if(a?.ok!==true)continue;
  const r=a.body;
  if(!goodRun(r,ms)||r.id!==id||r.workflow_id!==270201360||r.path!==".github/workflows/update-today-race-data.yml"){add("CRITICAL","INCIDENT_IDENTITY_HOLD",String(id));continue;}
  known.push({id,status:r.status,conclusion:r.conclusion,updatedAt:r.updated_at});
  if(r.status!=="completed"||typeof r.conclusion!=="string"||!r.conclusion)add("CRITICAL","INCIDENT_UNRESOLVED",String(id),r.status);
  if(q&&((r.status==="queued")!==queuedIds.has(id)))add("CRITICAL","QUEUE_LIST_CONFLICT",String(id));
 }
 facts.knownIncidents=known;
 const critical=issues.some(i=>i.severity==="CRITICAL"),stale=issues.some(i=>["FEED_STALE","SNAPSHOT_DATE_MISMATCH","ENTRIES_CHECKPOINT_STALE","RESULTS_AGE_WARNING"].includes(i.code));
 const untrusted=issues.some(i=>["SOURCE_UNAVAILABLE","RUN_HISTORY_INVALID","SNAPSHOT_INVALID_OR_FUTURE","QUEUE_LIST_INCOMPLETE","INCIDENT_IDENTITY_HOLD","INCIDENT_UNRESOLVED","QUEUE_LIST_CONFLICT","STALE_QUEUED_RUN_HOLD"].includes(i.code));
 const currentActive=!!(u?.some(x=>active.has(x.status))||q?.length);
 const advice=!inWindow?"OUTSIDE_RECOVERY_WINDOW":untrusted||currentActive?"HOLD_UNSAFE_OR_UNVERIFIED":stale?"OPERATOR_DRY_RUN_EXISTING_CONTROLLER":"NO_REFRESH_INDICATED";
 const evidence=Object.fromEntries(Object.entries(src).map(([k,{body,...rest}])=>[k,rest]));
 return {schema:"external-watchdog-v1",observedAt:input.observedAt,date:day,inWindow,state:critical?"CRITICAL":issues.length?"WARNING":"NORMAL",facts,issues,advice,writeAuthorized:false,evidence};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const r=evaluate(await probe());console.log(JSON.stringify(r,null,2));process.exitCode=r.state==="CRITICAL"?2:r.state==="WARNING"?1:0;}
 catch{console.error("External watchdog internal failure; no action requested");process.exitCode=3;}
}
