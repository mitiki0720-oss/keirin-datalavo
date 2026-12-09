import assert from "node:assert/strict";
import {test} from "node:test";
import {INDEX08_VERSION,INDEX08_MODEL_SHA256,INDEX08_HISTORY_SHA256,INDEX08_MODELS,inspectIndex08ResearchEnvelope} from "./lib/index08-research-envelope.mjs";

// Uniform synthetic distributions test only serialization and isolation;
// never actual forecasts, not model reproduction or efficacy.
const target={rKey:"TEST_ONLY",date:"2026-12-09",venue:"TEST_ONLY",raceNumber:1};
const pre={...target,timing:"BEFORE_CUTOFF",resultKnown:false,cancelled:false};
function fixture(n=7){
  const cars=Array.from({length:n},(_,i)=>i+1);
  const distribution=cars.flatMap(a=>cars.flatMap(b=>cars.filter(c=>a!==b&&a!==c&&b!==c).map(c=>({order:[a,b,c],probability:1/(n*(n-1)*(n-2))}))));
  return {schemaVersion:"INDEX08_RESEARCH_ENVELOPE_1",researchOnly:true,modelVersion:INDEX08_VERSION,modelSha256:INDEX08_MODEL_SHA256,historySha256:INDEX08_HISTORY_SHA256,
    race:{...target,classGroup:"TEST_ONLY",scheduledStartJst:"2026-12-09T12:00:00+09:00",riders:cars.map(c=>({carNo:c,registrationNo:String(c).padStart(6,"0"),score:80}))},
    input:{originalName:"TEST_ONLY.txt",originalSha256:"a".repeat(64),sourceUrl:"https://example.invalid",capturedAt:"2026-12-09T01:00:00Z",receivedAt:"2026-12-09T01:01:00Z"},
    snapshot:{snapshotSha256:"b".repeat(64),createdAt:"2026-12-09T01:02:00Z",fileName:"TEST_ONLY.json"},
    models:INDEX08_MODELS.map(name=>({name,branch:"TEST_ONLY",distribution:distribution.map(x=>({...x,order:[...x.order]}))}))};
}
function check(record,context,want){
  const original=JSON.stringify(record);
  const v=inspectIndex08ResearchEnvelope(record,context);
  assert.equal(v.route,want,JSON.stringify(v));
  assert.equal(v.formalEligible,false);
  assert.equal(v.forwardVerified,false);
  assert.equal(v.officialAdopted,false);
  assert(v.reasons.length>0);
  assert.equal(JSON.stringify(record),original);
}
for(const n of [7,9])test("full synthetic distributions, review only "+n,()=>check(fixture(n),pre,"INDEX_RESEARCH_REVIEW"));
for(const context of [{...pre,timing:"UNKNOWN"},{...pre,timing:"AT_OR_AFTER_CUTOFF"},{...pre,resultKnown:true},{...pre,cancelled:true}])test("late or unresolved artifact "+JSON.stringify(context),()=>check(fixture(),context,"INDEX_LATE_ARTIFACT_REVIEW"));
for(const [label,mutate] of [
 ["not research",r=>r.researchOnly=false],
 ["wrong version",r=>r.modelVersion="unknown"],
 ["wrong model hash",r=>r.modelSha256="c".repeat(64)],
 ["wrong history hash",r=>r.historySha256="c".repeat(64)],
 ["future result field",r=>r.race.resultOrder=[1,2,3]],
 ["purchase field",r=>r.purchasePoints=8],
 ["adoption flag",r=>r.officialAdopted=true],
 ["odds field",r=>r.models[0].odds=10],
 ["wrong race",r=>r.race.raceNumber=2],
 ["wrong R key",r=>r.race.rKey="OTHER"],
 ["historical date",r=>r.race.date="2026-12-07"],
 ["missing start timezone",r=>r.race.scheduledStartJst="2026-12-09T12:00:00"],
 ["snapshot at start",r=>r.snapshot.createdAt="2026-12-09T03:00:00Z"],
 ["capture after receipt",r=>r.input.capturedAt="2026-12-09T02:00:00Z"],
 ["bad hash",r=>r.snapshot.snapshotSha256="unknown"],
 ["missing input",r=>delete r.input],
 ["six riders",r=>r.race.riders.pop()],
 ["duplicate car",r=>r.race.riders[1].carNo=1],
 ["duplicate ID",r=>r.race.riders[1].registrationNo=r.race.riders[0].registrationNo],
 ["numeric ID",r=>r.race.riders[0].registrationNo=1],
 ["missing score",r=>r.race.riders[0].score=null],
 ["out of range score",r=>r.race.riders[0].score=131],
 ["missing model",r=>r.models.pop()],
 ["duplicate model",r=>r.models[1].name=r.models[0].name],
 ["missing combination",r=>r.models[0].distribution.pop()],
 ["duplicate combination",r=>r.models[0].distribution[1]=r.models[0].distribution[0]],
 ["same car",r=>r.models[0].distribution[0].order=[1,1,2]],
 ["negative probability",r=>r.models[0].distribution[0].probability=-1],
 ["wrong sum",r=>r.models[0].distribution[0].probability=.5],
 ["null envelope",r=>r.models[0]=null],
])test(label,()=>{const r=fixture();mutate(r);check(r,pre,"HOLD_INDEX_SCHEMA")});
