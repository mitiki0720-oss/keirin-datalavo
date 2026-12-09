import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {build} from 'esbuild';

const bundled=await build({stdin:{contents:'export * from "./src/lib/predictionSlotSave"; export * from "./src/lib/predictionRetention";',resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const api=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].contents).toString('base64'));
const sk=api.PREDICTION_SLOT_STORAGE_KEY,rk=api.PREDICTION_RESULT_STORAGE_KEY;
const now=new Date('2026-12-09T12:00:00+09:00'),day='2026-12-09';
const key='prediction-slot:9920261209010001',key2='prediction-slot:9920261209010002';
const target={raceKey:key,raceId:'9920261209010001',date:day,venue:'TEST_ONLY',raceNumber:1};
const original={...target,predictionText:'TEST_ONLY saved',predictionJson:{betPlan:{purchasePoints:8}},saveState:'validated',savedAt:now.toISOString()};
function memory(slots={[key]:original},results={[key]:{...target,investment:800,manualHitStatus:'hit',payout:1230}}){
  const map=new Map([[sk,JSON.stringify(slots)],[rk,JSON.stringify(results)]]);let writes=0,fail=false;
  const store={getItem:k=>map.get(k)??null,setItem:(k,v)=>{if(fail)throw Error('TEST_ONLY quota');writes++;map.set(k,v);},removeItem:k=>{writes++;map.delete(k);}};
  return {store,map,writes:()=>writes,fail:()=>{fail=true;},slots:()=>JSON.parse(map.get(sk)),clear:expected=>api.clearSavedPredictionRace(store,target,expected??slots,now)};
}
test('confirmed clear removes text and structured tickets, never result/manual values',()=>{
  const c=memory(),raw=c.store.getItem(rk);assert.equal(c.clear(),'saved');assert(api.isPredictionSlotCleared(c.slots()[key]));
  assert.equal(c.slots()[key].predictionText,'');assert.equal(c.slots()[key].predictionJson,undefined);assert.equal(c.store.getItem(rk),raw);assert.equal(c.writes(),1);
});
test('same-race aliases removed; unrelated race preserved byte-for-byte',()=>{
  const alias='prediction-slot:2026-12-09:test_only:1',other={...original,raceKey:key2,raceNumber:2,predictionText:'TEST_ONLY other'};
  const c=memory({[key]:original,[alias]:{...original,raceKey:alias},[key2]:other});assert.equal(c.clear(),'saved');
  assert.equal(c.slots()[alias],undefined);assert.deepEqual(c.slots()[key2],other);
});
test('pending save and unresolved retention journal block deletion',()=>{
  const c=memory({[key]:{...original,saveState:'pending'}});assert.equal(c.clear(),'blocked');assert.equal(c.writes(),0);
  const d=memory();d.map.set(api.PREDICTION_RETENTION_JOURNAL,'TEST_ONLY pending');assert.equal(d.clear(),'blocked');assert.equal(d.writes(),0);
});
test('quota failure retains the complete old slot map',()=>{const c=memory(),raw=c.store.getItem(sk);c.fail();assert.equal(c.clear(),'blocked');assert.equal(c.store.getItem(sk),raw);});
test('revision changed after confirmation is protected',()=>{
  const c=memory(),expected=c.slots();c.map.set(sk,JSON.stringify({[key]:{...original,predictionText:'TEST_ONLY revised'}}));assert.equal(c.clear(expected),'blocked');assert.equal(c.writes(),0);
});
test('wrong identity and previous operational date are rejected',()=>{
  const c=memory({[key]:{...original,venue:'TEST_ONLY OTHER'}});assert.equal(c.clear(),'blocked');
  const d=memory();assert.equal(api.clearSavedPredictionRace(d.store,{...target,date:'2026-12-08'},d.slots(),now),'blocked');assert.equal(d.writes(),0);
});
test('stale bulk and delta writes cannot restore a cleared original',()=>{
  const c=memory();c.clear();assert(!api.canApplyPredictionSnapshot(c.slots(),{[key]:original},day));
  assert.equal(api.applyPredictionStorageDelta(c.slots(),{}, {},{[key]:original},day),null);
});
test('a new explicitly validated save can replace the empty marker',()=>{
  const c=memory();c.clear();assert.equal(api.writePredictionSlotAndResult(c.store,key,{...original,predictionText:'TEST_ONLY new'},current=>current),'saved');
  assert(!api.isPredictionSlotCleared(c.slots()[key]));assert.equal(c.slots()[key].predictionText,'TEST_ONLY new');
});
test('old clear metadata follows ordinary P2 daily expiry',async()=>{
  const c=memory({},{});assert.equal(c.clear(),'saved');assert.equal(await api.runPredictionRetention(c.store,new Date('2026-12-10T02:00:00+09:00')),1);assert.deepEqual(c.slots(),{});
});

const source=fs.readFileSync('src/pages/PageImplementations.tsx','utf8');
const tree=ts.createSourceFile('page.tsx',source,99,true,ts.ScriptKind.TSX);let clear,effect,change;
function visit(n){
  if(ts.isVariableDeclaration(n)&&n.name.getText(tree)==='handlePredictionSlotClear')clear=n.initializer.getText(tree);
  if(ts.isCallExpression(n)&&n.expression.getText(tree)==='useEffect'&&n.arguments[0]?.getText(tree).includes('const savedText = selectedPredictionSlotLookup.record?.predictionText'))effect=n.arguments[0].getText(tree);
  if((ts.isJsxOpeningElement(n)||ts.isJsxSelfClosingElement(n))&&n.tagName.getText(tree)==='textarea'&&n.attributes.getText(tree).includes('value={predictionSlotDraft}'))change=n.attributes.properties.find(x=>ts.isJsxAttribute(x)&&x.name.getText(tree)==='onChange').initializer.expression.getText(tree);
  ts.forEachChild(n,visit);
}visit(tree);assert(clear&&effect&&change);
const compile=text=>ts.transpile(`(${text})`,{target:ts.ScriptTarget.ES2022});
function ui({confirm=true,backup,brokenSession=false}={}){
  const c=memory(),session=new Map();if(backup!==undefined)session.set('draft',backup);
  const state={draft:'TEST_ONLY saved',status:'',events:0};
  const ctx={predictionSlotDraft:state.draft,predictionFeed:{date:day},selectedVenue:{venue:'TEST_ONLY'},selectedRace:{raceNo:1},selectedPredictionSlotRaceKey:key,
    selectedSavedPredictionSlot:original,selectedPredictionSlotLookup:{record:original},predictionDraftEditRaceKeyRef:{current:null},draftOperationalDateRef:{current:day},
    draftStateRef:{current:{raceKey:key,text:state.draft,savedText:state.draft}},PREDICTION_SLOT_DRAFT_SESSION_KEY:'draft',PREDICTION_SLOT_STORAGE_KEY:sk,
    getJstOperationalDate:()=>day,getPredictionRaceIdForVenue:()=>target.raceId,withPredictionWriteLock:async fn=>fn(),isPredictionSlotCleared:api.isPredictionSlotCleared,
    clearSavedPredictionRace:(storage,t,expected)=>api.clearSavedPredictionRace(storage,t,expected,now),
    loadStoredPredictionSlots:()=>Object.fromEntries(Object.entries(c.slots()).filter(([,v])=>!api.isPredictionSlotCleared(v))),
    setSavedPredictionSlots:value=>{ctx.selectedSavedPredictionSlot=value[key];ctx.selectedPredictionSlotLookup.record=value[key];},
    setPredictionSlotDraft:value=>{state.draft=value;ctx.predictionSlotDraft=value;},setPredictionSlotStatus:value=>{state.status=value;},readPredictionSaveGuards:api.readPredictionSaveGuards,
    Event:class{constructor(type){this.type=type;}},window:{confirm:()=>confirm,localStorage:c.store,dispatchEvent:()=>state.events++,sessionStorage:{getItem:k=>{if(brokenSession)throw Error('TEST_ONLY unavailable');return session.get(k)??null;},removeItem:k=>session.delete(k)}}};
  ctx.discardPredictionDraftBackup=()=>ctx.window.sessionStorage.removeItem('draft');
  return {c,ctx,state,session,clear:()=>vm.runInNewContext(compile(clear),ctx)(),effect:()=>vm.runInNewContext(compile(effect),ctx)(),change:value=>vm.runInNewContext(compile(change),ctx)({target:{value}})};
}
test('UI clears saved status, preview source and input after confirmed storage success',async()=>{const c=ui();await c.clear();assert.equal(c.state.draft,'');assert.equal(c.ctx.selectedSavedPredictionSlot,undefined);assert.equal(c.state.events,1);assert.equal(c.ctx.draftStateRef.current.text,'');});
test('cancel keeps source, input and backup unchanged',async()=>{const c=ui({confirm:false,backup:'TEST_ONLY raw'}),raw=c.c.store.getItem(sk);await c.clear();assert.equal(c.state.draft,'TEST_ONLY saved');assert.equal(c.c.store.getItem(sk),raw);assert.equal(c.session.get('draft'),'TEST_ONLY raw');});
test('UI storage failure does not claim success or erase pasted text',async()=>{const c=ui();c.c.fail();await c.clear();assert.equal(c.state.draft,'TEST_ONLY saved');assert.equal(c.ctx.selectedSavedPredictionSlot,original);assert.equal(c.state.events,0);});
test('only the matching backup is removed',async()=>{
  const c=ui({backup:JSON.stringify({raceKey:key,text:'TEST_ONLY'})});await c.clear();assert.equal(c.session.size,0);
  const raw=JSON.stringify({raceKey:key2,text:'TEST_ONLY other'}),d=ui({backup:raw});await d.clear();assert.equal(d.session.get('draft'),raw);
});
test('malformed or unavailable draft backup does not block committed clear',async()=>{for(const options of [{backup:'broken'},{brokenSession:true}]){const c=ui(options);await c.clear();assert.equal(c.state.draft,'');}});
test('saved source refresh cannot refill a cleared field, but race switch works',async()=>{
  const c=ui();await c.clear();c.ctx.selectedPredictionSlotLookup.record={predictionText:'TEST_ONLY echo'};c.effect();assert.equal(c.state.draft,'');
  c.ctx.selectedPredictionSlotRaceKey=key2;c.ctx.selectedPredictionSlotLookup.record={predictionText:'TEST_ONLY race 2'};c.effect();assert.equal(c.state.draft,'TEST_ONLY race 2');
});
test('reload never restores the old session draft over a clear marker',async()=>{const c=ui({backup:JSON.stringify({raceKey:key,date:day,text:'TEST_ONLY stale'})});await c.clear();c.ctx.predictionDraftEditRaceKeyRef.current=null;c.ctx.predictionSlotDraft='';c.ctx.draftStateRef.current.text='';c.effect();assert.equal(c.state.draft,'');});
test('new typed draft is kept during saved-source refresh',async()=>{const c=ui();await c.clear();c.change('TEST_ONLY new paste');c.effect();assert.equal(c.state.draft,'TEST_ONLY new paste');});

const review=fs.readFileSync('src/pages/ReviewPage.tsx','utf8'),reviewTree=ts.createSourceFile('review.tsx',review,99,true,ts.ScriptKind.TSX);
const names=new Set(['buildReviewSlotFallbackIdentity','mergeReviewPredictionSlots','parseReviewCopySections','filterClearedReviewFilePrediction','buildPredictionCopy','getReviewPredictionExportText','hasReviewPrediction','isPredictionReviewReady']);
const functions=reviewTree.statements.filter(n=>ts.isFunctionDeclaration(n)&&names.has(n.name?.text)).map(n=>n.getText(reviewTree));assert.equal(functions.length,names.size);
const reviewApi=vm.runInNewContext(ts.transpile(functions.join('\n')+'\n({mergeReviewPredictionSlots,filterClearedReviewFilePrediction,buildPredictionCopy})',{target:ts.ScriptTarget.ES2022}),{isPredictionSlotCleared:api.isPredictionSlotCleared,normalizeVenueName:s=>s.normalize('NFKC').replace(/競輪場|競輪|\s/gu,''),formatDateLabel:d=>d,isPredictionTextReady:s=>Boolean(s?.trim())});
test('Review does not restore a cleared race from public saved predictions',()=>{
  const c=memory();c.clear();const merged=reviewApi.mergeReviewPredictionSlots({[key]:original},c.slots());assert.equal(merged[key].predictionText,'');assert.equal(merged[key].predictionJson,undefined);
});
test('Review file fallback removes only the selected race and preserves result/summary',()=>{
  const c=memory();c.clear();const group={date:day,venue:'TEST_ONLY',predictionText:'header\n■ TEST_ONLY 1R\nTEST_ONLY removed\n\n■ TEST_ONLY 2R\nTEST_ONLY kept',resultText:'TEST_ONLY result',summaryText:'TEST_ONLY summary'};
  const next=reviewApi.filterClearedReviewFilePrediction(group,c.slots());assert(!next.predictionText.includes('removed'));assert(next.predictionText.includes('kept'));assert.equal(next.resultText,group.resultText);assert.equal(next.summaryText,group.summaryText);
});
test('Review prediction copy omits a cleared race and keeps other race text',()=>{
  const c=memory();c.clear();const marker=c.slots()[key],copy=reviewApi.buildPredictionCopy({venue:'TEST_ONLY',date:day,races:[marker,{...original,raceNumber:2,predictionText:'TEST_ONLY kept'}]});
  assert(!copy.includes('■ TEST_ONLY 1R'));assert(copy.includes('■ TEST_ONLY 2R'));assert(copy.includes('TEST_ONLY kept'));
});
