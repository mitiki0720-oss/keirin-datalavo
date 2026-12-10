import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import { inspectIndex08ReviewBaseline, projectIndex08EmptyDetails, INDEX08_DETAIL_DIMENSIONS, INDEX08_REVIEW_MODELS, INDEX08_GRADE_GROUPS, INDEX08_HISTORY_GROUPS } from "../src/lib/index08ReviewBaseline.ts";
const raw=JSON.parse(fs.readFileSync("public/data/index08-research/review-baseline.json","utf8"));
const good=inspectIndex08ReviewBaseline(raw);
for(const dimension of INDEX08_DETAIL_DIMENSIONS) for(const model of INDEX08_REVIEW_MODELS) test("empty projection "+dimension+" "+model,()=>{
 const v=projectIndex08EmptyDetails(good,dimension,model);
 assert.equal(v.status,"baseline");assert.equal(v.model,model);assert.equal(v.dimension,dimension);assert.equal(v.validR,0);assert.equal(v.days,0);
 assert.equal(v.targetR,null);assert.equal(v.holdR,null);assert.equal(v.holdRate,null);assert.equal(v.excludedR,null);assert.equal(v.adoptionAllowed,false);assert.equal(v.cohortLedgerConnected,false);assert.deepEqual(v.registeredRaceRows,[]);
 assert.deepEqual(v.rows.map(r=>r.label),dimension==="grade"?INDEX08_GRADE_GROUPS:dimension==="history"?INDEX08_HISTORY_GROUPS:[]);
 for(const r of v.rows){assert.equal(r.validR,0);assert.equal(r.days,0);for(const k of ["targetR","holdR","holdRate","excludedR","jointLogLoss","jointBrier","winnerLogLoss","jointTop1"])assert.equal(r[k],null);}
});
for(const status of ["loading","invalid","unavailable"]) for(const dimension of INDEX08_DETAIL_DIMENSIONS) test("unknown is not zero "+status+" "+dimension,()=>{
 const v=projectIndex08EmptyDetails({status},dimension,"STAGE_WIN1");
 assert.equal(v.status,status);assert.equal(v.validR,null);assert.equal(v.days,null);assert.equal(v.targetR,null);assert.equal(v.holdR,null);assert.equal(v.holdRate,null);assert.deepEqual(v.registeredRaceRows,[]);
 for(const r of v.rows){assert.equal(r.validR,null);assert.equal(r.days,null);assert.equal(r.jointLogLoss,null);}
});
for(const patch of [{forwardValidR:1},{recordedDays:20},{formalAdoptions:1},{metrics:{jointLogLoss:0}},{version:"KI-0.5-PILOT-FROZEN-20261207"},{races:[{rKey:"TEST_ONLY"}]}]) test("reject unapproved detail input "+JSON.stringify(patch),()=>{
 const v=projectIndex08EmptyDetails({status:"baseline",data:{...raw,...patch}},"grade","STAGE_WIN1");assert.equal(v.status,"invalid");assert.equal(v.validR,null);assert(v.rows.every(r=>r.validR===null));assert.deepEqual(v.registeredRaceRows,[]);
});
test("unknown selector rejected",()=>{assert.throws(()=>projectIndex08EmptyDetails(good,"other","STAGE_WIN1"));assert.throws(()=>projectIndex08EmptyDetails(good,"race","other"));});
test("fixed grade target",()=>assert.deepEqual(projectIndex08EmptyDetails(good,"grade","STAGE_WIN1").gradeTarget,{races:40,days:10}));
