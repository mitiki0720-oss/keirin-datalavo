import {parseNumericComparison, NUMERIC_METHOD} from "./numericPrediction.ts";
import {isKeirinPredictionHeld} from "./keirinPredictionCanonicalFormat.ts";
import {rankedWinningCombinations} from "./reviewSimulationMetrics.ts";

export type NumericReviewStatus = "hit"|"miss"|"pending"|"excluded"|"unavailable"|"not-recorded";
export type NumericReview = {status:NumericReviewStatus; reason?:string};
type ResultRow={rank?:string;carNo?:string;registrationNo?:string|number;status?:string};
export function evaluateNumericReview(input:{
 comparison?:unknown; predictionText?:string; validated:boolean; declaredComparisonAccepted?:boolean; blocked:boolean; cancelled:boolean;
 official:boolean; confirmed:boolean; settlementEligible:boolean; finish?:readonly (string|ResultRow)[];
 resultCombination?:string; resultCombinations?:readonly string[];
}):NumericReview {
 const result=(status:NumericReviewStatus,reason?:string):NumericReview=>({status,...(reason?{reason}:{})});
 if(input.comparison==null)return result("not-recorded");
 const v=input.comparison as Record<string,unknown>;
 if(v.status==="UNAVAILABLE")return result("unavailable","INPUT_UNAVAILABLE");
 // MATERIAL_DECLARED is accepted only for public-JSON records whose
 // pre-deadline publication evidence was verified by the caller. The parser
 // below still recomputes the top 10 from the declared input.
 const sourceAccepted=v.sourceStatus==="MATERIAL_MATCHED"||(input.declaredComparisonAccepted===true&&v.sourceStatus==="MATERIAL_DECLARED");
 if(!input.validated||v.version!==1||v.method!==NUMERIC_METHOD||v.status!=="AVAILABLE"||!sourceAccepted)return result("unavailable","NOT_MATCHED_SAVE");
 const raw=input.predictionText??"";
 const parsed=parseNumericComparison(raw);
 if(parsed.errors.length||parsed.comparison?.status!=="AVAILABLE"||
 JSON.stringify(v.input)!==JSON.stringify(parsed.comparison.input)||JSON.stringify(v.top)!==JSON.stringify(parsed.comparison.top))return result("unavailable","SAVED_COMPARISON_CONFLICT");
 if(isKeirinPredictionHeld(raw)||!/^evaluationEligibility:\s*PRE_ELIGIBLE\s*$/m.test(raw.normalize("NFKC"))||
 !/^analysisTimeClass:\s*PRE_START\s*$/m.test(raw.normalize("NFKC")))return result("excluded","REFERENCE_ONLY");
 if(input.cancelled)return result("excluded","CANCELLED_OR_REFUND");
 if(input.blocked||!input.official||!input.confirmed)return result("pending","OFFICIAL_RESULT_PENDING");
 if(!input.settlementEligible)return result("excluded","RESULT_NOT_ELIGIBLE");
 const rows=input.finish??[], expected=parsed.comparison.input;
 if(rows.length!==expected.length||rows.some(r=>typeof r==="string"||!r||String(r.status??"").trim()!==""))return result("excluded","RESULT_EXCEPTION_OR_ROSTER");
 const finish=rows as ResultRow[];
 const sorted=[...finish].sort((a,b)=>Number(a.rank)-Number(b.rank));
 if((!input.resultCombinations&&sorted.some((r,i)=>r.rank!==String(i+1)))||new Set(finish.map(r=>r.carNo)).size!==expected.length||
 finish.some(r=>!expected.some(e=>e.carNo===r.carNo&&e.registrationNo===r.registrationNo)))return result("excluded","RESULT_ID_OR_RANK_CONFLICT");
 if(input.resultCombinations){
  const combos=rankedWinningCombinations(finish);
  if(!combos||combos.length<2||JSON.stringify(combos)!==JSON.stringify([...input.resultCombinations].sort()))return result("excluded","RESULT_COMBINATION_CONFLICT");
  return result(parsed.comparison.top.some(t=>combos.includes(t.combination))?"hit":"miss");
 }
 const combo=sorted.slice(0,3).map(r=>r.carNo).join("-");
 if(combo!==input.resultCombination)return result("excluded","RESULT_COMBINATION_CONFLICT");
 return result(parsed.comparison.top.some(t=>t.combination===combo)?"hit":"miss");
}
export function aggregateNumericReview(races:readonly {hasPrediction:boolean;numericPerformance?:NumericReview}[]){
 const counts={hit:0,miss:0,pending:0,excluded:0,unavailable:0,"not-recorded":0};
 for(const r of races)if(r.hasPrediction)counts[r.numericPerformance?.status??"not-recorded"]++;
 const evaluated=counts.hit+counts.miss;
 return {...counts,evaluated,recorded:evaluated+counts.pending+counts.excluded+counts.unavailable,hitRate:evaluated?counts.hit/evaluated*100:undefined};
}
