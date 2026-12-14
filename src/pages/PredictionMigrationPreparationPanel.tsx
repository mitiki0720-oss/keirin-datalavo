import {useEffect,useRef,useState} from "react";
import {predictionReleaseRehearsal,predictionActivationEnabled,predictionBackendIsActive} from "../lib/predictionUiQaSource";
import type {previewProductionCandidate,inspectProductionCandidateConflict} from "../lib/predictionIndexedDbRepository";
import {getJstOperationalDate,PREDICTION_SLOT_STORAGE_KEY,PREDICTION_RESULT_STORAGE_KEY,PREDICTION_RETENTION_ENABLED,PREDICTION_RETENTION_JOURNAL} from "../lib/predictionRetention";
import {PREDICTION_REFERENCE_ARCHIVE_KEY} from "../lib/predictionReferenceArchive";
// Compare exact values, not lengths/counts. Focus/pageshow and unrelated
// storage events are refresh hints, not evidence that originals changed.
const guardedKeys=[PREDICTION_SLOT_STORAGE_KEY,PREDICTION_RESULT_STORAGE_KEY,PREDICTION_REFERENCE_ARCHIVE_KEY,
  PREDICTION_RETENTION_ENABLED,PREDICTION_RETENTION_JOURNAL,"kurari-data-labo-prediction-backend-v1"];
function captureGuard(){return [getJstOperationalDate(),...guardedKeys.map(k=>window.localStorage.getItem(k))];}
function guardMatches(before:(string|null)[]|null){
  if(!before)return false;
  try{return captureGuard().every((v,i)=>v===before[i]);}catch{return false;}
}
type Preview=Awaited<ReturnType<typeof previewProductionCandidate>>;
type Conflict=Awaited<ReturnType<typeof inspectProductionCandidateConflict>>;
// D05a candidate copy only. This panel does not enable IDB for daily work.
// Deliberate manual entry; no automatic migration on page load.
export function PredictionMigrationPreparationPanel(){
  const [preview,setPreview]=useState<Preview|null>(null),[confirmed,setConfirmed]=useState(false),
    [working,setWorking]=useState(false),[status,setStatus]=useState(""),[copiedHash,setCopiedHash]=useState<string|null>(null);
  const [conflict,setConflict]=useState<Conflict|null>(null);
  const version=useRef(0),busy=useRef(false),guard=useRef<(string|null)[]|null>(null);
  function invalidate(){
    if(!guard.current||guardMatches(guard.current))return;
    guard.current=null;
    version.current++;setPreview(null);setConfirmed(false);setCopiedHash(null);setConflict(null);
    setStatus("保存状態が変化した可能性があります。再確認してください。");
  }
  useEffect(()=>{
    window.addEventListener("storage",invalidate);
    window.addEventListener("kurari:prediction-slots-updated",invalidate);
    window.addEventListener("kurari:prediction-retention-updated",invalidate);
    return ()=>{window.removeEventListener("storage",invalidate);window.removeEventListener("kurari:prediction-slots-updated",invalidate);
      window.removeEventListener("kurari:prediction-retention-updated",invalidate);version.current++;};
  },[]);
  async function inspect(){
    if(busy.current)return;busy.current=true;setWorking(true);setPreview(null);setConfirmed(false);
    const token=++version.current;setStatus("");setCopiedHash(null);setConflict(null);guard.current=null;
    try{
      guard.current=captureGuard();
      if(!navigator.locks?.request||!crypto.subtle||!indexedDB)throw Error("BROWSER_UNSUPPORTED");
      const api=await import("../lib/predictionIndexedDbRepository");
      const value=await api.previewProductionCandidate(window.localStorage);
      if(token===version.current&&guardMatches(guard.current))setPreview(value);
      else if(token===version.current)invalidate();
    }catch(e){if(token===version.current)setStatus("移行前確認を停止: "+(e instanceof Error?e.message:"UNKNOWN"));}
    finally{busy.current=false;setWorking(false);}
  }
  async function copy(){
    if(busy.current||!confirmed||!preview)return;
    if(!guardMatches(guard.current)){invalidate();return;}
    if(!window.confirm("競輪の保存原本をIndexedDB候補領域へコピーします。保存先切替・元原本削除は行いません。実行しますか？"))return;
    if(!guardMatches(guard.current)){invalidate();return;}
    busy.current=true;setWorking(true);setConfirmed(false);const token=version.current;setStatus("");
    try{
      const api=await import("../lib/predictionIndexedDbRepository");
      const out=await api.copyLegacyIntoProductionCandidate(window.localStorage,preview.sha256,true);
      if(token!==version.current||!guardMatches(guard.current)){invalidate();setStatus("コピー結果の現時点での一致を再確認してください。保存先は未切替です。");return;}
      setCopiedHash(out.sha256);
      setStatus("COPY_VERIFIED（取得時点）: "+out.counts.join(" / ")+"件。保存先は未切替・削除可能0件。");
    }catch(e){
      setStatus("コピー完了を確認できません: "+(e instanceof Error?e.message:"UNKNOWN")+"。原本は保持・保存先は未切替です。");
      if(e instanceof Error&&e.message==="MIGRATION_CONFLICT"&&token===version.current&&guardMatches(guard.current)){
        try{const api=await import("../lib/predictionIndexedDbRepository");const report=await api.inspectProductionCandidateConflict(window.localStorage,preview.sha256);
          if(token===version.current&&guardMatches(guard.current))setConflict(report);
        }catch(error){setStatus("旧候補の検査を停止: "+(error instanceof Error?error.message:"UNKNOWN")+"。原本は保持・保存先は未切替です。");}
      }
    }
    finally{busy.current=false;setWorking(false);setPreview(null);}
  }
  async function copySeparate(){
    if(!conflict?.canCopy||busy.current||!predictionActivationEnabled)return;
    if(!guardMatches(guard.current)){invalidate();return;}
    if(!window.confirm("以前の候補はそのまま残し、現在の原本を別の候補領域にコピーします。切替・削除は行いません。実行しますか？"))return;
    if(!guardMatches(guard.current)){invalidate();return;}
    busy.current=true;setWorking(true);const token=version.current;
    try{
      const api=await import("../lib/predictionIndexedDbRepository");
      const out=await api.copySeparateProductionCandidate(window.localStorage,conflict.currentHash,conflict.previousHash,true);
      if(token!==version.current||!guardMatches(guard.current)){invalidate();setStatus("コピー結果の現時点での一致を再確認してください。保存先は未切替です。");return;}
      setCopiedHash(out.sha256);setConflict(null);
      setStatus("COPY_VERIFIED（別候補・旧候補保持）: "+out.counts.join(" / ")+"件。保存先は未切替・削除可能0件。");
    }catch(e){setStatus("別候補のコピーを停止: "+(e instanceof Error?e.message:"UNKNOWN")+"。原本は保持・保存先は未切替です。");}
    finally{busy.current=false;setWorking(false);}
  }
  async function activate(){
    if(!predictionActivationEnabled||!copiedHash||busy.current)return;
    if(!guardMatches(guard.current)){invalidate();return;}
    if(!window.confirm((predictionReleaseRehearsal?"試験専用：":"初回のみ：")+"コピー済み候補へ保存先を切り替えます。元原本は削除しません。"))return;
    if(!guardMatches(guard.current)){invalidate();return;}
    busy.current=true;setWorking(true);
    try{const api=await import("../lib/predictionIndexedDbRepository");await api.activateProductionCandidateForRehearsal(window.localStorage,copiedHash,true);window.location.reload();}
    catch(e){setStatus("切替未確認・保存停止: "+(e instanceof Error?e.message:"UNKNOWN"));if(window.localStorage.getItem("kurari-data-labo-prediction-backend-v1")!==null)window.location.reload();}
    finally{busy.current=false;setWorking(false);}
  }
  if(predictionBackendIsActive())return <div role="status">{predictionReleaseRehearsal?"試験接続：":""}IndexedDB稼働中（元原本は保持）</div>;
  return <details style={{borderTop:"1px solid #e5e7eb",paddingTop:8}}>
    <summary>IndexedDB移行準備（初回のみ・切替なし）</summary>
    <p>日常操作では不要です。移行準備時だけ使用します。競輪の保存済み正式・成績・参考履歴の3領域をコピーします。未保存の貼付原文や他タブのドラフトは移行対象外です。</p>
    <p>現在の保存先: localStorage（変更なし）。候補領域にコピーしても本番保存先は切り替わりません。既存候補と元原本が異なる場合は上書きせず停止します。</p>
    <button type="button" disabled={working} onClick={()=>void inspect()}>移行前の件数・容量を確認</button>
    {preview&&<section aria-label="移行前確認結果">
      <div>正式 {preview.counts[0]}件 ／ 成績 {preview.counts[1]}件 ／ 参考履歴 {preview.counts[2]}件</div>
      <div>保留状態の正式原本 {preview.pending}件（保護継続）</div>
      <div>値の推定容量 {preview.sourceValueBytes.toLocaleString()}バイト（UTF-16換算）</div>
      <small>これは取得時点の件数であり、保存適格性や完全な端末保全を保証しません。削除可能0件。</small>
      <label style={{display:"block"}}><input type="checkbox" checked={confirmed} disabled={working} onChange={e=>setConfirmed(e.target.checked)}/> 他の競輪タブを閉じ、未保存原文を確認し、日常作業を停止したことを確認しました（自動検知ではありません）</label>
      <button type="button" disabled={working||!confirmed} onClick={()=>void copy()}>確認済み原本をコピー（切替・削除なし）</button>
    </section>}
    {conflict&&<section aria-label="移行候補の不一致検査">
      <strong>旧候補は完全一致検証済み・保持</strong>
      <div>旧候補 正式 / 成績 / 参考: {conflict.previousCounts.join(" / ")}件</div>
      <div>現在 正式 / 成績 / 参考: {conflict.currentCounts.join(" / ")}件</div>
      <div>差分領域: {["正式","成績","参考"].filter((_,i)=>conflict.changed[i]).join("・")||"なし"}</div>
      <div>保護対象の不一致 {conflict.protectedChanges}件（全候補照合）／ 削除可能0件</div>
      {conflict.canCopy&&predictionActivationEnabled?<button type="button" disabled={working} onClick={()=>void copySeparate()}>旧候補を保持して別候補にコピー（切替・削除なし）</button>:<div role="alert">保護対象の再確認が必要です。別候補のコピーは行いません。</div>}
    </section>}
    {predictionActivationEnabled&&copiedHash&&<button type="button" disabled={working} onClick={()=>void activate()}>{predictionReleaseRehearsal?"試験専用：保存先切替":"初回のみ：保存先切替"}</button>}
    {status&&<div role="status">{status}</div>}
  </details>;
}
