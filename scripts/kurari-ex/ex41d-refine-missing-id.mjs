import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
const root='public/data/analytics/kurari-ex/history/daily',out='.tmp/ex41d-refined';fs.mkdirSync(out,{recursive:true});
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));const save=(p,v)=>fs.writeFileSync(path.join(out,p),JSON.stringify(v,null,2)+'\n');
const valid=x=>typeof x==='string'&&/^\d{6}$/.test(x),nf=s=>String(s??'').normalize('NFKC'),key=s=>nf(s).replace(/[\s・･]/gu,'');
const prior=read('.tmp/ex41d-prior/missing-id-ledger.json'),priorSummary=read('.tmp/ex41d-prior/summary.json');
assert.equal(prior.length,11538);assert.equal(priorSummary.failures,0);
const aliasRows=[['130127','ジョセフ トゥルーマン','トゥルーマン'],['130129','マチルド グロ','グロ'],['130133','マシュー リチャードソン','リチャードソ'],['130134','エレセ アンドルーズ','アンドルーズ'],['130135','ヘティ ファンデルワウ','ファンデルワ']];
const aliases=new Map(aliasRows.map(([id,...ns])=>[id,new Set(ns.map(key))]));
function parse(t){
 const s=nf(t.rawName).trim(),fields=s.split(/[|/]/u).map(s=>s.trim()).filter(Boolean);
 const ids=new Set([...s.matchAll(/登録番号\s*[:=]?\s*(\d{6})(?!\d)/gu)].map(m=>m[1]));
 const tagged=fields.filter(x=>/^選手名\s*[:=]/u.test(x)).map(x=>x.replace(/^選手名\s*[:=]\s*/u,''));
 let n='',format='',metadataOK=true;
 const fieldsMap=new Map(fields.filter(x=>/^(日付|会場|R|車番)\s*[:=]/u.test(x)).map(x=>{const m=x.match(/^(日付|会場|R|車番)\s*[:=]\s*(.+)$/u);return [m[1],m[2]]}));
 if(tagged.length){n=tagged[0];format='TAGGED';if(tagged.length!==1)metadataOK=false;}
 else if(/^\d{4}-\d\d-\d\d$/u.test(fields[0]??'')&&fields.length>=4&&/^\d+R$/u.test(fields[2])){n=fields[3];format='DATE_VENUE_R_NAME';metadataOK=fields[0]===t.date&&key(fields[1]).replace(/競輪場$/u,'')===key(t.venue)&&Number(fields[2].replace('R',''))===Number(t.raceKey.split(':').at(-1));}
 else if(s.includes('|')||s.includes('/')){n=fields[0]??'';format=s.startsWith('/')?'LEADING_SLASH':s.includes('|')?'PIPE':'SLASH';}
 else {format='PLAIN_OR_SPACE_ID';const m=s.match(/^(.+?)\s+(\d{6})(?=\s|$)/u);n=m?m[1]:s;if(m)ids.add(m[2]);}
 for(const x of fields.slice(1))if(valid(x))ids.add(x);
 n=n.split('登録番号')[0].trim();
 for(const [k,v] of fieldsMap){if(k==='日付'&&v!==t.date)metadataOK=false;if(k==='会場'&&key(v).replace(/競輪場$/u,'')!==key(t.venue))metadataOK=false;if(k==='R'&&Number(v.replace(/R$/u,''))!==Number(t.raceKey.split(':').at(-1)))metadataOK=false;if(k==='車番'&&Number(v.replace(/番車?$/u,''))!==Number(t.carNo))metadataOK=false;}
 return {name:n,embeddedIds:[...ids].sort(),format,metadataOK};
}
const docs=fs.readdirSync(root).flatMap(m=>fs.readdirSync(path.join(root,m)).filter(f=>f.endsWith('.generated.json')).map(f=>path.join(root,m,f))).sort().map(p=>({p,b:fs.readFileSync(p),j:read(p)}));
const races=new Map(),originalKeys=new Set();let starts=0,oldValid=0;
for(const d of docs)for(const r of d.j.items){assert(!races.has(r.raceKey));races.set(r.raceKey,r);for(const s of r.starters??[]){starts++;if(valid(s.registrationNo))oldValid++;else originalKeys.add(r.raceKey+'#'+s.carNo);}}
assert.equal(docs.length,149);assert.equal(races.size,11280);assert.equal(starts,40919);assert.equal(oldValid,29381);assert.equal(originalKeys.size,11538);
const rows=prior.map(t=>{const r=races.get(t.raceKey);const st=r?.starters.filter(s=>Number(s.carNo)===Number(t.carNo));assert.equal(st?.length,1);assert.equal(st[0].name,t.rawName);assert(!valid(st[0].registrationNo));assert(originalKeys.delete(t.raceKey+'#'+t.carNo));const parsed=parse(t),ids=[...new Set(t.proof.map(p=>p.id))];let status,candidateId=null;const id=ids[0];let n=parsed.name;if(/^130\d{3}$/.test(id??''))n=n.replace(/\s+外国$/u,'');const matches=p=>key(n)===key(p.name)||(aliases.get(id)?.has(key(n))&&aliases.get(id)?.has(key(p.name)));
 if(!ids.length)status='HOLD_NO_RACE_EVIDENCE';else if(ids.length!==1)status='HOLD_SOURCE_ID_CONFLICT';else if(!parsed.metadataOK)status='HOLD_METADATA_CONFLICT';else if(!t.proof.every(matches))status='HOLD_NAME_CONFLICT';else if(parsed.embeddedIds.some(v=>v!==id))status='HOLD_EMBEDDED_CONFLICT';else{status='CANDIDATE';candidateId=id;}
 return {...t,initialStatus:t.status,initialCandidateId:t.candidateId,parsedName:n,parsedFormat:parsed.format,metadataOK:parsed.metadataOK,embeddedIds:parsed.embeddedIds,officialIds:ids,status,candidateId};});
assert.equal(originalKeys.size,0);
const groups=new Map();for(const t of rows){const a=groups.get(t.raceKey)??[];a.push(t);groups.set(t.raceKey,a);}
for(const [rk,ts] of groups){const old=races.get(rk).starters.filter(s=>valid(s.registrationNo)).map(s=>s.registrationNo);const counts=new Map();for(const id of [...old,...ts.filter(t=>t.candidateId).map(t=>t.candidateId)])counts.set(id,(counts.get(id)??0)+1);for(const t of ts)if(t.candidateId&&counts.get(t.candidateId)>1){t.status='HOLD_RACE_DUPLICATE';t.candidateId=null;}}
const cand=rows.filter(t=>t.candidateId),holds=rows.filter(t=>!t.candidateId),counts={},formats={},transitions={};
for(const t of rows){counts[t.status]=(counts[t.status]??0)+1;formats[t.parsedFormat]=(formats[t.parsedFormat]??0)+1;const k=t.initialStatus+'->'+t.status;transitions[k]=(transitions[k]??0)+1;}
const master=new Set(read('public/data/analytics/kurari-ex/exact/riders/index.generated.json').items.map(x=>x.registrationNo));
const newIds=[...new Set(cand.filter(t=>!master.has(t.candidateId)).map(t=>t.candidateId))].sort().map(id=>({id,names:[...new Set(cand.filter(t=>t.candidateId===id).flatMap(t=>t.proof.map(p=>p.name)))],count:cand.filter(t=>t.candidateId===id).length}));
const kind=t=>new Set(t.proof.map(p=>p.kind));const sourcePreserved=docs.every(d=>fs.readFileSync(d.p).equals(d.b));
const overlay=cand.map(t=>({raceKey:t.raceKey,carNo:t.carNo,oldId:null,newId:t.candidateId,rawName:t.rawName,parsedName:t.parsedName,proof:t.proof,status:'NOT_APPLIED'}));
const checks={fullCoverage:rows.length===11538,uniqueKeys:new Set(rows.map(t=>t.raceKey+'#'+t.carNo)).size===11538,allCandidatesValid:cand.every(t=>valid(t.candidateId)&&t.proof.length&&t.proof.every(p=>p.id===t.candidateId)),noEmbeddedConflicts:cand.every(t=>t.embeddedIds.every(id=>id===t.candidateId)),sourcePreserved,partition:cand.length+holds.length===11538,allHoldsNull:holds.every(t=>t.candidateId===null)};
assert(Object.values(checks).every(Boolean));
const summary={step:'EX41D_REFINE',status:'HOLD_REMAINING',counts,formats,transitions,checks,priorCandidates:priorSummary.counts.CANDIDATE,candidateCount:cand.length,remaining:holds.length,embedded:rows.filter(t=>t.embeddedIds.length).length,embeddedConfirmed:cand.filter(t=>t.embeddedIds.length).length,embeddedHeld:holds.filter(t=>t.embeddedIds.length).length,candidateRaces:new Set(cand.map(t=>t.raceKey)).size,candidateIds:new Set(cand.map(t=>t.candidateId)).size,newIds,both:cand.filter(t=>kind(t).size===2).length,entryOnly:cand.filter(t=>kind(t).size===1&&kind(t).has('ENTRY')).length,resultOnly:cand.filter(t=>kind(t).size===1&&kind(t).has('RESULT')).length,sourceCount:priorSummary.sourceCount,oldValid,newValid:oldValid+cand.length,starts,holdDates:Object.fromEntries([...new Set(holds.map(t=>t.date))].sort().map(d=>[d,holds.filter(t=>t.date===d).length])),conflicts:holds.filter(t=>t.status!=='HOLD_NO_RACE_EVIDENCE').map(t=>({raceKey:t.raceKey,carNo:t.carNo,rawName:t.rawName,parsedName:t.parsedName,embedded:t.embeddedIds,official:t.proof.map(p=>[p.kind,p.id,p.name]),status:t.status}))};
save('summary.json',summary);save('refined-ledger.json',rows);save('candidate-overlay.json',overlay);save('remaining-holds.json',holds);console.log('EX41D_REFINED_SUMMARY',JSON.stringify(summary));
