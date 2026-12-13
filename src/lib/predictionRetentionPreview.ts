// C02: read-only reference-inclusive retention inventory. Never grants deletion.
import { PREDICTION_REFERENCE_ARCHIVE_KEY, readPredictionReferenceArchive } from "./predictionReferenceArchive";
import { getJstOperationalDate,isDailyWorkDate,previewPredictionRetention,
  PREDICTION_SLOT_STORAGE_KEY,PREDICTION_RESULT_STORAGE_KEY,DAILY_WORK_METRICS_KEY,
  DAILY_WORK_HITS_KEY,DAILY_WORK_FAVORITE_CACHE_KEY,PREDICTION_RETENTION_JOURNAL } from "./predictionRetention";

const keys=[PREDICTION_SLOT_STORAGE_KEY,PREDICTION_RESULT_STORAGE_KEY,DAILY_WORK_METRICS_KEY,
  DAILY_WORK_HITS_KEY,DAILY_WORK_FAVORITE_CACHE_KEY,PREDICTION_RETENTION_JOURNAL,PREDICTION_REFERENCE_ARCHIVE_KEY] as const;
type Count={past:number;active:number;future:number;unknown:number};
const empty=():Count=>({past:0,active:0,future:0,unknown:0});
export async function previewAllPredictionRetention(store:Pick<Storage,"getItem">,now=new Date()){
  const activeDay=getJstOperationalDate(now);
  const raw=new Map<string,string|null>(keys.map(key=>[key,store.getItem(key)]));
  const snapshot={getItem:(key:string)=>raw.get(key)??null};
  const referenceRaw=snapshot.getItem(PREDICTION_REFERENCE_ARCHIVE_KEY);
  const bytes=referenceRaw===null?0:2*referenceRaw.length;
  // Keep the original reader's all-or-nothing validation; no invented zero for unreadable data.
  let reference: {status:"READABLE";count:number;counts:Count;draftCount:number;days:{date:string;count:number}[];bytes:number}
    | {status:"UNREADABLE";count:null;counts:null;draftCount:null;days:[];bytes:number};
  try{
    const rows=readPredictionReferenceArchive(snapshot),counts=empty(),days=new Map<string,number>();
    let draftCount=0;
    for(const row of rows){
      const date=isDailyWorkDate(row.date)?row.date:null;
      counts[date===null?"unknown":date<activeDay?"past":date===activeDay?"active":"future"]++;
      if(date!==null)days.set(date,(days.get(date)??0)+1);
      if(row.kind==="raw-draft")draftCount++;
    }
    reference={status:"READABLE",count:rows.length,counts,draftCount,days:[...days].sort(([a],[b])=>a.localeCompare(b)).map(([date,count])=>({date,count})),bytes};
  }catch{reference={status:"UNREADABLE",count:null,counts:null,draftCount:null,days:[],bytes};}
  const legacy=await previewPredictionRetention(snapshot,now);
  // Detect observed changes during capture/analysis; cooperative snapshots are not a lock
  // against obsolete or non-cooperating writers. No raw strings escape this function.
  if(keys.some(key=>store.getItem(key)!==raw.get(key)))throw Error("Storage changed during retention preview");
  return {...legacy,reference,allValueBytes:legacy.beforeBytes+bytes,deletableCount:0 as const,
    capturedAt:now.toISOString()};
}
