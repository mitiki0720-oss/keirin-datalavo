// D03a: a read-only projection for existing prediction/review guards.
// The live UI keeps its current localStorage source; no cutover or fallback.
import {PREDICTION_SLOT_STORAGE_KEY,PREDICTION_RESULT_STORAGE_KEY,PREDICTION_RETENTION_JOURNAL} from "./predictionRetention";
import {PREDICTION_REFERENCE_ARCHIVE_KEY} from "./predictionReferenceArchive";
export type PredictionReadSource=Pick<Storage,"getItem">;
type Snapshot={revision:number;slots:Record<string,unknown>;results:Record<string,unknown>;references:unknown[]};
export function createPredictionSnapshotSource(snapshot:Snapshot):PredictionReadSource{
  if(!Number.isSafeInteger(snapshot.revision)||snapshot.revision<0)throw Error("INVALID_REVISION");
  // Serialize once for a coherent snapshot, not separately on each reader call.
  const values=new Map<string,string>([[PREDICTION_SLOT_STORAGE_KEY,JSON.stringify(snapshot.slots)],
    [PREDICTION_RESULT_STORAGE_KEY,JSON.stringify(snapshot.results)],[PREDICTION_REFERENCE_ARCHIVE_KEY,JSON.stringify(snapshot.references)]]);
  return {getItem(key){if(key===PREDICTION_RETENTION_JOURNAL)return null;
    if(!values.has(key))throw Error("UNEXPECTED_PREDICTION_READ_KEY");return values.get(key)!;}};
}
// Compare source maps in exact legacy serialization order; do not normalize raw text.
export function assertPredictionProjectionMatches(legacy:PredictionReadSource,projected:PredictionReadSource){
  if(legacy.getItem(PREDICTION_RETENTION_JOURNAL)!==null)throw Error("RETENTION_PENDING");
  const keys=[PREDICTION_SLOT_STORAGE_KEY,PREDICTION_RESULT_STORAGE_KEY,PREDICTION_REFERENCE_ARCHIVE_KEY] as const;
  for(const key of keys){
    const raw=legacy.getItem(key),a=raw===null?(key===PREDICTION_REFERENCE_ARCHIVE_KEY?"[]":"{}"):JSON.stringify(JSON.parse(raw));
    if(a!==projected.getItem(key))throw Error("PROJECTION_MISMATCH:"+key);
  }
}
