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
