// Read-only source/structure QA. No predictions, no evaluation of actual race.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {validateOfficialResultIdentity,createRaceResult} from './update-keirin-jp-results.mjs';
const date='2026-12-10', receipts=[], rows=[];
const sha=b=>createHash('sha256').update(b).digest('hex');
const clean=x=>String(x??'').trim();
const dt=x=>clean(x).replace(/\D/g,'');
const url=(enc,type)=>'https://keirin.jp/pc/json?'+new URLSearchParams({encp:enc,type});
const key=(v,r)=>date+'|'+v+'|'+String(r).padStart(2,'0');
async function read(u,kind,k) {
 const startedAt=new Date().toISOString();
 const rec={kind,key:k,url:u,startedAt}; receipts.push(rec);
 try{
  const res=await fetch(u,{headers:{accept:'application/json','user-agent':'INDEX08 limited result structural QA (read-only)'},redirect:'error',signal:AbortSignal.timeout(20000)});
  rec.httpStatus=res.status;rec.serverDate=res.headers.get('date');
  const b=Buffer.from(await res.arrayBuffer());rec.bytes=b.length;rec.sha256=sha(b);
  if(res.status!==200||b.length>4000000)throw Error('TRANSPORT');
  return JSON.parse(b.toString('utf8'));
 }catch(e){rec.error=e.name;throw e}finally{rec.completedAt=new Date().toISOString();}
}
function strict(r,entry,detail){
 if(r.operationStatus==='cancelled'||detail?.C0201data?.flgRaceCancel===true||detail?.C0201data?.flgSectionCancel===true)return 'HOLD_CANCELLED';
 if(r.resultStatus!=='confirmed'||r.resultVisible!==true)return 'HOLD_PENDING_PARTIAL';
 if(r.raceEnded!==true)return 'HOLD_END_FLAG';
 if(detail?.C0201data?.flgRaceCancel!==false||detail?.C0201data?.flgSectionCancel!==false)return 'HOLD_CANCEL_STATE_UNKNOWN';
 const f=r.finishOrder,n=f.length;
 if(f.some(x=>clean(x.status)))return 'HOLD_EXCEPTION_STATUS';
 if(entry?.sensyuTypeInfo?.some(x=>clean(x.ketujyouTuikaHojyu)))return 'HOLD_ENTRY_CHANGE';
 if(![7,9].includes(n))return 'HOLD_ROSTER_SIZE';
 const full=Array.from({length:n},(_,i)=>String(i+1)).join(',');
 if(f.map(x=>x.carNo).sort().join(',')!==full||new Set(f.map(x=>x.registrationNo)).size!==n||f.some(x=>!/^\d{6}$/.test(x.registrationNo)||x.registrationNo==='000000'))return 'HOLD_IDENTITY';
 if(new Set(f.map(x=>x.rank)).size!==n)return 'HOLD_DEADHEAT_OR_RANK';
 if(f.map(x=>x.rank).sort().join(',')!==full)return 'HOLD_RANK';
 const top=[...f].sort((a,b)=>Number(a.rank)-Number(b.rank)).map(x=>x.carNo);
 const p2=r.payouts?.exacta,p3=r.payouts?.trifecta;
 if(!Array.isArray(p2)||p2.length!==1||!Array.isArray(p3)||p3.length!==1||p2[0].combination!==top.slice(0,2).join('-')||p3[0].combination!==top.slice(0,3).join('-')||![p2[0],p3[0]].every(x=>Number.isInteger(x.payoutYen)&&x.payoutYen>0))return 'HOLD_SETTLEMENT';
 return 'NORMAL_STRUCTURE_ONLY';
}
const baseline=JSON.parse(fs.readFileSync('public/data/races/keirin-jp-results.generated.json'));
if(baseline.date!==date)throw Error('BASELINE_DATE');
const listing=await read('https://keirin.jp/pc/json?kaisaibikbn=0&kanyusyaflg=false&shccp=0&dispid=PJ0326&type=JSJ048','JSJ048','listing');
if(listing.resultCd!==0)throw Error('LIST');
for(const v of baseline.venues.filter(v=>['85','36','42','24','31'].includes(v.venueCode))){
 const code=v.venueCode, candidates=listing.RaceList.filter(x=>clean(x.naibuKeirinCd)===code&&dt(x.kaisaiDate)===date.replaceAll('-',''));
 if(candidates.length!==1)throw Error('VENUE_LIST');
 const idx=await read(url(candidates[0].touhyouLivePara,'JSJ001'),'JSJ001_VENUE',code);
 const h=idx.C0201data;
 if(idx.resultCd!==0||dt(h.selKaisai)!==date.replaceAll('-','')||clean(h.selKjyoCd)!==code)throw Error('VENUE_ID');
 const selected=code==='85'?[...v.races.filter(r=>r.resultStatus==='confirmed'),...v.races.filter(r=>r.resultStatus==='pending').slice(0,1)]:code==='36'?v.races.filter(r=>[1,6,7].includes(r.raceNumber)):code==='42'?v.races.filter(r=>[1,6].includes(r.raceNumber)):code==='24'?v.races.filter(r=>[5,6].includes(r.raceNumber)):v.races.filter(r=>r.raceNumber===10);
 for(const prior of selected){
  const rn=prior.raceNumber,k=key(code,rn),row={key:k,code,race:rn,baselineStatus:prior.resultStatus,admitted:false};rows.push(row);
  try{
   const m=h.C0201race.filter((r,i)=>Number(r.raceNo||r.raceNum||i+1)===rn);
   if(m.length!==1||!m[0].encParaR)throw Error('RACE_PARAM');
   const enc=m[0].encParaR;
   const d=await read(url(enc,'JSJ012'),'JSJ012',k);
   const e=await read(url(enc,'JSJ006'),'JSJ006',k);
   const detail=await read(url(enc,'JSJ001'),'JSJ001_RACE',k);
   const pub=validateOfficialResultIdentity({raceNumber:rn,date,venueCode:code,data:d,entries:e,detail});
   const result=createRaceResult(rn,m[0],d,pub);
   row.status=strict(result,e,detail);row.sourceResultStatus=result.resultStatus;
   row.finishCount=result.finishOrder.length;row.endFlag=result.raceEnded;row.identityValidatorPass=true;
   row.resultVisible=d.tyakujyunDispFlg;row.payoutVisible=d.haraiGakuDispFlg;
   row.changeCount=e.sensyuTypeInfo?.filter(x=>clean(x.ketujyouTuikaHojyu)).length??null;
   row.exceptionCount=result.finishOrder.filter(x=>clean(x.status)).length;
   row.exceptionLabels=[...new Set(result.finishOrder.map(x=>clean(x.status)).filter(Boolean))];
   row.changeLabels=[...new Set((e.sensyuTypeInfo??[]).map(x=>clean(x.ketujyouTuikaHojyu)).filter(Boolean))];
   row.entryGrade=clean(e.syumoku);
   row.detailGrade=clean(detail.C0201data?.C0201racedtl?.syumoku);
   row.rawRankLabels=[...new Set((d.tyakujyunItemSubData??[]).map(x=>clean(x.tyaku)).filter(x=>!/^\d+$/.test(x)))];
   row.cancelFlags=[detail.C0201data?.flgRaceCancel,detail.C0201data?.flgSectionCancel];
   row.rawResultRankTypes=[...new Set((d.tyakujyunItemSubData??[]).map(x=>typeof x.tyaku))];
   if(prior.resultStatus==='confirmed'){
    const sig=f=>JSON.stringify(f.map(x=>[x.carNo,x.registrationNo,x.rank,x.status]).sort((a,b)=>a[0].localeCompare(b[0])));
    row.archivedFinishMatch=sig(prior.finishOrder)===sig(result.finishOrder);
    if(!row.archivedFinishMatch)row.status='HOLD_ARCHIVED_CONFLICT';
   }
  }catch(e){row.status='HOLD_SOURCE_OR_IDENTITY';row.error=String(e.message).split('\n')[0].slice(0,160);}
 }
}
const summary={samples:rows.length,transport:receipts.length,http200:receipts.filter(x=>x.httpStatus===200).length,normal:rows.filter(x=>x.status==='NORMAL_STRUCTURE_ONLY').length,hold:rows.filter(x=>x.status!=='NORMAL_STRUCTURE_ONLY').length,confirmedBaseline:rows.filter(x=>x.baselineStatus==='confirmed').length,archivedFinishMatches:rows.filter(x=>x.archivedFinishMatch===true).length,identityPass:rows.filter(x=>x.identityValidatorPass).length};
const out={schema:'INDEX08_STEP314_SOURCE_QA_1',scope:'RESULT_STRUCTURE_ONLY',date,baselineCommit:process.env.GITHUB_SHA,baselineGeneratedAt:baseline.generatedAt,summary,rows,receipts,realEvaluations:0,forwardValidR:0,formalAdoptions:0};
const b=Buffer.from(JSON.stringify(out,null,2)+'\n');fs.writeFileSync('step314-source-receipt.json',b,{flag:'wx'});
console.log('SUMMARY='+JSON.stringify(summary));console.log('ROWS='+JSON.stringify(rows));console.log('RECEIPT_SHA256='+sha(b));
