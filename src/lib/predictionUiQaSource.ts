// Daily IDB remains disabled unless the release is explicitly built with the
// release flag AND this browser completes its verified one-time activation.
// DEV QA is separate; no query parameter or automatic source switch.
import type {PredictionReferenceRecord} from "./predictionReferenceArchive";
import {createPredictionSnapshotSource,type PredictionReadSource} from "./predictionReadProjection";
import {PREDICTION_SLOT_STORAGE_KEY,PREDICTION_RESULT_STORAGE_KEY} from "./predictionRetention";
import {PREDICTION_REFERENCE_ARCHIVE_KEY} from "./predictionReferenceArchive";
import {getJstOperationalDate,PREDICTION_RETENTION_ENABLED,PREDICTION_RETENTION_JOURNAL} from "./predictionRetention";
const loopback=typeof window!=="undefined"&&["127.0.0.1","localhost"].includes(window.location.hostname);
export const predictionReleaseRehearsal=Boolean(import.meta.env?.DEV&&import.meta.env?.MODE==="idb-release-qa"&&loopback);
export const predictionProductionRelease=Boolean(import.meta.env?.PROD&&import.meta.env?.VITE_PREDICTION_IDB_RELEASE==="1");
export const predictionActivationEnabled=predictionReleaseRehearsal||predictionProductionRelease;
export let predictionIdbQa=Boolean(import.meta.env?.DEV&&import.meta.env?.MODE==="idb-qa"&&loopback);
const fenceKey="kurari-data-labo-prediction-backend-v1";
let activeHash:string|null=null,activeRaw:(string|null)[]|null=null,activeDatabase:string|undefined;
let fault=false;
export async function initializePredictionBackend(){
  const marker=window.localStorage.getItem(fenceKey);
  if(marker!==null){
    if(!predictionActivationEnabled)throw Error("ACTIVATION_FENCE_PRESENT_RELEASE_DISABLED");
    activeHash=marker;predictionIdbQa=true;
    // The durable activation receipt identifies the original or separate candidate.
  }else if(predictionActivationEnabled){
    const api=await import("./predictionIndexedDbRepository");if(await api.candidateHasActivation())throw Error("ACTIVATION_FENCE_MISSING");
  }
  if(predictionIdbQa)await refreshPredictionQa();
  installRefresh();
}
function stop(reason:string){fault=true;cache=null;window.dispatchEvent(new CustomEvent("kurari:prediction-backend-fault",{detail:reason}));}
function checkFence(){
  if(fault)throw Error("PREDICTION_BACKEND_BLOCKED");
  if(window.localStorage.getItem(fenceKey)!==activeHash){stop("保存先の状態が変化しました");throw Error("ACTIVATION_FENCE_CHANGED");}
}
let cache:{revision:number;source:PredictionReadSource}|null=null;
let generation=0;
export function predictionWorkReadSource():PredictionReadSource{
  checkFence();
  if(!predictionIdbQa)return window.localStorage;
  if(activeHash!==null&&!legacySafe()){stop("移行元の変更を検出しました");throw Error("ACTIVE_REPOSITORY_DIVERGENCE");}
  if(!cache)throw Error("IDB_QA_NOT_READY");
  return cache.source;
}
export async function refreshPredictionQa(){
  if(!predictionIdbQa)return;
  const current=++generation;
  try{
    if(window.localStorage.getItem(PREDICTION_RETENTION_ENABLED)!==null||window.localStorage.getItem(PREDICTION_RETENTION_JOURNAL)!==null)
      throw Error("IDB_QA_LEGACY_RECOVERY_PENDING");
    checkFence();
    let next:{revision:number;source:PredictionReadSource};
    if(activeHash!==null){
      const api=await import("./predictionIndexedDbRepository");const read=await api.readActiveProductionRepository(window.localStorage,activeHash);
      if(current!==generation)return;
      activeDatabase=read.databaseName;activeRaw=read.raw;next={revision:read.snapshot.revision,source:createPredictionSnapshotSource(read.snapshot)};
    }else{const {readTestRepositoryProjection}=await import("./predictionRepositoryReadBridge");next=await readTestRepositoryProjection();}
    if(current!==generation)return;
    cache=next;
  }catch(error){if(current===generation){cache=null;if(activeHash!==null)stop("IndexedDBの読取・移行元照合に失敗しました");}throw error;}
}
export async function appendPredictionQaReference(record:PredictionReferenceRecord):Promise<"saved"|"unchanged"|"blocked">{
  if(!predictionIdbQa||!cache)throw Error("IDB_QA_NOT_READY");
  if(window.localStorage.getItem(PREDICTION_RETENTION_ENABLED)!==null||window.localStorage.getItem(PREDICTION_RETENTION_JOURNAL)!==null)
    throw Error("IDB_QA_LEGACY_RECOVERY_PENDING");
  const revision=cache.revision;
  const {appendRepositoryReference}=await import("./predictionIndexedDbRepository");
  const out=await appendRepositoryReference(revision,record,legacySafe,activeDatabase);
  await refreshPredictionQa();
  window.dispatchEvent(new Event("kurari:prediction-slots-updated"));
  channel?.postMessage("revision-changed");
  return out.status==="saved"||out.status==="unchanged"?out.status:"blocked";
}

type WorkStorage=Pick<Storage,"getItem"|"setItem"|"removeItem">;
function qaRevision(){
  checkFence();
  if(!predictionIdbQa||!cache)throw Error("IDB_QA_NOT_READY");
  if(!legacySafe())throw Error("IDB_QA_LEGACY_RECOVERY_PENDING");
  return cache.revision;
}
function legacySafe(){
  if(fault||window.localStorage.getItem(fenceKey)!==activeHash||window.localStorage.getItem(PREDICTION_RETENTION_ENABLED)!==null||window.localStorage.getItem(PREDICTION_RETENTION_JOURNAL)!==null)return false;
  return activeHash===null||Boolean(activeRaw&&[PREDICTION_SLOT_STORAGE_KEY,PREDICTION_RESULT_STORAGE_KEY,PREDICTION_REFERENCE_ARCHIVE_KEY].every((k,i)=>window.localStorage.getItem(k)===activeRaw![i]));
}
async function refreshed<T>(action:()=>Promise<T>){
  try{return await action();}finally{
    await refreshPredictionQa();
    window.dispatchEvent(new Event("kurari:prediction-slots-updated"));
    channel?.postMessage("revision-changed");
  }
}
let channel:BroadcastChannel|null=null;
function installRefresh(){
  window.addEventListener("storage",e=>{
    if(e.key===fenceKey||e.key===null){try{checkFence();}catch{return;}}
    if(activeHash!==null&&!legacySafe())stop("旧保存領域または整理状態が変化しました");
  });
  if(!predictionIdbQa)return;
  channel=typeof BroadcastChannel!=="undefined"?new BroadcastChannel(activeHash?"kurari-keirin-idb-active-revision":"kurari-keirin-idb-qa-revision"):null;
  const refresh=()=>{if(!cache)return;void refreshPredictionQa().then(()=>window.dispatchEvent(new Event("kurari:prediction-slots-updated"))).catch(()=>window.dispatchEvent(new Event("kurari:prediction-slots-updated")));};
  channel?.addEventListener("message",refresh);
  window.addEventListener("focus",refresh);
  window.addEventListener("pageshow",refresh);
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")refresh();});
}
export async function savePredictionQaFormal(target:{raceKey:string;date:string;venue:string;raceNumber:number},deadlineMs:number,prepare:(store:WorkStorage)=>{status:string}){
  const expectedRevision=qaRevision(),api=await import("./predictionIndexedDbRepository");
  const outcome=await refreshed(()=>api.saveRepositoryPreparedFormal({expectedRevision,target,deadlineMs,authorize:legacySafe,prepare,databaseName:activeDatabase}));
  return {status:outcome.status,errors:outcome.reason?[outcome.reason]:[]};
}
export async function applyPredictionQaDelta(prepare:(store:WorkStorage)=>boolean){
  const expectedRevision=qaRevision(),day=getJstOperationalDate(),api=await import("./predictionIndexedDbRepository");
  const outcome=await refreshed(()=>api.applyRepositoryWorkDelta(expectedRevision,prepare,()=>legacySafe()&&getJstOperationalDate()===day,activeDatabase));
  return outcome.status==="saved"||outcome.status==="unchanged";
}
export async function clearPredictionQaSlot(target:{raceKey:string;raceId:string;date:string;venue:string;raceNumber:number},expectedRevision:number){
  qaRevision();
  const api=await import("./predictionIndexedDbRepository");
  const out=await refreshed(()=>api.clearRepositorySlot(expectedRevision,target,true,legacySafe,activeDatabase));
  return out.status==="saved"?"saved" as const:"blocked" as const;
}
export const getPredictionQaRevision=qaRevision;

export function predictionBackendIsActive(){return activeHash!==null&&!fault;}

// Explicit release-gated recovery: a fence without a receipt may be resumed
// only by the same fully verified revision-1 candidate. No rollback, no reset.
export async function recoverInterruptedPredictionActivation(confirmed:boolean){
  if(!predictionActivationEnabled||!confirmed)throw Error("RECOVERY_NOT_AUTHORIZED");
  const marker=window.localStorage.getItem(fenceKey);
  if(marker===null)throw Error("RECOVERY_FENCE_MISSING");
  const api=await import("./predictionIndexedDbRepository");
  return api.activateProductionCandidateForRehearsal(window.localStorage,marker,true,true);
}

export function readActivePredictionSummary(){
  if(!predictionBackendIsActive()||!cache)throw Error("ACTIVE_REPOSITORY_NOT_READY");
  const source=predictionWorkReadSource();
  const keys=[PREDICTION_SLOT_STORAGE_KEY,PREDICTION_RESULT_STORAGE_KEY,PREDICTION_REFERENCE_ARCHIVE_KEY];
  const raw=keys.map(k=>source.getItem(k));
  const [slots,results,refs]=raw.map(s=>JSON.parse(s??"null"));
  if(!slots||typeof slots!=="object"||Array.isArray(slots)||!results||typeof results!=="object"||Array.isArray(results)||!Array.isArray(refs))throw Error("INVALID_ACTIVE_SUMMARY");
  return {revision:cache.revision,day:getJstOperationalDate(),slots:Object.keys(slots).length,results:Object.keys(results).length,references:refs.length,
    pending:Object.values(slots).filter(v=>v&&typeof v==="object"&&"saveState" in v&&v.saveState==="pending").length,
    sourceValueBytes:raw.reduce((n,s)=>n+2*(s?.length??0),0)};
}
