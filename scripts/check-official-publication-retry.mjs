import test from "node:test";
import assert from "node:assert/strict";
import {fetchVenue,validateOfficialResultIdentity} from "./update-keirin-jp-results.mjs";
import {officialResultToTodayRace} from "./lib/official-today-source.mjs";

const date="2099-01-01", venueCode="85", raceNumber=3;
const venue={kaisaiDate:"20990101",naibuKeirinCd:venueCode,keirinjoName:"佐世保",touhyouLivePara:"venue"};
const riders=Array.from({length:9},(_,i)=>({syaban:String(i+1),sensyuRegistNo:String(i+1).padStart(6,"0"),sensyuName:"TEST"+(i+1)}));
const entries={resultCd:0,bKeirinjyoCd:venueCode,sensyuTypeInfo:riders};
const meta={raceNo:"3",encParaR:"race",flgRaceEnd:true,rcvKekka:"0",rcvRefund:"1"};
const header={selKaisai:"20990101",selKjyoCd:venueCode,joName:"佐世保競輪場",selRaceNo:3,flgRaceCancel:false,flgSectionCancel:false,C0201race:[{}, {},meta],C0201racedtl:{C0201sensyu:riders.map(r=>({carNum:r.syaban,numPlayer:r.sensyuRegistNo}))}};
const detail={resultCd:0,C0201data:header};
const index={resultCd:0,C0201data:{...header,C0201race:[meta]}};
const payout=(kumiBan)=>({kumiBan,haraiGaku:"1000",kumiDispFlg:true,ninkiDispFlg:true,ninki:"1"});
const waiting={resultCd:0,tyakujyunDispFlg:false,haraiGakuDispFlg:true,tyakujyunItemSubData:[],haraiGakuSubData:{APartReturnDispFlg:false,WH2HaraiGakuDispItemSubData:[payout("1=2")],WT2HaraiGakuDispItemSubData:[payout("1-2")],SH2HaraiGakuDispItemSubData:[payout("1=2")],ST2HaraiGakuDispItemSubData:[payout("1-2")],RH3HaraiGakuDispItemSubData:[payout("1=2=3")],RT3HaraiGakuDispItemSubData:[payout("1-2-3")],WHaraiGakuDispItemSubData:[payout("1=2")]}};
const broken=structuredClone(waiting);broken.haraiGakuSubData.RT3HaraiGakuDispItemSubData=[];
const confirmed={...waiting,tyakujyunDispFlg:true,tyakujyunItemSubData:riders.map((r,i)=>({...r,tyaku:String(i+1)}))};
const blank={resultCd:0,tyakujyunDispFlg:false,haraiGakuDispFlg:false};
async function run(responses,{wrongIdentity=false}={}) {
 const calls=[],delays=[];let attempt=0;
 const race=(await fetchVenue(venue,{targetDate:date,sleepImpl:async ms=>{delays.push(ms)},fetchImpl:async u=>{
  const type=u.searchParams.get("type"),p=u.searchParams.get("encp");calls.push(type+":"+p);
  if(type==="JSJ001")return structuredClone(p==="venue"?index:detail);
  if(type==="JSJ006"){const e=structuredClone(entries);if(wrongIdentity)e.sensyuTypeInfo[0].sensyuRegistNo="999999";return e;}
  if(type==="JSJ012")return structuredClone(responses[Math.min(attempt++,responses.length-1)]);
  throw Error("unexpected fixture request");
 }})).races[0];
 return {race,calls,delays,attempt};
}
test("unranked payout shape errors identify the exact field without accepting malformed payouts",()=>{
 assert.throws(()=>validateOfficialResultIdentity({raceNumber,date,venueCode,data:broken,entries,detail}),e=>e.message==="OFFICIAL_UNRANKED_PAYOUT_FORMAT_INVALID"&&e.payoutDiagnostic.field==="RT3HaraiGakuDispItemSubData"&&e.payoutDiagnostic.actual===0);
});
test("publication transition is re-read with all 3 APIs and confirmed only after validation",async()=>{
 const r=await run([broken,confirmed]);assert.equal(r.attempt,2);assert.equal(r.race.resultStatus,"confirmed");assert.equal(r.race.finishOrder.length,9);assert.deepEqual(r.calls,["JSJ001:venue","JSJ012:race","JSJ006:race","JSJ001:race","JSJ012:race","JSJ006:race","JSJ001:race"]);assert.equal(r.delays[0],1500);
});
test("valid payouts without finish remain pending and cannot settle",async()=>{
 const r=await run([broken,broken,waiting]);assert.equal(r.attempt,3);assert.deepEqual(r.delays.slice(0,2),[1500,3000]);assert.equal(r.race.resultStatus,"pending");assert.equal(r.race.officialPublicationState.kind,"awaiting-finish");assert.equal(officialResultToTodayRace(r.race,{entries:[]}),null);
});
test("persistent bad shape stops at three attempts and preserves error",async()=>{
 const r=await run([broken]);assert.equal(r.attempt,3);assert.equal(r.race.resultStatus,"error");assert.equal(r.race.error,"OFFICIAL_UNRANKED_PAYOUT_FORMAT_INVALID");assert.equal(r.race.payout3tan,null);
});
test("wrong identity is not retried or accepted",async()=>{
 const r=await run([broken,confirmed],{wrongIdentity:true});assert.equal(r.attempt,1);assert.equal(r.race.resultStatus,"error");assert.match(r.race.error,/IDENTITY/);
});
test("blank response cannot erase observed payout publication",async()=>{
 const r=await run([broken,blank]);assert.equal(r.attempt,2);assert.equal(r.race.resultStatus,"error");assert.equal(r.race.error,"OFFICIAL_PUBLICATION_RETRY_REGRESSION");
});
test("already-valid published result incurs no extra calls",async()=>{
 const r=await run([confirmed]);assert.equal(r.attempt,1);assert.equal(r.race.resultStatus,"confirmed");
});

test("9-car same-bracket payouts 4=4 and 4-4 (observed in Sasebo 3R confirmed feed) are valid before finish publication",async()=>{
 const c=structuredClone(waiting);
 c.haraiGakuSubData.WH2HaraiGakuDispItemSubData=[payout("4=4")];
 c.haraiGakuSubData.WT2HaraiGakuDispItemSubData=[payout("4-4")];
 assert.equal(validateOfficialResultIdentity({raceNumber,date,venueCode,data:c,entries,detail}).kind,"awaiting-finish");
 const r=await run([c]);assert.equal(r.attempt,1);assert.equal(r.race.resultStatus,"pending");
 assert.equal(r.race.payouts.bracketQuinella[0].combination,"4=4");
 assert.equal(r.race.payouts.bracketExacta[0].combination,"4-4");
 assert.equal(officialResultToTodayRace(r.race,{entries:[]}),null);
});
for(const [key,combination] of [
 ["WH2HaraiGakuDispItemSubData","1=1"],["WT2HaraiGakuDispItemSubData","3-3"],
 ["WH2HaraiGakuDispItemSubData","7=7"],["SH2HaraiGakuDispItemSubData","4=4"],
 ["ST2HaraiGakuDispItemSubData","4-4"],["RH3HaraiGakuDispItemSubData","4=4=5"],
 ["RT3HaraiGakuDispItemSubData","4-4-5"],["WHaraiGakuDispItemSubData","4=4"]
])test("still rejects invalid repeated component "+key+" "+combination,()=>{
 const c=structuredClone(waiting);c.haraiGakuSubData[key]=[payout(combination)];
 assert.throws(()=>validateOfficialResultIdentity({raceNumber,date,venueCode,data:c,entries,detail}),e=>e.message==="OFFICIAL_UNRANKED_PAYOUT_FORMAT_INVALID"&&e.payoutDiagnostic.field===key+"[0].kumiBan");
});
test("same bracket exception requires a verified complete nine-car roster",()=>{
 const c=structuredClone(waiting);c.haraiGakuSubData.WH2HaraiGakuDispItemSubData=[payout("4=4")];
 const e=structuredClone(entries),d=structuredClone(detail);e.sensyuTypeInfo.pop();d.C0201data.C0201racedtl.C0201sensyu.pop();
 assert.throws(()=>validateOfficialResultIdentity({raceNumber,date,venueCode,data:c,entries:e,detail:d}),/OFFICIAL_UNRANKED_PAYOUT_FORMAT_INVALID/);
});
