import {useRef,useState} from "react";
import {predictionWorkReadSource} from "../lib/predictionUiQaSource";
import {verifyReviewRecordCoverage} from "../lib/reviewRecordCoverage";
type Props={expected:string;kind:"予想"|"結果";date:string;venue:string};
type Coverage=Awaited<ReturnType<typeof verifyReviewRecordCoverage>>;
export function ReviewTxtVerification({expected,kind,date,venue}:Props){
  const [outcome,setOutcome]=useState<{expected:string;coverage:Coverage|null;error:boolean}|null>(null);
  const [working,setWorking]=useState(false),generation=useRef(0);
  async function verify(file:File){
    const current=++generation.current,snapshot=expected;
    setWorking(true);setOutcome(null);
    try{
      const coverage=await verifyReviewRecordCoverage(predictionWorkReadSource(),{date,venue,kind,expected:snapshot,file});
      if(current===generation.current)setOutcome({expected:snapshot,coverage,error:false});
    }catch{
      if(current===generation.current)setOutcome({expected:snapshot,coverage:null,error:true});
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
    {visible?.coverage&&<div role="status">
      {visible.coverage.check.status==="MATCH"?"表示中の出力と完全一致":visible.coverage.check.status==="MISMATCH"?"不一致（現在の出力と異なります）":"比較対象がありません"}
      <div>比較対象 {visible.coverage.check.expectedBytes.toLocaleString()} bytes ／ ファイル {visible.coverage.check.fileBytes.toLocaleString()} bytes</div>
      {visible.coverage.check.sha256&&<div style={{overflowWrap:"anywhere"}}>SHA-256: {visible.coverage.check.sha256}</div>}
    </div>}
    {visible?.coverage?.status==="CHECKED"&&<section aria-label="原本単位の保全確認" style={{marginTop:8,borderTop:"1px solid #e5e7eb",paddingTop:8}}>
      <strong>原本単位の保全確認（取得時点・読取専用）</strong>
      <div>原文一致を確認 {visible.coverage.exactTextCount}件 ／ 対象会場の保護 {visible.coverage.protectedCount}件 ／ 削除可能 0件</div>
      <div>構造化情報を含む完全復元証拠: 未成立</div>
      {visible.coverage.unknownAreas.length>0&&<div role="alert">読取不能領域: {visible.coverage.unknownAreas.join(" / ")}（件数不明・全体保護）</div>}
      <div>日付・対象不明のため割当不能（全日分）: {Object.values(visible.coverage.unassigned).reduce((a,b)=>a+b,0)}件</div>
      {visible.coverage.journal&&<div role="alert">旧整理中断記録あり・保護継続</div>}
      <details><summary>原本ごとの確認結果</summary>
        {visible.coverage.rows.map(row=><div key={row.kind+":"+row.ordinal}>
          {row.raceNumber}R ／ {row.kind==="formal"?"正式":row.kind==="reference"?"参考履歴":"成績"} #{row.ordinal} ／ {row.rawCoverage==="EXACT_TEXT_PRESENT"?"原文文字列一致":row.rawCoverage==="NO_RAW"?"原文なし・構造化情報未照合":"原文一致未確認"} ／ 保護
        </div>)}
      </details>
      <small>同じ原文の履歴が複数あっても原文一致は保存識別子・保存証拠の一致ではありません。選択日・会場の取得時点の集計で、永続的な保全受領記録は発行しません。</small>
    </section>}
    <small>一致は選択したファイルと画面出力の一致だけを示します。全履歴・構造化保存証拠・外部保存の継続性を保証せず、削除許可にはなりません。結果は保存・送信しません。削除可能 0件。</small>
  </details>;
}
