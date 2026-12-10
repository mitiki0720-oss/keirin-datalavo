import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
import {readFile} from "node:fs/promises";
globalThis.__TEST_ONLY_GLOB__=()=>({});
const bundle=await build({stdin:{contents:'export * from "./src/lib/numericPrediction";export {validateKeirinPredictionSave} from "./src/lib/keirinPredictionCanonicalFormat";export {classifyPredictionSaveRoute} from "./src/lib/predictionSaveRouting";export {buildPredictionExportText,buildPredictionBatchExportText,MISSING_PREDICTION_VENUE_SUMMARY,parsePredictionTextToStructuredPrediction,saveValidatedPredictionSlot} from "./src/pages/PageImplementations";export {PREDICTION_SLOT_STORAGE_KEY,PREDICTION_RESULT_STORAGE_KEY} from "./src/lib/predictionSlotSave";',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"node",format:"esm",write:false,define:{"import.meta.env.BASE_URL":'"/"',"import.meta.env.DEV":"false","import.meta.glob":"__TEST_ONLY_GLOB__"}});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const date="2099-01-01",venueName="TEST_ONLY",raceId="9920990101010001";
const source={name:"kdreams:racedetail",fetchedAt:"2099-01-01T01:00:00Z",url:"https://keirin.kdreams.jp/test/racedetail/"+raceId+"/"};
const riders=Array.from({length:7},(_,i)=>({carNo:String(i+1),name:"TEST_ONLY_"+(i+1),registrationNo:String(i+1).padStart(6,"0"),score:String(80+i),totalScore:String(80+i),supplementarySource:source}));
const make=(r=riders,patch={})=>api.numericFromMaterial({date,start:"12:00",raceId,riders:r,...patch});
const ready=make();
test("DB coefficient and scope",()=>{assert.equal(api.NUMERIC_BETA,0.2136018419562041);assert.equal(ready.status,"AVAILABLE");assert.equal(ready.top.length,10);assert.equal(ready.method,"PL_SCORE_DB_20261207");});
for(const n of [7,9])test("distribution "+n+" cars, normalization and independent enumeration",()=>{
 const rr=Array.from({length:n},(_,i)=>({carNo:String(i+1),registrationNo:String(i+1).padStart(6,"0"),score:40+90*i/(n-1),sourceFetchedAt:source.fetchedAt,sourceUrl:source.url}));
 const d=api.calculateNumericDistribution(rr);assert.equal(d.length,n*(n-1)*(n-2));assert.equal(new Set(d.map(x=>x.combination)).size,d.length);
 assert(Math.abs(d.reduce((s,x)=>s+x.probability,0)-1)<1e-12);
 for(const x of d){
  const ids=x.combination.split("-").map(Number);let remaining=rr.map(r=>({id:Number(r.carNo),w:Math.exp(api.NUMERIC_BETA*r.score)})),p=1;
  for(const id of ids){const sum=remaining.reduce((s,r)=>s+r.w,0);p*=remaining.find(r=>r.id===id).w/sum;remaining=remaining.filter(r=>r.id!==id);}
  assert(Math.abs(p-x.probability)<1e-12);
 }
 const equal=api.calculateNumericDistribution(rr.map(x=>({...x,score:90})));assert(equal.every(x=>Math.abs(x.probability-1/d.length)<1e-14));
 assert.deepEqual(api.calculateNumericDistribution([...rr].reverse()),d);
});
for(const [label,r,patch] of [
 ["short roster",riders.slice(0,6),{}],["score missing",riders.map((x,i)=>i?x:{...x,score:"",totalScore:""}),{}],["conflicting score",riders.map((x,i)=>i?x:{...x,score:"99"}),{}],
 ["id duplicate",riders.map((x,i)=>i?x:{...x,registrationNo:"000002"}),{}],["car duplicate",riders.map((x,i)=>i?x:{...x,carNo:"2"}),{}],
 ["post-start score",riders.map(x=>({...x,supplementarySource:{...source,fetchedAt:"2099-01-01T03:00:00Z"}})),{}],
 ["unknown score timestamp",riders.map(x=>({...x,supplementarySource:undefined})),{}],["wrong race source",riders,{raceId:"9920990101010002"}],["cancelled",riders,{cancelled:true}]
])test(label,()=>assert.equal(make(r,patch).status,"UNAVAILABLE"));
const target={date,venue:venueName,raceNumber:1},ctx={timing:"BEFORE_CUTOFF",resultKnown:false,cancelled:false};
function raw(lines=[],phase="PRE_START"){
 const reference=phase!=="PRE_START";
 return ["【"+date+" "+venueName+" 1R】","date: "+date,"venue: "+venueName,"race: 1R","raceSelectGrade: C","purchaseDecision: SKIP","purchasePoints: 0","investmentYen: 0","【出走表】","TEST_ONLY","【並び】","TEST_ONLY","【展開】","TEST_ONLY","【買い目】","なし","【影目】","なし","【設計メモ】","projectRuleVersion: v1.2","analysisStatus: COMPLETE","analysisTimeClass: "+phase,"evaluationEligibility: "+(reference?"REFERENCE_ONLY":"PRE_ELIGIBLE"),"analysisGrade: C","DB_ACCESS: DB_READ_OK","oddsQuality: UNAVAILABLE","weatherApplicability: UNKNOWN","predictionStatus: "+(reference?"HOLD":"READY"),"candidateCount: 0","reasonCodes: TEST_ONLY",...lines].join("\n");
}
const lines=api.numericMemoLines(ready),txt=raw(lines);
test("legacy unchanged",()=>{assert.equal(api.parseNumericComparison(raw()).comparison,undefined);assert(api.validateKeirinPredictionSave(raw(),target).isValid);});
test("numeric codec and existing ticket separation",()=>{
 const p=api.validateKeirinPredictionSave(txt,target);assert(p.isValid,p.errors.join(";"));assert.equal(p.purchaseTickets.length,0);assert.equal(p.shadowTickets.length,0);
 const j=api.parsePredictionTextToStructuredPrediction(txt,p);assert.equal(j.tickets.length,0);assert.equal(j.betPlan.declaredInvestmentYen,0);assert.equal(j.numericComparison.top.length,10);assert.equal(j.numericComparison.sourceStatus,"MATERIAL_DECLARED");
 assert.equal(api.classifyPredictionSaveRoute(txt,target,ctx).route,"FORMAL_SLOT");
});
test("same comparison can remain reference archive after result",()=>{assert.equal(api.classifyPredictionSaveRoute(raw(lines,"RESULT_KNOWN"),target,{...ctx,resultKnown:true,timing:"AT_OR_AFTER_CUTOFF"}).route,"REFERENCE_ARCHIVE");});
test("changed probability, duplicate metadata and invalid JSON rejected",()=>{
 for(const l of [lines.map(x=>x.startsWith("numericTop:")?x.replace(/"probability":[\d.]+/,'"probability":0.9'):x),[...lines,lines[0]],lines.map(x=>x.startsWith("numericInput:")?"numericInput: {}":x)])assert.equal(api.validateKeirinPredictionSave(raw(l),target).isValid,false);
});
test("material match and cutoff check",()=>{
 const cutoff="2099-01-01T02:55:00Z";
 assert.equal(api.matchNumericComparison(txt,ready,cutoff).sourceStatus,"MATERIAL_MATCHED");
 assert.equal(api.matchNumericComparison(txt,ready,"2099-01-01T01:00:00Z").reason,"CUTOFF_ASOF_UNVERIFIED");
 assert.equal(api.matchNumericComparison(txt,make(riders.map(x=>({...x,score:"90",totalScore:"90"}))),cutoff).reason,"MATERIAL_MISMATCH");
});
test("structured slot save independent of numeric result; legacy records remain readable",()=>{
 const map=new Map(), storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
 const input={...target,raceKey:"TEST_ONLY",raceId,predictionText:txt,savedAt:"2099-01-01T01:01:00Z"};
 const match=api.matchNumericComparison(txt,ready,"2099-01-01T02:55:00Z");
 const s=api.saveValidatedPredictionSlot(storage,input,match);assert.equal(s.status,"saved");
 const row=JSON.parse(map.get(api.PREDICTION_SLOT_STORAGE_KEY)).TEST_ONLY;
 assert.equal(row.predictionJson.numericComparison.sourceStatus,"MATERIAL_MATCHED");assert.equal(row.predictionJson.tickets.length,0);assert.equal(row.predictionJson.betPlan.declaredInvestmentYen,0);
 assert.equal(map.has(api.PREDICTION_RESULT_STORAGE_KEY),false);
 const map2=new Map(),storage2={getItem:k=>map2.get(k)??null,setItem:(k,v)=>map2.set(k,v),removeItem:k=>map2.delete(k)};
 assert.equal(api.saveValidatedPredictionSlot(storage2,input).status,"saved");
 assert.equal(JSON.parse(map2.get(api.PREDICTION_SLOT_STORAGE_KEY)).TEST_ONLY.predictionJson.numericComparison.reason,"MATERIAL_NOT_MATCHED");
});
const race={raceNo:1,time:"12:00",riders,raceId},venue={venue:venueName,venueCode:"99",raceIds:[raceId],races:[race]},feed={date,venues:[venue]};
const opts={venueSummary:api.MISSING_PREDICTION_VENUE_SUMMARY,weather:null,weatherFallbackText:"未取得",memo:"",riderBasicText:"",recentPerformanceText:"",recentRaceText:"",matchupText:"",trackAffinityText:"",dataAnalysisText:"",oddsText:""};
test("single and batch material include independently calculated numeric lines",()=>{
 const s=api.buildPredictionExportText({date,feed,venue,race,gradeLabel:"F2",...opts});
 assert.match(s,/\[N\. 数値比較素材\]/);assert(s.includes(lines[2]));assert(s.includes(lines[3]));
 const b=api.buildPredictionBatchExportText({predictionFeed:feed,selectedPredictionMaterialVenue:venue,selectedPredictionMaterialRace:race,predictionBatchRange:"all",selectedVenueSummary:opts.venueSummary,selectedVenueGradeLabel:"F2",selectedWeather:null,selectedWeatherFallbackText:"未取得",weatherByRace:{},weatherStatusByRace:{},predictionRegistrationIdentityCandidates:[]});
 assert(b.text.includes(lines[2]));assert(b.text.includes(lines[3]));assert.match(b.text,/第3方式：数値比較/);
});
test("saved feed material coverage, counts only; no actual forecasts printed",async()=>{
 const feed=JSON.parse(await readFile("public/data/races/today.generated.json","utf8"));const statuses={};
 for(const venue of feed.venues)for(const race of venue.races){
  const id=String(race.raceId??venue.raceIds?.[race.raceNo-1]??"");
  const result=api.numericFromMaterial({date:feed.date,start:race.time,raceId:id,riders:race.riders??[],cancelled:race.raceOperationStatus==="cancelled"});
  const key=result.status==="AVAILABLE"?"AVAILABLE":result.reason;statuses[key]=(statuses[key]??0)+1;
 }
 console.log(JSON.stringify({savedFeedDate:feed.date,scope:"saved material structural coverage only, no actual forecasts logged",statuses}));assert(Object.values(statuses).reduce((a,b)=>a+b,0)>0);
});
