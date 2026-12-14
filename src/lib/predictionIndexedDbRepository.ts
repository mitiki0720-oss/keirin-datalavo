// D02 repository prototype. Test-only database, no live route import or source retirement.
// Existing synchronous save guards run against an isolated in-memory projection.
// Native IndexedDB writes only changed rows in an atomic, revision-checked transaction.
import {getJstOperationalDate,isDailyWorkDate,PREDICTION_SLOT_STORAGE_KEY,PREDICTION_RESULT_STORAGE_KEY,PREDICTION_RETENTION_ENABLED,PREDICTION_RETENTION_JOURNAL} from "./predictionRetention";
import {writePredictionSlotAndResult,clearSavedPredictionRace,readPredictionSaveGuards,isPredictionSlotCleared} from "./predictionSlotSave";
import {appendPredictionReferenceArchive,readPredictionReferenceArchive,PREDICTION_REFERENCE_ARCHIVE_KEY,type PredictionReferenceRecord} from "./predictionReferenceArchive";

export const REPOSITORY_TEST_DB="kurari-keirin-prediction-repository-test-v1";
const LOCK="kurari-data-labo-prediction-writes";
const names=["formalSlots","results","referenceHistory"] as const;
const stores=[...names,"meta"] as const;
type Name=typeof names[number];
type Dict=Record<string,unknown>;
type Slot=Parameters<typeof writePredictionSlotAndResult>[2]&{raceKey:string;date:string;venue:string;raceNumber:number};
type Result=Dict&{raceKey:string;date:string;venue:string;raceNumber:number};
type Target=Parameters<typeof clearSavedPredictionRace>[1];
type Row={id:string;ordinal:number;value:unknown};
type Snapshot={revision:number;slots:Dict;results:Dict;references:unknown[]};
type Decision="saved"|"unchanged"|"blocked";
type Outcome={status:Decision|"committed-needs-review";revision:number;reason?:string};
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const object=(v:unknown):v is Dict=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const venue=(v:string)=>v.normalize("NFKC").replace(/競輪場|競輪|\s/gu,"");
function identity(a:unknown,b:unknown){
  return object(a)&&object(b)&&typeof a.venue==="string"&&typeof b.venue==="string"&&
    a.date===b.date&&venue(a.venue)===venue(b.venue)&&a.raceNumber===b.raceNumber;
}
function validTarget(v:unknown,key:string):v is Result{
  return object(v)&&v.raceKey===key&&isDailyWorkDate(v.date)&&typeof v.venue==="string"&&!!venue(v.venue)&&
    typeof v.raceNumber==="number"&&Number.isInteger(v.raceNumber)&&v.raceNumber>=1&&v.raceNumber<=12;
}
function done(tx:IDBTransaction){
  return new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error??Error("TRANSACTION_ABORTED"));tx.onerror=()=>{};});
}
function req<T>(r:IDBRequest<T>){return new Promise<T>((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error??Error("REQUEST_FAILED"));});}
function open(databaseName=REPOSITORY_TEST_DB,existingOnly=false){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const r=indexedDB.open(databaseName,1);let blocked=false;
    r.onblocked=()=>{blocked=true;reject(Error("IDB_OPEN_BLOCKED"));};
    r.onerror=()=>reject(r.error??Error("IDB_OPEN_FAILED"));
    r.onupgradeneeded=()=>{
      if(blocked||existingOnly){r.transaction?.abort();return;}
      for(const name of names)r.result.createObjectStore(name,{keyPath:"id"});
      r.result.createObjectStore("meta");
      r.transaction!.objectStore("meta").add(0,"revision");
    };
    r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>db.close();
      if(blocked){db.close();return;}
      if(db.objectStoreNames.length!==stores.length||stores.some(n=>!db.objectStoreNames.contains(n))){db.close();reject(Error("IDB_SCHEMA_MISMATCH"));return;}
      resolve(db);
    };
  });
}
function toRows(s:Snapshot):Record<Name,Row[]>{
  return {formalSlots:Object.entries(s.slots).map(([id,value],ordinal)=>({id,ordinal,value})),
    results:Object.entries(s.results).map(([id,value],ordinal)=>({id,ordinal,value})),
    referenceHistory:s.references.map((value,ordinal)=>({id:String(ordinal),ordinal,value}))};
}
function fromRows(rows:Row[],array=false){
  const ordered=rows.sort((a,b)=>a.ordinal-b.ordinal);
  if(ordered.some((r,i)=>r.ordinal!==i||typeof r.id!=="string"||(array&&r.id!==String(i))))throw Error("INVALID_ROW_ORDER");
  return ordered;
}
async function read(db:IDBDatabase):Promise<Snapshot>{
  const tx=db.transaction([...stores],"readonly"),completion=done(tx);
  try{
    const [rev,slots,results,refs]=await Promise.all([req(tx.objectStore("meta").get("revision")) as Promise<unknown>,
      ...names.map(n=>req(tx.objectStore(n).getAll()) as Promise<Row[]>)]);
    await completion;
    if(typeof rev!=="number"||!Number.isSafeInteger(rev)||rev<0)throw Error("INVALID_REVISION");
    return {revision:rev,slots:Object.fromEntries(fromRows(slots as Row[]).map(r=>[r.id,r.value])),
      results:Object.fromEntries(fromRows(results as Row[]).map(r=>[r.id,r.value])),
      references:fromRows(refs as Row[],true).map(r=>r.value)};
  }catch(error){await completion.catch(()=>{});throw error;}
}
function adapter(s:Snapshot){
  const m=new Map([[PREDICTION_SLOT_STORAGE_KEY,JSON.stringify(s.slots)],[PREDICTION_RESULT_STORAGE_KEY,JSON.stringify(s.results)],
    [PREDICTION_REFERENCE_ARCHIVE_KEY,JSON.stringify(s.references)]]);
  return {getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{if(!m.has(k))throw Error("UNEXPECTED_KEY");m.set(k,v);},
    removeItem:(k:string)=>{if(!m.has(k))throw Error("UNEXPECTED_KEY");m.delete(k);},
    next:():Snapshot=>({revision:s.revision,slots:JSON.parse(m.get(PREDICTION_SLOT_STORAGE_KEY)??"{}"),
      results:JSON.parse(m.get(PREDICTION_RESULT_STORAGE_KEY)??"{}"),references:JSON.parse(m.get(PREDICTION_REFERENCE_ARCHIVE_KEY)??"[]")})};
}
async function repositoryLock<T>(action:()=>Promise<T>){
  if(typeof navigator.locks?.request!=="function")throw Error("WEB_LOCK_REQUIRED");
  return navigator.locks.request(LOCK,{mode:"exclusive"},action);
}
async function usingDb<T>(databaseName:string,existingOnly:boolean,action:(db:IDBDatabase)=>Promise<T>){
  const db=await open(databaseName,existingOnly);try{return await action(db);}finally{db.close();}
}
async function locked<T>(action:(db:IDBDatabase)=>Promise<T>,databaseName=REPOSITORY_TEST_DB,existingOnly=false){
  return repositoryLock(()=>usingDb(databaseName,existingOnly,action));
}
export async function readRepositorySnapshot(){return locked(read);}
async function commit(db:IDBDatabase,before:Snapshot,next:Snapshot,authorize:()=>boolean,migration?:MigrationSnapshot){
  // CAS is inside the native transaction, not merely an earlier snapshot check.
  const old=toRows(before),rows=toRows(next),tx=db.transaction([...stores],"readwrite"),completion=done(tx);
  let reason="TRANSACTION_ABORTED";
  const get=tx.objectStore("meta").get("revision");
  get.onsuccess=()=>{
    try{
      if(get.result!==before.revision){reason="REVISION_CONFLICT";tx.abort();return;}
      if(!authorize()){reason="COMMIT_GUARD_BLOCKED";tx.abort();return;}
      for(const name of names){
        const store=tx.objectStore(name),previous=new Map(old[name].map(row=>[row.id,row])),following=new Map(rows[name].map(row=>[row.id,row]));
        for(const id of previous.keys())if(!following.has(id))store.delete(id);
        for(const row of rows[name])if(!equal(previous.get(row.id),row))store.put(row);
      }
      if(migration)tx.objectStore("meta").add(migration,"legacy-copy");
      tx.objectStore("meta").put(next.revision,"revision");
    }catch(error){reason=error instanceof Error?error.name:"WRITE_FAILED";try{tx.abort();}catch{/* already aborted */}}
  };
  try{await completion;}catch(error){throw Error(reason,{cause:error});}
}
async function mutate(expectedRevision:number,plan:(s:Snapshot)=>{decision:Decision;next?:Snapshot;reason?:string},authorize:()=>boolean=()=>true,databaseName=REPOSITORY_TEST_DB):Promise<Outcome>{
  return locked(async db=>{
    const before=await read(db);
    if(before.revision!==expectedRevision)return {status:"blocked",revision:before.revision,reason:"REVISION_CONFLICT"};
    if(!authorize())return {status:"blocked",revision:before.revision,reason:"COMMIT_GUARD_BLOCKED"};
    const p=plan(before);
    if(p.decision!=="saved"||!p.next)return {status:p.decision,revision:before.revision,reason:p.reason};
    if(before.revision>=Number.MAX_SAFE_INTEGER)throw Error("REVISION_EXHAUSTED");
    // Canonicalize only the snapshot envelope order; retain strict row/map ordering and raw fields.
    const next:Snapshot={revision:before.revision+1,slots:p.next.slots,results:p.next.results,references:p.next.references};
    await commit(db,before,next,authorize);
    const actual=await read(db);
    if(!equal(actual,next))throw Error("IDB_READBACK_MISMATCH:" + ((["revision","slots","results","references"] as const).filter(k=>!equal(actual[k],next[k])).join(",") || "envelope"));
    // A transaction can finish after a deadline; this prototype never claims formal
    // eligibility in that case. D03 must implement the visibility/settlement gate.
    return authorize()?{status:"saved",revision:actual.revision}:{status:"committed-needs-review",revision:actual.revision,reason:"POST_COMMIT_GUARD_CHANGED"};
  },databaseName,isProductionDatabase(databaseName));
}
// Synthetic seed only: no localStorage access and no merge into a populated store.
export async function seedTestRepository(seed:Omit<Snapshot,"revision">){
  return mutate(0,s=>{
    if(Object.keys(s.slots).length||Object.keys(s.results).length||s.references.length)return {decision:"blocked"};
    return {decision:"saved",next:{...structuredClone(seed),revision:s.revision}};
  });
}
export async function saveRepositoryFormal(input:{expectedRevision:number;slot:Slot;result?:Result;deadlineMs:number;authorize:()=>boolean}){
  // Caller must supply independent time/roster/odds/NC1 validation in D03.
  // This function is not a formal qualification engine and is test-only.
  const {expectedRevision,deadlineMs,authorize}=input,slot=structuredClone(input.slot),result=structuredClone(input.result);
  const gate=()=>Number.isFinite(deadlineMs)&&Date.now()<deadlineMs&&getJstOperationalDate()===slot.date&&authorize();
  return mutate(expectedRevision,s=>{
    if(!validTarget(slot,slot.raceKey)||!slot.predictionText?.trim()||(result&&(!validTarget(result,slot.raceKey)||!identity(slot,result))))return {decision:"blocked",reason:"INVALID_IDENTITY"};
    const existing=Object.entries(s.slots).filter(([k,v])=>k===slot.raceKey||identity(v,slot));
    if(existing.some(([,v])=>!object(v)||!identity(v,slot)||v.saveState==="pending"||isPredictionSlotCleared(v)))return {decision:"blocked",reason:"EXISTING_SLOT_PROTECTED"};
    if(existing.length)return {decision:existing.length===1&&object(existing[0][1])&&existing[0][1].predictionText===slot.predictionText?"unchanged":"blocked",reason:"EXISTING_ORIGINAL_PROTECTED"};
    const a=adapter(s),out=writePredictionSlotAndResult(a,slot.raceKey,slot,current=>result??current);
    return out==="saved"?{decision:"saved",next:a.next()}:{decision:"blocked",reason:out};
  },gate);
}
export async function appendRepositoryReference(expectedRevision:number,record:PredictionReferenceRecord,authorize:()=>boolean=()=>true,databaseName=REPOSITORY_TEST_DB){
  const value=structuredClone(record);
  return mutate(expectedRevision,s=>{
    if(!isDailyWorkDate(value.date))return {decision:"blocked",reason:"INVALID_DATE"};
    const a=adapter(s),out=appendPredictionReferenceArchive(a,value);
    return out==="saved"?{decision:"saved",next:a.next()}:{decision:out};
  },authorize,databaseName);
}
export async function saveRepositoryResult(expectedRevision:number,key:string,value:Result){
  const next=structuredClone(value);
  return mutate(expectedRevision,s=>{
    if(!validTarget(next,key)||next.date!==getJstOperationalDate()||!validTarget(s.slots[key],key)||!identity(s.slots[key],next)
      ||isPredictionSlotCleared(s.slots[key]))return {decision:"blocked",reason:"RESULT_IDENTITY_OR_DATE"};
    const a=adapter(s),guard=readPredictionSaveGuards(a);
    if(guard.isBlocked(key,next)||guard.isSuperseded(key,next)||guard.isHeld(key,next))return {decision:"blocked",reason:"RESULT_GUARD"};
    const existing=s.results[key];
    if(existing!==undefined&&(!validTarget(existing,key)||!identity(existing,next)))return {decision:"blocked",reason:"RESULT_CONFLICT"};
    if(Object.entries(s.results).some(([k,v])=>k!==key&&identity(v,next)))return {decision:"blocked",reason:"RESULT_ALIAS_CONFLICT"};
    if(equal(existing,next))return {decision:"unchanged"};
    return {decision:"saved",next:{...s,results:{...s.results,[key]:next}}};
  });
}
export async function clearRepositorySlot(expectedRevision:number,target:Target,confirmed:boolean,authorize:()=>boolean=()=>true,databaseName=REPOSITORY_TEST_DB){
  const value=structuredClone(target);
  return mutate(expectedRevision,s=>{
    if(!confirmed)return {decision:"blocked",reason:"CONFIRMATION_REQUIRED"};
    const a=adapter(s),out=clearSavedPredictionRace(a,value,s.slots as Parameters<typeof clearSavedPredictionRace>[2]);
    return out==="saved"?{decision:"saved",next:a.next()}:{decision:"blocked",reason:"CLEAR_GUARD"};
  },()=>confirmed&&value.date===getJstOperationalDate()&&authorize(),databaseName);
}

// D03b2: existing validated-save callback executes on a fresh isolated snapshot.
// A first durable pending write contains the complete candidate pair; only a
// pre-cutoff readback permits a second publication transaction. A crash or late
// first readback leaves pending data hidden by the existing save guards.
type WorkStorage=Pick<Storage,"getItem"|"setItem"|"removeItem">;
export async function saveRepositoryPreparedFormal(input:{
  expectedRevision:number;target:{raceKey:string;date:string;venue:string;raceNumber:number};
  deadlineMs:number;authorize:()=>boolean;prepare:(store:WorkStorage)=>{status:string};databaseName?:string;
}):Promise<Outcome>{
  const {expectedRevision,target,deadlineMs,authorize,prepare,databaseName=REPOSITORY_TEST_DB}=input,key=target.raceKey;
  const gate=()=>Number.isFinite(deadlineMs)&&Date.now()<deadlineMs&&getJstOperationalDate()===target.date&&authorize();
  return locked(async db=>{
    const before=await read(db),blocked=(reason:string):Outcome=>({status:"blocked",revision:before.revision,reason});
    if(before.revision!==expectedRevision)return blocked("REVISION_CONFLICT");
    if(!validTarget(target,key)||!gate())return blocked("COMMIT_GUARD_BLOCKED");
    if(Object.entries(before.slots).some(([k,v])=>k===key||identity(v,target)))return blocked("EXISTING_SLOT_PROTECTED");
    if(before.revision>Number.MAX_SAFE_INTEGER-4)return blocked("REVISION_EXHAUSTED");
    const a=adapter(before),out=prepare(a);
    if(out.status!=="saved")return blocked("PREPARE_"+out.status);
    const prepared=a.next(),slot=prepared.slots[key];
    if(!validTarget(slot,key)||!identity(slot,target)||slot.saveState!=="validated"||typeof slot.predictionText!=="string"||!slot.predictionText.trim()
      ||Object.hasOwn(slot,"idbQaPendingPair")||Object.hasOwn(slot,"idbQaDurableAt")||Object.hasOwn(slot,"idbQaFinalPairReadbackAt")||Object.hasOwn(slot,"idbPublicationEvidence"))return blocked("INVALID_PREPARED_SLOT");
    const without=(m:Dict)=>Object.fromEntries(Object.entries(m).filter(([k])=>k!==key));
    if(!equal(without(prepared.slots),without(before.slots))||!equal(without(prepared.results),without(before.results))
      ||!equal(prepared.references,before.references))return blocked("UNEXPECTED_PREPARED_DELTA");
    const stagedResult=prepared.results[key];
    if(stagedResult!==undefined&&(!validTarget(stagedResult,key)||!identity(stagedResult,target)))return blocked("INVALID_PREPARED_RESULT");
    // Keep old results intact until publication; candidate result is durably
    // staged inside the pending record, never exposed as a result itself.
    const pending:Snapshot={revision:before.revision+1,slots:{...before.slots,[key]:{...slot,saveState:"pending",
      idbQaPendingPair:{resultPresent:Object.hasOwn(prepared.results,key),result:stagedResult??null}}},results:before.results,references:before.references};
    await commit(db,before,pending,gate);
    const actual=await read(db);
    if(!equal(actual,pending))throw Error("IDB_PENDING_READBACK_MISMATCH");
    const durableAt=new Date().toISOString();
    if(!gate()||Date.parse(durableAt)>=deadlineMs)return {status:"committed-needs-review",revision:actual.revision,reason:"PENDING_AFTER_CUTOFF"};
    // The actual pair is committed while still hidden by the pending slot.
    // Preserve the prior result verbatim in the pending record for recovery.
    const paired:Snapshot={revision:actual.revision+1,slots:{...pending.slots,[key]:{...(pending.slots[key] as Dict),
      idbQaDurableAt:durableAt,idbQaPreviousResult:{present:Object.hasOwn(before.results,key),value:before.results[key]??null}}},
      results:prepared.results,references:prepared.references};
    await commit(db,actual,paired,gate);
    const pairReadback=await read(db);
    if(!equal(pairReadback,paired))throw Error("IDB_PAIR_READBACK_MISMATCH");
    const pairConfirmedAt=new Date().toISOString();
    if(!gate()||Date.parse(pairConfirmedAt)>=deadlineMs)return {status:"committed-needs-review",revision:paired.revision,reason:"PAIR_AFTER_CUTOFF"};
    // Authorize the immutable publication write strictly before cutoff. Keep
    // the slot pending until its actual commit/readback observation is durable.
    let authorizedAt:string|undefined;
    const publication:Snapshot={revision:paired.revision+1,slots:{...paired.slots,[key]:{...(paired.slots[key] as Dict),
      idbQaFinalPairReadbackAt:pairConfirmedAt}},results:paired.results,references:paired.references};
    await commit(db,pairReadback,publication,()=>{
      if(!gate())return false;
      authorizedAt=new Date().toISOString();
      return Date.parse(authorizedAt)>=Date.parse(pairConfirmedAt)&&Date.parse(authorizedAt)<deadlineMs;
    });
    const commitObservedAt=new Date().toISOString();
    const publicationReadback=await read(db);
    if(!equal(publicationReadback,publication))throw Error("IDB_PUBLICATION_READBACK_MISMATCH");
    const readbackObservedAt=new Date().toISOString();
    if(!authorizedAt||Date.parse(commitObservedAt)<Date.parse(authorizedAt)||Date.parse(readbackObservedAt)<Date.parse(commitObservedAt))
      return {status:"committed-needs-review",revision:publication.revision,reason:"PUBLICATION_CLOCK_INCONSISTENT"};
    // Evidence-only receipt: no new plan or result candidate after cutoff.
    // If interrupted, existing pending guards hide both rows; no auto-promotion.
    const evidence={version:1,source:"BROWSER_LOCAL_OBSERVATION",deadlineAt:new Date(deadlineMs).toISOString(),
      authorizedAt,commitObservedAt,readbackObservedAt,
      timing:Date.parse(readbackObservedAt)<deadlineMs?"READBACK_BEFORE_CUTOFF":"READBACK_AT_OR_AFTER_CUTOFF"};
    const published:Snapshot={revision:publication.revision+1,slots:{...prepared.slots,[key]:{...slot,
      idbQaDurableAt:durableAt,idbQaFinalPairReadbackAt:pairConfirmedAt,idbPublicationEvidence:evidence}},results:prepared.results,references:prepared.references};
    try{
      await commit(db,publicationReadback,published,()=>getJstOperationalDate()===target.date&&Date.now()>=Date.parse(readbackObservedAt)&&authorize());
    }catch(error){
      const after=await read(db);
      if(!equal(after,publication))throw error;
      return {status:"committed-needs-review",revision:publication.revision,reason:"PUBLICATION_EVIDENCE_NOT_SAVED"};
    }
    if(!equal(await read(db),published))throw Error("IDB_PUBLICATION_EVIDENCE_READBACK_MISMATCH");
    return {status:"saved",revision:published.revision};
  },databaseName,isProductionDatabase(databaseName));
}
// Automatic result/alias updates reuse the existing guarded delta writer on
// a fresh in-memory adapter. No deletions permitted by this QA bulk path.
export async function applyRepositoryWorkDelta(expectedRevision:number,prepare:(store:WorkStorage)=>boolean,authorize:()=>boolean,databaseName=REPOSITORY_TEST_DB){
  return mutate(expectedRevision,s=>{
    const a=adapter(s);
    if(!prepare(a))return {decision:"blocked",reason:"LEGACY_DELTA_GUARD"};
    const next=a.next();
    if(!equal(next.references,s.references)||Object.keys(s.slots).some(k=>!Object.hasOwn(next.slots,k))
      ||Object.keys(s.results).some(k=>!Object.hasOwn(next.results,k)))return {decision:"blocked",reason:"BULK_DELETE_BLOCKED"};
    // Guard only changed automatic settlements; existing legacy/unknown
    // records remain intact. Manual overrides are not reclassified.
    for(const [key,value] of Object.entries(next.results)){
      if(equal(value,s.results[key])||!object(value)||value.investmentSource!=="auto"||value.manualHitStatus!==undefined
        ||!["hit","miss"].includes(String(value.autoHitStatus)))continue;
      const order=typeof value.resultOrder==="string"?value.resultOrder:"";
      if(!/^[1-9]-[1-9]-[1-9]$/.test(order)||new Set(order.split("-")).size!==3||value.hitStatus!==value.autoHitStatus)
        return {decision:"blocked",reason:"AUTO_SETTLEMENT_INCOMPLETE"};
      if(value.hitStatus==="miss"&&value.payout!==0)return {decision:"blocked",reason:"AUTO_SETTLEMENT_INCOMPLETE"};
    }
    return equal(s,next)?{decision:"unchanged"}:{decision:"saved",next};
  },authorize,databaseName);
}

// D04: copy-only bridge into the same TEST repository read by the actual QA UI.
// Exact source strings are retained separately (including absence, whitespace,
// duplicates in the raw JSON, and unknown fields). No source mutation.
type MigrationSnapshot={version:1;state:"SNAPSHOT_COPIED";sha256:string;raw:(string|null)[];counts:number[]};
const legacyKeys=[PREDICTION_SLOT_STORAGE_KEY,PREDICTION_RESULT_STORAGE_KEY,PREDICTION_REFERENCE_ARCHIVE_KEY] as const;
type LegacyReader=Pick<Storage,"getItem">;
function legacyAllowed(source:LegacyReader){
  return source.getItem(PREDICTION_RETENTION_ENABLED)===null&&source.getItem(PREDICTION_RETENTION_JOURNAL)===null;
}
function legacySnapshot(source:LegacyReader){
  if(!legacyAllowed(source))throw Error("LEGACY_RETENTION_OR_JOURNAL_BLOCKED");
  return legacyKeys.map(k=>source.getItem(k));
}
function parseLegacy(raw:(string|null)[]):Omit<Snapshot,"revision">{
  const parse=(s:string|null,empty:unknown):unknown=>s===null?empty:JSON.parse(s,(_k,v)=>{
    if(typeof v==="number"&&!Number.isFinite(v))throw Error("NONFINITE_LEGACY_VALUE");
    return v;
  });
  const slots=parse(raw[0],{}),results=parse(raw[1],{}),references=parse(raw[2],[]);
  if(!object(slots)||!object(results)||!Array.isArray(references))throw Error("INVALID_LEGACY_SHAPE");
  // Preserve individual unknown/malformed records; only the root shapes are required.
  return {slots,results,references};
}
async function migrationMeta(db:IDBDatabase){
  const tx=db.transaction("meta","readonly"),completion=done(tx);
  try{
    const value=await req(tx.objectStore("meta").get("legacy-copy")) as MigrationSnapshot|undefined;
    await completion;return value;
  }catch(error){await completion.catch(()=>{});throw error;}
}
async function copyLegacyInDb(db:IDBDatabase,source:LegacyReader,expectedHash?:string,extraGuard:()=>boolean=()=>true){
    const raw=legacySnapshot(source),parsed=parseLegacy(raw);
    const current=()=>extraGuard()&&legacyAllowed(source)&&legacyKeys.every((k,i)=>source.getItem(k)===raw[i]);
    const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(raw)));
    const sha256=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("");
    if(expectedHash!==undefined&&sha256!==expectedHash)throw Error("PREVIEW_CHANGED");
    const meta:MigrationSnapshot={version:1,state:"SNAPSHOT_COPIED",sha256,raw,
      counts:[Object.keys(parsed.slots).length,Object.keys(parsed.results).length,parsed.references.length]};
    const before=await read(db),previous=await migrationMeta(db),next:Snapshot={revision:1,...parsed};
    if(!current())throw Error("SOURCE_CHANGED");
    if(previous!==undefined){
      if(!equal(previous,meta)||!equal(before,next))throw Error("MIGRATION_CONFLICT");
    }else{
      if(before.revision!==0||Object.keys(before.slots).length||Object.keys(before.results).length||before.references.length)
        throw Error("REPOSITORY_NOT_EMPTY");
      await commit(db,before,next,current,meta);
    }
    if(!equal(await migrationMeta(db),meta)||!equal(await read(db),next))throw Error("MIGRATION_READBACK_MISMATCH");
    if(!current())throw Error("SOURCE_CHANGED");
    return {status:"COPY_VERIFIED" as const,revision:1,sha256,counts:meta.counts,
      reused:previous!==undefined,sourceValueBytes:raw.reduce((n,s)=>n+2*(s?.length??0),0),deletableCount:0 as const};
}
async function copyLegacyRepository(source:LegacyReader,databaseName:string,expectedHash?:string){
  return locked(db=>copyLegacyInDb(db,source,expectedHash),databaseName);
}
export async function copyLegacyIntoQaRepository(source:LegacyReader){
  return copyLegacyRepository(source,REPOSITORY_TEST_DB);
}
// Production candidate is intentionally separate from test databases. No live
// loader or writer selects it in D05a. Copy is one-shot, not an activation.
export const PRODUCTION_CANDIDATE_DB="kurari-keirin-prediction-v1";
const recoveryPrefix=PRODUCTION_CANDIDATE_DB+"-candidate-";
const recoveryName=(hash:string)=>recoveryPrefix+hash;
function isProductionDatabase(name:string){return name===PRODUCTION_CANDIDATE_DB||(name.startsWith(recoveryPrefix)&&/^[a-f0-9]{64}$/.test(name.slice(recoveryPrefix.length)));}
async function productionNames(){
  if(typeof indexedDB.databases!=="function")throw Error("IDB_ENUMERATION_REQUIRED");
  return (await indexedDB.databases()).flatMap(v=>v.name&&isProductionDatabase(v.name)?[v.name]:[]).sort();
}
async function productionInventory(){
  const out:{name:string;activation:Activation|undefined;copy:MigrationSnapshot|undefined}[]=[];
  for(const name of await productionNames())out.push(await usingDb(name,true,async db=>({name,activation:await activationMeta(db),copy:await migrationMeta(db)})));
  return out;
}
async function assertUnactivated(source:LegacyReader){
  if(source.getItem(PRODUCTION_BACKEND_FENCE)!==null)throw Error("ACTIVATION_ALREADY_STARTED");
  const inventory=await productionInventory();
  if(inventory.some(v=>v.activation!==undefined))throw Error("ACTIVATION_ALREADY_STARTED");
  return inventory;
}
async function digestRaw(raw:(string|null)[]){
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(raw)))),v=>v.toString(16).padStart(2,"0")).join("");
}
async function verifyInactiveCandidate(name:string,meta:MigrationSnapshot){
  if(meta.version!==1||meta.state!=="SNAPSHOT_COPIED"||!Array.isArray(meta.raw)||meta.raw.length!==3||meta.raw.some(v=>v!==null&&typeof v!=="string")||await digestRaw(meta.raw)!==meta.sha256)throw Error("OLD_CANDIDATE_UNVERIFIED");
  const parsed=parseLegacy(meta.raw);
  if(!equal(meta.counts,[Object.keys(parsed.slots).length,Object.keys(parsed.results).length,parsed.references.length]))throw Error("OLD_CANDIDATE_UNVERIFIED");
  await usingDb(name,true,async db=>{if(await activationMeta(db)!==undefined||!equal(await migrationMeta(db),meta)||!equal(await read(db),{revision:1,...parsed}))throw Error("OLD_CANDIDATE_UNVERIFIED");});
  return parsed;
}
async function inspectConflictLocked(source:LegacyReader,expectedHash:string){
  const raw=legacySnapshot(source),parsed=parseLegacy(raw),day=getJstOperationalDate();
  if(await digestRaw(raw)!==expectedHash)throw Error("PREVIEW_CHANGED");
  const inventory=await assertUnactivated(source);
  const base=inventory.find(v=>v.name===PRODUCTION_CANDIDATE_DB);
  if(!base?.copy||base.copy.sha256===expectedHash)throw Error("NO_VERIFIED_CONFLICT");
  const previous=await verifyInactiveCandidate(base.name,base.copy);
  const changed=raw.map((v,i)=>v!==base.copy!.raw[i]);
  // Only admit additive or unchanged formal records and reference history,
  // plus result updates with unchanged race identity. Never discard originals.
  let protectedChanges=0;
  const checkPreservation=(old:Omit<Snapshot,"revision">)=>{
    for(const [key,value] of Object.entries(old.slots))if(!Object.hasOwn(parsed.slots,key)||!equal(value,parsed.slots[key]))protectedChanges++;
    for(const [key,value] of Object.entries(old.results))if(!Object.hasOwn(parsed.results,key)||(!equal(value,parsed.results[key])&&!identity(value,parsed.results[key])))protectedChanges++;
    for(let i=0;i<old.references.length;i++)if(!equal(old.references[i],parsed.references[i]))protectedChanges++;
  };
  checkPreservation(previous);
  for(const item of inventory.filter(v=>v.name!==base.name&&v.copy!==undefined)){
    checkPreservation(await verifyInactiveCandidate(item.name,item.copy!));
  }
  const current=()=>source.getItem(PRODUCTION_BACKEND_FENCE)===null&&getJstOperationalDate()===day&&legacyAllowed(source)&&legacyKeys.every((k,i)=>source.getItem(k)===raw[i]);
  if(!current())throw Error("SOURCE_CHANGED");
  return {previousHash:base.copy.sha256,currentHash:expectedHash,previousCounts:base.copy.counts,
    currentCounts:[Object.keys(parsed.slots).length,Object.keys(parsed.results).length,parsed.references.length],
    changed,protectedChanges,canCopy:protectedChanges===0,deletableCount:0 as const,current};
}
export async function inspectProductionCandidateConflict(source:LegacyReader,expectedHash:string){
  return repositoryLock(async()=>{const {current:_,...report}=await inspectConflictLocked(source,expectedHash);return report;});
}
export async function copySeparateProductionCandidate(source:LegacyReader,expectedHash:string,previousHash:string,confirmed:boolean){
  if(!confirmed||!validHash(expectedHash)||!validHash(previousHash))throw Error("EXPLICIT_CONFLICT_CONFIRMATION_REQUIRED");
  return repositoryLock(async()=>{
    const report=await inspectConflictLocked(source,expectedHash);
    if(report.previousHash!==previousHash||!report.canCopy||!report.current())throw Error("PROTECTED_ORIGINAL_CONFLICT");
    // The old database is never modified. A new hash-addressed candidate is
    // created, or reused only if the existing candidate is completely equal.
    return usingDb(recoveryName(expectedHash),false,db=>copyLegacyInDb(db,source,expectedHash,report.current));
  });
}
export async function previewProductionCandidate(source:LegacyReader){
  const raw=legacySnapshot(source),parsed=parseLegacy(raw);
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(raw)));
  if(!legacyAllowed(source)||legacyKeys.some((k,i)=>source.getItem(k)!==raw[i]))throw Error("SOURCE_CHANGED");
  const sha256=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("");
  const pending=Object.values(parsed.slots).filter(v=>object(v)&&v.saveState==="pending").length;
  return {sha256,counts:[Object.keys(parsed.slots).length,Object.keys(parsed.results).length,parsed.references.length],
    pending,sourceValueBytes:raw.reduce((n,s)=>n+2*(s?.length??0),0),deletableCount:0 as const,activationAllowed:false as const};
}
export async function copyLegacyIntoProductionCandidate(source:LegacyReader,expectedHash:string,confirmed:boolean){
  if(!confirmed||!/^[a-f0-9]{64}$/.test(expectedHash))throw Error("EXPLICIT_PREVIEW_CONFIRMATION_REQUIRED");
  // Recheck before opening/creating the candidate DB. The locked copy checks
  // the preview hash again and verifies the unchanged source after readback.
  const preview=await previewProductionCandidate(source);
  if(preview.sha256!==expectedHash)throw Error("PREVIEW_CHANGED");
  return repositoryLock(async()=>{
    await assertUnactivated(source);
    return usingDb(PRODUCTION_CANDIDATE_DB,false,db=>copyLegacyInDb(db,source,expectedHash,()=>source.getItem(PRODUCTION_BACKEND_FENCE)===null));
  });
}


// D05b rehearsal: localStorage fence plus IDB activation receipt. Never
// remove the fence on an error: that would permit split-brain legacy writes.
// Production UI does NOT enable this entry point until release approval.
export const PRODUCTION_BACKEND_FENCE="kurari-data-labo-prediction-backend-v1";
type Activation={version:1;state:"ACTIVE";sha256:string;activatedAt:string};
type FenceStore=Pick<Storage,"getItem"|"setItem">;
const validHash=(v:string|null):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
async function activationMeta(db:IDBDatabase){
  const tx=db.transaction("meta","readonly"),completion=done(tx);
  try{const value=await req(tx.objectStore("meta").get("activation")) as Activation|undefined;await completion;return value;}
  catch(e){await completion.catch(()=>{});throw e;}
}
export function activeLegacyMatches(source:LegacyReader,hash:string,raw:(string|null)[]){
  return validHash(hash)&&source.getItem(PRODUCTION_BACKEND_FENCE)===hash&&legacyAllowed(source)
    &&raw.length===legacyKeys.length&&legacyKeys.every((k,i)=>source.getItem(k)===raw[i]);
}
export async function candidateHasActivation(){
  return repositoryLock(async()=>(await productionInventory()).some(v=>v.activation!==undefined));
}
export async function activateProductionCandidateForRehearsal(source:FenceStore,hash:string,confirmed:boolean,resumeInterrupted=false){
  if(!confirmed||!validHash(hash)||typeof indexedDB.databases!=="function")throw Error("ACTIVATION_CONFIRMATION_REQUIRED");
  return repositoryLock(async()=>{
    const inventory=await productionInventory();
    if(inventory.some(v=>v.activation!==undefined))throw Error("ACTIVATION_ALREADY_STARTED_OR_NOT_RESUMABLE");
    const candidates=inventory.filter(v=>v.copy?.sha256===hash);
    if(candidates.length!==1)throw Error("CANDIDATE_MISSING_OR_AMBIGUOUS");
    return usingDb(candidates[0].name,true,async db=>{
    const expectedFence=resumeInterrupted?hash:null;
    if(source.getItem(PRODUCTION_BACKEND_FENCE)!==expectedFence||await activationMeta(db)!==undefined)throw Error("ACTIVATION_ALREADY_STARTED_OR_NOT_RESUMABLE");
    const copied=await migrationMeta(db),snapshot=await read(db),raw=legacySnapshot(source);
    if(!copied||copied.state!=="SNAPSHOT_COPIED"||copied.sha256!==hash||!equal(raw,copied.raw)
      ||!equal(snapshot,{revision:1,...parseLegacy(raw)}))throw Error("CANDIDATE_NOT_CURRENT");
    const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(raw)));
    if(Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("")!==hash)throw Error("CANDIDATE_HASH_MISMATCH");
    // Unknown/pending originals remain protected; do not silently drop them
    // or activate when legacy loaders cannot safely interpret them.
    if(Object.values(snapshot.slots).some(v=>!object(v)||v.saveState==="pending"||!isDailyWorkDate(v.date)||typeof v.venue!=="string"||typeof v.raceNumber!=="number"))
      throw Error("PENDING_OR_UNKNOWN_SLOT_REQUIRES_REVIEW");
    if(Object.values(snapshot.results).some(v=>!object(v)||!isDailyWorkDate(v.date)||typeof v.venue!=="string"||typeof v.raceNumber!=="number"))
      throw Error("UNKNOWN_RESULT_REQUIRES_REVIEW");
    readPredictionReferenceArchive(adapter(snapshot));
    const same=()=>legacyAllowed(source)&&legacyKeys.every((k,i)=>source.getItem(k)===raw[i]);
    if(!same()||source.getItem(PRODUCTION_BACKEND_FENCE)!==expectedFence)throw Error("SOURCE_CHANGED");
    // Fence first: a crash after this point must STOP, not fall back.
    if(!resumeInterrupted)source.setItem(PRODUCTION_BACKEND_FENCE,hash);
    if(!activeLegacyMatches(source,hash,raw))throw Error("FENCE_READBACK_MISMATCH");
    const receipt:Activation={version:1,state:"ACTIVE",sha256:hash,activatedAt:new Date().toISOString()};
    const tx=db.transaction("meta","readwrite"),completion=done(tx);
    try{tx.objectStore("meta").add(receipt,"activation");}catch(e){try{tx.abort();}catch{}await completion.catch(()=>{});throw e;}
    await completion;
    if(!equal(await activationMeta(db),receipt)||!activeLegacyMatches(source,hash,raw)||!equal(await read(db),snapshot))throw Error("ACTIVATION_READBACK_MISMATCH");
    return {status:"ACTIVE" as const,revision:snapshot.revision,sha256:hash,deletableCount:0 as const};
    });
  });
}
export async function readActiveProductionRepository(source:LegacyReader,hash:string){
  if(!validHash(hash)||source.getItem(PRODUCTION_BACKEND_FENCE)!==hash)throw Error("ACTIVATION_FENCE_MISSING_OR_INVALID");
  return repositoryLock(async()=>{
    const active=(await productionInventory()).filter(v=>v.activation!==undefined);
    if(active.length!==1||active[0].activation?.sha256!==hash)throw Error("ACTIVE_REPOSITORY_DIVERGENCE");
    const databaseName=active[0].name;
    return usingDb(databaseName,true,async db=>{
    const receipt=await activationMeta(db),copied=await migrationMeta(db);
    if(!receipt||receipt.version!==1||receipt.state!=="ACTIVE"||receipt.sha256!==hash||
      !copied||copied.version!==1||copied.sha256!==hash||!activeLegacyMatches(source,hash,copied.raw))throw Error("ACTIVE_REPOSITORY_DIVERGENCE");
    const snapshot=await read(db);
    if(snapshot.revision<1||!activeLegacyMatches(source,hash,copied.raw))throw Error("ACTIVE_REPOSITORY_DIVERGENCE");
    return {snapshot,raw:copied.raw,databaseName};
    });
  });
}
