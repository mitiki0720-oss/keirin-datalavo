import assert from "node:assert/strict";
import {test} from "node:test";
import {numericFromMaterial,numericMemoLines,matchNumericComparison,calculateNumericDistribution} from "../src/lib/numericPrediction.ts";
import {slackDeliveryTestApi as api} from "./notify-slack-hits.mjs";
import {reserveNotifications} from "./lib/slack-notification-ledger.mjs";

const date="2099-01-01", raceId="9920990101010001", venue="TEST_ONLY";
const riders=Array.from({length:7},(_,i)=>({carNo:String(i+1),registrationNo:String(i+1).padStart(6,"0"),score:String(80+i),supplementarySource:{name:"kdreams:racedetail",fetchedAt:"2099-01-01T01:00:00Z",url:"https://keirin.kdreams.jp/test/racedetail/"+raceId+"/"}}));
const comp=numericFromMaterial({date,start:"12:00",raceId,riders});
assert.equal(comp.status,"AVAILABLE");
const hit=comp.top[1].combination, miss=calculateNumericDistribution(comp.input).at(-1).combination;
const mk=(p,s,n,patch={})=>{
 const combo=n?hit:miss;
 const buy=p?[combo,...calculateNumericDistribution(comp.input).map(x=>x.combination).filter(x=>x!==combo).slice(0,7)]:[];
 const shadow=s?[combo.split("-").slice(0,2).join("-")]:[];
 const lines=(rows,type)=>rows.length?rows.map((r,i)=>String(i+1).padStart(2,"0")+" | "+type+" | "+r+" | TEST_ONLY"):["なし"];
 const raw=["【"+date+" "+venue+" 1R】","date: "+date,"venue: "+venue,"race: 1R","raceSelectGrade: "+(p?"A":"C"),"purchaseDecision: "+(p?"BUY":"SKIP"),"purchasePoints: "+buy.length,"investmentYen: "+buy.length*100,"【出走表】","TEST_ONLY","【並び】","TEST_ONLY","【展開】","TEST_ONLY","【買い目】",...lines(buy,"3連単"),"【影目】",...lines(shadow,"2車単"),"【設計メモ】","analysisTimeClass: PRE_START","evaluationEligibility: PRE_ELIGIBLE",...numericMemoLines(comp)].join("\n");
 const comparison=matchNumericComparison(raw,comp,"2099-01-01T02:55:00Z");
 assert.equal(comparison.sourceStatus,"MATERIAL_MATCHED");
 const predictionJson={numericComparison:comparison};
 const slot={date,saveState:"validated",predictionText:raw,predictionJson};
 const finish=[...combo.split("-"),...riders.map(r=>r.carNo).filter(c=>!combo.split("-").includes(c))].map((c,i)=>({rank:String(i+1),carNo:c,registrationNo:riders.find(r=>r.carNo===c).registrationNo,status:""}));
 const race={raceNo:1,result:{status:"confirmed",officialResultSource:"KEIRIN.JP",sourceType:"OFFICIAL",reviewSettlementEligible:true,finishOrder:finish,payout3tan:{combination:combo,payout:10000},payout2tan:{combination:combo.split("-").slice(0,2).join("-"),payout:1000}},...patch};
 return {slot,info:{race,date,venueName:venue,venueCode:"99",raceNo:1,raceId}};
};
for(const [p,s,n] of [[true,false,false],[false,true,false],[false,false,true],[true,true,false],[true,false,true],[false,true,true],[true,true,true]])test("three-way "+[p,s,n].join("/"),()=>{
 const {slot,info}=mk(p,s,n);const r=api.resolveSettledResult(slot,info);
 assert.equal(r?.status,"hit");
 assert.equal(r.purchaseMatch,p?"hit":"none");assert.equal(r.shadowMatch,s?"hit":"none");assert.equal(r.numericStatus,n?"hit":"miss");
 assert.equal(r.payout,p?10000:0);assert.equal(r.investment,p?800:0);assert.equal(r.referencePayout,s?1000:0);
 const msg=api.buildSlackHitMessage(r);assert.match(msg,/買い目:/);assert.match(msg,/影目:/);assert.match(msg,/数値予想:/);
 if(n)assert.match(msg,/数値順位 2位/);else assert.doesNotMatch(msg,/数値順位/);
 if(!p&&!s){assert.equal(r.hitSection,"numeric");assert.doesNotMatch(msg,/ticket:/);}
 const first=api.prepareNotificationResult(r),led={version:1,records:{}};
 const reservation=reserveNotifications(led,[first],"test");
 assert.equal(reservation.plan.results.length,1);
 assert.equal(reserveNotifications(reservation.ledger,[first],"test2").plan.results.length,0);
});
test("numeric only not sent for no hit or unverified data",()=>{
 const {slot,info}=mk(false,false,true);
 assert.equal(api.resolveSettledResult({...slot,saveState:"draft"},info),null);
 assert.equal(api.resolveSettledResult({...slot,predictionJson:{}},info),null);
 assert.equal(api.resolveSettledResult(slot,{...info,race:{...info.race,result:{...info.race.result,sourceType:"OTHER"}}}),null);
 assert.equal(api.resolveSettledResult(slot,{...info,race:{...info.race,reviewRefundEvidence:{}}}),null);
 assert.equal(api.resolveSettledResult(slot,{...info,race:{...info.race,result:{...info.race.result,finishOrder:info.race.result.finishOrder.map((r,i)=>i?r:{...r,registrationNo:"999999"})}}}),null);
 const miss=mk(false,false,false);assert.equal(api.resolveSettledResult(miss.slot,miss.info),null);
});
test("old prediction still hits with numeric not recorded",()=>{
 const {slot,info}=mk(true,false,true);
 const raw=slot.predictionText.split("\n").filter(l=>!l.startsWith("numeric")).join("\n");
 const r=api.resolveSettledResult({...slot,predictionText:raw,predictionJson:{}},info);
 assert.equal(r.status,"hit");assert.equal(r.numericStatus,"not-recorded");
 assert.match(api.buildSlackHitMessage(r),/数値予想: 未記録/);
});


 // STEP06-B: a third-place tie with two distinct official payouts.
 function tieFixture(p=true,s=true,n=true) {
  const {slot,info}=mk(p,s,n);
  const result=info.race.result;
  const order=result.finishOrder;
  const first=order.slice(0,3).map(r=>r.carNo).join("-");
  const second=[order[0].carNo,order[1].carNo,order[3].carNo].join("-");
  const exacta=first.split("-").slice(0,2).join("-");
  const finish=order.map((row,i)=>({...row,rank:String(i===3?3:i+1)}));
  const payouts=[
   {betType:"3連単",combination:first,payout:"3470円 (17)"},
   {betType:"3連単",combination:second,payout:"1230円 (7)"},
   {betType:"2車単",combination:exacta,payout:"1420円 (5)"}
  ];
  const race={...info.race,riders,result:{...result,finishOrder:finish,reviewSettlementEligible:false,payout3tan:null,payout2tan:payouts[2]},payouts};
  return {slot,info:{...info,race},first,second,exacta};
 }
 function withPurchase(slot,winning) {
  const fillers=calculateNumericDistribution(comp.input).map(x=>x.combination)
    .filter(x=>!winning.includes(x));
  // Keep exactly eight valid, unique tickets and avoid the other winning order.
  const choices=[...winning,...fillers.filter(x=>!blockedFillers.has(x)).slice(0,8-winning.length)];
  assert.equal(choices.length,8);
  const raw=slot.predictionText.replace(/【買い目】\n[\s\S]*?\n【影目】/,
    "【買い目】\n"+choices.map((c,i)=>String(i+1).padStart(2,"0")+" | 3連単 | "+c+" | TEST_ONLY").join("\n")+"\n【影目】");
  return {...slot,predictionText:raw};
 }
 const blockedFillers=new Set();
 test("STEP06-B: each official tie payout, shadow and numeric independent; stable one-race dedupe",()=>{
  const {slot,info,first,second}=tieFixture();
  blockedFillers.add(first);blockedFillers.add(second);
  for(const [winning,expected] of [[[first,second],4700],[[first],3470],[[second],1230],[[],0]]){
   const saved=withPurchase(slot,winning),before=JSON.stringify({saved,info});
   const r=api.resolveSettledResult(saved,info);
   assert.ok(r);
   assert.equal(r.purchaseMatch,winning.length?"hit":"miss");
   assert.equal(r.payout,expected);assert.equal(r.investment,800);
   assert.equal(r.shadowMatch,"hit");assert.equal(r.referencePayout,1420);
   assert.equal(r.numericStatus,"hit");
   assert.equal(r.numericRank,comp.top.findIndex(t=>[first,second].includes(t.combination))+1);
   assert.equal(r.resultOrder,[first,second].sort().join(" / "));
   assert.equal(r.matchedTickets.filter(t=>t.section==="purchase").length,winning.length);
   assert.equal(JSON.stringify({saved,info}),before);
   const msg=api.buildSlackHitMessage(r);
   assert.ok(msg.includes(first)&&msg.includes(second));
   assert.match(msg,/影目: ◎ 一致/);
   const prepared=api.prepareNotificationResult(r);
   const reordered=api.prepareNotificationResult(api.resolveSettledResult(saved,{...info,race:{...info.race,payouts:[...info.race.payouts].reverse(),result:{...info.race.result,finishOrder:[...info.race.result.finishOrder].reverse()}}}));
   assert.equal(reordered.raceNotificationKey,prepared.raceNotificationKey);
   const initial=reserveNotifications({version:1,records:{}},[prepared,reordered],"tie-test");
   assert.equal(initial.plan.results.length,1);
   assert.equal(reserveNotifications(initial.ledger,[reordered],"tie-retry").plan.results.length,0);
  }
  blockedFillers.clear();
 });
 test("STEP06-B: numeric-only tie with no formal or shadow purchase",()=>{
  const {slot,info}=tieFixture(false,false,true);
  const r=api.resolveSettledResult(slot,info);
  assert.equal(r?.hitSection,"numeric");assert.equal(r.numericStatus,"hit");
  assert.equal(r.investment,0);assert.equal(r.payout,0);
  assert.doesNotMatch(api.buildSlackHitMessage(r),/ticket:/);
 });
 test("STEP06-B: incomplete or conflicting tie remains held; no original mutation",()=>{
  const {slot,info}=tieFixture();
  const race=info.race;
  const cases=[
   {...race,payouts:race.payouts.slice(1)},
   {...race,payouts:[...race.payouts,race.payouts[0]]},
   {...race,payouts:race.payouts.map((r,i)=>i?r:{...r,payout:0})},
   {...race,payouts:race.payouts.map((r,i)=>i?r:{...r,combination:"1-2-3"})},
   {...race,payouts:race.payouts.slice(0,2)},
   {...race,riders:race.riders.slice(1)},
   {...race,riders:[...race.riders.slice(0,-1),race.riders[0]]},
   {...race,riders:race.riders.map((r,i)=>i?r:{...r,registrationNo:"000000"})},
   {...race,riders:race.riders.map((r,i)=>i?r:{...r,registrationNo:race.riders[1].registrationNo})},
   {...race,result:{...race.result,finishOrder:race.result.finishOrder.map((r,i)=>i?r:{...r,registrationNo:"999999"})}},
   {...race,result:{...race.result,sourceType:"OTHER"}},
   {...race,result:{...race.result,reviewSettlementEligible:true}},
   {...race,result:{...race.result,status:"pending"}},
   {...race,reviewSettlementEligible:false},
   {...race,officialResultDisplayOnly:true},
   {...race,officialResultConflict:{status:"pending"}},
   {...race,raceOperationStatus:"cancelled"},
   {...race,reviewRefundEvidence:{}},
   {...race,payouts:[...race.payouts,{betType:"3連単",combination:"返還",payout:"返還"}]}
  ];
  for(const [i,bad] of cases.entries())assert.equal(api.resolveSettledResult(slot,{...info,race:bad}),null,"unsafe result case "+i);
  for(const bad of [
   {...slot,saveState:"draft"},
   {...slot,predictionText:slot.predictionText.replace("PRE_ELIGIBLE","REFERENCE_ONLY")},
   {...slot,predictionText:slot.predictionText.replace("PRE_START","POST_START")}
  ])assert.equal(api.resolveSettledResult(bad,info),null);
 });

test("STEP06-B: existing notification ledger states and venue aliases prevent tie resend",()=>{
 const {slot,info}=tieFixture(false,false,true);
 const result=api.prepareNotificationResult(api.resolveSettledResult(slot,info));
 const keys=[result.raceNotificationKey,`${date}:${venue}:1:slack-hit-race:v1`];
 for(const key of keys)for(const status of ["reserved","sent","uncertain"]){
  const ledger={version:1,records:{[key]:{status,runId:"previous"}}};
  const before=JSON.stringify(ledger);
  const checked=reserveNotifications(ledger,[result],"tie-new");
  assert.equal(checked.plan.results.length,0);
  assert.equal(JSON.stringify(ledger),before);
  assert.deepEqual(checked.ledger,ledger);
 }
 const historical=reserveNotifications({version:1,records:{}},[result],"tie-new",[result]);
 assert.equal(historical.plan.results.length,0);
 assert.equal(historical.ledger.records[result.raceNotificationKey].status,"sent");
});
