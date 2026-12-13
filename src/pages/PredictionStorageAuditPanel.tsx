import { auditPredictionStorage } from "../lib/predictionStorageAudit";
import { getJstOperationalDate } from "../lib/predictionRetention";
import { useState } from "react";

type Audit = ReturnType<typeof auditPredictionStorage>;
const mib=(n:number)=>(n/1048576).toFixed(3);
export function PredictionStorageAuditPanel() {
  const [report,setReport]=useState<{local:Audit;session:Audit}|null>(null);
  const [error,setError]=useState(false);
  function inspect() {
    try {
      const day=getJstOperationalDate();
      setReport({local:auditPredictionStorage(window.localStorage,day),session:auditPredictionStorage(window.sessionStorage,day)});
      setError(false);
    } catch {setReport(null);setError(true);}
  }
  return <section style={{display:"grid",gap:6,borderTop:"1px solid #e5e7eb",paddingTop:8}}>
    <strong>保存容量の診断（読取専用）</strong>
    <button type="button" onClick={inspect}>現在の保存容量・日付別件数を確認</button>
    <small>UTF-16換算の推定値。ブラウザの正確なquotaではありません。原文の変更・削除・送信は行いません。</small>
    {error && <div role="status">保存領域の読み取りに失敗しました。データは変更していません。</div>}
    {report && <div role="status">
      運用日（JST 02:00境界）: {report.local.day}
      {(["local","session"] as const).map(scope=>{
        const a=report[scope];
        return <div key={scope} style={{marginTop:8}}>
          <strong>{scope==="local"?"localStorage（同一オリジン共有）":"sessionStorage（現在のタブ）"}</strong>
          <div>合計 {mib(a.totalBytes)} MiB ／ 競輪系キー {mib(a.totals.keirin)} ／ 競艇系キー {mib(a.totals.boat)} ／ その他 {mib(a.totals.other)}</div>
          {a.rows.map(row=><div key={row.key} style={{overflowWrap:"anywhere",marginTop:4}}>
            {row.key}: {mib(row.bytes)} MiB
            {row.detail?.status==="COUNTED" && <div>
              全{row.detail.count}件 ／ 過去{row.detail.counts.past} ／ 当日{row.detail.counts.active} ／ 未来{row.detail.counts.future} ／ 不明{row.detail.counts.unknown} ／ pending {row.detail.pending}
              <br/>原文JSON文字列 {mib(row.detail.rawBytes)} MiB ／ predictionJson {mib(row.detail.structuredBytes)} MiB（内訳推定）
            </div>}
            {row.detail && row.detail.status!=="COUNTED" && <div>形式確認不能: {row.detail.status}</div>}
          </div>)}
        </div>;
      })}
      <small>キー接頭辞による分類です。診断は取得時点の概算で、同時変更の完全な検出や原本の適格性を保証しません。</small>
    </div>}
  </section>;
}
