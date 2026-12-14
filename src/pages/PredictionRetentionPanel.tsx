import { useEffect, useState } from "react";
import {predictionBackendIsActive,readActivePredictionSummary} from "../lib/predictionUiQaSource";
import { PredictionMigrationPreparationPanel } from "./PredictionMigrationPreparationPanel";
import { PredictionStorageAuditPanel } from "./PredictionStorageAuditPanel";
import { predictionRetentionBlocked, predictionRetentionEnabled,
  pauseLegacyPredictionRetention, withPredictionWriteLock, PREDICTION_RETENTION_EVENT } from "../lib/predictionRetention";

import { previewAllPredictionRetention } from "../lib/predictionRetentionPreview";

type Preview = Awaited<ReturnType<typeof previewAllPredictionRetention>>;
export function PredictionRetentionPanel() {
  const [preview,setPreview]=useState<Preview>();
  const [legacyEnabled,setLegacyEnabled]=useState(false),[journal,setJournal]=useState(false);
  const [working,setWorking]=useState(false),[status,setStatus]=useState("");
  const supported=typeof navigator.locks?.request==="function";
  const active=predictionBackendIsActive();
  const [activeSummary,setActiveSummary]=useState<ReturnType<typeof readActivePredictionSummary>>();
  async function refresh() {
    try {
      if(active){setActiveSummary(readActivePredictionSummary());setStatus("");return;}
      setLegacyEnabled(predictionRetentionEnabled(localStorage));
      setJournal(predictionRetentionBlocked(localStorage));
      setPreview(await previewAllPredictionRetention(localStorage));
    } catch { setPreview(undefined);setActiveSummary(undefined);setStatus("保存状態を確認できません。整理は行いません。"); }
  }
  useEffect(()=>{
    const update=()=>void refresh();update();window.addEventListener("storage",update);window.addEventListener(PREDICTION_RETENTION_EVENT,update);window.addEventListener("kurari:prediction-slots-updated",update);
    return ()=>{window.removeEventListener("storage",update);window.removeEventListener(PREDICTION_RETENTION_EVENT,update);window.removeEventListener("kurari:prediction-slots-updated",update);};
  },[]);
  async function pause() {
    if(active)return;
    setWorking(true);
    try {
      await withPredictionWriteLock(()=>pauseLegacyPredictionRetention(localStorage));
      setStatus("旧自動整理のON設定を解除しました。原本・中断記録は変更していません。");
      window.dispatchEvent(new Event(PREDICTION_RETENTION_EVENT));await refresh();
    } catch {setStatus("旧設定の解除を確認できません。旧版のタブをすべて閉じてください。");await refresh();}
    finally {setWorking(false);}
  }
  return <details onToggle={event=>{if(event.currentTarget.open)void refresh();}} style={{borderTop:"1px solid #e5e7eb",paddingTop:12}}>
    <summary>作業データの日次整理（JST 02:00）</summary>
    <div style={{display:"grid",gap:8,marginTop:10,fontSize:13}}>
      {active&&<div>以下のlocalStorage・sessionStorage診断は旧原本・補助領域の容量です。稼働中のIndexedDB容量ではありません。</div>}
      <PredictionStorageAuditPanel />
      <PredictionMigrationPreparationPanel />
      <strong>自動整理: 安全停止中（原本を削除しません）</strong>
      {active&&<>
        <button type="button" onClick={()=>void refresh()}>IndexedDBの保存件数を確認</button>
        {activeSummary&&<div role="status">運用日 {activeSummary.day} ／ 正式 {activeSummary.slots}件 ／ 成績 {activeSummary.results}件 ／ 参考履歴 {activeSummary.references}件 ／ 保留 {activeSummary.pending}件<br/>revision {activeSummary.revision} ／ 原文・構造化データの値の推定容量 {activeSummary.sourceValueBytes.toLocaleString()}バイト（UTF-16換算・物理容量ではない）／ 削除可能 0件</div>}
      </>}
      {!active&&<>
      <div>外部保全の確認機能が完成するまで、過去の正式予想・成績・参考原本も保持します。旧版のタブをすべて閉じてください。</div>
      {legacyEnabled && <div role="alert">旧ON設定が残っています。旧版の自動整理が動作する可能性があります。
        <button type="button" disabled={!supported||working} onClick={()=>void pause()}>旧自動整理のON設定を解除</button>
      </div>}
      <button type="button" disabled={working} onClick={()=>void refresh()}>整理件数を確認</button>
      {preview && <div role="status">
        運用日 {preview.activeDay} ／ 削除可能 0件 ／ 旧整理対象の保護 {preview.held}件 ／ 当日・未来 {preview.retained}件
        <br/>旧方式の整理候補（削除不可） {preview.legacyCandidates}件
        <br/>予想 {preview.beforeSlots}件、結果 {preview.beforeResults}件（変更なし）
        <br/>推定保存量 {preview.beforeBytes.toLocaleString()}バイト（旧整理対象5キー、UTF-16換算）
        <br/>取得時点 {new Date(preview.capturedAt).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo"})} JST（再確認ボタンで更新）
        <section aria-label="参考原本の日次整理プレビュー" style={{marginTop:8,borderTop:"1px solid #e5e7eb",paddingTop:8}}>
          <strong>参考・未検証原本（全履歴・正式成績外）</strong>
          {preview.reference.status==="READABLE" ? <>
            <div>保存履歴 {preview.reference.count}件（全件保護・同一Rの複数履歴を含む）</div>
            <div>過去 {preview.reference.counts.past} ／ 当日 {preview.reference.counts.active} ／ 未来 {preview.reference.counts.future} ／ 日付不明 {preview.reference.counts.unknown}</div>
            <div>raw-draft区分 {preview.reference.draftCount}件（上記件数に含む）</div>
            {preview.reference.days.length>0 && <details><summary>参考履歴の日付別内訳</summary>
              {preview.reference.days.map(row=><div key={row.date}>{row.date}: {row.count}件</div>)}
            </details>}
          </> : <div role="alert">参考原本の形式を確認できません。件数不明・領域全体を保護します。</div>}
          <div>参考領域の推定値 {preview.reference.bytes.toLocaleString()}バイト</div>
          <div>旧整理対象5キー＋参考領域の推定値 {preview.allValueBytes.toLocaleString()}バイト（値のみ、UTF-16換算）</div>
          <small>この表示は履歴数であり、Reviewの保存R数ではありません。現在のタブ以外の未保存ドラフトは確認できません。削除・移行・外部保全の証明は行いません。</small>
        </section>
      </div>}
      {journal && <div role="alert">旧整理の中断記録あり。自動再開・記録削除は行いません。既存の正式保存・出力保護を維持し、個別の復旧確認が必要です。</div>}
      {!supported && <div>排他制御を利用できないため、旧ON設定の自動解除も行いません。旧版タブを閉じてください。</div>}
      </>}
      {status && <div role="status">{status}</div>}
    </div>
  </details>;
}
