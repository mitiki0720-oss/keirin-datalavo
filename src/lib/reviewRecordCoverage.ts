// C03b: original-level evidence inventory, NOT deletion authorization.
// Review's normal TXT projection is not a lossless serialization of browser records.
import {verifyReviewTxtBytes} from "./reviewTxtVerification";
import {readPredictionReferenceArchive,PREDICTION_REFERENCE_ARCHIVE_KEY} from "./predictionReferenceArchive";
import {getJstOperationalDate,isDailyWorkDate,PREDICTION_SLOT_STORAGE_KEY,PREDICTION_RESULT_STORAGE_KEY,
  PREDICTION_RETENTION_JOURNAL} from "./predictionRetention";
const keys=[PREDICTION_SLOT_STORAGE_KEY,PREDICTION_RESULT_STORAGE_KEY,PREDICTION_REFERENCE_ARCHIVE_KEY,PREDICTION_RETENTION_JOURNAL] as const;
type Kind="formal"|"result"|"reference";
type Row={kind:Kind;ordinal:number;raceNumber:number;rawCoverage:"EXACT_TEXT_PRESENT"|"NOT_PROVEN"|"NO_RAW";
  fullRecordEvidence:"NOT_ESTABLISHED";eligibility:"PROTECTED";reasons:string[]};
type RecordValue=Record<string,unknown>;
const object=(x:unknown):x is RecordValue=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const venueKey=(s:string)=>s.normalize("NFKC").replace(/競輪場|競輪/g,"").trim();
const map=(raw:string|null):Record<string,unknown>=>{
  const v:unknown=raw===null?{}:JSON.parse(raw);if(!object(v))throw Error("Invalid saved map");return v;
};
function sections(text:string,venue:string){
  // Only trust unique exact Review venue/R section headers. Do not normalize raw bytes.
  const matches=[...text.matchAll(/^■ ([^\r\n]+) (\d{1,2})R\r?$/gm)];
  const found=new Map<number,string|null>();
  for(let i=0;i<matches.length;i++){
    const m=matches[i],n=Number(m[2]);
    if(m[1]!==venue||n<1||n>12)continue;
    const body=text.slice(m.index!+m[0].length,matches[i+1]?.index??text.length).replace(/^\r?\n/,"");
    found.set(n,found.has(n)?null:body);
  }
  return found;
}
function exactRawPrefix(body:string|null|undefined,raw:unknown){
  // Require the raw to begin the unique section, not merely occur somewhere in commentary.
  // Never trim, normalize Unicode or translate line endings to make a match.
  if(typeof raw!=="string"||!raw.trim()||body==null)return false;
  return body===raw||body.startsWith(raw+"\n")||body.startsWith(raw+"\r\n");
}
export async function verifyReviewRecordCoverage(store:Pick<Storage,"getItem">,input:{
  date:string;venue:string;kind:"予想"|"結果";expected:string;file:Pick<Blob,"size"|"arrayBuffer">;now?:Date;
}){
  if(!isDailyWorkDate(input.date)||!venueKey(input.venue))throw Error("Invalid review target");
  const now=input.now??new Date(),activeDay=getJstOperationalDate(now);
  const snapshot=new Map<string,string|null>(keys.map(k=>[k,store.getItem(k)]));
  const read={getItem:(k:string)=>snapshot.get(k)??null};
  const check=await verifyReviewTxtBytes(input.expected,input.file);
  const rows:Row[]=[],unknownAreas:Kind[]=[],unassigned={formal:0,result:0,reference:0};
  const finish=(status:"CHECKED"|"NOT_MATCHED")=>{
    if(keys.some(k=>store.getItem(k)!==snapshot.get(k)))throw Error("Source changed during verification");
    return {status,check,rows,unknownAreas,unassigned,date:input.date,activeDay,
      journal:read.getItem(PREDICTION_RETENTION_JOURNAL)!==null,
      exactTextCount:rows.filter(r=>r.rawCoverage==="EXACT_TEXT_PRESENT").length,
      protectedCount:rows.length,deletableCount:0 as const};
  };
  if(check.status!=="MATCH")return finish("NOT_MATCHED");
  const byRace=sections(input.expected,input.venue);
  const append=(kind:Kind,ordinal:number,value:unknown,key?:string)=>{
    if(!object(value)||!isDailyWorkDate(value.date)||typeof value.venue!=="string"||!venueKey(value.venue)
      ||typeof value.raceNumber!=="number"||!Number.isInteger(value.raceNumber)||value.raceNumber<1||value.raceNumber>12){
      unassigned[kind]++;return;
    }
    if(value.date!==input.date||venueKey(value.venue)!==venueKey(input.venue))return;
    const raw=kind==="reference"?value.raw:kind==="formal"?value.predictionText:undefined;
    const reasons=["FULL_RECORD_RECOVERABILITY_NOT_ESTABLISHED"];
    if(value.date>=activeDay)reasons.push("ACTIVE_OR_FUTURE");
    if(value.saveState==="pending")reasons.push("PENDING_SAVE");
    if(value.kind==="raw-draft")reasons.push("RAW_DRAFT");
    if(typeof value.raceKey!=="string"||!value.raceKey||(key!==undefined&&value.raceKey!==key))reasons.push("IDENTITY_UNVERIFIED");
    if(read.getItem(PREDICTION_RETENTION_JOURNAL)!==null)reasons.push("LEGACY_JOURNAL");
    const coverage=typeof raw!=="string"||!raw.trim()?"NO_RAW":
      input.kind==="予想"&&exactRawPrefix(byRace.get(value.raceNumber),raw)?"EXACT_TEXT_PRESENT":"NOT_PROVEN";
    if(coverage!=="EXACT_TEXT_PRESENT")reasons.push("EXACT_RAW_NOT_PROVEN");
    // Identical raw in multiple histories is text evidence only, not an identity receipt.
    rows.push({kind,ordinal,raceNumber:value.raceNumber,rawCoverage:coverage,
      fullRecordEvidence:"NOT_ESTABLISHED",eligibility:"PROTECTED",reasons});
  };
  for(const [kind,k] of [["formal",PREDICTION_SLOT_STORAGE_KEY],["result",PREDICTION_RESULT_STORAGE_KEY]] as const){
    try{Object.entries(map(read.getItem(k))).forEach(([key,value],i)=>append(kind,i+1,value,key));}
    catch{unknownAreas.push(kind);}
  }
  try{readPredictionReferenceArchive(read).forEach((row,i)=>append("reference",i+1,row));}
  catch{unknownAreas.push("reference");}
  return finish("CHECKED");
}
