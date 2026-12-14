import assert from "node:assert/strict";
import {test} from "node:test";
import {readFile,writeFile,mkdtemp,rm,readdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {verifyReviewOfficialArchive,verifiedArchiveCancellation,archiveReviewOfficialResults,preserveReviewArchiveBeforeRollover} from "./archive-keirin-review-official-results.mjs";
const actual=JSON.parse(await readFile("public/data/review-page/official-results/2026-12-14.generated.json","utf8"));
const actualCancellation=actual.venues.find(v=>v.venueCode==="31").races.find(r=>r.raceNumber===4);
const date="2099-01-01",next="2099-01-02";
const starters=Array.from({length:7},(_,i)=>({carNo:String(i+1),registrationNo:String(i+1).padStart(6,"0"),name:"TEST_"+(i+1),source:"KEIRIN.JP:JSJ006"}));
function fixture(){
 const races=[{raceNumber:1,resultStatus:"confirmed",operationStatus:"finished",finishOrder:starters.map((r,i)=>({...r,rank:String(i+1),status:""})),payout3tan:{combination:"1-2-3",payoutYen:5000},payouts:{trifecta:[{combination:"1-2-3",payoutYen:5000}]}}, {...structuredClone(actualCancellation),raceNumber:2,officialPublicationState:{kind:"cancelled",note:"2レースは中止となりました。"}}];
 const common={schemaVersion:1,date,venueCount:1,raceCount:2,errorCount:0};
 const source={provider:"KEIRIN.JP",endpoint:"/pc/json",fetchCompletedAt:date+"T14:50:00Z",expectedDate:date};
 const venue={date,venueCode:"99",venueName:"TEST_ONLY"};
 return {results:{...common,source:{...source,listType:"JSJ048"},confirmedRaceCount:1,cancelledRaceCount:1,pendingRaceCount:1,partialRaceCount:0,venues:[{...venue,races}]},
 entries:{...common,source:{...source,entryType:"JSJ006"},entryRaceCount:2,missingRaceCount:0,venues:[{...venue,races:races.map(r=>({raceNumber:r.raceNumber,entryStatus:"available",entries:structuredClone(starters)}))}]}};
}
test("actual cancellation is accepted as terminal material, no invented finish; strict negative cases",()=>{
 assert.equal(verifiedArchiveCancellation(actualCancellation),true);
 const {results,entries}=fixture(), before=JSON.stringify({results,entries});
 assert.deepEqual(verifyReviewOfficialArchive(results,entries,date),{raceCount:2,venueCount:1,cancelledCount:1});
 assert.equal(JSON.stringify({results,entries}),before);
 for(const mutate of [r=>r.operationStatus="finished",r=>r.resultStatus="confirmed",r=>r.resultVisible=true,r=>r.officialPublicationState.note="3レースは中止となりました。",r=>r.finishOrder=[starters[0]],r=>r.payouts.trifecta[0].payoutYen=100,r=>r.payouts.trifecta[0].payoutDisplay="不明",r=>delete r.payouts.wide]){
  const bad=structuredClone(results);mutate(bad.venues[0].races[1]);assert.throws(()=>verifyReviewOfficialArchive(bad,entries,date));
 }
 const mismatch=structuredClone(entries);mismatch.venues[0].races[0].entries[0].registrationNo="999999";assert.throws(()=>verifyReviewOfficialArchive(results,mismatch,date));
 const zero=structuredClone(entries);zero.venues[0].races[1].entries[0].registrationNo="000000";assert.throws(()=>verifyReviewOfficialArchive(results,zero,date));
 assert.throws(()=>verifyReviewOfficialArchive({...results,cancelledRaceCount:0},entries,date));
});
test("rollover creates exact old-day archive, never overwrites, isolates incomplete or different snapshots",async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),"review-rollover-"));
 try{
  const {results,entries}=fixture(), resultFile=path.join(dir,"results.json"),entriesFile=path.join(dir,"entries.json"),outputRoot=path.join(dir,"archive"),evidenceRoot=path.join(dir,"unresolved");
  const options={resultFile,entriesFile,outputRoot,evidenceRoot};
  const bytes=JSON.stringify(results,null,2)+"\n";
  await writeFile(resultFile,bytes);await writeFile(entriesFile,JSON.stringify(entries));
  assert.equal((await preserveReviewArchiveBeforeRollover({...options,currentDate:date})).status,"same-day");
  await assert.rejects(preserveReviewArchiveBeforeRollover({...options,currentDate:"2098-12-31"}));
  const a=await preserveReviewArchiveBeforeRollover({...options,currentDate:next});assert.equal(a.status,"created");
  assert.equal(await readFile(a.output,"utf8"),bytes);
  assert.equal((await preserveReviewArchiveBeforeRollover({...options,currentDate:next})).status,"already-preserved");
  const variant=structuredClone(results);variant.venues[0].races[0].payout3tan.payoutYen=9999;
  const changed=JSON.stringify(variant);await writeFile(resultFile,changed);
  await assert.rejects(archiveReviewOfficialResults({...options,date}),/archive conflict/);
  const b=await preserveReviewArchiveBeforeRollover({...options,currentDate:next});
  assert.equal(b.status,"unresolved-evidence-preserved");assert.equal(await readFile(b.output,"utf8"),changed);assert.equal(await readFile(a.output,"utf8"),bytes);
  const pending=structuredClone(results);pending.venues[0].races[0].resultStatus="pending";pending.confirmedRaceCount=0;pending.pendingRaceCount=2;
  await writeFile(resultFile,JSON.stringify(pending));const pendingRoot=path.join(dir,"pending-canonical");
  const c=await preserveReviewArchiveBeforeRollover({...options,currentDate:next,outputRoot:pendingRoot});assert.equal(c.status,"unresolved-evidence-preserved");
  await assert.rejects(readFile(path.join(pendingRoot,date+".generated.json")),/ENOENT/);
  assert.equal(await readFile(c.output,"utf8"),JSON.stringify(pending));assert.equal((await readdir(evidenceRoot)).length,2);
  assert.equal(await readFile(entriesFile,"utf8"),JSON.stringify(entries));
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("workflow archives before overwriting previous source and attempts terminal archive outside cron, stages only new files",async()=>{
 const yaml=await readFile(".github/workflows/update-today-race-data.yml","utf8");
 assert.ok(yaml.indexOf("Preserve prior official results before day rollover")<yaml.indexOf("Update KEIRIN.JP official entries"));
 const step=yaml.slice(yaml.indexOf("      - name: Archive Review official results"),yaml.indexOf("      - name: Report Review official archive failure"));
 assert.match(step,/steps.write_window.outputs.run_update == 'true'/);
 assert.doesNotMatch(step,/github.event.schedule|--require-complete/);
 assert.match(step,/--require-no-errors/);
 assert.match(yaml,/git ls-files --others --exclude-standard/);
 assert.match(yaml,/official-results-unresolved/);
});
