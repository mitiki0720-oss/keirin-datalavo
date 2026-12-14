import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {schedulerReceipt,planSchedulerRecovery} from "./lib/scheduler-recovery.mjs";
import {buildTodayUpdatePlan} from "./lib/today-update-plan.mjs";
const date="2026-12-13", now=t=>new Date(date+"T"+t+"+09:00");
const yaml=fs.readFileSync(new URL("../.github/workflows/update-today-race-data.yml",import.meta.url),"utf8");
const fixture=()=>({now:now("11:43:00"),feed:{date,generatedAt:"2026/12/13 1:30:00",venues:[{}]},entries:{date,source:{provider:"KEIRIN.JP",fetchCompletedAt:"2026-12-13T01:30:00Z"},venues:[{}]},results:{date,source:{provider:"KEIRIN.JP",fetchCompletedAt:"2026-12-13T01:00:00Z"},venues:[{}]},runs:[{id:49043168420,event:"schedule",status:"completed",conclusion:"success",created_at:"2026-12-12T23:59:46Z"},{id:49056694545,event:"workflow_dispatch",status:"completed",conclusion:"success",created_at:"2026-12-13T01:00:00Z"}],workflowState:"active",updaterYaml:yaml});
test("actual historical late cron records a lower bound, not exact occurrence",()=>{
 const r=schedulerReceipt({run:{id:49043168420,event:"schedule",run_attempt:1,created_at:"2026-12-12T23:59:46Z",run_started_at:"2026-12-12T23:59:47Z"},cron:"13 8 * * *",observedAt:now("09:00:00")});
 assert.equal(r.exactCronExpression,"13 8 * * *");assert.equal(r.latestPossibleSlotAt,"2026-12-12T08:13:00.000Z");assert.equal(r.minimumDeliveryDelayMinutes,946);assert.equal(r.exactOccurrenceKnown,false);
});
test("recovery receipt cannot be credited as schedule",()=>{
 const r=schedulerReceipt({run:{id:10,event:"workflow_dispatch",created_at:"2026-12-13T02:00:00Z"},recoveryRunId:"25",observedAt:now("11:01:00")});
 assert.equal(r.origin,"RECOVERY_REQUEST");assert.equal(r.exactCronExpression,null);assert.equal(r.minimumDeliveryDelayMinutes,null);
});
test("rerun preserves original delivery evidence and marks attempt",()=>{
 const r=schedulerReceipt({run:{id:10,event:"schedule",run_attempt:2,created_at:"2026-12-13T01:13:00Z",run_started_at:"2026-12-13T01:35:00Z"},cron:"13 1 * * *",observedAt:now("10:40:00")});
 assert.equal(r.rerun,true);assert.equal(r.runnerQueueMinutes,22);assert.equal(r.minimumDeliveryDelayMinutes,0);
});
test("invalid cron or future creation has no attributed slot",()=>{
 for(const cron of ["*/5 * * * *","13 8 * * 1","99 8 * * *"]) assert.equal(schedulerReceipt({run:{event:"schedule",created_at:"2026-12-13T01:00:00Z"},cron,observedAt:now("11:00:00")}).latestPossibleSlotAt,null);
});
test("stale feed permits bounded current-day recovery only",()=>{const p=planSchedulerRecovery(fixture());assert.equal(p.dispatch,true);assert.equal(p.targetDate,date);assert.equal(p.requestedPhase,"auto");});
test("fresh manually updated feed does not cause duplicate recovery despite old schedule",()=>{const f=fixture();f.feed.generatedAt="2026/12/13 2:35:00";f.results.source.fetchCompletedAt="2026-12-13T02:30:00Z";assert.equal(planSchedulerRecovery(f).reason,"SNAPSHOTS_FRESH");});
test("any queued, running or waiting updater blocks recovery",()=>{for(const status of ["queued","in_progress","pending","waiting","requested"]){const f=fixture();f.runs[0].status=status;assert.equal(planSchedulerRecovery(f).reason,"UPDATER_ALREADY_ACTIVE");}});
test("recent failed or manual run also enforces cooldown",()=>{const f=fixture();f.runs[1].created_at="2026-12-13T02:30:00Z";f.runs[1].conclusion="failure";assert.equal(planSchedulerRecovery(f).reason,"RECOVERY_COOLDOWN");});
test("no dispatch during initial grace, late final window or overnight",()=>{for(const t of ["00:01:00","06:31:59","23:25:00","23:53:00"]){const f=fixture();f.now=now(t);assert.equal(planSchedulerRecovery(f).reason,"OUTSIDE_RECOVERY_WINDOW");}});
test("no dispatch for invalid, unavailable or empty run history",()=>{for(const runs of [null,[],[{id:1,status:"mystery",created_at:"2026-12-13T01:00:00Z"}]]){const f=fixture();f.runs=runs;assert.equal(planSchedulerRecovery(f).dispatch,false);}});
test("disabled workflow, future day and future timestamp are fail closed",()=>{for(const mutate of [f=>f.workflowState="disabled_manually",f=>f.feed.date="2026-12-14",f=>f.entries.source.fetchCompletedAt="2026-12-13T03:00:00Z"]){const f=fixture();mutate(f);assert.equal(planSchedulerRecovery(f).dispatch,false);}});
test("missed morning or midnight official entry checkpoint can recover even with fresh feed",()=>{for(const [t,fresh,old] of [["08:43:00","2026/12/12 23:35:00","2026-12-12T22:30:00Z"],["15:43:00","2026/12/13 6:35:00","2026-12-13T05:30:00Z"]]){const f=fixture();f.now=now(t);f.runs=[{id:1,event:"schedule",status:"completed",created_at:"2026-12-12T21:17:00Z"}];f.feed.generatedAt=fresh;f.entries.source.fetchCompletedAt=old;f.results.source.fetchCompletedAt=old;assert.equal(planSchedulerRecovery(f).dispatch,true);}});
test("previous-day feed is not reclassified as current; only current day requested",()=>{const f=fixture();f.feed.date="2026-12-12";assert.equal(planSchedulerRecovery(f).targetDate,date);assert.equal(planSchedulerRecovery(f).dispatch,true);});
test("near upcoming cron is not crowded by recovery request",()=>{const f=fixture();f.now=now("11:34:00");assert.equal(planSchedulerRecovery(f).reason,"NEXT_SCHEDULE_NEAR");});
test("recovery leaves all input objects unchanged",()=>{const f=fixture();const s=JSON.stringify(f);planSchedulerRecovery(f);assert.equal(JSON.stringify(f),s);});
test("recovery wiring remains separate from read-only monitor, with explicit date and shared updater",()=>{const w=fs.readFileSync(new URL("../.github/workflows/recover-today-race-data.yml",import.meta.url),"utf8");assert.match(w,/workflow_id = 'update-today-race-data.yml'/);assert.match(w,/target_date:record.plan.targetDate/);assert.match(w,/recovery_run_id:String\(context.runId\)/);assert.match(w,/ACCEPTED_NOT_VERIFIED/);assert.match(w,/cancel-in-progress: false/);assert.match(yaml,/group: keirin-today-race-data/);assert.match(yaml,/target_date/);assert.doesNotMatch(w,/git push|update:today-races:write/);});

test("authoritatively empty updater history can recover after a full-day outage",()=>{const f=fixture();f.runs=[];assert.equal(planSchedulerRecovery({...f,historyComplete:true}).dispatch,true);assert.equal(planSchedulerRecovery(f).dispatch,false);});
test("recovery treats missing or invalid result timestamp as stale and future timestamp as HOLD",()=>{const f=fixture();f.feed.generatedAt="2026/12/13 2:35:00";delete f.results.source.fetchCompletedAt;assert.equal(planSchedulerRecovery(f).dispatch,true);f.results.source.fetchCompletedAt="2026-12-13T04:00:00Z";assert.equal(planSchedulerRecovery(f).reason,"FUTURE_TIMESTAMP_HOLD");});

test("recovery auto plan refreshes official entries and upcoming schedule without calling itself schedule",()=>{
 const f=fixture(),options={now:f.now,event:"workflow_dispatch",requestedPhase:"auto",today:f.feed,entries:f.entries,results:f.results};
 const p=buildTodayUpdatePlan({...options,recoveryRunId:"49057012627"});
 assert.equal(p.recovery,true);assert.equal(p.phase,"auto");assert.equal(p.entries,true);assert.equal(p.upcoming,true);assert.equal(p.date,date);
 assert.equal(buildTodayUpdatePlan({...options,recoveryRunId:""}).recovery,false);
 assert.equal(buildTodayUpdatePlan({...options,recoveryRunId:"invalid"}).upcoming,false);
});
test("real saved snapshots stay byte-equivalent during next-day recovery replay",()=>{
 const read=name=>JSON.parse(fs.readFileSync(new URL("../public/data/races/"+name+".generated.json",import.meta.url),"utf8").replace(/^\uFEFF/,""));
 const feed=read("today"),entries=read("keirin-jp-entries"),results=read("keirin-jp-results");
 assert.equal(feed.date,entries.date);assert.equal(feed.date,results.date);
 const next=new Date(Date.parse(feed.date+"T06:43:00+09:00")+86400000);
 const input={feed,entries,results,now:next,runs:[],historyComplete:true,workflowState:"active",updaterYaml:yaml};
 const before=JSON.stringify([feed,entries,results]);
 const p=planSchedulerRecovery(input);
 assert.equal(p.dispatch,true);assert.notEqual(p.targetDate,feed.date);
 assert.equal(JSON.stringify([feed,entries,results]),before);
});

test("observed long-lived queued runs are explicitly HOLD, not ignored",()=>{
 const f=fixture();
 f.runs.push({id:45414870392,status:"queued",created_at:"2026-11-24T14:30:34Z",updated_at:"2026-11-24T14:30:34Z"},{id:34748581842,status:"queued",created_at:"2026-09-13T08:50:47Z",updated_at:"2026-09-13T08:50:47Z"});
 const p=planSchedulerRecovery(f);assert.equal(p.reason,"STALE_QUEUED_RUN_HOLD");assert.equal(p.dispatch,false);assert.deepEqual(p.staleQueued.map(x=>x.id),[45414870392,34748581842]);
 f.runs.push({id:123,status:"in_progress",created_at:"2026-12-13T02:41:00Z"});
 const q=planSchedulerRecovery(f);assert.equal(q.reason,"UPDATER_ALREADY_ACTIVE");assert.equal(q.activeRunId,123);assert.equal(q.staleQueued.length,2);
});
test("24-hour threshold uses last update; missing or recent timestamp never clears a queue",()=>{
 for(const [updated_at,reason] of [["2026-12-12T02:43:00Z","STALE_QUEUED_RUN_HOLD"],["2026-12-12T02:43:01Z","UPDATER_ALREADY_ACTIVE"],[undefined,"UPDATER_ALREADY_ACTIVE"]]){
  const f=fixture();f.runs.push({id:77,status:"queued",created_at:"2026-12-10T00:00:00Z",updated_at});const p=planSchedulerRecovery(f);assert.equal(p.reason,reason);assert.equal(p.dispatch,false);
 }
});
test("ancient non-queued active statuses still block and completed cleanup does not bypass freshness",()=>{
 for(const status of ["in_progress","pending","requested","waiting"]){const f=fixture();f.runs.push({id:77,status,created_at:"2026-09-13T08:50:47Z",updated_at:"2026-09-13T08:50:47Z"});assert.equal(planSchedulerRecovery(f).reason,"UPDATER_ALREADY_ACTIVE");}
 const f=fixture();f.runs.push({id:77,status:"completed",conclusion:"cancelled",created_at:"2026-09-13T08:50:47Z",updated_at:"2026-12-13T02:41:00Z"});f.feed.generatedAt="2026/12/13 2:35:00";f.results.source.fetchCompletedAt="2026-12-13T02:30:00Z";assert.equal(planSchedulerRecovery(f).reason,"SNAPSHOTS_FRESH");
});

test("STEP03: same-day results age 90 minutes is stale even if feed and entries are fresh",()=>{const f=fixture();f.feed.generatedAt="2026/12/13 2:35:00";f.results.source.fetchCompletedAt="2026-12-13T01:13:01Z";assert.equal(planSchedulerRecovery(f).reason,"SNAPSHOTS_FRESH");f.results.source.fetchCompletedAt="2026-12-13T01:13:00Z";const p=planSchedulerRecovery(f);assert.equal(p.reason,"CURRENT_DAY_REFRESH_NEEDED");assert.equal(p.resultFresh,false);assert.equal(p.feedFresh,true);assert.equal(p.entryFresh,true);assert.equal(p.dispatch,true);});
test("STEP03: midday entry checkpoint and grace match watchdog",()=>{const f=fixture();f.now=now("12:43:00");f.feed.generatedAt="2026/12/13 3:35:00";f.results.source.fetchCompletedAt="2026-12-13T03:35:00Z";f.entries.source.fetchCompletedAt="2026-12-13T01:30:00Z";const p=planSchedulerRecovery(f);assert.equal(p.entryDue,"2026-12-13T03:17:00.000Z");assert.equal(p.entryFresh,false);assert.equal(p.dispatch,true);f.now=now("12:41:59");assert.equal(planSchedulerRecovery(f).reason,"SNAPSHOTS_FRESH");});
test("STEP03: stale results never bypass known queue incident, cooldown or overnight gate",()=>{const f=fixture();f.feed.generatedAt="2026/12/13 2:35:00";f.runs.push({id:45414870392,status:"queued",created_at:"2026-11-24T14:30:34Z",updated_at:"2026-11-24T14:30:34Z"});assert.equal(planSchedulerRecovery(f).reason,"STALE_QUEUED_RUN_HOLD");f.runs.pop();f.runs[1].created_at="2026-12-13T02:30:00Z";assert.equal(planSchedulerRecovery(f).reason,"RECOVERY_COOLDOWN");f.now=now("23:25:00");assert.equal(planSchedulerRecovery(f).reason,"OUTSIDE_RECOVERY_WINDOW");});
