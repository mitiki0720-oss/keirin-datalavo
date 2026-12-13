// Test-only asynchronous bridge; no live route dependency on the test DB.
import {readRepositorySnapshot} from "./predictionIndexedDbRepository";
import {createPredictionSnapshotSource} from "./predictionReadProjection";
export async function readTestRepositoryProjection(){
  const snapshot=await readRepositorySnapshot();
  return {revision:snapshot.revision,source:createPredictionSnapshotSource(snapshot)};
}
