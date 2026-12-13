import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
const bundle=await build({stdin:{contents:'export * from "./src/lib/reviewRecordCoverage";',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"node",format:"esm",write:false});
const {verifyReviewRecordCoverage:verify}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const sk="kurari-data-labo-prediction-slots",rk="kurari-data-labo-prediction-results",ref="kurari:prediction-reference-archive:v1",jk="kurari-data-labo-prediction-retention-journal-v1";
const date="2026-12-12",venue="TEST_ONLY",raceKey="prediction-slot:2026-12-12:test_only:1",raw="【TEST_ONLY 原文】\nnumericInput: []\n登録番号: 000123";
const identity={date,venue,raceKey,raceNumber:1},slot={...identity,predictionText:raw,saveState:"validated",predictionJson:{secret:"TEST_ONLY structured"}},result={...identity,investment:100};
const history=(rawText=raw,kind="reference")=>({...identity,raw:rawText,kind,savedAt:"2026-12-12T00:00:00Z",reasons:[]});
const expected=venue+"｜予想まとめ\n\n■ "+venue+" 1R\n"+raw+"\n\n■Web保存証拠";
function memory(){
 const values=new Map([[sk,JSON.stringify({[raceKey]:slot})],[rk,JSON.stringify({[raceKey]:result})],[ref,JSON.stringify([history(),history("different"),history(raw,"raw-draft")])],["kurari-boat-data-labo-private","sentinel"]]);
 const reads=[],store={getItem:k=>{reads.push(k);return values.get(k)??null;},setItem(){throw Error("write");},removeItem(){throw Error("delete");}};
 return {values,reads,store};
}
const opts=(text=expected,file=new Blob([text]),kind="予想")=>({date,venue,kind,expected:text,file,now:new Date("2026-12-13T02:00:00+09:00")});
test("same race history retained, raw text match never proves full record or authorizes deletion",async()=>{
 const c=memory(),before=[...c.values],p=await verify(c.store,opts());
 assert.equal(p.status,"CHECKED");assert.equal(p.rows.length,5);assert.equal(p.exactTextCount,3);assert.equal(p.protectedCount,5);
 assert(p.rows.every(x=>x.fullRecordEvidence==="NOT_ESTABLISHED"&&x.eligibility==="PROTECTED"));assert.equal(p.deletableCount,0);
 assert(p.rows.some(x=>x.reasons.includes("RAW_DRAFT")));assert.deepEqual([...c.values],before);
 assert(!c.reads.some(x=>x.includes("boat")));assert(!JSON.stringify(p).includes("TEST_ONLY structured"));
});
test("mismatched file yields no original coverage",async()=>{
 const p=await verify(memory().store,opts(expected,new Blob(["bad"])));assert.equal(p.status,"NOT_MATCHED");assert.equal(p.rows.length,0);assert.equal(p.deletableCount,0);
});
test("wrong section, quoted raw, duplicate section and normalized bytes are not proven",async()=>{
 for(const text of ["■ "+venue+" 2R\n"+raw,"■ "+venue+" 1R\ncomment\n"+raw,expected+"\n■ "+venue+" 1R\n"+raw,expected.replace("000123","000124")]){
  const p=await verify(memory().store,opts(text));assert.equal(p.exactTextCount,0);
 }
});
test("result TXT never proves structured result recoverability",async()=>{
 const p=await verify(memory().store,opts(expected,new Blob([expected]),"結果"));
 assert.equal(p.exactTextCount,0);assert.equal(p.deletableCount,0);assert(p.rows.some(r=>r.kind==="result"));
});
test("malformed source is unknown, journal and unassigned preserved",async()=>{
 const c=memory();c.values.set(ref,"broken");c.values.set(jk,"legacy");c.values.set(sk,JSON.stringify({bad:{date:"unknown"}}));
 const p=await verify(c.store,opts());assert.deepEqual(p.unknownAreas,["reference"]);assert.equal(p.unassigned.formal,1);assert(p.journal);assert.equal(p.deletableCount,0);
});
test("observed change while reading file fails closed",async()=>{
 const c=memory(),blob=new Blob([expected]),file={size:blob.size,async arrayBuffer(){c.values.set(ref,"changed");return blob.arrayBuffer();}};
 await assert.rejects(verify(c.store,opts(expected,file)),/Source changed/);
});
test("current operational day and pending state remain protected",async()=>{
 const c=memory();c.values.set(sk,JSON.stringify({[raceKey]:{...slot,saveState:"pending"}}));
 const p=await verify(c.store,{...opts(),now:new Date("2026-12-13T01:59:59+09:00")});
 assert(p.rows.some(r=>r.reasons.includes("ACTIVE_OR_FUTURE")&&r.reasons.includes("PENDING_SAVE")));assert.equal(p.deletableCount,0);
});
