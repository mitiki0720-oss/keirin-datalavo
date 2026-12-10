import { useState } from "react";
import { INDEX08_DETAIL_DIMENSIONS, INDEX08_REVIEW_MODELS, projectIndex08EmptyDetails,
  type Index08DetailDimension, type Index08DetailModel, type Index08ReviewState } from "../lib/index08ReviewBaseline";

const LABELS: Record<Index08DetailDimension, string> = { venue: "会場別", race: "R別・証拠", day: "日別", grade: "級群別", history: "履歴分岐別" };
const CSS = `
.index08-breakdown{margin-top:0}
.index08-breakdown h3{font-size:20px;margin:0 0 6px}
.index08-breakdown-controls{display:flex;gap:10px;flex-wrap:wrap;margin:12px 0;align-items:center}
.index08-breakdown-controls label{display:flex;flex-direction:column;gap:4px;min-width:0;max-width:100%}
.index08-breakdown select{max-width:100%;font:inherit;color:#233746;background:white;border:1px solid #8fa6b6;border-radius:8px;padding:8px}
.index08-breakdown .index08-empty{white-space:normal;overflow-wrap:anywhere;color:#486678;padding:16px}
.index08-breakdown .index08-detail-notes{font-size:12px;line-height:1.7;color:#486678;margin:12px 0 0}
`;
export default function Index08ResearchBreakdown({state}:{state:Index08ReviewState}) {
  const [dimension,setDimension]=useState<Index08DetailDimension>("venue");
  const [model,setModel]=useState<Index08DetailModel>("STAGE_WIN1");
  const view=projectIndex08EmptyDetails(state,dimension,model);
  const known=view.status==="baseline";
  const statusLabel=known?"研究開始前":view.status==="loading"?"取得中":view.status==="invalid"?"データ不適合":"取得不能";
  const count=(v:number|null)=>v===null?"未確認":String(v);
  const metric=known?"未評価":statusLabel;
  const empty=known?"登録台帳未接続：対象の実レース行は表示できません。前向き有効Rは監査時点で0Rです。":"基準データ"+statusLabel+"：対象・評価を確認できません。";
  return <section className="index08-review index08-breakdown" aria-labelledby="index08-breakdown-title" data-testid="index08-breakdown" data-state={view.status}>
    <style>{CSS}</style>
    <div className="index08-review-eyebrow">RESEARCH ONLY / BREAKDOWN</div>
    <h3 id="index08-breakdown-title">会場別・R別 研究評価</h3>
    <p>固定復旧版・全対象コホートの独立閲覧枠。通常予想の会場検索とは連動しません。現在は研究開始前の表示契約のみです。</p>
    <div role="status" data-testid="index08-detail-status" className="index08-review-status">{statusLabel} ／ 実レース研究 HOLD ／ 台帳未接続</div>
    <div className="index08-review-counts">
      <div><span>全対象R</span><strong data-testid="index08-detail-total">未確認</strong><small>登録台帳未接続</small></div>
      <div><span>前向き有効R</span><strong data-testid="index08-detail-valid">{count(view.validR)}</strong><small>監査時点の全体件数</small></div>
      <div><span>HOLD R / 除外R / HOLD率</span><strong data-testid="index08-detail-hold">未確認</strong><small>欠損を0にしない</small></div>
    </div>
    <div className="index08-breakdown-controls">
      <label>研究の集計単位<select data-testid="index08-detail-dimension" value={dimension} onChange={e=>setDimension(e.target.value as Index08DetailDimension)}>{INDEX08_DETAIL_DIMENSIONS.map(d=><option key={d} value={d}>{LABELS[d]}</option>)}</select></label>
      <label>比較モデル<select data-testid="index08-detail-model" value={model} onChange={e=>setModel(e.target.value as Index08DetailModel)}>{INDEX08_REVIEW_MODELS.map(m=><option key={m} value={m}>{m}</option>)}</select></label>
    </div>
    <div className="index08-review-table-wrap" tabIndex={0} role="region" aria-label="研究内訳（横スクロール可能）">
      {dimension==="race"?<table className="index08-review-table" data-testid="index08-detail-races">
        <caption>R別証拠・評価（{model}）</caption>
        <thead><tr>{["R_KEY","級群","履歴分岐","事前登録","原本・SHA","独立時刻証拠","公式結果・全車照合","HOLD理由","Joint LL","Joint Brier","1着 LL","完全一致"].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody><tr><td colSpan={12} className="index08-empty" data-testid="index08-detail-empty">{empty}</td></tr></tbody>
      </table>:<table className="index08-review-table" data-testid="index08-detail-groups">
        <caption>{LABELS[dimension]} ／ {model} ／ 同一paired有効Rを母数とする予定</caption>
        <thead><tr>{[LABELS[dimension],"全対象R","有効R","収録日","HOLD R","除外R","HOLD率","Joint LL","Joint Brier","1着 LL","完全一致"].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{view.rows.length?view.rows.map(row=><tr key={row.key} data-testid="index08-detail-group-row"><th scope="row">{row.label}</th><td>{count(row.targetR)}</td><td data-testid="index08-detail-group-valid">{count(row.validR)}</td><td>{count(row.days)}</td><td>{count(row.holdR)}</td><td>{count(row.excludedR)}</td><td>{count(row.holdRate)}</td>{[row.jointLogLoss,row.jointBrier,row.winnerLogLoss,row.jointTop1].map((_,i)=><td data-testid="index08-detail-metric" key={i}>{metric}</td>)}</tr>):<tr><td colSpan={11} className="index08-empty" data-testid="index08-detail-empty">{empty}</td></tr>}</tbody>
      </table>}
    </div>
    <p className="index08-detail-notes">級群はSTEP3-04暫定辞書（実Webとのマッピング未認定）。級群別審査は各{view.gradeTarget.races}R・{view.gradeTarget.days}日以上。全体200R・20日以上と独立証拠審査・明示承認を別途必要とします。途中の優劣判定・自動採用はしません。</p>
    <p className="index08-detail-notes">全車履歴欠損なしとFALLBACKを分離。1人でも固定履歴0観測ならSTAGE_WIN1・INTERACT・FIXED05は全車FALLBACK、PL_SCORE・STAGE_SCOREは得点式を維持。履歴分岐未確認は別管理し、有効Rに昇格させません。</p>
    <p className="index08-detail-notes">事前登録台帳、独立封印、公式結果審査、全5モデルpaired評価の認定済み行は未接続。旧186R・保存済み63R・架空QAを実績として表示しません。Joint Brierは復旧版の全クラス和、完全一致は辞書順top1（合成QA仕様・実結果評価は未開放）。</p>
  </section>;
}
