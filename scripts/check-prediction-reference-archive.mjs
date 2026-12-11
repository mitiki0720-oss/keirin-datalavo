import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
const bundle=await build({stdin:{contents:'export * from "./src/lib/predictionReferenceArchive"; export * from "./src/lib/predictionSaveRouting"; export { validateKeirinPredictionSave } from "./src/lib/keirinPredictionCanonicalFormat"; export { PREDICTION_SLOT_STORAGE_KEY,PREDICTION_RESULT_STORAGE_KEY } from "./src/lib/predictionSlotSave";',resolveDir:process.cwd(),loader:"ts"},bundle:true,platform:"node",format:"esm",write:false});
const api=await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const target={date:"2099-01-01",venue:"TEST_ONLY",raceNumber:1};
const raw=["【2099-01-01 TEST_ONLY 1R】","date: 2099-01-01","venue: TEST_ONLY","race: 1R","raceSelectGrade: C","purchaseDecision: SKIP","purchasePoints: 0","investmentYen: 0","【出走表】","TEST_ONLY","【並び】","TEST_ONLY","【展開】","■参考分析（購入・正式成績対象外）","参考本線候補: 1-2-3、2-1-3","参考別展開候補: 3-2-1","TEST_ONLY","【買い目】","なし","【影目】","なし","【設計メモ】","projectRuleVersion: v1.3","analysisStatus: PARTIAL","analysisTimeClass: POST_START_REFERENCE","evaluationEligibility: REFERENCE_ONLY","analysisGrade: B","DB_ACCESS: DB_PARTIAL","oddsQuality: VERIFIED_PRE","weatherApplicability: OUTDOOR","predictionStatus: HOLD","candidateCount: 0","shadowPoints: 0","reasonCodes: HOLD_STARTED","purchaseFinalizedAt: null"].join("\n");
const record={...target,raceKey:"TEST_ONLY",raw,kind:"reference",savedAt:"2099-01-01T03:10:00.000Z",reasons:["NOT_FORMAL_STATISTICS","FORMAL_HOLD_COMPAT"]};
const after={timing:"AT_OR_AFTER_CUTOFF",resultKnown:false,cancelled:false};
const mock=(initial={})=>{const map=new Map(Object.entries(initial));return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),map};};
test("reference text is a valid HOLD, not a formal ticket or formal slot",()=>{
 const parsed=api.validateKeirinPredictionSave(raw,target);
 assert.equal(parsed.isValid,true,parsed.errors.join(";"));
 assert.equal(parsed.purchaseTickets.length,0);assert.equal(parsed.shadowTickets.length,0);
 assert.equal(api.classifyPredictionSaveRoute(raw,target,after).route,"REFERENCE_ARCHIVE");
 assert.deepEqual(api.parsePredictionReferenceCandidates(raw),{main:["1-2-3","2-1-3"],alternate:["3-2-1"]});
});
test("separate archive roundtrip preserves raw CRLF and existing formal slots/results byte for byte",()=>{
 const storage=mock({[api.PREDICTION_SLOT_STORAGE_KEY]:"formal-sentinel",[api.PREDICTION_RESULT_STORAGE_KEY]:"result-sentinel"});
 const original={...record,raw:raw.replaceAll("\n","\r\n")};
 assert.equal(api.appendPredictionReferenceArchive(storage,original),"saved");
 assert.deepEqual(api.readPredictionReferenceArchive(storage),[original]);
 assert.equal(api.appendPredictionReferenceArchive(storage,original),"unchanged");
 assert.equal(api.appendPredictionReferenceArchive(storage,{...original,raw:original.raw+"\nTEST_SECOND_VERSION"}),"saved");
 assert.equal(api.readPredictionReferenceArchive(storage).length,2);
 assert.equal(storage.getItem(api.PREDICTION_SLOT_STORAGE_KEY),"formal-sentinel");
 assert.equal(storage.getItem(api.PREDICTION_RESULT_STORAGE_KEY),"result-sentinel");
});
test("bad storage, rejected writes and invalid identity do not report success",()=>{
 const bad=mock({[api.PREDICTION_REFERENCE_ARCHIVE_KEY]:"{broken"});
 assert.equal(api.appendPredictionReferenceArchive(bad,record),"blocked");
 assert.equal(bad.getItem(api.PREDICTION_REFERENCE_ARCHIVE_KEY),"{broken");
 assert.equal(api.appendPredictionReferenceArchive({getItem:()=>null,setItem:()=>{throw Error("quota");}},record),"blocked");
 assert.equal(api.appendPredictionReferenceArchive({getItem:()=>null,setItem:()=>{}},record),"blocked");
 assert.equal(api.appendPredictionReferenceArchive(mock(),{...record,raceNumber:0}),"blocked");
});
test("never infer new reference candidates from result-known, excluded, unknown or ordinary text",()=>{
 for(const v of [
   raw.replace("POST_START_REFERENCE","RESULT_KNOWN"),
   raw.replace("POST_START_REFERENCE","TIME_UNKNOWN"),
   raw.replace("REFERENCE_ONLY","PRE_ELIGIBLE"),
   raw.replace("REFERENCE_ONLY","EXCLUDED"),
   raw.replace("PARTIAL","CANCELLED"),
   raw.replace("■参考分析（購入・正式成績対象外）","■別の章"),
   raw.replace("参考本線候補: 1-2-3、2-1-3","参考本線候補: 1-2-3、3-2-1"),
 ])assert.deepEqual(api.parsePredictionReferenceCandidates(v),{main:[],alternate:[]});
});
test("archived pre-cutoff claimed original stays nonformal after actual cutoff",()=>{
 const claimed=raw.replace("POST_START_REFERENCE","PRE_START").replace("REFERENCE_ONLY","PRE_ELIGIBLE").replace("predictionStatus: HOLD","predictionStatus: READY");
 assert.equal(api.classifyPredictionSaveRoute(claimed,target,after).route,"LATE_IMPORT_REVIEW");
 const storage=mock();assert.equal(api.appendPredictionReferenceArchive(storage,{...record,raw:claimed,kind:"late-review"}),"saved");
 assert.equal(storage.getItem(api.PREDICTION_SLOT_STORAGE_KEY),null);assert.equal(storage.getItem(api.PREDICTION_RESULT_STORAGE_KEY),null);
});

test("finished feed without result-content exposure remains reference-only and displays explicit synthetic candidates",()=>{
 const finished={...after,resultKnown:true};
 const txt=raw.replace("reasonCodes: HOLD_STARTED","reasonCodes: HOLD_STARTED\n結果状態: cache: reused finalized race／着順・払戻未参照");
 assert.equal(api.classifyPredictionSaveRoute(txt,target,finished).route,"REFERENCE_ARCHIVE");
 assert.deepEqual(api.parsePredictionReferenceCandidates(txt),{main:["1-2-3","2-1-3"],alternate:["3-2-1"]});
 assert.deepEqual(api.parsePredictionReferenceCandidates(txt.replace("POST_START_REFERENCE","RESULT_KNOWN")),{main:[],alternate:[]});
 const formal=txt.replace("POST_START_REFERENCE","PRE_START").replace("REFERENCE_ONLY","PRE_ELIGIBLE").replace("predictionStatus: HOLD","predictionStatus: READY");
 assert.equal(api.classifyPredictionSaveRoute(formal,target,finished).route,"LATE_IMPORT_REVIEW");
 const storage=mock({[api.PREDICTION_SLOT_STORAGE_KEY]:"formal-sentinel",[api.PREDICTION_RESULT_STORAGE_KEY]:"result-sentinel"});
 assert.equal(api.appendPredictionReferenceArchive(storage,{...record,raw:txt,reasons:["RESULT_OR_CANCELLATION"]}),"saved");
 assert.equal(api.readPredictionReferenceArchive(storage)[0].raw,txt);
 assert.equal(storage.getItem(api.PREDICTION_SLOT_STORAGE_KEY),"formal-sentinel");assert.equal(storage.getItem(api.PREDICTION_RESULT_STORAGE_KEY),"result-sentinel");
});

test("review saved coverage deduplicates four reference races plus three ordinary races and keeps all raw versions",()=>{
 const records=[1,1,2,3,4].map((raceNumber,i)=>({...record,date:target.date,raceNumber,raw:"TEST_REFERENCE_"+i,savedAt:"2099-01-01T03:1"+i+":00.000Z"}));
 const others=[{...record,venue:"OTHER",raw:"OTHER_VENUE"},{...record,date:"2099-01-02",raw:"OTHER_DATE"}];
 const selected=api.selectPredictionReferenceRecords([...records,...others],target.date,target.venue);
 assert.equal(selected.length,5);
 const coverage=api.getPredictionSavedCoverage([1,2,3,4,5,6,7],[5,6,7],selected);
 assert.deepEqual(coverage.savedRaceNumbers,[1,2,3,4,5,6,7]);
 assert.deepEqual(coverage.normalRaceNumbers,[5,6,7]);assert.deepEqual(coverage.referenceOnlyRaceNumbers,[1,2,3,4]);
 assert.deepEqual(coverage.missingRaceNumbers,[]);
 const overlap=api.getPredictionSavedCoverage([1,2,3,4,5,6,7],[4,5,6,7],selected);
 assert.equal(overlap.savedRaceNumbers.length,7);assert.deepEqual(overlap.referenceOnlyRaceNumbers,[1,2,3]);
 const txt=api.buildPredictionReferenceArchiveText([...records,...others],target.date,target.venue);
 assert.match(txt,/^REFERENCE_ARCHIVE_ONLY/);assert.equal([...txt.matchAll(/^REFERENCE_RECORD_BEGIN /gm)].length,5);
 for(const r of records)assert.ok(txt.includes(r.raw));
 assert.doesNotMatch(txt,/OTHER_VENUE|OTHER_DATE/);
});
test("review reference archive missing, overlapping, reference-only targets are not counted as normal",()=>{
 const coverage=api.getPredictionSavedCoverage([1,2,3,4],[1,1],[{...record,raceNumber:1},{...record,raceNumber:3},{...record,raceNumber:5}]);
 assert.deepEqual(coverage.targetRaceNumbers,[1,2,3,4,5]);assert.deepEqual(coverage.savedRaceNumbers,[1,3,5]);assert.deepEqual(coverage.normalRaceNumbers,[1]);assert.deepEqual(coverage.referenceOnlyRaceNumbers,[3,5]);assert.deepEqual(coverage.missingRaceNumbers,[2,4]);
});

test("unified analysis copy retains ordinary originals, latest reference fallback, provenance and identity",()=>{
 const records=[{...record,raw:"OLD_RAW"},{...record,raw:"NEW_RAW\r\n  exact",savedAt:"2099-01-01T04:00:00Z"},{...record,raceNumber:2,raw:"SHOULD_NOT_REPLACE"},{...record,raceNumber:3,venue:"OTHER",raw:"OTHER_VENUE"},{...record,raceNumber:4,date:"2099-01-02",raw:"OTHER_DATE"}];
 const result=api.mergePredictionAnalysisSections([{raceNumber:2,text:"ORDINARY_RAW"}],records,target.date,target.venue);
 assert.deepEqual(result.map(r=>r.raceNumber),[1,2]);
 assert.ok(result[0].text.startsWith(records[1].raw+"\n\n"));
 assert.match(result[0].text,/recordedSaveState: reference-archive/);
 assert.equal(result[1].text,"ORDINARY_RAW");
 assert.doesNotMatch(result.map(x=>x.text).join("\n"),/OLD_RAW|SHOULD_NOT_REPLACE|OTHER_VENUE|OTHER_DATE/);
 assert.equal(records.length,5);
});

test("archived ordinary SKIP shadow rows compare without requiring REFERENCE_ONLY memo",()=>{
 const text=raw.replace(/■参考分析[^\n]*\n参考本線候補:[^\n]*\n参考別展開候補:[^\n]*\n/,"").replace("【影目】\nなし","【影目】\n01 | 3連単 | 1-2-3 | TEST_ONLY").replace("POST_START_REFERENCE","PRE_START").replace("REFERENCE_ONLY","PRE_ELIGIBLE").replace("predictionStatus: HOLD","predictionStatus: READY");
 assert.deepEqual(api.compareArchivedPredictionCandidates(text,"1-2-3"),{main:null,alternate:true,complete:true,hasCandidates:true});
 assert.deepEqual(api.compareArchivedPredictionCandidates(text,"3-2-1"),{main:null,alternate:false,complete:true,hasCandidates:true});
 const two=text.replace("3連単 | 1-2-3","2車単 | 1-2");assert.equal(api.compareArchivedPredictionCandidates(two,"1-2-4").alternate,true);
 assert.equal(api.compareArchivedPredictionCandidates(text.replace("【影目】","【不明】"),"3-2-1").complete,false);
});
test("reference candidates remain separate; explicit empty list is not an unknown",()=>{
 assert.deepEqual(api.compareArchivedPredictionCandidates(raw,"1-2-3"),{main:true,alternate:false,complete:true,hasCandidates:true});
 assert.deepEqual(api.compareArchivedPredictionCandidates(raw,"4-5-6"),{main:false,alternate:false,complete:true,hasCandidates:true});
 assert.deepEqual(api.compareArchivedPredictionCandidates(raw.replace("参考本線候補: 1-2-3、2-1-3","参考本線候補: なし"),"4-5-6"),{main:null,alternate:false,complete:true,hasCandidates:true});
 assert.equal(api.compareArchivedPredictionCandidates(raw.replace("参考別展開候補: 3-2-1","参考別展開候補: 判定不能"),"4-5-6").complete,false);
 assert.equal(api.compareArchivedPredictionCandidates(raw.replace("参考別展開候補: 3-2-1","参考別展開候補: 1-2-3"),"4-5-6").complete,false);
});

test("archived paper money is derived only from original explicit purchase plan",()=>{
 const zero=api.readArchivedPaperPlan(raw);
 assert.equal(zero.investment,0);assert.deepEqual(api.settleArchivedPaperPlan(zero,"1-2-3",{}),{investment:0,payout:0,profit:0});
 const combos=["1-2-3","1-3-2","2-1-3","2-3-1","3-1-2","3-2-1","4-1-2","4-2-1"];
 const buy=raw.replace("raceSelectGrade: C","raceSelectGrade: A").replace("purchaseDecision: SKIP","purchaseDecision: BUY").replace("purchasePoints: 0","purchasePoints: 8").replace("investmentYen: 0","investmentYen: 800").replace("predictionStatus: HOLD","predictionStatus: READY").replace("【買い目】\nなし","【買い目】\n"+combos.map((c,i)=>String(i+1).padStart(2,"0")+" | 3連単 | "+c+" | TEST").join("\n"));
 const plan=api.readArchivedPaperPlan(buy);assert.equal(plan.investment,800);
 assert.deepEqual(api.settleArchivedPaperPlan(plan,"1-2-3",{"3連単":{combination:"1-2-3",amount:1800}}),{investment:800,payout:1800,profit:1000});
 assert.deepEqual(api.settleArchivedPaperPlan(plan,"5-6-7",{"3連単":{combination:"5-6-7",amount:1800}}),{investment:800,payout:0,profit:-800});
 assert.equal(api.settleArchivedPaperPlan(plan,"1-2-3",{}),undefined);
 assert.equal(api.settleArchivedPaperPlan(plan,"1-2-3",{"3連単":{combination:"1-3-2",amount:1800}}),undefined);
 assert.equal(api.readArchivedPaperPlan(buy.replace("investmentYen: 800","investmentYen: 900")),undefined);
 assert.equal(api.readArchivedPaperPlan("unknown"),undefined);
});
