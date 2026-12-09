import { useEffect, useState } from "react";
import {
  INDEX08_REVIEW_VERSION, INDEX08_REVIEW_MODELS, INDEX08_REVIEW_TARGET, INDEX08_REVIEW_AUDIT,
  loadIndex08ReviewBaseline, type Index08ReviewState,
} from "../lib/index08ReviewBaseline";
import "./Index08ResearchPanel.css";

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
  return (
    <section className="index08-review" aria-labelledby="index08-review-title" data-testid="index08-review" data-state={state.status}>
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
      <p className="index08-review-note">旧版の過去186R・接続QA・架空レースは前向き実績に含めません。200R・20日を満たしても人による証拠審査と明示承認が必要です。級別・会場別・R別の研究評価は次工程で整備します。</p>
      <footer className="index08-review-footer">{data ? <span>監査基準時点：{data.asOfJst.replace("T", " ").replace("+09:00", " JST")}</span> : <span>監査基準時点：未確認</span>}<a href={INDEX08_REVIEW_AUDIT} target="_blank" rel="noreferrer">STEP3-04A 監査記録</a></footer>
    </section>
  );
}
