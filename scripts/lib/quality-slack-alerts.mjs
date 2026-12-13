// Quality alerts are operational observations, never prediction or hit evidence.
const minute=60000, hour=60*minute;
const dateOf=ms=>new Date(ms+9*hour).toISOString().slice(0,10);
const finiteTime=x=>typeof x==="string"&&/^\d{4}-\d\d-\d\dT.*Z$/.test(x)?Date.parse(x):NaN;
const level=s=>s==="CRITICAL"?2:s==="WARNING"?1:0;
const isPass=s=>["VERIFIED_KDREAMS","VERIFIED_CROSS_SOURCE"].includes(s);
const isHold=s=>["HOLD_EVIDENCE","HOLD_NOT_ACQUIRED"].includes(s);
const raceKey=x=>typeof x==="string"&&/^\d{2}\|(?:[1-9]|1[0-2])$/.test(x);
const scoped=(c,k)=>raceKey(k)||["INVALID_OR_DUPLICATE_VENUE","EMPTY_VENUE","INVALID_OR_DUPLICATE_RACE"].includes(c);
const safeCode=x=>typeof x==="string"&&/^[A-Z][A-Z0-9_]{1,80}$/.test(x);
const clean=x=>String(x??"").replace(/[\r\n<>@&]/g," ").slice(0,120);
export const initialLedger=()=>({schema:"quality-alert-ledger-v1",lastReportAt:null,incidents:{},deliveries:{}});
export function validateLedger(s) {
  if(s?.schema!=="quality-alert-ledger-v1"||!s.incidents||Array.isArray(s.incidents)||typeof s.incidents!=="object"||
    !s.deliveries||Array.isArray(s.deliveries)||typeof s.deliveries!=="object"||
    (s.lastReportAt!==null&&!Number.isFinite(finiteTime(s.lastReportAt)))) throw Error("Invalid quality ledger; refuse reset/resend");
  for(const [id,x] of Object.entries(s.incidents)) if(id!==x?.id||!safeCode(x.family)||!level(x.severity)||!Array.isArray(x.codes)||
    !x.codes.every(safeCode)||!Number.isFinite(finiteTime(x.lastNoticeAt))||!Number.isFinite(finiteTime(x.firstSeenAt))||
    !["active","resolved","archived"].includes(x.status)||typeof x.scope!=="string"||
    (x.date!==null&&!/^\d{4}-\d{2}-\d{2}$/.test(x.date))) throw Error("Invalid quality incident");
  for(const [id,x] of Object.entries(s.deliveries)) if(id!==x?.id||!["reserved","sent","uncertain"].includes(x.status)||
    !Number.isFinite(finiteTime(x.reservedAt))||!Array.isArray(x.events)||!x.events.length) throw Error("Invalid quality reservation");
  return s;
}
function validReport(r,meta,now) {
  const t=finiteTime(r?.observedAt), start=Date.parse(meta?.run_started_at??meta?.created_at), end=Date.parse(meta?.updated_at);
  if(r?.schema!=="race-watchdog-v1"||!Number.isFinite(t)||t>now||!Number.isFinite(start)||!Number.isFinite(end)||
    t<start-60000||t>end+60000||r.date!==dateOf(t)||!["NORMAL","WARNING","CRITICAL"].includes(r.state)||
    !Array.isArray(r.issues)||!r.issues.every(x=>Array.isArray(x)&&level(x[0])&&safeCode(x[1])&&
      (x[2]==null||typeof x[2]==="string"&&x[2].length<=80))||!Array.isArray(r.rows)||!Array.isArray(r.publicReadback)||
    !r.counts||!Number.isInteger(r.officialCount)||!r.rows.every(x=>raceKey(x?.key)&&typeof x.identity==="boolean"&&
      Number.isInteger(x.riderCount)&&x.riderCount>=0&&["VERIFIED_KDREAMS","VERIFIED_CROSS_SOURCE","HOLD_EVIDENCE","HOLD_NOT_ACQUIRED","GIRLS_EXCLUDED","EXCLUDED_OPERATION"].includes(x.status))||
    new Set(r.rows.map(x=>x.key)).size!==r.rows.length) return false;
  if(r.queueObservation!==undefined){
    const q=r.queueObservation;
    if(q!==null&&(q?.schema!=="queue-observation-v1"||typeof q.complete!=="boolean"||!Array.isArray(q.stale)||!Array.isArray(q.terminal)||!Array.isArray(q.errors)||
      !q.terminal.every(id=>Number.isSafeInteger(id)&&id>0)||!q.stale.every(x=>Number.isSafeInteger(x?.id)&&x.id>0&&Number.isInteger(x.ageMinutes)&&x.ageMinutes>=1440&&typeof x.conflict==="boolean")||
      new Set(q.stale.map(x=>x.id)).size!==q.stale.length||q.stale.some(x=>q.terminal.includes(x.id))))return false;
  }
  const c=r.counts, rows=r.rows;
  // Legacy reports can be read, but a wrong-day feed can never identify current-day R incidents.
  if(r.scopeState!==undefined&&!["CURRENT_DAY","WAITING_INITIAL","DATE_MISMATCH"].includes(r.scopeState))return false;
  if(r.scopeState==="CURRENT_DAY"&&(r.feedDate!==r.date||r.entriesDate!==r.date))return false;
  if(r.scopeState&&r.scopeState!=="CURRENT_DAY"&&(rows.length||r.officialCount!==0))return false;
  if(r.scopeState==="WAITING_INITIAL"&&(!r.issues.some(x=>x[1]==="AWAITING_INITIAL_UPDATE")||((new Date(t+9*hour).getUTCHours()*60+new Date(t+9*hour).getUTCMinutes())>=392)))return false;
  if(c.races!==rows.length||c.riders!==rows.reduce((n,x)=>n+x.riderCount,0)||c.matchedRiders!==rows.filter(x=>x.identity).reduce((n,x)=>n+x.riderCount,0)||
    c.pass!==rows.filter(x=>isPass(x.status)).length||c.hold!==rows.filter(x=>isHold(x.status)).length||
    c.excluded!==rows.filter(x=>!isHold(x.status)&&!isPass(x.status)).length) return false;
  if(!["success","failure"].includes(meta.conclusion)||r.state!==(r.issues.some(x=>x[0]==="CRITICAL")?"CRITICAL":r.issues.length?"WARNING":"NORMAL")||
    (meta.conclusion==="failure"&&r.state!=="CRITICAL")||(meta.conclusion==="success"&&r.state==="CRITICAL")) return false;
  return ["feed","entries"].every(k=>r.publicReadback.filter(x=>x?.key===k&&["MATCH","DIFFERENT","UNAVAILABLE"].includes(x.status)).length===1);
}
function familyOf(code) {
  if(["SCHEDULE_HEARTBEAT_MISSING","SCHEDULE_HEARTBEAT_STOPPED","SCHEDULE_SUCCESS_STALE"].includes(code)) return "SCHEDULE_HEARTBEAT";
  if(["NEAR_START_LINEUP_HOLD","PAST_START_EVIDENCE_HOLD","LINEUP_QUALITY_REGRESSION"].includes(code))return "LINEUP_EVIDENCE";
  if(["STALE_QUEUED_RUN_HOLD","QUEUE_STATE_CONFLICT"].includes(code))return "UPDATER_QUEUE";
  if(code.startsWith("PUBLIC_READBACK_"))return "PUBLIC_READBACK";
  if(["UPDATE_RUN_FAILED","UPDATE_RUN_STALLED"].includes(code))return "UPDATE_RUN";
  if(["SCHEDULE_FAILED","SCHEDULE_STALLED","RUNNER_START_DELAY"].includes(code))return "SCHEDULE_RUN";
  return code;
}
function collect(r) {
  const result=new Map();
  for(const [severity,code,key,detail] of r.issues) {
    if(code==="AWAITING_INITIAL_UPDATE")continue; // expected grace window, not an operational incident
    if(scoped(code,key)&&(r.feedDate!==r.date||(r.entriesDate!==undefined&&r.entriesDate!==r.date)||(r.scopeState&&r.scopeState!=="CURRENT_DAY")))continue;
    const family=familyOf(code), date=scoped(code,key)?r.date:null;
    // Run IDs and timestamps are evidence, not incident identity.
    const scope=date?String(key??"unknown"):family==="PUBLIC_READBACK"||family==="UPDATER_QUEUE"?String(key??"unknown"):"global";
    const id=[family,date??"system",scope].join(":");
    const old=result.get(id), row=r.rows.find(x=>x.key===key);
    const x=old??{id,family,date,scope,severity,codes:[],label:family==="UPDATER_QUEUE"?"更新Run "+clean(scope):family==="QUEUE_INSPECTION_UNAVAILABLE"?"待機Run全件監視":row?clean(row.venue)+" "+row.raceNo+"R":clean(scope),detail:[]};
    if(level(severity)>level(x.severity))x.severity=severity;
    if(!x.codes.includes(code))x.codes.push(code);
    if(detail!=null)x.detail.push(clean(detail));
    result.set(id,x);
  }
  return result;
}
function monitorIssue(code) {return {id:"MONITOR_HEALTH:system:global",family:"MONITOR_HEALTH",date:null,scope:"global",severity:"CRITICAL",codes:[code],label:"監視処理",detail:[]};}
function trustworthyData(r) {
  return r.feedDate===r.date&&(r.entriesDate===undefined||r.entriesDate===r.date)&&(!r.scopeState||r.scopeState==="CURRENT_DAY")&&r.officialCount>0&&r.counts.races===r.officialCount&&r.counts.riders>0&&
    r.counts.riders===r.counts.matchedRiders&&!r.issues.some(x=>/^(EMPTY_|INVALID_|OFFICIAL_SCOPE|OFFICIAL_TOTAL|FEED_DATE|ENTRIES_DATE|FEED_TIMESTAMP|ENTRIES_TIMESTAMP|FEED_STALE|ENTRIES_STALE|FEED_RACE_MISSING|OFFICIAL_RACE_MISSING|ROSTER_MISMATCH)/.test(x[1]));
}
function canRecover(x,r) {
  if(x.family==="MONITOR_HEALTH")return true;
  if(x.family==="UPDATER_QUEUE")return r.queueObservation?.complete===true&&r.queueObservation.terminal.includes(Number(x.scope));
  if(x.family==="QUEUE_INSPECTION_UNAVAILABLE")return r.queueObservation?.complete===true;
  if(r.feedDate!==r.date||(r.entriesDate!==undefined&&r.entriesDate!==r.date)||(r.scopeState&&r.scopeState!=="CURRENT_DAY"))return false;
  if(x.family==="PUBLIC_READBACK")return r.publicReadback.some(p=>p.key===x.scope&&p.status==="MATCH"&&p.date===r.date);
  if(x.family==="BASELINE_UNAVAILABLE_OR_INCOMPLETE")return r.baselineCompared===true&&trustworthyData(r);
  if(x.family==="RUN_HISTORY_UNAVAILABLE"||x.family==="UPDATER_NOT_ACTIVE")return !!r.scheduleObservation&&!r.issues.some(i=>["RUN_HISTORY_UNAVAILABLE","UPDATER_NOT_ACTIVE"].includes(i[1]));
  if(x.family==="UPDATE_RUN")return r.scheduleObservation?.latestUpdate?.status==="completed"&&r.scheduleObservation.latestUpdate.conclusion==="success"&&!r.issues.some(i=>/^(RUN_HISTORY_UNAVAILABLE|UPDATER_NOT_ACTIVE|UPDATE_RUN_)/.test(i[1]));
  if(x.family.startsWith("SCHEDULE_")) {
    const o=r.scheduleObservation;
    return !!o?.matchingWindowRunId&&!!o.latestSuccessfulScheduleId&&Number.isFinite(Date.parse(o.due))&&
      Date.parse(o.latestSuccessfulScheduleCreatedAt)>=Date.parse(o.due)&&!r.issues.some(i=>/^(SCHEDULE_|RUNNER_START_DELAY|RUN_HISTORY_UNAVAILABLE|UPDATER_NOT_ACTIVE)/.test(i[1]));
  }
  if(!trustworthyData(r))return false;
  if(x.date!==null&&x.date!==r.date)return false;
  if(x.family==="LINEUP_EVIDENCE") {
    const row=r.rows.find(q=>q.key===x.scope);
    // After start or a scope change is not recovery. Shared gate must pass.
    return row?.identity===true&&isPass(row.status);
  }
  if(raceKey(x.scope)) {
    const row=r.rows.find(q=>q.key===x.scope);
    if(!row?.identity)return false;
    if(x.family==="START_TIME_UNKNOWN")return Number.isFinite(row.start);
    if(x.family==="PREVIOUS_RACE_DISAPPEARED")return r.baselineCompared===true;
  }
  // Only known monitor conditions are automatically cleared. Unknown codes stay held.
  return /^(EMPTY_FEED|EMPTY_VENUE|OFFICIAL_SCOPE_UNAVAILABLE|OFFICIAL_TOTAL_MISMATCH|INVALID_OR_DUPLICATE_VENUE|INVALID_OR_DUPLICATE_RACE|OFFICIAL_RACE_MISSING|FEED_RACE_MISSING|ROSTER_MISMATCH|GIRLS_CLASS_MISMATCH|START_TIME_MISMATCH|FEED_DATE_MISMATCH|ENTRIES_DATE_MISMATCH|FEED_TIMESTAMP_INVALID|ENTRIES_TIMESTAMP_INVALID|FEED_STALE|ENTRIES_STALE|PREVIOUS_RACE_DISAPPEARED)$/.test(x.family);
}
export function planQualityAlerts({ledger,report,meta,now,owner}) {
  const next=structuredClone(validateLedger(ledger)),ms=now.getTime(),iso=now.toISOString(),today=dateOf(ms);
  if(!/^\d+:\d+$/.test(owner))throw Error("Invalid notification run owner");
  const jst=new Date(ms+9*hour),mins=jst.getUTCHours()*60+jst.getUTCMinutes();
  const active=mins>=7*60+7;
  const valid=validReport(report,meta,ms);
  const fresh=valid&&ms-finiteTime(report.observedAt)<=75*minute&&report.date===today;
  const newer=fresh&&(!next.lastReportAt||finiteTime(report.observedAt)>finiteTime(next.lastReportAt));
  let current=new Map(), trusted=false;
  if(newer){
    current=collect(report);trusted=true;next.lastReportAt=report.observedAt;
    // A transition-only regression may disappear from the next audit while the R stays HOLD.
    // Keep the existing incident active, including continuation timing, until the same R passes.
    if(trustworthyData(report))for(const x of Object.values(next.incidents)) {
      if(x.status!=="active"||x.family!=="LINEUP_EVIDENCE"||x.date!==report.date||current.has(x.id))continue;
      const row=report.rows.find(q=>q.key===x.scope);
      if(row?.identity&&isHold(row.status))current.set(x.id,{id:x.id,family:x.family,date:x.date,scope:x.scope,severity:x.severity,codes:x.codes,label:x.label,detail:[]});
    }
  }
  else if(active&&!fresh) {
    const code=!valid?"MONITOR_REPORT_UNAVAILABLE":"MONITOR_REPORT_STALE";
    const x=monitorIssue(code);current.set(x.id,x);
  } else return {ledger:next,events:[],trusted:false,reason:fresh?"REPORT_ALREADY_PROCESSED":"OUTSIDE_MONITOR_WINDOW"};
  const events=[];
  const emit=(x,type)=>events.push({id:x.id,type,severity:x.severity,codes:x.codes,label:x.label,date:x.date,scope:x.scope,detail:x.detail??[]});
  for(const [id,x] of current) {
    const old=next.incidents[id];
    if(!old||old.status!=="active") {
      const item={...x,status:"active",firstSeenAt:iso,lastNoticeAt:iso,lastSeenAt:iso};
      next.incidents[id]=item;emit(item,"OPEN");continue;
    }
    const up=level(x.severity)>level(old.severity);
    const item={...old,...x,severity:level(old.severity)>level(x.severity)?old.severity:x.severity,lastSeenAt:iso};
    const uncertain=Object.values(next.deliveries).some(d=>d.status!=="sent"&&d.events.some(e=>e.id===id));
    if(up||(!uncertain&&ms-finiteTime(old.lastNoticeAt)>=2*hour)) {
      item.lastNoticeAt=iso;emit(item,up?"ESCALATED":"CONTINUING");
    }
    next.incidents[id]=item;
  }
  if(trusted) for(const [id,x] of Object.entries(next.incidents)) {
    if(x.status!=="active"||current.has(id))continue;
    if(x.date!==null&&x.date<report.date){next.incidents[id]={...x,status:"archived",closedAt:iso};continue;}
    if(x.date!==null&&x.date!==report.date)continue;
    if(canRecover(x,report)) {
      next.incidents[id]={...x,status:"resolved",closedAt:iso,lastNoticeAt:iso};emit(x,"RECOVERED");
    }
  }
  if(events.length) {
    if(next.deliveries[owner])throw Error("Notification owner already reserved; refuse duplicate");
    next.deliveries[owner]={id:owner,status:"reserved",reservedAt:iso,events};
  }
  return {ledger:next,events,trusted,reason:trusted?"FRESH_REPORT":"MONITOR_UNAVAILABLE"};
}
export function completeDelivery(ledger,owner,ok,now) {
  const next=structuredClone(validateLedger(ledger)),d=next.deliveries[owner];
  if(!d||d.status!=="reserved")throw Error("No owned quality alert reservation");
  d.status=ok?"sent":"uncertain";d.completedAt=now.toISOString();return next;
}
export function buildQualityMessage(events,{report,meta,now}) {
  const names={OPEN:"異常発生",ESCALATED:"重大化",CONTINUING:"異常継続",RECOVERED:"復旧確認"};
  const text=["【KURARI DATA LAVO｜運用品質通知】","取得・監視・公開状態のみ。的中通知・予想評価ではありません。",
    "通知時刻: "+new Date(now.getTime()+9*hour).toISOString().replace("Z","+09:00")+" (JST)",...(report?.counts?["監視時刻: "+new Date(finiteTime(report.observedAt)+9*hour).toISOString().replace("Z","+09:00")+" (JST)",(report.feedDate!==report.date||(report.scopeState&&report.scopeState!=="CURRENT_DAY")?"当日R監査: 未実施（開催日不一致・初回更新待ち）":"参考監視集計: "+report.counts.races+"R / PASS "+report.counts.pass+" / HOLD "+report.counts.hold)]:[]),
    ...events.map(e=>"["+names[e.type]+"] "+e.severity+" "+clean(e.label)+" "+e.codes.join(",")+(e.date?" / "+e.date:"")+(e.id.startsWith("UPDATER_QUEUE:")?" / "+e.detail.map(clean).join(" / "):"")),
    ...(meta?.id?["監視ログ: https://github.com/mitiki0720-oss/keirin-datalavo/actions/runs/"+Number(meta.id)]:[]),
    "復旧は該当監視項目に限定。未解決HOLDの解除を意味しません。"].join("\n");
  if(text.length>39000)throw Error("Quality alert message too long; refuse partial delivery");
  return {text,unfurl_links:false,unfurl_media:false};
}
