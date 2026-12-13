import { useEffect, useState } from "react";
import { PredictionStorageAuditPanel } from "./PredictionStorageAuditPanel";
import { predictionRetentionBlocked, predictionRetentionEnabled, previewPredictionRetention,
  runPredictionRetention, pruneExpiredSessionWorkData, withPredictionWriteLock,
  PREDICTION_RETENTION_ENABLED, PREDICTION_RETENTION_EVENT } from "../lib/predictionRetention";

type Preview = Awaited<ReturnType<typeof previewPredictionRetention>>;
export function PredictionRetentionPanel() {
  const [preview,setPreview]=useState<Preview>();
  const [enabled,setEnabled]=useState(false),[consent,setConsent]=useState(false);
  const [working,setWorking]=useState(false),[status,setStatus]=useState("");
  const supported=typeof navigator.locks?.request==="function" && Boolean(crypto.subtle);
  async function refresh() {
    try { setPreview(await previewPredictionRetention(localStorage));setEnabled(predictionRetentionEnabled(localStorage)); }
    catch { setPreview(undefined);setStatus("保存状態を確認できません。整理は行いません。"); }
  }
  useEffect(()=>{
    const update=()=>void refresh();update();window.addEventListener("storage",update);window.addEventListener(PREDICTION_RETENTION_EVENT,update);
    return ()=>{window.removeEventListener("storage",update);window.removeEventListener(PREDICTION_RETENTION_EVENT,update);};
  },[]);
  async function toggle() {
    setWorking(true);
    try {
      const message=await withPredictionWriteLock(async()=>{
        const blocked=predictionRetentionBlocked(localStorage),currentEnabled=predictionRetentionEnabled(localStorage);
        if(currentEnabled!==enabled || blocked!==Boolean(preview?.journal)) throw Error("State changed");
        if(enabled && !blocked) {localStorage.removeItem(PREDICTION_RETENTION_ENABLED);return "自動整理を停止しました。";}
        if(!blocked) {
          if(!consent || !preview) throw Error("Consent required");
          const current=await previewPredictionRetention(localStorage);
          if(current.activeDay!==preview.activeDay || current.beforeBytes!==preview.beforeBytes
            || current.afterBytes!==preview.afterBytes || current.selected.length!==preview.selected.length) throw Error("Preview changed");
          localStorage.setItem(PREDICTION_RETENTION_ENABLED,"true");
        }
        const count=await runPredictionRetention(localStorage);
        pruneExpiredSessionWorkData(sessionStorage);
        return `日次整理: ${count}件。次回以降は毎日JST 02:00に実行します。`;
      });
      setStatus(message);setConsent(false);window.dispatchEvent(new Event(PREDICTION_RETENTION_EVENT));await refresh();
    } catch {setConsent(false);setStatus("整理を完了できません。保存状態を確認してください。");await refresh();}
    finally {setWorking(false);}
  }
  return <details style={{borderTop:"1px solid #e5e7eb",paddingTop:12}}>
    <summary>作業データの日次整理（JST 02:00）</summary>
    <div style={{display:"grid",gap:8,marginTop:10,fontSize:13}}>
      <PredictionStorageAuditPanel />
      <div>自動整理: {enabled?"ON":"OFF"}</div>
      <button type="button" disabled={working} onClick={()=>void refresh()}>整理件数を確認</button>
      {preview && <div role="status">
        運用日 {preview.activeDay} ／ 整理対象 {preview.selected.length}件 ／ 保護 {preview.held}件 ／ 当日・未来 {preview.retained}件
        <br/>予想 {preview.beforeSlots}→{preview.nextSlots}件、結果 {preview.beforeResults}→{preview.nextResults}件
        <br/>推定保存量 {preview.beforeBytes.toLocaleString()}→{preview.afterBytes.toLocaleString()}バイト（対象5キー、UTF-16換算）
        {preview.journal && <div>整理の復元待ちです。書込・正式出力を停止しています。</div>}
      </div>}
      {!enabled && !preview?.journal && <label><input type="checkbox" checked={consent} onChange={e=>setConsent(e.currentTarget.checked)}/>
        前日以前の作業データは毎日午前2時に失効します。外部保存を忘れた分も対象になることを了承し、旧版のタブを閉じた</label>}
      <button type="button" disabled={!supported || working || (!enabled && !preview?.journal && (!consent || !preview))} onClick={()=>void toggle()}>
        {preview?.journal?"安全な復元を再試行":enabled?"自動整理を停止":"日次の自動整理を有効にする"}
      </button>
      {!supported && <div>排他制御を利用できないため、整理は行いません。</div>}
      {status && <div role="status">{status}</div>}
    </div>
  </details>;
}
