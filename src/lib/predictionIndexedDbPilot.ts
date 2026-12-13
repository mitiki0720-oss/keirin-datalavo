// D01 isolated copy-only pilot. NOT imported by live routes or the save pipeline.
// No source writes, cleanup, formal promotion, migration activation or network.
import {PREDICTION_SLOT_STORAGE_KEY,PREDICTION_RESULT_STORAGE_KEY,PREDICTION_RETENTION_ENABLED,
  PREDICTION_RETENTION_JOURNAL} from "./predictionRetention";
import {PREDICTION_REFERENCE_ARCHIVE_KEY} from "./predictionReferenceArchive";

export const PILOT_DB="kurari-keirin-prediction-copy-pilot-v1";
const LOCK="kurari-data-labo-prediction-writes";
const sourceKeys=[PREDICTION_SLOT_STORAGE_KEY,PREDICTION_RESULT_STORAGE_KEY,PREDICTION_REFERENCE_ARCHIVE_KEY] as const;
const names=["formalSlots","results","referenceHistory"] as const;
type Reader=Pick<Storage,"getItem">;
type Row={generation:string;id:string;ordinal:number;value:unknown};
type Meta={generation:string;version:1;state:"SNAPSHOT_COPIED";source:(string|null)[];counts:number[]};
const stores=[...names,"meta"] as const;
const object=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==="object"&&!Array.isArray(x);
function guard(source:Reader){
  if(source.getItem(PREDICTION_RETENTION_ENABLED)!==null||source.getItem(PREDICTION_RETENTION_JOURNAL)!==null)
    throw Error("LEGACY_RETENTION_OR_JOURNAL_BLOCKED");
}
function capture(source:Reader){
  guard(source);
  return sourceKeys.map(k=>source.getItem(k));
}
function assertCurrent(source:Reader,raw:(string|null)[]){
  guard(source);
  if(sourceKeys.some((k,i)=>source.getItem(k)!==raw[i]))throw Error("SOURCE_CHANGED");
}
async function fingerprint(raw:(string|null)[]){
  // JSON string encoding of exact strings preserves lone surrogates, whitespace and absence.
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(raw)));
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,"0")).join("");
}
function parseRows(raw:(string|null)[],generation:string):Row[][]{
  return raw.map((s,i)=>{
    const parsed:unknown=s===null?(i===2?[]:{}):JSON.parse(s);
    if(i===2){
      if(!Array.isArray(parsed))throw Error("INVALID_REFERENCE_SHAPE");
      // Even malformed individual rows are copied verbatim and remain non-authoritative.
      return parsed.map((value,ordinal)=>({generation,id:String(ordinal),ordinal,value}));
    }
    if(!object(parsed))throw Error("INVALID_MAP_SHAPE");
    return Object.entries(parsed).map(([id,value],ordinal)=>({generation,id,ordinal,value}));
  });
}
function done(tx:IDBTransaction){
  return new Promise<void>((resolve,reject)=>{
    tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error??Error("TRANSACTION_ABORTED"));
    tx.onerror=()=>{/* abort event is authoritative */};
  });
}
function request<T>(r:IDBRequest<T>){
  return new Promise<T>((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error??Error("REQUEST_FAILED"));});
}
function openPilot(){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const r=indexedDB.open(PILOT_DB,1);let rejected=false;
    r.onblocked=()=>{rejected=true;reject(Error("IDB_OPEN_BLOCKED"));};
    r.onerror=()=>{rejected=true;reject(r.error??Error("IDB_OPEN_FAILED"));};
    r.onupgradeneeded=()=>{
      if(rejected){r.transaction?.abort();return;}
      const db=r.result;
      for(const name of names){
        const s=db.createObjectStore(name,{keyPath:["generation","id"]});
        s.createIndex("generation","generation");
      }
      db.createObjectStore("meta",{keyPath:"generation"});
    };
    r.onsuccess=()=>{
      const db=r.result;db.onversionchange=()=>db.close();
      if(rejected){db.close();return;}
      if(stores.some(name=>!db.objectStoreNames.contains(name))||db.objectStoreNames.length!==stores.length){
        db.close();reject(Error("IDB_SCHEMA_MISMATCH"));return;
      }
      resolve(db);
    };
  });
}
async function readGeneration(db:IDBDatabase,generation:string){
  const tx=db.transaction([...stores],"readonly"),completed=done(tx);
  try{
    const [meta,...rows]=await Promise.all([
      request(tx.objectStore("meta").get(generation)) as Promise<Meta|undefined>,
      ...names.map(name=>request(tx.objectStore(name).index("generation").getAll(IDBKeyRange.only(generation))) as Promise<Row[]>)
    ]);
    await completed;
    return {meta,rows:rows.map(a=>a.sort((x,y)=>x.ordinal-y.ordinal))};
  }catch(error){await completed.catch(()=>{});throw error;}
}
function equal(a:unknown,b:unknown){return JSON.stringify(a)===JSON.stringify(b);}
function verify(actual:Awaited<ReturnType<typeof readGeneration>>,meta:Meta,rows:Row[][]){
  if(!equal(actual.meta,meta)||!equal(actual.rows,rows))throw Error("IDB_READBACK_MISMATCH");
}
async function writeGeneration(db:IDBDatabase,meta:Meta,rows:Row[][]){
  // Atomic add-only transaction. All requests enqueued synchronously; no async work inside.
  const tx=db.transaction([...stores],"readwrite"),completed=done(tx);
  try{
    for(let i=0;i<names.length;i++)for(const row of rows[i])tx.objectStore(names[i]).add(row);
    tx.objectStore("meta").add(meta);
  }catch(error){try{tx.abort();}catch{/* already aborted */}await completed.catch(()=>{});throw error;}
  await completed;
}
export async function copyPredictionPilot(source:Reader){
  if(typeof navigator.locks?.request!=="function")throw Error("WEB_LOCK_REQUIRED");
  return navigator.locks.request(LOCK,{mode:"exclusive"},async()=>{
    const raw=capture(source),generation=await fingerprint(raw),rows=parseRows(raw,generation);
    const counts=rows.map(a=>a.length);
    const meta:Meta={generation,version:1,state:"SNAPSHOT_COPIED",source:raw,counts};
    assertCurrent(source,raw);
    const db=await openPilot();
    try{
      const old=await readGeneration(db,generation);
      assertCurrent(source,raw);
      const reused=old.meta!==undefined;
      if(reused){verify(old,meta,rows);}
      else{
        if(old.rows.some(a=>a.length))throw Error("ORPHAN_GENERATION");
        await writeGeneration(db,meta,rows);
      }
      verify(await readGeneration(db,generation),meta,rows);
      assertCurrent(source,raw);
      // A stored generation is only a copy of that source snapshot. Its existence
      // is NOT authority to delete, cut over or claim that the legacy source is current.
      return {status:"COPY_VERIFIED" as const,generation,counts,reused,
        sourceValueBytes:raw.reduce((n,s)=>n+2*(s?.length??0),0),deletableCount:0 as const};
    }finally{db.close();}
  });
}
