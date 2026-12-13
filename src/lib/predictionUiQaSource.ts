// D03b1: localhost-only Vite dev QA connection. Never active in a production build.
// Legacy remains authoritative everywhere else. No URL switch, no user migration.
import type {PredictionReferenceRecord} from "./predictionReferenceArchive";
import type {PredictionReadSource} from "./predictionReadProjection";
import {getJstOperationalDate,PREDICTION_RETENTION_ENABLED,PREDICTION_RETENTION_JOURNAL} from "./predictionRetention";
export const predictionIdbQa=Boolean(import.meta.env?.DEV&&import.meta.env?.MODE==="idb-qa"&&
  typeof window!=="undefined"&&["127.0.0.1","localhost"].includes(window.location.hostname));
let cache:{revision:number;source:PredictionReadSource}|null=null;
let generation=0;
export function predictionWorkReadSource():PredictionReadSource{
  if(!predictionIdbQa)return window.localStorage;
  if(!cache)throw Error("IDB_QA_NOT_READY");
  return cache.source;
}
export async function refreshPredictionQa(){
  if(!predictionIdbQa)return;
  const current=++generation;
  try{
    if(window.localStorage.getItem(PREDICTION_RETENTION_ENABLED)!==null||window.localStorage.getItem(PREDICTION_RETENTION_JOURNAL)!==null)
      throw Error("IDB_QA_LEGACY_RECOVERY_PENDING");
    const {readTestRepositoryProjection}=await import("./predictionRepositoryReadBridge");
    const next=await readTestRepositoryProjection();
    if(current!==generation)return;
    cache=next;
  }catch(error){if(current===generation)cache=null;throw error;}
}
export async function appendPredictionQaReference(record:PredictionReferenceRecord):Promise<"saved"|"unchanged"|"blocked">{
  if(!predictionIdbQa||!cache)throw Error("IDB_QA_NOT_READY");
  if(window.localStorage.getItem(PREDICTION_RETENTION_ENABLED)!==null||window.localStorage.getItem(PREDICTION_RETENTION_JOURNAL)!==null)
    throw Error("IDB_QA_LEGACY_RECOVERY_PENDING");
  const revision=cache.revision;
  const {appendRepositoryReference}=await import("./predictionIndexedDbRepository");
  const out=await appendRepositoryReference(revision,record);
  await refreshPredictionQa();
  window.dispatchEvent(new Event("kurari:prediction-slots-updated"));
  channel?.postMessage("revision-changed");
  return out.status==="saved"||out.status==="unchanged"?out.status:"blocked";
}

type WorkStorage=Pick<Storage,"getItem"|"setItem"|"removeItem">;
function qaRevision(){
  if(!predictionIdbQa||!cache)throw Error("IDB_QA_NOT_READY");
  if(!legacySafe())throw Error("IDB_QA_LEGACY_RECOVERY_PENDING");
  return cache.revision;
}
function legacySafe(){return window.localStorage.getItem(PREDICTION_RETENTION_ENABLED)===null&&window.localStorage.getItem(PREDICTION_RETENTION_JOURNAL)===null;}
async function refreshed<T>(action:()=>Promise<T>){
  try{return await action();}finally{
    await refreshPredictionQa();
    window.dispatchEvent(new Event("kurari:prediction-slots-updated"));
    channel?.postMessage("revision-changed");
  }
}
const channel=predictionIdbQa&&typeof BroadcastChannel!=="undefined"?new BroadcastChannel("kurari-keirin-idb-qa-revision"):null;
if(predictionIdbQa){
  const refresh=()=>{if(!cache)return;void refreshPredictionQa().then(()=>window.dispatchEvent(new Event("kurari:prediction-slots-updated"))).catch(()=>window.dispatchEvent(new Event("kurari:prediction-slots-updated")));};
  channel?.addEventListener("message",refresh);
  window.addEventListener("focus",refresh);
}
export async function savePredictionQaFormal(target:{raceKey:string;date:string;venue:string;raceNumber:number},deadlineMs:number,prepare:(store:WorkStorage)=>{status:string}){
  const expectedRevision=qaRevision(),api=await import("./predictionIndexedDbRepository");
  const outcome=await refreshed(()=>api.saveRepositoryPreparedFormal({expectedRevision,target,deadlineMs,authorize:legacySafe,prepare}));
  return {status:outcome.status,errors:outcome.reason?[outcome.reason]:[]};
}
export async function applyPredictionQaDelta(prepare:(store:WorkStorage)=>boolean){
  const expectedRevision=qaRevision(),day=getJstOperationalDate(),api=await import("./predictionIndexedDbRepository");
  const outcome=await refreshed(()=>api.applyRepositoryWorkDelta(expectedRevision,prepare,()=>legacySafe()&&getJstOperationalDate()===day));
  return outcome.status==="saved"||outcome.status==="unchanged";
}
export async function clearPredictionQaSlot(target:{raceKey:string;raceId:string;date:string;venue:string;raceNumber:number},expectedRevision:number){
  qaRevision();
  const api=await import("./predictionIndexedDbRepository");
  const out=await refreshed(()=>api.clearRepositorySlot(expectedRevision,target,true));
  return out.status==="saved"?"saved" as const:"blocked" as const;
}
export const getPredictionQaRevision=qaRevision;
