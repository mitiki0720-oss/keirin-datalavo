import {useRef,useState} from "react";
import {verifyReviewTxtBytes,type ReviewTxtCheck} from "../lib/reviewTxtVerification";
type Props={expected:string;kind:"予想"|"結果"};
export function ReviewTxtVerification({expected,kind}:Props){
  const [outcome,setOutcome]=useState<{expected:string;result:ReviewTxtCheck|null;error:boolean}|null>(null);
  const [working,setWorking]=useState(false),generation=useRef(0);
  async function verify(file:File){
    const current=++generation.current,snapshot=expected;
    setWorking(true);setOutcome(null);
    try{
      const result=await verifyReviewTxtBytes(snapshot,file);
      if(current===generation.current)setOutcome({expected:snapshot,result,error:false});
    }catch{
      if(current===generation.current)setOutcome({expected:snapshot,result:null,error:true});
    }finally{if(current===generation.current)setWorking(false);}
  }
  const visible=outcome?.expected===expected?outcome:null;
  return <details style={{marginTop:8,fontSize:12,lineHeight:1.6}}>
    <summary>{kind}TXTの一致確認（任意・読取専用）</summary>
    <div>手動保存済みTXTを選択し、現在の会場別まとめの出力内容とバイト単位で比較します。日常のコピー・TXT操作に追加必須の手順ではありません。</div>
    <label>{kind}TXTを選択 <input aria-label={kind+"TXT一致確認"} type="file" accept=".txt,text/plain" disabled={working||!expected.trim()} onChange={e=>{
      const file=e.currentTarget.files?.[0];e.currentTarget.value="";if(file)void verify(file);
    }}/></label>
    {working&&<div role="status">照合中</div>}
    {outcome&&!visible&&<div role="status">表示内容が変更されました。以前の照合結果は無効です。</div>}
    {visible?.error&&<div role="alert">ファイルの読取・照合に失敗しました。</div>}
    {visible?.result&&<div role="status">
      {visible.result.status==="MATCH"?"表示中の出力と完全一致":visible.result.status==="MISMATCH"?"不一致（現在の出力と異なります）":"比較対象がありません"}
      <div>比較対象 {visible.result.expectedBytes.toLocaleString()} bytes ／ ファイル {visible.result.fileBytes.toLocaleString()} bytes</div>
      {visible.result.sha256&&<div style={{overflowWrap:"anywhere"}}>SHA-256: {visible.result.sha256}</div>}
    </div>}
    <small>一致は選択したファイルと画面出力の一致だけを示します。全履歴・構造化保存証拠・外部保存の継続性を保証せず、削除許可にはなりません。結果は保存・送信しません。削除可能 0件。</small>
  </details>;
}
