// Read-only, display-only 100 yen per distinct saved combination.
// Never use these values as purchase records, candidate counts or exports.
export type SimulationTicket={betType:"3連単"|"2車単";combination:string};
export type SimulationOfficial={state:"pending"|"excluded"|"confirmed";combo?:string;payouts?:Partial<Record<SimulationTicket["betType"],{combination:string;amount:number}>>};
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
 if(!official.combo||!validCombo(official.combo,3))return {status:"excluded",points};
 let payout=0,hit=false;
 for(const t of rows){
  const winning=t.betType==="2車単"?official.combo.split("-").slice(0,2).join("-"):official.combo;
  const officialPayout=official.payouts?.[t.betType];
  if(!officialPayout||officialPayout.combination!==winning||!Number.isSafeInteger(officialPayout.amount)||officialPayout.amount<=0)return {status:"payout-pending",points};
  if(t.combination===winning){hit=true;payout+=officialPayout.amount;}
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
