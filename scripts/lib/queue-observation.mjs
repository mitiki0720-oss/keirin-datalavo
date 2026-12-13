// Read-only queue evidence. No cancellation, ignore-list or dispatch in this module.
export const QUEUE_INCIDENTS=Object.freeze([
 Object.freeze({id:45414870392,created:"2026-11-24T14:30:34Z",sha:"c1b3f4bdc6de8dcd68b6a112e5492c70a3e32246",event:"workflow_dispatch",group:"keirin-today-race-data"}),
 Object.freeze({id:34748581842,created:"2026-09-13T08:50:47Z",sha:"c9ac0b10174a077db98b25acbf82d8b85d877a75",event:"schedule",group:"pages"})
]);
export const ACTIVE_STATES=["queued","in_progress","pending","requested","waiting"];
const repo="mitiki0720-oss/keirin-datalavo",workflow=270201360,path=".github/workflows/update-today-race-data.yml";
const t=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}T.*Z$/.test(x)?Date.parse(x):NaN;
const idOk=x=>Number.isSafeInteger(x)&&x>0;
export function validRun(r,ms) {return idOk(r?.id)&&r.workflow_id===workflow&&r.path===path&&r.head_branch==="main"&&r.repository?.full_name===repo&&r.head_repository?.full_name===repo&&Number.isFinite(t(r.created_at))&&t(r.created_at)<=ms&&Number.isFinite(t(r.updated_at))&&t(r.updated_at)>=t(r.created_at)&&t(r.updated_at)<=ms&&[...ACTIVE_STATES,"completed"].includes(r.status);}
const same=(a,b)=>a.id===b.id&&a.status===b.status&&a.updated_at===b.updated_at&&a.run_attempt===b.run_attempt;
export async function completeList(getPage) {
 const out=[],seen=new Set();let count=null;
 for(let page=1;page<=10;page++){
  const d=await getPage(page);
  if(!Number.isSafeInteger(d?.total_count)||d.total_count<0||d.total_count>=1000||!Array.isArray(d.workflow_runs)||d.workflow_runs.length>100|| (count!==null&&count!==d.total_count))throw Error("RUN_LIST_INCOMPLETE");
  count=d.total_count;
  for(const r of d.workflow_runs){if(!idOk(r?.id)||seen.has(r.id))throw Error("RUN_LIST_DUPLICATE_OR_INVALID");seen.add(r.id);out.push(r);}
  if(out.length===count)return out;
  if(out.length>count||d.workflow_runs.length!==100)throw Error("RUN_LIST_INCOMPLETE");
 }
 throw Error("RUN_LIST_INCOMPLETE");
}
export async function observeQueue({getQueued,getRun,getJobs,now=()=>new Date()}){
 const result={schema:"queue-observation-v1",complete:false,stale:[],terminal:[],knownActive:[],errors:[]};
 let queued=[];
 try{queued=await getQueued();if(!Array.isArray(queued)||new Set(queued.map(r=>r.id)).size!==queued.length||queued.some(r=>!validRun(r,now().getTime())||r.status!=="queued"))throw Error("QUEUE_LIST_INVALID");result.complete=true;}catch{result.errors.push("QUEUE_LIST_UNAVAILABLE");return result;}
 const ms=now().getTime(),map=new Map(queued.map(r=>[r.id,r]));
 const add=r=>{if(r.status==="queued"&&ms-t(r.updated_at)>=86400000)result.stale.push({id:r.id,createdAt:r.created_at,updatedAt:r.updated_at,ageMinutes:Math.floor((ms-t(r.updated_at))/60000),conflict:false,jobCount:null});};
 queued.forEach(add);
 for(const e of QUEUE_INCIDENTS){
  try{
   const r=await getRun(e.id);
   if(!validRun(r,now().getTime())||r.id!==e.id||r.head_sha!==e.sha||r.created_at!==e.created||r.event!==e.event)throw Error("INCIDENT_IDENTITY_HOLD");
   if(r.status==="completed"&&typeof r.conclusion==="string"&&r.conclusion.length&&!map.has(r.id)){result.terminal.push(r.id);continue;}
   if(r.status==="completed"||r.status==="queued"&&(!map.has(r.id)||!same(r,map.get(r.id)))||r.status!=="queued"&&map.has(r.id))throw Error("INCIDENT_LIST_CONFLICT");
   result.knownActive.push(r);
   const stale=result.stale.find(x=>x.id===e.id);
   if(stale&&r.run_attempt===1&&r.updated_at===e.created&&r.conclusion===null){
    const j=await getJobs(e.id),last=await getRun(e.id);
    if(!validRun(last,now().getTime())||!same(last,r)||last.head_sha!==e.sha||last.created_at!==e.created||last.event!==e.event||last.conclusion!==null)throw Error("INCIDENT_STATE_CHANGED");
    if(!Number.isSafeInteger(j?.total_count)||j.total_count<0||!Array.isArray(j.jobs)||j.jobs.length>j.total_count)throw Error("INCIDENT_JOBS_UNKNOWN");
    stale.jobCount=j.total_count;
    // This is the still-observed signature of the prior rejected ordinary cancel,
    // not a claim about the internal queue or proof that the run can never execute.
    if(j.total_count===0&&j.jobs.length===0){stale.conflict=true;stale.cancelEvidenceRunId=49059168804;stale.historicalGroup=e.group;}
   }
  }catch(e2){result.complete=false;result.errors.push("INCIDENT_READBACK_HOLD:"+e.id);}
 }
 return result;
}
export function queueIssues(q){
 const issues=[];
 if(q?.schema!=="queue-observation-v1"||q.complete!==true)issues.push(["CRITICAL","QUEUE_INSPECTION_UNAVAILABLE",null,"全件照合未確認"]);
 for(const r of q?.stale??[])if(idOk(r.id)){
  issues.push(["CRITICAL","STALE_QUEUED_RUN_HOLD",String(r.id),String(r.ageMinutes)+"分 / queued"]);
  if(r.conflict===true)issues.push(["CRITICAL","QUEUE_STATE_CONFLICT",String(r.id),"通常キャンセル拒否記録 "+r.cancelEvidenceRunId+" / ジョブ0件"]);
 }
 return issues;
}
export function manualDateAllowed(event,dryRun,expectedDate,now){
 if(event!=="workflow_dispatch"||dryRun===true)return true;
 return /^\d{4}-\d{2}-\d{2}$/.test(expectedDate??"")&&expectedDate===new Date(now.getTime()+9*3600000).toISOString().slice(0,10);
}
