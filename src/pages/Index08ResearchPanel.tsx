import { useEffect, useState } from "react";
import Index08ResearchBreakdown from "./Index08ResearchBreakdown";
import {
  INDEX08_REVIEW_VERSION, INDEX08_REVIEW_MODELS, INDEX08_REVIEW_TARGET, INDEX08_REVIEW_AUDIT,
  loadIndex08ReviewBaseline, type Index08ReviewState,
} from "../lib/index08ReviewBaseline";
// Scoped static styles are rendered with the panel so existing Node-only review bundlers remain usable.
const PANEL_CSS = `.index08-review{box-sizing:border-box;min-width:0;width:100%;margin:0 0 24px;padding:clamp(16px,3vw,26px);border:1px solid #cdd9e3;border-radius:28px;background:linear-gradient(145deg,#f7fafc,#eef3f7);color:#233746;box-shadow:0 12px 30px rgba(20,40,60,.05);font-size:14px;line-height:1.65}
.index08-review-header,.index08-review-footer{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
.index08-review-header>div{min-width:0}
.index08-review-eyebrow{font-size:11px;font-weight:800;letter-spacing:.1em;color:#486678}
.index08-review h2{font-size:clamp(20px,3vw,27px);line-height:1.3;margin:6px 0}
.index08-review-version{overflow-wrap:anywhere;color:#486678;margin:0;font-size:12px}
.index08-review-hold{border:1px solid #cdbb92;background:#fff8e8;color:#735315;border-radius:999px;padding:5px 10px;font-weight:800;font-size:12px}
.index08-review-status{border:1px solid #cbd6df;background:#fff;padding:9px 12px;border-radius:12px;font-weight:700;overflow-wrap:anywhere}
.index08-review-counts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,145px),1fr));gap:10px;margin:14px 0}
.index08-review-counts>div{min-width:0;padding:12px;border:1px solid #d7e0e7;border-radius:14px;background:#fff;display:flex;flex-direction:column}
.index08-review-counts strong{font-size:24px;font-variant-numeric:tabular-nums;line-height:1.5}
.index08-review small{font-size:11px;display:block;color:#516575}
.index08-review-table-wrap{overflow-x:auto;max-width:100%;border:1px solid #d7e0e7;border-radius:12px;background:#fff}
.index08-review-table-wrap:focus-visible{outline:2px solid #326e91;outline-offset:2px}
.index08-review-table{border-collapse:collapse;width:100%;min-width:550px;font-size:12px;text-align:left}
.index08-review-table caption{text-align:left;padding:10px 12px;font-weight:700;color:#486678}
.index08-review-table th,.index08-review-table td{padding:9px 12px;border-top:1px solid #d7e0e7;white-space:nowrap}
.index08-review-table thead{background:#edf2f6}
.index08-review-note,.index08-review-footer{font-size:12px;color:#486678}
.index08-review-footer a{color:#245b82;text-decoration:underline}
`;

export default function Index08ResearchPanel() {
  const [state, setState] = useState<Index08ReviewState>({ status: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timer = window.setTimeout(() => controller.abort(), 10000);
    const base = import.meta.env.BASE_URL || "/";
    void loadIndex08ReviewBaseline(base.replace(/\/?$/, "/") + "data/index08-research/review-baseline.json", controller.signal).then(next => {
      window.clearTimeout(timer);
      if (active) setState(next);
    });
    return () => { active = false; window.clearTimeout(timer); controller.abort(); };
  }, []);
  const data = state.status === "baseline" ? state.data : null;
  const pendingLabel = state.status === "loading" ? "取得中" : state.status === "invalid" ? "データ不適合" : "取得不能";
  const metricsLabel = data ? "未評価" : pendingLabel;
  return (<>
    <section className="index08-review" aria-labelledby="index08-review-title" data-testid="index08-review" data-state={state.status}>
      <style>{PANEL_CSS}</style>
      <header className="index08-review-header">
        <div>
          <div className="index08-review-eyebrow">INDEPENDENT RESEARCH / RESEARCH ONLY</div>
          <h2 id="index08-review-title">KURARI INDEX08 独立研究</h2>
          <p className="index08-review-version">{INDEX08_REVIEW_VERSION}</p>
        </div>
        <span className="index08-review-hold">実レース研究 HOLD</span>
      </header>
      <p>通常予想・影目とは独立した閲覧専用の研究枠。買い目・実投票・収支・既存成績には反映しません。</p>
      <div role="status" className="index08-review-status">
        {data ? "研究開始前・監査記録時点の0件（ライブ集計ではありません）" : state.status === "loading" ? "研究状態を取得中" : state.status === "invalid" ? "研究データ不適合：数値を表示しません" : "研究データ取得不能：件数は未確認"}
      </div>
      <div className="index08-review-counts">
        <div><span>前向き有効R</span><strong data-testid="index08-valid">{data ? data.forwardValidR + " / " + INDEX08_REVIEW_TARGET.races : "—"}</strong><small>正式審査の最低条件</small></div>
        <div><span>収録日</span><strong data-testid="index08-days">{data ? data.recordedDays + " / " + INDEX08_REVIEW_TARGET.days : "—"}</strong><small>正式審査の最低条件</small></div>
        <div><span>正式採用</span><strong data-testid="index08-adoptions">{data ? data.formalAdoptions + "件" : "—"}</strong><small>自動採用なし</small></div>
      </div>
      <div className="index08-review-table-wrap" tabIndex={0} role="region" aria-label="5モデルの研究評価（横スクロール可能）">
        <table className="index08-review-table">
          <caption>固定5モデルの評価（全コホート・日付／会場フィルター対象外）</caption>
          <thead><tr><th scope="col">モデル</th><th scope="col">Joint Log Loss</th><th scope="col">Joint Brier</th><th scope="col">1着 Log Loss</th><th scope="col">完全一致</th></tr></thead>
          <tbody>{INDEX08_REVIEW_MODELS.map((name, index) => <tr key={name}><th scope="row">{name}{index === 0 && <small>主研究候補</small>}</th>{[0,1,2,3].map(metric => <td key={metric}>{metricsLabel}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <p className="index08-review-note">旧版の過去186R・接続QA・架空レースは前向き実績に含めません。200R・20日を満たしても人による証拠審査と明示承認が必要です。内訳は下の独立研究枠に表示します（台帳未接続）。</p>
      <footer className="index08-review-footer">{data ? <span>監査基準時点：{data.asOfJst.replace("T", " ").replace("+09:00", " JST")}</span> : <span>監査基準時点：未確認</span>}<a href={INDEX08_REVIEW_AUDIT} target="_blank" rel="noreferrer">STEP3-04A 監査記録</a></footer>
    </section>
    <Index08ResearchBreakdown state={state} />
  </>);
}
