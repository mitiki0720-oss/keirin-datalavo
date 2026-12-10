// WEB STEP2: isolated, non-purchase score comparison. Not formal INDEX adoption.
// Coefficient: DB 120_日次差分_分析とQA A20100:K20105 (2026-12-07 PL_SCORE).
export const NUMERIC_METHOD = "PL_SCORE_DB_20261207" as const;
export const NUMERIC_BETA = 0.2136018419562041;
export const NUMERIC_TOP_COUNT = 10;
export type NumericInputRow = { carNo:string; registrationNo:string; score:number; sourceFetchedAt:string; sourceUrl:string };
export type NumericCandidate = { combination:string; probability:number };
export type NumericComparison = {version:1; method:typeof NUMERIC_METHOD; status:"AVAILABLE"; input:NumericInputRow[]; top:NumericCandidate[]; sourceStatus:"MATERIAL_DECLARED"|"MATERIAL_MATCHED"} | {version:1; method:typeof NUMERIC_METHOD; status:"UNAVAILABLE"; reason:string};
const unavailable=(reason:string):NumericComparison=>({version:1,method:NUMERIC_METHOD,status:"UNAVAILABLE",reason});
const iso=(x:unknown):x is string=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(x)&&Number.isFinite(Date.parse(x));
const scoreValue=(x:unknown)=>typeof x==="number"?x:typeof x==="string"&&/^\d+(?:\.\d+)?$/.test(x.trim())?Number(x):NaN;
const validScore=(x:number)=>Number.isFinite(x)&&x>=40&&x<=130;
const safeUrl=(x:unknown):x is string=>{
 if(typeof x!=="string")return false;
 try{const u=new URL(x);return u.protocol==="https:"&&["keirin.kdreams.jp","keirin.jp","www.keirin.jp"].includes(u.hostname)&&!u.username&&!u.password;}catch{return false;}
};
export function calculateNumericDistribution(input:readonly NumericInputRow[]):NumericCandidate[]|null {
 const n=input.length;
 if(![7,9].includes(n)||input.some(r=>!r||!validScore(r.score)||!(/^[1-9]$/.test(r.carNo))||!(/^\d{6}$/.test(r.registrationNo))||r.registrationNo==="000000"||!iso(r.sourceFetchedAt)||!safeUrl(r.sourceUrl)))return null;
 const rows=[...input].sort((a,b)=>Number(a.carNo)-Number(b.carNo));
 if(rows.some((r,i)=>r.carNo!==String(i+1))||new Set(rows.map(r=>r.registrationNo)).size!==n)return null;
 const mean=rows.reduce((s,r)=>s+r.score,0)/n;
 const weights=rows.map(r=>Math.exp(NUMERIC_BETA*(r.score-mean)));
 const all=weights.reduce((a,b)=>a+b,0);
 const out:NumericCandidate[]=[];
 for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(j!==i)for(let k=0;k<n;k++)if(k!==i&&k!==j){
  // Sum each remaining stage directly; avoid cancellation by subtraction.
  const second=weights.reduce((s,w,h)=>h===i?s:s+w,0);
  const third=weights.reduce((s,w,h)=>h===i||h===j?s:s+w,0);
  out.push({combination:[rows[i].carNo,rows[j].carNo,rows[k].carNo].join("-"),probability:weights[i]/all*weights[j]/second*weights[k]/third});
 }
 return out.sort((a,b)=>b.probability-a.probability||a.combination.localeCompare(b.combination,"en"));
}
function fromInput(input:NumericInputRow[]):NumericComparison{
 const distribution=calculateNumericDistribution(input);
 if(!distribution)return unavailable("INVALID_SCORE_OR_ROSTER");
 return {version:1,method:NUMERIC_METHOD,status:"AVAILABLE",input:[...input].sort((a,b)=>Number(a.carNo)-Number(b.carNo)),top:distribution.slice(0,NUMERIC_TOP_COUNT).map(r=>({...r,probability:Number(r.probability.toFixed(12))})),sourceStatus:"MATERIAL_DECLARED"};
}
type MaterialRider={carNo?:unknown; registrationNo?:unknown; score?:unknown; totalScore?:unknown; materialMissing?:boolean; isPlaceholder?:boolean; supplementarySource?:{fetchedAt?:unknown;url?:unknown;name?:unknown}};
export function numericFromMaterial(input:{date:string;start?:string;raceId?:string;riders:readonly MaterialRider[];cancelled?:boolean}):NumericComparison{
 if(input.cancelled)return unavailable("CANCELLED");
 const start=input.start??"";
 const startMs=/^\d{4}-\d{2}-\d{2}$/.test(input.date)&&/^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(start)?Date.parse(input.date+"T"+start.padStart(5,"0")+":00+09:00"):NaN;
 if(!Number.isFinite(startMs))return unavailable("START_UNKNOWN");
 if(![7,9].includes(input.riders.length))return unavailable("ROSTER_SIZE");
 const rows:NumericInputRow[]=[];
 for(const rider of input.riders){
  if(rider.materialMissing||rider.isPlaceholder)return unavailable("MATERIAL_MISSING");
  const score=scoreValue(rider.totalScore??rider.score), other=rider.totalScore!=null&&rider.score!=null?scoreValue(rider.score):score;
  if(!validScore(score)||!validScore(other)||score!==other)return unavailable("SCORE_MISSING_OR_CONFLICT");
  const source=rider.supplementarySource;
  // Timestamp is for the saved score material, not the current result feed.
  // Do not substitute a registration-only acquisition time or a current clock.
  if(source?.name!=="kdreams:racedetail"||!iso(source.fetchedAt)||!safeUrl(source.url)||Date.parse(source.fetchedAt)>=startMs)return unavailable("SCORE_ASOF_UNVERIFIED");
  const id=String(input.raceId??"").trim();
  if(!/^\d{16}$/.test(id)||!new URL(source.url).pathname.endsWith("/"+id+"/")||new URL(source.url).hostname!=="keirin.kdreams.jp")return unavailable("SCORE_RACE_ID_UNVERIFIED");
  if(typeof rider.registrationNo!=="string")return unavailable("REGISTRATION_UNKNOWN");
  rows.push({carNo:String(rider.carNo??""),registrationNo:rider.registrationNo,score,sourceFetchedAt:source.fetchedAt,sourceUrl:source.url});
 }
 return fromInput(rows);
}
export function numericMemoLines(value:NumericComparison):string[]{
 const common=["numericMethod: "+NUMERIC_METHOD,"numericStatus: "+value.status];
 return value.status==="AVAILABLE"?[...common,"numericInput: "+JSON.stringify(value.input),"numericTop: "+JSON.stringify(value.top)]:[...common,"numericReason: "+value.reason];
}
export const NUMERIC_PROMPT = [
 "■ 第3方式：数値比較（非購入・正式INDEX採用ではない）",
 "各Rの[N. 数値比較素材]にあるnumericMethod / numericStatus / numericInput / numericTop（またはnumericReason）を、そのRの【設計メモ】に各1回そのまま転記してください。中止・素材未取得はUNAVAILABLEのまま。数値比較を通常の買い目・影目に混ぜず、点数・投資・候補数・実購入成績に含めない。",
 "計算方式はDB 120 A20100:K20105のPL_SCORE（競走得点のみ、係数0.2136018419562041、3段階の残存車softmaxの積、上位10組を比較）。Webが先に計算するのでGPTは係数・得点・確率・順位を改変しない。STAGE_WIN1や正式INDEX採用とは異なる独立参考枠。",
 "INDEX: RESEARCH_ONLY_NOT_USED は従来の購入判断・正式研究について維持。数値比較は非購入の別枠。発走後は参考TXTのみ。結果・最終オッズ・後から取得した得点を補わない。"
].join("\n");
export function parseNumericComparison(raw:string):{comparison?:NumericComparison;errors:string[]}{
 const lines=raw.normalize("NFKC").replace(/\r\n?/g,"\n").split("\n").map(s=>s.trim());
 const memo=lines.indexOf("【設計メモ】");
 const keys=["numericMethod","numericStatus","numericInput","numericTop","numericReason"];
 const all=Object.fromEntries(keys.map(k=>[k,lines.flatMap((l,i)=>l.startsWith(k+":")?[{index:i,value:l.slice(k.length+1).trim()}]:[])]));
 if(!keys.some(k=>all[k].length))return {errors:[]}; // old records unchanged
 const one=(k:string)=>all[k].length===1&&all[k][0].index>memo&&memo>=0?all[k][0].value:undefined;
 const fail=(reason:string)=>({errors:[reason]});
 if(keys.some(k=>all[k].length>1||all[k].some(r=>r.index<=memo))||one("numericMethod")!==NUMERIC_METHOD)return fail("NUMERIC_METHOD_OR_SECTION");
 const status=one("numericStatus");
 if(status==="UNAVAILABLE"){
  const reason=one("numericReason");
  if(!reason||!/^[A-Z_]+$/.test(reason)||all.numericInput.length||all.numericTop.length)return fail("NUMERIC_UNAVAILABLE_FORMAT");
  return {comparison:unavailable(reason),errors:[]};
 }
 if(status!=="AVAILABLE"||!one("numericInput")||!one("numericTop")||all.numericReason.length)return fail("NUMERIC_AVAILABLE_FORMAT");
 try{
  const input:unknown=JSON.parse(one("numericInput")!);
  if(!Array.isArray(input)||input.some(x=>!x||typeof x!=="object"||Object.keys(x).sort().join("|")!=="carNo|registrationNo|score|sourceFetchedAt|sourceUrl"||typeof x.carNo!=="string"||typeof x.registrationNo!=="string"||typeof x.score!=="number"))return fail("NUMERIC_INPUT_FORMAT");
  const clean=input.map(x=>({carNo:x.carNo,registrationNo:x.registrationNo,score:x.score,sourceFetchedAt:x.sourceFetchedAt,sourceUrl:x.sourceUrl}));
  const computed=fromInput(clean);
  if(computed.status!=="AVAILABLE")return fail("NUMERIC_INPUT_INVALID");
  const top:unknown=JSON.parse(one("numericTop")!);
  if(!Array.isArray(top)||top.length!==computed.top.length||top.some((x,i)=>!x||Object.keys(x).sort().join("|")!=="combination|probability"||x.combination!==computed.top[i].combination||x.probability!==computed.top[i].probability))return fail("NUMERIC_TOP_MISMATCH");
  return {comparison:computed,errors:[]};
 }catch{return fail("NUMERIC_JSON_INVALID");}
}
// Match the copied values to the exact currently selected material, and check
// score observation before the existing local paper plan's cutoff.
export function matchNumericComparison(raw:string,expected:NumericComparison,cutoff?:string):NumericComparison|undefined{
 const parsed=parseNumericComparison(raw);
 if(parsed.errors.length||!parsed.comparison)return undefined;
 const supplied=parsed.comparison;
 if(supplied.status==="UNAVAILABLE")return supplied;
 if(expected.status!=="AVAILABLE"||JSON.stringify(supplied.input)!==JSON.stringify(expected.input))return unavailable("MATERIAL_MISMATCH");
 if(!iso(cutoff)||supplied.input.some(r=>Date.parse(r.sourceFetchedAt)>=Date.parse(cutoff)))return unavailable("CUTOFF_ASOF_UNVERIFIED");
 return {...supplied,sourceStatus:"MATERIAL_MATCHED"};
}
