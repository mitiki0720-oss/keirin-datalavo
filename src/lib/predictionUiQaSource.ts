// D03b1: localhost-only Vite dev QA connection. Never active in a production build.
// Legacy remains authoritative everywhere else. No URL switch, no user migration.
import type {PredictionReferenceRecord} from "./predictionReferenceArchive";
import type {PredictionReadSource} from "./predictionReadProjection";
import {PREDICTION_RETENTION_ENABLED,PREDICTION_RETENTION_JOURNAL} from "./predictionRetention";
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
  return out.status==="saved"||out.status==="unchanged"?out.status:"blocked";
}
