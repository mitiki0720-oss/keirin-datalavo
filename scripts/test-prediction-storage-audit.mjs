import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
const bundle=await build({entryPoints:["src/lib/predictionStorageAudit.ts"],bundle:true,format:"esm",platform:"node",write:false});
const {auditPredictionStorage:audit}=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const day="2026-12-13", S="kurari-data-labo-prediction-slots", A="kurari:prediction-reference-archive:v1", R="kurari-data-labo-prediction-results", D="kurari-data-labo-unsaved-prediction-draft";
function store(values) {const m=new Map(Object.entries(values));return {length:m.size,key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem(){throw Error("WRITE FORBIDDEN")},removeItem(){throw Error("DELETE FORBIDDEN")}}}
test("origin estimate separates namespaces without exposing other values",()=>{
 const values={[S]:JSON.stringify({a:{date:day,predictionText:"秘密",predictionJson:{x:1}}}),"kurari-boat-data-labo-prediction-records":"boat-private","other":"unknown-private"};
 const r=audit(store(values),day);
 assert.equal(r.totalBytes,Object.entries(values).reduce((n,[k,v])=>n+2*(k.length+v.length),0));
 assert.equal(r.rows.length,1);assert.equal(r.rows[0].detail.counts.active,1);
 for(const secret of ["秘密","boat-private","unknown-private"]) assert(!JSON.stringify(r).includes(secret));
 assert(r.rows[0].detail.structuredBytes>0);
});
test("all history is counted; invalid calendar dates are unknown",()=>{
 const r=audit(store({[A]:JSON.stringify([{date:"2026-12-12",raw:"a"},{date:day,raw:"b"},{date:"2026-12-14",raw:"c"},{date:"2026-02-30",raw:"d"},null]),[R]:"{}"}),day);
 assert.deepEqual(r.rows.find(x=>x.key===A).detail.counts,{past:1,active:1,future:1,unknown:2});
});
test("invalid JSON and shapes remain visible, never converted to zero records",()=>{
 const r=audit(store({[S]:"{bad",[A]:"{}"}),day);
 assert.equal(r.rows.find(x=>x.key===S).detail.status,"INVALID_JSON");
 assert.equal(r.rows.find(x=>x.key===A).detail.status,"INVALID_SHAPE");
});
test("pending and session draft are counted without changing originals",()=>{
 const r=audit(store({[S]:JSON.stringify({x:{date:day,saveState:"pending"}}),[D]:JSON.stringify({date:day,text:"未保存"})}),day);
 assert.equal(r.rows.find(x=>x.key===S).detail.pending,1);
 assert.equal(r.rows.find(x=>x.key===D).detail.count,1);
});
test("disappearing key or invalid day fails closed",()=>{
 assert.throws(()=>audit({length:1,key:()=>S,getItem:()=>null},day));
 assert.throws(()=>audit(store({}),"2026-02-30"));
});
