import { useEffect, useState } from "react";
import { PredictionStorageAuditPanel } from "./PredictionStorageAuditPanel";
import { predictionRetentionBlocked, predictionRetentionEnabled, previewPredictionRetention,
  pauseLegacyPredictionRetention, withPredictionWriteLock, PREDICTION_RETENTION_EVENT } from "../lib/predictionRetention";

type Preview = Awaited<ReturnType<typeof previewPredictionRetention>>;
export function PredictionRetentionPanel() {
  const [preview,setPreview]=useState<Preview>();
  const [legacyEnabled,setLegacyEnabled]=useState(false),[journal,setJournal]=useState(false);
  const [working,setWorking]=useState(false),[status,setStatus]=useState("");
  const supported=typeof navigator.locks?.request==="function";
  async function refresh() {
    try {
      setLegacyEnabled(predictionRetentionEnabled(localStorage));
      setJournal(predictionRetentionBlocked(localStorage));
      setPreview(await previewPredictionRetention(localStorage));
    } catch { setPreview(undefined);setStatus("保存状態を確認できません。整理は行いません。"); }
  }
  useEffect(()=>{
    const update=()=>void refresh();update();window.addEventListener("storage",update);window.addEventListener(PREDICTION_RETENTION_EVENT,update);
    return ()=>{window.removeEventListener("storage",update);window.removeEventListener(PREDICTION_RETENTION_EVENT,update);};
  },[]);
  async function pause() {
    setWorking(true);
    try {
      await withPredictionWriteLock(()=>pauseLegacyPredictionRetention(localStorage));
      setStatus("旧自動整理のON設定を解除しました。原本・中断記録は変更していません。");
      window.dispatchEvent(new Event(PREDICTION_RETENTION_EVENT));await refresh();
    } catch {setStatus("旧設定の解除を確認できません。旧版のタブをすべて閉じてください。");await refresh();}
    finally {setWorking(false);}
  }
  return <details style={{borderTop:"1px solid #e5e7eb",paddingTop:12}}>
    <summary>作業データの日次整理（JST 02:00）</summary>
    <div style={{display:"grid",gap:8,marginTop:10,fontSize:13}}>
      <PredictionStorageAuditPanel />
      <strong>自動整理: 安全停止中（原本を削除しません）</strong>
      <div>外部保全の確認機能が完成するまで、過去の正式予想・成績・参考原本も保持します。旧版のタブをすべて閉じてください。</div>
      {legacyEnabled && <div role="alert">旧ON設定が残っています。旧版の自動整理が動作する可能性があります。
        <button type="button" disabled={!supported||working} onClick={()=>void pause()}>旧自動整理のON設定を解除</button>
      </div>}
      <button type="button" disabled={working} onClick={()=>void refresh()}>整理件数を確認</button>
      {preview && <div role="status">
        運用日 {preview.activeDay} ／ 削除可能 0件 ／ 保護 {preview.held}件 ／ 当日・未来 {preview.retained}件
        <br/>旧方式の整理候補（削除不可） {preview.legacyCandidates}件
        <br/>予想 {preview.beforeSlots}件、結果 {preview.beforeResults}件（変更なし）
        <br/>推定保存量 {preview.beforeBytes.toLocaleString()}バイト（旧整理対象5キー、UTF-16換算）
        <br/>参考原本の件数は上の保存容量診断で確認してください。
      </div>}
      {journal && <div role="alert">旧整理の中断記録あり。自動再開・記録削除は行いません。既存の正式保存・出力保護を維持し、個別の復旧確認が必要です。</div>}
      {!supported && <div>排他制御を利用できないため、旧ON設定の自動解除も行いません。旧版タブを閉じてください。</div>}
      {status && <div role="status">{status}</div>}
    </div>
  </details>;
}
