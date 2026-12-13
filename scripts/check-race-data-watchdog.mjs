import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { inspectRaceWatchdog } from "./race-data-watchdog-core.mjs";
const base="public/data/races/";
const feedPath=base+"today.generated.json", entryPath=base+"keirin-jp-entries.generated.json";
const read=p=>fs.readFileSync(p,"utf8");
const parse=s=>JSON.parse(s.replace(/^\uFEFF/,""));
const git=(...args)=>execFileSync("git",args,{encoding:"utf8",maxBuffer:64*1024*1024}).trim();
const sha=s=>createHash("sha256").update(s).digest("hex");
const feedRaw=read(feedPath),entriesRaw=read(entryPath);
let previousFeed=null,previousEntries=null,baselineCommit=null;
try {
  const commits=git("log","-2","--format=%H","--",feedPath,entryPath).split("\n");
  if (commits.length===2) {
    baselineCommit=commits[1];
    previousFeed=parse(git("show",baselineCommit+":"+feedPath));
    previousEntries=parse(git("show",baselineCommit+":"+entryPath));
  }
} catch(e) { console.warn("Baseline unavailable:",e.message); }
let api={};
try { api=parse(read(process.argv[2]??".tmp/race-watchdog-runs.json")); } catch(e) { console.warn("Run history unavailable:",e.message); }
const now=new Date();
const report=inspectRaceWatchdog({now,feed:parse(feedRaw),entries:parse(entriesRaw),previousFeed,previousEntries,
  updaterYaml:read(".github/workflows/update-today-race-data.yml"),runs:api.runs,workflowState:api.state,queueObservation:api.queueObservation??null});
report.baselineCommit=baselineCommit;
report.commit=git("rev-parse","HEAD");
report.sourceSha256={feed:sha(feedRaw),entries:sha(entriesRaw)};
const files=[["feed","today.generated.json",feedRaw],["entries","keirin-jp-entries.generated.json",entriesRaw]];
const publicFiles=await Promise.all(files.map(async ([key,name,raw])=>{
  try {
    const u="https://mitiki0720-oss.github.io/keirin-datalavo/data/races/"+name+"?watchdog="+now.getTime();
    const res=await fetch(u,{signal:AbortSignal.timeout(15000),cache:"no-store",redirect:"error"});
    if (!res.ok) throw Error("HTTP "+res.status);
    const bytes=Buffer.from(await res.arrayBuffer()),data=parse(bytes.toString("utf8")),hash=sha(bytes);
    return {key,status:hash===sha(raw)?"MATCH":"DIFFERENT",date:data.date??null,sha256:hash};
  } catch(e) {return {key,status:"UNAVAILABLE",reason:String(e.message)};}
}));
report.publicReadback=publicFiles;
for (const f of publicFiles) if (f.status!=="MATCH") report.issues.push(["WARNING","PUBLIC_READBACK_"+f.status,f.key]);
if (report.state==="NORMAL"&&report.issues.length) report.state="WARNING";
fs.mkdirSync(".tmp",{recursive:true});
fs.writeFileSync(".tmp/race-watchdog-report.json",JSON.stringify(report,null,2)+"\n");
console.log(JSON.stringify(report,null,2));
if(process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
  "### Race data watchdog: "+report.state+"\n\n"+
  "Read-only; no promotion of HOLD. Midnight pre-15:00 publication waiting is a subset of HOLD, not a verified lineup. Scheduled heartbeat is approximate, not cron attribution.\n\n"+
  "| Venue | R | PASS | HOLD | of HOLD: midnight before 15:00 | Excluded |\n|---|---:|---:|---:|---:|---:|\n"+
  report.byVenue.map(v=>"| "+[v.venue,v.total,v.pass,v.hold,v.awaitingMidnightPublication,v.excluded].join(" | ")+" |").join("\n")+"\n\n"+
  report.issues.map(x=>"- "+x.filter(v=>v!=null).join(" / ")).join("\n")+"\n");
if (report.state==="CRITICAL") process.exitCode=1;
