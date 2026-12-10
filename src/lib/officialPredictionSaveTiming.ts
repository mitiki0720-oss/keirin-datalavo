import { validateKeirinPredictionSave } from "./keirinPredictionCanonicalFormat";
import type { PredictionSaveTarget, PredictionSaveContext } from "./predictionSaveRouting";
import { planPredictionWrite } from "./predictionArchiveRouting";

// Source-backed scheduled deadline, NOT evidence of actual sales status or actual start.
export type OfficialTimingFeed = {
  date?:string;
  generatedAt?:string;
  source?:{provider?:string;entryType?:string;detailType?:string;expectedDate?:string;fetchStartedAt?:string;fetchCompletedAt?:string;resolvedListUrl?:string};
  venues?:Array<{date?:string;venueCode?:string|number;venueName?:string;races?:Array<{
    raceNumber?:string|number;entryStatus?:string;operationStatus?:string;raceEnded?:boolean;
    raceMeta?:{deadlineTime?:string;startTime?:string};
    entries?:Array<{carNo?:string|number;registrationNo?:string|number;name?:string}>;
  }> }>;
};
type TimingInput = PredictionSaveTarget & {venueCode:string; scheduledStart?:string; nowMs:number; resultKnown:boolean; cancelled:boolean; operationBlocked:boolean};
const instant=(v:unknown):v is string=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(v)&&Number.isFinite(Date.parse(v));
const name=(v:unknown)=>String(v??"").normalize("NFKC").replace(/\s/gu,"");
const venueName=(v:unknown)=>name(v).replace(/競輪場|競輪/gu,"");
const hm=(v:unknown)=>typeof v==="string"&&/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(v)?v.padStart(5,"0"):"";
const at=(date:string,time:unknown)=>hm(time)?Date.parse(date+"T"+hm(time)+":00+09:00"):NaN;
export function resolveOfficialSaveTiming(feed:OfficialTimingFeed|null|undefined,target:TimingInput) {
  const reasons:string[]=[];
  const source=feed?.source;
  const now=target.nowMs;
  const start=at(target.date,target.scheduledStart);
  const currentDay=Number.isFinite(now)?new Date(now+9*3600000).toISOString().slice(0,10):"";
  const fetched=instant(source?.fetchCompletedAt)?Date.parse(source.fetchCompletedAt):NaN;
  const requested=instant(source?.fetchStartedAt)?Date.parse(source.fetchStartedAt):NaN;
  const generated=instant(feed?.generatedAt)?Date.parse(feed.generatedAt):NaN;
  // Same-day source snapshot; no claim it is a live sales-status response.
  if(feed?.date!==target.date||source?.expectedDate!==target.date||currentDay!==target.date) reasons.push("OFFICIAL_DATE_MISMATCH");
  if(source?.provider!=="KEIRIN.JP"||source.entryType!=="JSJ006"||source.detailType!=="JSJ001"||
    !/^https:\/\/(?:www\.)?keirin\.jp\/pc\/json\?[^\s#]+$/.test(source.resolvedListUrl??"")) reasons.push("OFFICIAL_SOURCE_UNVERIFIED");
  if(!Number.isFinite(fetched)||!Number.isFinite(requested)||!Number.isFinite(generated)||requested>fetched||fetched>generated||generated>now||
    (Number.isFinite(fetched)&&new Date(fetched+9*3600000).toISOString().slice(0,10)!==target.date)) reasons.push("OFFICIAL_FETCH_CLOCK_INVALID");
  const venues=Array.isArray(feed?.venues)?feed.venues.filter(v=>String(v.venueCode??"")===target.venueCode):[];
  const venue=venues.length===1?venues[0]:undefined;
  if(!/^\d{2}$/.test(target.venueCode)||!venue||venue.date!==target.date||venueName(venue.venueName)!==venueName(target.venue)) reasons.push("OFFICIAL_VENUE_MISMATCH");
  const rows=Array.isArray(venue?.races)?venue.races.filter(r=>Number(r.raceNumber)===target.raceNumber):[];
  const row=rows.length===1?rows[0]:undefined;
  if(!row||row.entryStatus!=="available") reasons.push("OFFICIAL_RACE_UNAVAILABLE");
  const officialStart=at(target.date,row?.raceMeta?.startTime);
  const deadline=at(target.date,row?.raceMeta?.deadlineTime);
  if(!Number.isFinite(start)||!Number.isFinite(officialStart)||start!==officialStart) reasons.push("START_TIME_CONFLICT");
  if(!Number.isFinite(deadline)||!(deadline<officialStart)) reasons.push("DEADLINE_UNVERIFIED");
  if(Number.isFinite(deadline)&&fetched>=deadline) reasons.push("SOURCE_AT_OR_AFTER_DEADLINE");
  const resultKnown=target.resultKnown||row?.raceEnded===true||row?.operationStatus==="finished";
  if(row?.operationStatus!=="scheduled"||row.raceEnded!==false||target.operationBlocked) reasons.push("OPERATION_NOT_CONFIRMED_SCHEDULED");
  if(resultKnown||target.cancelled) reasons.push("RESULT_OR_CANCELLATION");
  const roster=Array.isArray(row?.entries)?row.entries.map(r=>({car:String(r.carNo??""),id:typeof r.registrationNo==="string"?r.registrationNo:"",name:name(r.name)})):[];
  if(roster.length<3||roster.length>9||roster.some(r=>!/^[1-9]$/.test(r.car)||!/^\d{6}$/.test(r.id)||!r.name)||
    new Set(roster.map(r=>r.car)).size!==roster.length||new Set(roster.map(r=>r.id)).size!==roster.length) reasons.push("OFFICIAL_ROSTER_INVALID");
  const reached=Number.isFinite(start)&&now>=start||Number.isFinite(deadline)&&now>=deadline;
  const timing:PredictionSaveContext["timing"]=reached?"AT_OR_AFTER_CUTOFF":reasons.length?"UNKNOWN":"BEFORE_CUTOFF";
  const scheduleInvalid = reasons.some(reason=>["OFFICIAL_DATE_MISMATCH","OFFICIAL_SOURCE_UNVERIFIED","OFFICIAL_FETCH_CLOCK_INVALID","OFFICIAL_VENUE_MISMATCH","OFFICIAL_RACE_UNAVAILABLE","START_TIME_CONFLICT","DEADLINE_UNVERIFIED"].includes(reason));
  const schedule = !scheduleInvalid?{source:"KEIRIN.JP:JSJ001/JSJ006",sourceUrl:source!.resolvedListUrl!,sourceFetchedAt:source!.fetchCompletedAt!,scheduledStartJst:target.date+"T"+hm(row?.raceMeta?.startTime)+":00+09:00",deadlineJst:target.date+"T"+hm(row?.raceMeta?.deadlineTime)+":00+09:00"}:null;
  return {context:{timing,resultKnown,cancelled:target.cancelled} as PredictionSaveContext,reasons,roster,schedule,
    evidence:timing==="BEFORE_CUTOFF"&&schedule?{...schedule,checkedAt:new Date(now).toISOString(),actualStart:"UNVERIFIED",actualSaleStatus:"UNVERIFIED",independentSeal:false as const}:null};
}

export function verifyPredictionRoster(raw:string,target:PredictionSaveTarget,roster:ReturnType<typeof resolveOfficialSaveTiming>["roster"]) {
  const parsed=validateKeirinPredictionSave(raw,target);
  if(!parsed.isValid)return false;
  const lines=raw.normalize("NFKC").replace(/\r\n?/g,"\n").split("\n").map(x=>x.trim());
  const start=lines.indexOf("【出走表】"),end=lines.indexOf("【並び】");
  if(start<0||end<=start)return false;
  const section=lines.slice(start+1,end);
  const isHeader=(line:string)=>{const cells=line.split("|").map(x=>x.trim());return cells[0]==="車番" && cells[1]==="選手名" && cells[2]==="登録番号";};
  const headers=section.flatMap((line,i)=>isHeader(line)?[i]:[]);
  if(headers.length>1)return false;
  const tableStart=headers.length===1?headers[0]+1:0;
  // Current v1.3 uses an explicit 30-column table, followed by separate ■ subsections.
  // Legacy headerless tables remain supported. Never count supplemental annual/venue tables as roster rows.
  const remainder=section.slice(tableStart);
  const boundary=remainder.findIndex(line=>/^■/u.test(line));
  const primary=boundary<0?remainder:remainder.slice(0,boundary);
  if(headers.length===1 && section[headers[0]].split("|").length!==30)return false;
  if(section.slice(0,tableStart).some(line=>/^[1-9]\s*\|/u.test(line)))return false;
  if(boundary>=0 && remainder.slice(boundary).some(line=>/^[1-9]\s*\|/u.test(line)&&line.split("|").length===30))return false;
  const rows=primary.flatMap(line=>{
    const cells=line.split("|").map(x=>x.trim());
    if(!/^[1-9]$/.test(cells[0]??""))return [];
    return [{car:cells[0],name:name(cells[1]),id:cells[2]??"",state:cells[9]??"",columns:cells.length}];
  });
  if(rows.length!==roster.length||new Set(rows.map(r=>r.car)).size!==rows.length||
    rows.some(r=>r.columns!==30||!/^\d{6}$/.test(r.id)||!r.state||/欠場|取消|除外|未確認|未了|不明|変更|unknown|withdraw/i.test(r.state.replace(/欠場なし|欠場・変更なし|変更なし|取消なし/gu,""))||
      !roster.some(o=>o.car===r.car&&o.id===r.id&&o.name===r.name))) return false;
  const cars=new Set(roster.map(r=>r.car));
  return [...parsed.purchaseTickets,...parsed.shadowTickets].every(t=>t.combination.split("-").every(c=>cars.has(c)));
}

// Local paper-plan quality gate only: no independent assertion about DB usage,
// forecast accuracy, purchase execution, or original prediction creation time.
export function verifyLocalPlanMetadata(raw:string) {
  const lines=raw.normalize("NFKC").replace(/\r\n?/g,"\n").split("\n").map(x=>x.trim());
  const memo=lines.slice(lines.indexOf("【設計メモ】")+1);
  const one=(k:string,v:string)=>lines.filter(l=>new RegExp("^"+k+"[ \\t]*:","i").test(l)).length===1&&memo.some(l=>l.match(new RegExp("^"+k+"[ \\t]*:[ \\t]*(.*)$"))?.[1]===v);
  return one("DB_ID","1n4iw7orNxBa9kZd-O4NzCw8U4tPkzjFj4HJNhT3hQis")&&one("INDEX","RESEARCH_ONLY_NOT_USED");
}

export function verifyLocalPlanOdds(raw:string,target:PredictionSaveTarget,input:{
  quality:string; observedAt?:string; cutoffJst?:string; checkedAt?:string; combinations:readonly string[];
}) {
  const parsed=validateKeirinPredictionSave(raw,target);
  if(!parsed.isValid)return false;
  if(parsed.purchaseTickets.length===0)return true;
  if(!["VERIFIED_PRE","PARTIAL_PRE"].includes(input.quality)||!instant(input.observedAt)||!instant(input.cutoffJst)||!instant(input.checkedAt)||
    Date.parse(input.observedAt)>=Date.parse(input.cutoffJst)||Date.parse(input.observedAt)>Date.parse(input.checkedAt))return false;
  const lines=raw.normalize("NFKC").replace(/\r\n?/g,"\n").split("\n").map(x=>x.trim());
  const memo=lines.slice(lines.indexOf("【設計メモ】")+1);
  const clocks=memo.filter(l=>/^oddsSourceTime\s*:/i.test(l));
  if(clocks.length!==1)return false;
  const stated=clocks[0].match(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}| JST)/g)??[];
  if(!stated.some(t=>Date.parse(t.replace(" JST","+09:00").replace(" ","T"))===Date.parse(input.observedAt!)))return false;
  const combos=new Set(input.combinations);
  return parsed.purchaseTickets.every(t=>combos.has(t.combination));
}

export type LocalPaperSaveEvidence = NonNullable<ReturnType<typeof resolveOfficialSaveTiming>["evidence"]> & {
  rosterMatched: true; oddsSnapshotMatched: boolean; dbDeclarationOnly: true;
  scope: "LOCAL_PAPER_PLAN"; finalWithdrawalStatus: "UNVERIFIED";
};

// The writer is invoked only after the same checks used by the UI. The clock
// is sampled immediately before the attempted write, not a historical creation clock.
export function commitOfficialPaperPlan<T>(input:{
  raw:string; target:PredictionSaveTarget; timing:ReturnType<typeof resolveOfficialSaveTiming>;
  guard:{storageReadable:boolean;existingOriginal:boolean;exactOriginal:boolean};
  rosterMatched:boolean;metadataMatched:boolean;oddsMatched:boolean;
  getWriteClock:()=>{savedAt:string;operationalDate:string};
  write:(savedAt:string,evidence:LocalPaperSaveEvidence)=>T;
}) {
  const {raw,target,timing,guard,rosterMatched,metadataMatched,oddsMatched}=input;
  const plan=planPredictionWrite(raw,target,timing.context,{...guard,independentlyReviewed:Boolean(timing.evidence&&rosterMatched&&metadataMatched&&oddsMatched)});
  if(plan.action!=="formal")return {...plan,reasons:[...plan.reasons,...timing.reasons,...(!rosterMatched?["ROSTER_NOT_MATCHED"]:[]),...(!metadataMatched?["DB_OR_INDEX_DECLARATION_MISMATCH"]:[]),...(!oddsMatched?["ODDS_SNAPSHOT_NOT_MATCHED"]:[])]};
  const {savedAt,operationalDate}=input.getWriteClock();
  if(!timing.evidence||!rosterMatched||!metadataMatched||!oddsMatched||operationalDate!==target.date||!instant(savedAt)||
    Date.parse(savedAt)<Date.parse(timing.evidence.checkedAt)||Date.parse(savedAt)>=Date.parse(timing.evidence.deadlineJst))return {action:"archive" as const,kind:"late-review" as const,reasons:["CUTOFF_OR_QUALITY_RECHECK_FAILED"]};
  const evidence:LocalPaperSaveEvidence={...timing.evidence,checkedAt:savedAt,rosterMatched:true,oddsSnapshotMatched:oddsMatched,dbDeclarationOnly:true,scope:"LOCAL_PAPER_PLAN",finalWithdrawalStatus:"UNVERIFIED"};
  return {action:"write-result" as const,result:input.write(savedAt,evidence),reasons:[]};
}
