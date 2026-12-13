import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
const bundle=await build({stdin:{contents:'export * from "./src/lib/predictionRetentionPreview";',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"node",format:"esm",write:false});
const {previewAllPredictionRetention:preview}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const ref="kurari:prediction-reference-archive:v1",slot="kurari-data-labo-prediction-slots",result="kurari-data-labo-prediction-results",journal="kurari-data-labo-prediction-retention-journal-v1";
const old="2026-12-12",day="2026-12-13",future="2026-12-14",now=new Date(day+"T02:00:00+09:00");
const row=(date,kind="reference",raw="TEST_ONLY 原文 NC1")=>({raceKey:"prediction-slot:TEST_ONLY",date,venue:"TEST_ONLY",raceNumber:1,kind,raw,savedAt:"2026-12-12T10:00:00Z",reasons:["TEST_ONLY"]});
function memory(records){
 const values=new Map([[slot,"{}"],[result,"{}"],["kurari-boat-data-labo-private","TEST_ONLY BOAT"]]);
 if(records!==undefined)values.set(ref,typeof records==="string"?records:JSON.stringify(records));
 const reads=[],store={getItem:k=>{reads.push(k);return values.get(k)??null;},setItem(){throw Error("unexpected write");},removeItem(){throw Error("unexpected delete");}};
 return {values,reads,store};
}
test("all historical versions are counted separately, dates and raw-draft are not collapsed",async()=>{
 const c=memory([row(old),row(old,"reference","TEST_ONLY second"),row(day),row(future),row("2026-02-30"),row(old,"raw-draft")]);
 const before=[...c.values],p=await preview(c.store,now);
 assert.equal(p.reference.count,6);assert.deepEqual(p.reference.counts,{past:3,active:1,future:1,unknown:1});
 assert.equal(p.reference.draftCount,1);assert.equal(p.reference.days.length,3);assert.equal(p.reference.bytes,2*c.values.get(ref).length);
 assert.equal(p.allValueBytes,p.beforeBytes+p.reference.bytes);assert.equal(p.deletableCount,0);assert.equal(p.selected.length,0);
 assert.deepEqual([...c.values],before);assert(!c.reads.some(k=>k.includes("boat")));assert(!JSON.stringify(p).includes("TEST_ONLY"));
});
test("same JST 02 boundary for reference and formal inventory",async()=>{
 const c=memory([row(old),row(day)]);const a=await preview(c.store,new Date(day+"T01:59:59+09:00")),b=await preview(c.store,now);
 assert.equal(a.activeDay,old);assert.equal(a.reference.counts.active,1);assert.equal(a.reference.counts.future,1);assert.equal(b.reference.counts.past,1);
});
test("absent archive is zero, malformed archive is unknown rather than zero",async()=>{
 const missing=await preview(memory(undefined).store,now);assert.equal(missing.reference.count,0);
 for(const raw of ["broken","{}",JSON.stringify([row(old),{raw:"partial"}])]){
  const c=memory(raw),p=await preview(c.store,now);assert.equal(p.reference.status,"UNREADABLE");assert.equal(p.reference.count,null);
  assert.equal(p.reference.bytes,2*raw.length);assert.equal(p.deletableCount,0);assert.equal(c.values.get(ref),raw);
 }
});
test("journal remains present and never grants authorization",async()=>{
 const c=memory([row(old)]);c.values.set(journal,"TEST_ONLY interrupted");const p=await preview(c.store,now);
 assert.equal(p.journal,true);assert.equal(p.deletableCount,0);assert.equal(c.values.get(journal),"TEST_ONLY interrupted");
});
test("observed concurrent reference or formal changes fail closed",async()=>{
 for(const changed of [ref,slot]){
  const c=memory([row(old)]);let n=0;const store={getItem:k=>{if(k===changed&&++n===2)return "changed";return c.store.getItem(k);}};
  await assert.rejects(preview(store,now),/Storage changed/);
 }
});
test("malformed formal map fails closed even when references are readable",async()=>{
 const c=memory([row(old)]);c.values.set(slot,"broken");await assert.rejects(preview(c.store,now),/Invalid prediction map/);
});
