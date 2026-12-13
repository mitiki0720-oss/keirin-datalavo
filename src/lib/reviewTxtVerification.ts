// STEP05-C03a: compare a user-selected local file against the CURRENT displayed
// Review TXT projection. This is not a receipt for recoverability of stored records.
// No storage, network, export, normalization, deletion or authority to retire.
export type ReviewTxtCheck={status:"MATCH"|"MISMATCH"|"EMPTY_EXPECTED";expectedBytes:number;fileBytes:number;sha256:string|null;deletableCount:0};
export async function verifyReviewTxtBytes(expected:string,file:Pick<Blob,"size"|"arrayBuffer">):Promise<ReviewTxtCheck>{
  const bytes=new TextEncoder().encode(expected);
  const base={expectedBytes:bytes.length,fileBytes:file.size,sha256:null,deletableCount:0 as const};
  if(!expected.trim())return {...base,status:"EMPTY_EXPECTED"};
  if(file.size!==bytes.length)return {...base,status:"MISMATCH"};
  const actual=new Uint8Array(await file.arrayBuffer());
  if(actual.length!==bytes.length||actual.some((v,i)=>v!==bytes[i]))return {...base,status:"MISMATCH"};
  const hash=await crypto.subtle.digest("SHA-256",actual);
  return {...base,status:"MATCH",sha256:Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("")};
}
