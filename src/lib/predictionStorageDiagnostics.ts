// Diagnostics are limited to codes and stages: never expose raw predictions,
// result records, storage values, or exception messages.
export type PredictionStorageIssue = { code: string; stage: string };
export type PredictionStorageReporter = (issue: PredictionStorageIssue) => void;
export function predictionStorageErrorCode(error: unknown): string {
  const name = error && typeof error === "object" && "name" in error ? String(error.name) : "";
  if (name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED") return "STORAGE_QUOTA_EXCEEDED";
  if (name === "SecurityError" || name === "NotAllowedError") return "STORAGE_ACCESS_DENIED";
  if (name === "SyntaxError" || (error instanceof Error && ["Invalid saved map","INVALID_REFERENCE_ARCHIVE"].includes(error.message))) return "STORAGE_INVALID_JSON";
  return "STORAGE_OPERATION_FAILED";
}
export function reportPredictionStorageIssue(report: PredictionStorageReporter | undefined, code: string, stage: string) {
  try { report?.({code,stage}); } catch { /* Diagnostic observers cannot change save outcomes. */ }
}
export function formatPredictionStorageIssue(issue?: PredictionStorageIssue): string {
  if (!issue) return "";
  const messages: Record<string,string> = {
    STORAGE_QUOTA_EXCEEDED:"ブラウザ保存容量不足",
    STORAGE_ACCESS_DENIED:"ブラウザ保存へのアクセス拒否",
    STORAGE_INVALID_JSON:"保存済みデータのJSONまたは形式異常",
    STORAGE_OPERATION_FAILED:"保存処理中の例外",
    RACE_KEY_CONFLICT:"同一保存キーのレース識別情報不一致",
    RESULT_ALIAS_CONFLICT:"同一Rに異なる結果記録が存在",
    RETENTION_PENDING:"原本整理の復旧待ち",
    PENDING_SLOT:"未完了の保存処理が存在",
    CONCURRENT_CHANGE:"別の保存処理による変更を検出",
    READBACK_MISMATCH:"書込み後の読戻し不一致",
    INVALID_REFERENCE_RECORD:"参考保存レコードの形式不一致",
    STORAGE_STATE_UNVERIFIED:"既存保存状態の確認不能",
    SAVE_LOCK_OR_GATE_FAILED:"保存ロックまたは判定処理の例外",
  };
  return " ["+issue.code+" / "+issue.stage+"] "+(messages[issue.code]??"保存状態未確認")+"。既存データを削除せず、原文TXTを必要に応じて退避してください";
}
