import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source=fs.readFileSync('src/pages/PageImplementations.tsx','utf8');
const tree=ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
let clear,effect,change;
function visit(node){
  if(ts.isVariableDeclaration(node)&&node.name.getText(tree)==='handlePredictionSlotClear')clear=node.initializer.getText(tree);
  if(ts.isCallExpression(node)&&node.expression.getText(tree)==='useEffect'&&node.arguments[0]?.getText(tree).includes('const savedText = selectedPredictionSlotLookup.record?.predictionText'))effect=node.arguments[0].getText(tree);
  if((ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node))&&node.tagName.getText(tree)==='textarea'&&node.attributes.getText(tree).includes('value={predictionSlotDraft}')){
    change=node.attributes.properties.find(x=>ts.isJsxAttribute(x)&&x.name.getText(tree)==='onChange')?.initializer?.expression?.getText(tree);
  }
  ts.forEachChild(node,visit);
}
visit(tree);assert(clear&&effect&&change,'Actual UI handlers must be found');
const compile=text=>ts.transpile(`(${text})`,{target:ts.ScriptTarget.ES2022});
function setup({draft='TEST_ONLY saved',confirm=true,backup,storageError=false}={}){
  const key='TEST_ONLY:2026-12-09:1',session=new Map();if(backup!==undefined)session.set('draft',backup);
  let localWrites=0;
  const state={draft,status:'',confirmed:0};
  const ctx={predictionSlotDraft:draft,selectedPredictionSlotRaceKey:key,
    selectedSavedPredictionSlot:{predictionText:'TEST_ONLY saved'},selectedPredictionSlotLookup:{record:{predictionText:'TEST_ONLY saved'}},
    predictionDraftEditRaceKeyRef:{current:null},draftOperationalDateRef:{current:'2026-12-09'},
    draftStateRef:{current:{raceKey:key,text:draft,savedText:'TEST_ONLY saved'}},
    PREDICTION_SLOT_DRAFT_SESSION_KEY:'draft',getJstOperationalDate:()=> '2026-12-09',
    setPredictionSlotDraft:value=>{state.draft=value;ctx.predictionSlotDraft=value;},setPredictionSlotStatus:value=>{state.status=value;},
    readPredictionSaveGuards:()=>({pending:new Set()}),
    window:{confirm:()=>{state.confirmed++;return confirm;},localStorage:{setItem:()=>localWrites++,removeItem:()=>localWrites++},
      sessionStorage:{getItem:k=>{if(storageError)throw Error('TEST_ONLY storage unavailable');return session.get(k)??null;},removeItem:k=>session.delete(k)}}};
  ctx.discardPredictionDraftBackup=()=>ctx.window.sessionStorage.removeItem('draft');
  return {ctx,state,session,clear:()=>vm.runInNewContext(compile(clear),ctx)(),effect:()=>vm.runInNewContext(compile(effect),ctx)(),
    change:value=>vm.runInNewContext(compile(change),ctx)({target:{value}}),localWrites:()=>localWrites};
}
test('saved original clears from input without changing localStorage',()=>{
  const c=setup();c.clear();assert.equal(c.state.draft,'');assert.equal(c.localWrites(),0);assert.equal(c.state.confirmed,0);
  assert.equal(c.ctx.selectedSavedPredictionSlot.predictionText,'TEST_ONLY saved');assert.equal(c.ctx.draftStateRef.current.text,'');
});
test('unsaved draft requires confirmation; accept clears',()=>{const c=setup({draft:'TEST_ONLY edit'});c.clear();assert.equal(c.state.confirmed,1);assert.equal(c.state.draft,'');});
test('cancel preserves draft and backup exactly',()=>{const raw='{"raceKey":"TEST_ONLY:2026-12-09:1","text":"TEST_ONLY edit"}',c=setup({draft:'TEST_ONLY edit',confirm:false,backup:raw});c.clear();assert.equal(c.state.draft,'TEST_ONLY edit');assert.equal(c.session.get('draft'),raw);});
test('same-race backup removed; other-race backup protected',()=>{
  const c=setup({backup:'{"raceKey":"TEST_ONLY:2026-12-09:1","text":"old"}'});c.clear();assert.equal(c.session.size,0);
  const raw='{"raceKey":"TEST_ONLY:2026-12-09:2","text":"other"}',d=setup({backup:raw});d.clear();assert.equal(d.session.get('draft'),raw);
});
test('unreadable backup is preserved without blocking input clear',()=>{const c=setup({backup:'broken'});c.clear();assert.equal(c.state.draft,'');assert.equal(c.session.get('draft'),'broken');});
test('unavailable sessionStorage does not prevent input clear',()=>{const c=setup({storageError:true});c.clear();assert.equal(c.state.draft,'');});
test('saved-source refresh cannot refill explicitly cleared same-race input',()=>{
  const c=setup();c.clear();c.ctx.selectedPredictionSlotLookup.record.predictionText='TEST_ONLY refreshed';c.effect();assert.equal(c.state.draft,'');
});
test('race switch still loads selected saved original',()=>{
  const c=setup();c.clear();c.ctx.selectedPredictionSlotRaceKey='TEST_ONLY:2026-12-09:2';c.ctx.selectedPredictionSlotLookup.record.predictionText='TEST_ONLY race 2';c.effect();assert.equal(c.state.draft,'TEST_ONLY race 2');
});
test('new manual paste is not overwritten by a saved-source refresh',()=>{const c=setup();c.clear();c.change('TEST_ONLY new paste');c.effect();assert.equal(c.state.draft,'TEST_ONLY new paste');});
test('repeated clear is idempotent and never deletes saved results',()=>{const c=setup();c.clear();c.clear();c.effect();assert.equal(c.state.draft,'');assert.equal(c.localWrites(),0);});
