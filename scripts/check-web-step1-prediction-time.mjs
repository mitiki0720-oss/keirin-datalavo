import assert from "node:assert/strict";
import {test} from "node:test";
import {build} from "esbuild";
import {readFile} from "node:fs/promises";

globalThis.__TEST_ONLY_GLOB__=()=>({});
const bundle=await build({stdin:{contents:'export {buildPredictionExportText,buildPredictionBatchExportText,buildPredictionOddsExport,MISSING_PREDICTION_VENUE_SUMMARY} from "./src/pages/PageImplementations"; export {validateKeirinPredictionSave} from "./src/lib/keirinPredictionCanonicalFormat"; export {classifyPredictionSaveRoute} from "./src/lib/predictionSaveRouting"; export {planPredictionWrite} from "./src/lib/predictionArchiveRouting";',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"node",format:"esm",write:false,define:{"import.meta.env.BASE_URL":'"/"',"import.meta.env.DEV":"false","import.meta.glob":"__TEST_ONLY_GLOB__"}});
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
 assert.match(text,/cache: reused finalized race/);
 assert.match(text,/終了状態だけではRESULT_KNOWNとしない/);
 assert.match(text,/実際の着順・成立組・払戻等を知った場合は新規参考組番も生成しない/);
 assert.match(text,/projectRuleVersion: v1\.3/);
 assert.match(text,/P01～P26/);
 assert.doesNotMatch(text,/projectRuleVersion: v1\.2|\{会場名\}/);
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

test("v1.3 current route and v1.2 compatibility",()=>{const txt=raw("PRE_START").replace("evaluationEligibility: REFERENCE_ONLY","evaluationEligibility: PRE_ELIGIBLE").replace("predictionStatus: HOLD","predictionStatus: READY");const ctx={timing:"BEFORE_CUTOFF",resultKnown:false,cancelled:false};for(const version of ["v1.2","v1.3"]){const s=txt.replace("projectRuleVersion: v1.2","projectRuleVersion: "+version);assert.equal(api.classifyPredictionSaveRoute(s,target,ctx).route,"FORMAL_SLOT");assert.equal(api.classifyPredictionSaveRoute(s.replace("【設計メモ】","【設計メモ】\n【追加見出し】"),target,ctx).route,"INVALID");}assert.equal(api.classifyPredictionSaveRoute(txt.replace("projectRuleVersion: v1.2","projectRuleVersion: v1.4"),target,ctx).route,"INVALID");});

test("published cutoff strictly gates odds, no inferred time",()=>{
 const url="https://keirin.kdreams.jp/test/racedetail/9920990101010001/?pageType=odds&kakeshikiType=3rentan";
 const schedule={source:"KEIRIN.JP:JSJ001/JSJ006",sourceUrl:"https://keirin.jp/pc/json?type=JSJ048",sourceFetchedAt:"2099-01-01T01:00:00Z",scheduledStartJst:date+"T12:00:00+09:00",deadlineJst:date+"T11:57:00+09:00"};
 const make=(fetchedAt,sched)=>{const obs={date,venueCode:"99",raceNo:1,provider:"kdreams",fetchedAt,sourceUrl:url};return {...race,officialSchedule:sched,oddsObservation:obs,oddsAcquisition:{...obs,status:"odds-verified",httpAttempted:true,requestedAt:"2099-01-01T02:50:00Z"},oddsTrifecta:[{combination:"1-2-3",odds:12.5,source:"kdreams"}]};};
 const get=(time,sched)=>api.buildPredictionOddsExport(make(time,sched),date,"99");
 assert.match(get("2099-01-01T02:56:59Z",schedule),/oddsQuality: PARTIAL_PRE/);
 for(const time of ["2099-01-01T02:57:00Z","2099-01-01T02:59:59Z","2099-01-01T03:00:00Z"]){const out=get(time,schedule);assert.match(out,/ASOF_UNVERIFIED/);assert.match(out,/AT_OR_AFTER_PUBLISHED_DEADLINE/);assert.doesNotMatch(out,/1-2-3=12.5/);}
 assert.match(get("2099-01-01T02:56:59Z",undefined),/PUBLISHED_DEADLINE_UNVERIFIED/);
});

test("primary save never starts automatic TXT download; manual raw export stays separate",async()=>{
 const source=await readFile("src/pages/PageImplementations.tsx","utf8");
 const save=source.slice(source.indexOf("const handlePredictionSlotSave ="),source.indexOf("const handlePredictionSlotClear ="));
 const manual=source.slice(source.indexOf("const handlePredictionRawArchive ="),source.indexOf("const handlePredictionSlotSave ="));
 assert.match(save,/commitOfficialPaperPlan/);
 assert.match(save,/saveValidatedPredictionSlot/);
 assert.match(save,/outcome.action === "archive"/);
 assert.match(save,/正式保存していません/);
 assert.doesNotMatch(save,/downloadPredictionArchive\(|downloadTextFile\(|\.click\(/);
 assert.match(manual,/downloadPredictionArchive\(/);
 assert.doesNotMatch(source,/判定・保存／別TXT/);
});
