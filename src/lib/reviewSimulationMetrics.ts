// Read-only, display-only 100 yen per distinct saved combination.
// Never use these values as purchase records, candidate counts or exports.
export type SimulationTicket={betType:"3連単"|"2車単";combination:string};
export type WinningPayout={combination:string;amount:number};
export type SimulationOfficial={state:"pending"|"excluded"|"confirmed";combo?:string;payouts?:Partial<Record<SimulationTicket["betType"],WinningPayout>>;winningCombinations?:readonly string[];payoutRows?:Partial<Record<SimulationTicket["betType"],readonly WinningPayout[]>>};
type RankedRow={rank?:string;carNo?:string;registrationNo?:string|number;status?:string};
// Competition ranking (1,2,3,3,5...), not a fabricated single finish order.
export function rankedWinningCombinations(rows:readonly (RankedRow|string)[]):string[]|undefined{
 if(rows.length<3||rows.some(r=>typeof r==="string"||!r||!/^[1-9]$/.test(r.carNo??"")||!/^\d{6}$/.test(String(r.registrationNo??""))||!/^\d+$/.test(r.rank??"")||String(r.status??"").trim()!==""))return undefined;
 const sorted=[...(rows as RankedRow[])].sort((a,b)=>Number(a.rank)-Number(b.rank));
 if(new Set(sorted.map(r=>r.carNo)).size!==rows.length||new Set(sorted.map(r=>r.registrationNo)).size!==rows.length)return undefined;
 if(sorted.some((r,i)=>Number(r.rank)!==i+1&&(i===0||r.rank!==sorted[i-1].rank)))return undefined;
 const top=sorted.filter(r=>Number(r.rank)<=3), combinations:string[]=[];
 const visit=(order:string[],remaining:RankedRow[])=>{
  if(order.length===3){combinations.push(order.join("-"));return;}
  if(!remaining.length)return;
  const rank=Math.min(...remaining.map(r=>Number(r.rank)));
  for(const r of remaining.filter(r=>Number(r.rank)===rank))visit([...order,r.carNo!],remaining.filter(x=>x!==r));
 };
 visit([],top);return combinations.length?combinations.sort():undefined;
}
export function officialWinningPayouts(official:SimulationOfficial,betType:SimulationTicket["betType"]):readonly WinningPayout[]|undefined{
 if(official.state!=="confirmed")return undefined;
 const combos=official.winningCombinations??(official.combo?[official.combo]:[]);
 if(!combos.length||combos.some(c=>!validCombo(c,3))||new Set(combos).size!==combos.length)return undefined;
 const expected=[...new Set(combos.map(c=>betType==="2車単"?c.split("-").slice(0,2).join("-"):c))].sort();
 const single=official.payouts?.[betType];
 const rows=official.winningCombinations?official.payoutRows?.[betType]:single?[single]:undefined;
 if(!rows||rows.length!==expected.length||rows.some(r=>!Number.isSafeInteger(r.amount)||r.amount<=0)||JSON.stringify(rows.map(r=>r.combination).sort())!==JSON.stringify(expected))return undefined;
 return rows;
}
// Only a fully enumerated official dead heat can override the old single-combination exclusion.
export function verifiedDeadHeat(rows:readonly (RankedRow|string)[],payoutRows:NonNullable<SimulationOfficial["payoutRows"]>):SimulationOfficial|undefined{
 const winningCombinations=rankedWinningCombinations(rows);
 if(!winningCombinations||winningCombinations.length<2)return undefined;
 const official:SimulationOfficial={state:"confirmed",winningCombinations,payoutRows};
 return officialWinningPayouts(official,"3連単")&&officialWinningPayouts(official,"2車単")?official:undefined;
}
export type SimulationRow={status:"pending"|"excluded"|"payout-pending"|"settled";points:number;hit?:boolean;investment?:number;payout?:number};
const validCombo=(s:string,n:number)=>new RegExp("^[1-9]"+ "-[1-9]".repeat(n-1)+"$").test(s)&&new Set(s.split("-")).size===n;
export function simulateReviewTickets(tickets:readonly SimulationTicket[],official:SimulationOfficial):SimulationRow|undefined{
 if(!tickets.length)return undefined;
 const unique=new Map<string,SimulationTicket>();
 for(const t of tickets){
  if(!["3連単","2車単"].includes(t.betType)||!validCombo(t.combination,t.betType==="3連単"?3:2))return {status:"excluded",points:0};
  unique.set(t.betType+":"+t.combination,t);
 }
 const rows=[...unique.values()],points=rows.length;
 if(official.state!=="confirmed")return {status:official.state,points};
 if(!official.winningCombinations&&(!official.combo||!validCombo(official.combo,3)))return {status:"excluded",points};
 let payout=0,hit=false;
 for(const t of rows){
  const officialRows=officialWinningPayouts(official,t.betType);
  if(!officialRows)return {status:"payout-pending",points};
  const matched=officialRows.find(r=>r.combination===t.combination);
  if(matched){hit=true;payout+=matched.amount;}
 }
 return {status:"settled",points,hit,investment:points*100,payout};
}
export function aggregateReviewSimulation(rows:readonly (SimulationRow|undefined)[]){
 const present=rows.filter((r):r is SimulationRow=>r!==undefined);
 const settled=present.filter(r=>r.status==="settled");
 const investment=settled.reduce((n,r)=>n+(r.investment??0),0),payout=settled.reduce((n,r)=>n+(r.payout??0),0),hit=settled.filter(r=>r.hit).length;
 return {predicted:present.length,settled:settled.length,hit,investment,payout,profit:payout-investment,hitRate:settled.length?100*hit/settled.length:undefined,roi:investment?100*payout/investment:undefined,
 pending:present.filter(r=>r.status==="pending").length,payoutPending:present.filter(r=>r.status==="payout-pending").length,excluded:present.filter(r=>r.status==="excluded").length};
}
export type ReviewSimulationSummary=ReturnType<typeof aggregateReviewSimulation>;
