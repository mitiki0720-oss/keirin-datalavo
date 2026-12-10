import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";

globalThis.__TEST_ONLY_GLOB__=()=>({});
const bundle=await build({stdin:{contents:'export {buildPredictionExportText,buildPredictionBatchExportText,MISSING_PREDICTION_VENUE_SUMMARY} from "./src/pages/PageImplementations"; export {validateKeirinPredictionSave} from "./src/lib/keirinPredictionCanonicalFormat"; export {classifyPredictionSaveRoute} from "./src/lib/predictionSaveRouting"; export {planPredictionWrite} from "./src/lib/predictionArchiveRouting";',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"node",format:"esm",write:false,define:{"import.meta.env.BASE_URL":'"/"',"import.meta.env.DEV":"false","import.meta.glob":"__TEST_ONLY_GLOB__"}});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const date="2099-01-01",venueName="TEST_ONLY";
const riders=Array.from({length:7},(_,i)=>({carNo:String(i+1),name:"TEST_ONLY_"+(i+1),registrationNo:String(i+1).padStart(6,"0"),score:"90"}));
const race={raceNo:1,time:"12:00",riders},venue={venue:venueName,venueCode:"99",races:[race,{...race,raceNo:2,time:"12:30"}]},feed={date,venues:[venue]};
const opts={venueSummary:api.MISSING_PREDICTION_VENUE_SUMMARY,weather:null,weatherFallbackText:"未取得",memo:"",riderBasicText:"",recentPerformanceText:"",recentRaceText:"",matchupText:"",trackAffinityText:"",dataAnalysisText:"",oddsText:""};
function verifyPrompt(text){
 assert.match(text,/予想実行依頼｜WEB改善 STEP1/);
 assert.match(text,/締切・発走・結果確定を理由に対象Rを省略したり、分析を中止したりしない/);
 assert.match(text,/締切後・発走後・結果確定後/);
 assert.match(text,/Kドリームス掲載値を優先/);
 assert.match(text,/1n4iw7orNxBa9kZd-O4NzCw8U4tPkzjFj4HJNhT3hQis/);
 assert.match(text,/evaluationEligibility: REFERENCE_ONLY/);
 assert.match(text,/purchaseFinalizedAt: null/);
 assert.match(text,/INDEX: RESEARCH_ONLY_NOT_USED/);
 assert.match(text,/適格な事前資料/);
 assert.doesNotMatch(text,/結果既知なら新規候補を作らず|結果既知・適格な事前資料なし|結果既知・適格資料なし/);
}
test("single-race prompt has direct action and reference policy",()=>{const s=api.buildPredictionExportText({date,feed,venue,race,gradeLabel:"F2",...opts});verifyPrompt(s);assert.match(s,/必須対象R: 1R/);assert.match(s,/TEST_ONLY_1/);});
test("batch prompt same policy; target set preserved",()=>{const s=api.buildPredictionBatchExportText({predictionFeed:feed,selectedPredictionMaterialVenue:venue,selectedPredictionMaterialRace:race,predictionBatchRange:"all",selectedVenueSummary:opts.venueSummary,selectedVenueGradeLabel:"F2",selectedWeather:null,selectedWeatherFallbackText:"未取得",weatherByRace:{},weatherStatusByRace:{},predictionRegistrationIdentityCandidates:[]});verifyPrompt(s.text);assert.equal(s.raceCount,2);assert.match(s.text,/必須対象R: 1R, 2R/);});
const target={date,venue:venueName,raceNumber:1};
function raw(phase="POST_START_REFERENCE",opts={}){
 const cancel=opts.cancel??false;
 return ["【"+date+" "+venueName+" 1R】","date: "+date,"venue: "+venueName,"race: 1R","raceSelectGrade: C","purchaseDecision: SKIP","purchasePoints: 0","investmentYen: 0","【出走表】","TEST_ONLY","【並び】","TEST_ONLY","【展開】","TEST_ONLY","【買い目】","なし","【影目】",opts.shadow?"01 | 3連単 | 1-2-3 | 影":"なし","【設計メモ】","projectRuleVersion: v1.2","analysisStatus: "+(cancel?"CANCELLED":"PARTIAL"),"analysisTimeClass: "+phase,"evaluationEligibility: "+(cancel?"EXCLUDED":"REFERENCE_ONLY"),"analysisGrade: C","DB_ACCESS: DB_PARTIAL","oddsQuality: ASOF_UNVERIFIED","weatherApplicability: UNKNOWN","predictionStatus: HOLD","candidateCount: "+(opts.shadow?1:0),"reasonCodes: TEST_ONLY","purchaseFinalizedAt: null",...(cancel?[]:["■参考分析（購入・正式成績対象外）","本線候補（非購入・人工検査）：1-2-3、別展開候補：2-1-3"])].join("\n");
}
for(const [name,phase,context] of [["cutoff","POST_START_REFERENCE",{timing:"AT_OR_AFTER_CUTOFF",resultKnown:false,cancelled:false}],["started","POST_START_REFERENCE",{timing:"AT_OR_AFTER_CUTOFF",resultKnown:false,cancelled:false}],["known result","RESULT_KNOWN",{timing:"AT_OR_AFTER_CUTOFF",resultKnown:true,cancelled:false}],["unknown","TIME_UNKNOWN",{timing:"UNKNOWN",resultKnown:false,cancelled:false}]]){
 test("reference not counted as tickets: "+name,()=>{const txt=raw(phase),p=api.validateKeirinPredictionSave(txt,target);assert.equal(p.isValid,true,p.errors.join(";"));assert.equal(p.purchaseTickets.length,0);assert.equal(p.shadowTickets.length,0);assert.equal(api.classifyPredictionSaveRoute(txt,target,context).route,"REFERENCE_ARCHIVE");const plan=api.planPredictionWrite(txt,target,context,{storageReadable:true,existingOriginal:true,exactOriginal:false,independentlyReviewed:true});assert.equal(plan.action,"archive");assert.equal(plan.kind,"reference");});
}
test("contaminated formal shadow row remains rejected",()=>{assert.equal(api.classifyPredictionSaveRoute(raw("RESULT_KNOWN",{shadow:true}),target,{timing:"AT_OR_AFTER_CUTOFF",resultKnown:true,cancelled:false}).route,"INVALID");});
test("cancelled remains excluded",()=>{assert.equal(api.classifyPredictionSaveRoute(raw("RESULT_KNOWN",{cancel:true}),target,{timing:"AT_OR_AFTER_CUTOFF",resultKnown:true,cancelled:true}).route,"EXCLUDED_ARCHIVE");});
