import { useEffect, useState } from "react";
import {
  confirmPredictionBackup, getJstOperationalDate, makePredictionBackup, predictionRetentionBlocked,
  PREDICTION_RETENTION_ENABLED, PREDICTION_RETENTION_EVENT, predictionRetentionEnabled,
  previewPredictionRetention, runPredictionRetention, withPredictionWriteLock,
} from "../lib/predictionRetention";

type Preview = Pick<Awaited<ReturnType<typeof previewPredictionRetention>>,
  "activeDay" | "held" | "retained" | "journal" | "pairCount" | "resultOnlyCount" | "beforeSlots" | "beforeResults" | "nextSlots" | "nextResults" | "beforeBytes" | "afterBytes"> & { eligible: number };

export function PredictionRetentionPanel() {
  const [date,setDate] = useState(getJstOperationalDate);
  const [allDates,setAllDates] = useState(false);
  const [file,setFile] = useState<File>();
  const [kept,setKept] = useState(false);
  const [consent,setConsent] = useState(false);
  const [preview,setPreview] = useState<Preview>();
  const [enabled,setEnabled] = useState(false);
  const [status,setStatus] = useState("");
  const [working,setWorking] = useState(false);
  const supported = typeof navigator !== "undefined" && typeof navigator.locks?.request === "function" && Boolean(crypto.subtle);

  async function refresh() {
    try {
      const {selected,activeDay,held,retained,journal,pairCount,resultOnlyCount,beforeSlots,beforeResults,nextSlots,nextResults,beforeBytes,afterBytes}
        = await previewPredictionRetention(window.localStorage);
      setPreview({eligible:selected.length,activeDay,held,retained,journal,pairCount,resultOnlyCount,beforeSlots,beforeResults,nextSlots,nextResults,beforeBytes,afterBytes});
      setEnabled(predictionRetentionEnabled(window.localStorage));
    } catch {
      setPreview(undefined);
      setStatus("保存状態を読み取れません。整理は行いません。");
    }
  }

  useEffect(() => {
    const update = () => void refresh();
    window.addEventListener(PREDICTION_RETENTION_EVENT,update);
    window.addEventListener("storage",update);
    return () => {
      window.removeEventListener(PREDICTION_RETENTION_EVENT,update);
      window.removeEventListener("storage",update);
    };
  }, []);

  function download() {
    try {
      const raw = makePredictionBackup(window.localStorage,location.origin);
      const url = URL.createObjectURL(new Blob([raw],{type:"application/json"}));
      const anchor = document.createElement("a");
      anchor.href=url; anchor.download=`kurari-browser-backup-${Date.now()}.json`;
      anchor.click();
      window.setTimeout(()=>URL.revokeObjectURL(url),10_000);
      setStatus("保管先でファイルを確認してください。ダウンロード操作だけでは保全確認になりません。");
    } catch { setStatus("バックアップを作成できませんでした。"); }
  }

  async function action(run: () => Promise<string>) {
    setWorking(true);
    try { setStatus(await run()); await refresh(); }
    catch { setStatus("操作を完了できません。未確認データは整理せず、保存状態を確認してください。"); await refresh(); }
    finally { setWorking(false); }
  }

  return (
    <details style={{borderTop:"1px solid #e5e7eb",paddingTop:12}}>
      <summary>保存データの保全・日次整理（JST 02:00）</summary>
      <div style={{display:"grid",gap:8,marginTop:10,fontSize:13}}>
        <div style={{display:"flex",flexWrap:"wrap",gap:8}}>
          <button type="button" onClick={()=>void refresh()}>整理件数を確認</button>
          <button type="button" onClick={download}>保全用JSONを取得</button>
        </div>
        {preview && <div role="status">
          運用日 {preview.activeDay} ／ 削除候補 {preview.eligible}件（予想・結果 {preview.pairCount}組／結果のみ {preview.resultOnlyCount}件） ／ 未保全・不整合 {preview.held}件 ／ 当日・未来 {preview.retained}件
          <br />予想 {preview.beforeSlots}→{preview.nextSlots}件、結果 {preview.beforeResults}→{preview.nextResults}件
          <br />推定保存量 {preview.beforeBytes.toLocaleString()}→{preview.afterBytes.toLocaleString()}バイト（2キー、UTF-16換算）
          {preview.journal && <div>整理の復元待ちです。集計・正式出力と書き込みを停止しています。</div>}
          {preview.held > 0 && <div>保全を確認できない旧データは削除しません。</div>}
        </div>}
        <label><input type="checkbox" checked={allDates} onChange={event=>{setAllDates(event.currentTarget.checked);setKept(false);}} /> ファイル内の全日付をまとめて確認</label>
        <label>保全対象日 <input type="date" disabled={allDates} value={date} onChange={event=>{setDate(event.currentTarget.value);setKept(false);}} /></label>
        <label>保存済みバックアップJSON <input type="file" accept=".json,application/json" onChange={event=>{setFile(event.currentTarget.files?.[0]);setKept(false);}} /></label>
        <label><input type="checkbox" checked={kept} onChange={event=>setKept(event.currentTarget.checked)} /> 対象日の予想・結果TXT／summaryと保全JSONを私有領域に保管した</label>
        <button type="button" disabled={!supported || working || !kept || !file || (!allDates && !date)}
          onClick={()=>void action(async()=>{
            const input=await file!.text();
            const count=await withPredictionWriteLock(()=>confirmPredictionBackup(window.localStorage,input,location.origin,allDates ? undefined : date));
            setKept(false);
            return count ? `${count}件の保全を確認しました。` : "一致する予想・結果または単独結果がありません。削除候補には追加していません。";
          })}>{allDates ? "全日付の保全を確認" : "この日の保全を確認"}</button>
        {!enabled && !preview?.journal && <label><input type="checkbox" checked={consent} onChange={event=>setConsent(event.currentTarget.checked)} /> 対象件数を確認し、別の旧タブを閉じた</label>}
        <button type="button" disabled={!supported || working || (!enabled && !preview?.journal && (!consent || !preview || !preview.eligible))}
          onClick={()=>void action(async()=>{
            return withPredictionWriteLock(async()=>{
              const blocked=predictionRetentionBlocked(window.localStorage);
              if (enabled!==predictionRetentionEnabled(window.localStorage)
                || blocked!==Boolean(preview?.journal)) {
                return "別のタブで整理状態が変更されました。もう一度確認してください。";
              }
              if (enabled && !blocked) {
                window.localStorage.removeItem(PREDICTION_RETENTION_ENABLED);
                return "自動整理を停止しました。";
              }
              if (!blocked) {
                const current=await previewPredictionRetention(window.localStorage);
                if (!preview || current.activeDay!==preview.activeDay || current.selected.length!==preview.eligible
                  || current.held!==preview.held || current.retained!==preview.retained
                  || current.beforeBytes!==preview.beforeBytes || current.afterBytes!==preview.afterBytes) {
                  setConsent(false);
                  return "対象が変わりました。件数をもう一度確認してください。";
                }
                window.localStorage.setItem(PREDICTION_RETENTION_ENABLED,"true");
              }
              const count=await runPredictionRetention(window.localStorage);
              window.dispatchEvent(new Event(PREDICTION_RETENTION_EVENT));
              return `整理完了: ${count}件`;
            });
          })}>{preview?.journal ? "安全な復元を再試行" : enabled ? "自動整理を停止" : "保全済みデータの自動整理を開始"}</button>
        {!supported && <div>ブラウザの排他制御を利用できないため、整理は行いません。</div>}
        {status && <div role="status">{status}</div>}
      </div>
    </details>
  );
}
