# KURARI DATA LAVO — GitHub Actions 運用台帳

2026-12-15 JST / STEP06-E maintenance. This file documents workflow ownership; it does not authorize data or prediction changes.

## 現行運用（ファイル名・workflow nameは連携契約）

| ファイル | 用途 | 運用 |
| --- | --- | --- |
| update-today-race-data.yml | 当日出走・並び・結果・オッズ | 定期＋手動 |
| deploy.yml | GitHub Pages | main push＋更新完了 |
| monitor-today-race-data.yml | 品質・公開照合 | 定期＋公開完了 |
| recover-today-race-data.yml | 鮮度異常時の安全復旧 | 定期＋手動、既存HOLD維持 |
| notify-slack-hits.yml | 的中通知 | 更新完了等 |
| web-step1-qa.yml | 総合QA | main宛PR＋手動、read-only |

更新→公開→監視、更新→的中通知の workflow_run 連携は維持。復旧・監視のrun ID、ファイル名・workflow名・安全ゲートを変更しない。現行競輪分析DBをEXの唯一の運用正本とし、旧Web EXの夜間更新・復旧は終了する。

## 開発時のQA

新規ブランチ名を総合QAのYAMLに逐次追加しない。main宛PRを作成・更新すると総合QAが走る。必要に応じてmain上の workflow_dispatch から対象refを選ぶ。main以外をベースとする隔離検証は専用試験または手動QAとし、mainへの統合・公開は実際の対象コミットの合格確認後のみ。既存のテスト内容・公開ゲートは変更しない。

## 履歴用ワークフロー

`workflow-archive/step3-05-index08-review-qa.yml` は旧単一ブランチ専用の隔離研究QA。元blob dd1040fe9106cd97990f54ab157d181df37ee7f3 と同一内容で保全。歴史ブランチ step3/index08-review-frame-20261209 にも同じ定義が存在する。再実施が必要な場合は隔離ブランチで元のYAMLを使用し、main運用に混入させない。INDEX08の研究区分、テストスクリプト、データは変更しない。

GitHub Actionsのサイドバーには旧ブランチ・実行履歴由来の項目が残る場合がある。履歴表示だけを理由にRunを削除しない。未統合のNONDEPLOY監査PR、ブランチ、公式原本、予想原本、状態台帳は一括削除しない。

## 2026-12-15 ユーザー指定の運用停止（CLEAN-06）

以下の4定義は元blobと同一の内容を `.github/workflow-archive/` に保全し、現行 `.github/workflows/` から除外した。実行履歴、旧データ、スクリプト、状態台帳は削除しない。

| 旧定義 | 理由 | 元blob |
| --- | --- | --- |
| notify-slack-quality.yml | Slack障害通知不要。品質監視自体は維持 | dc2944eb5efb67f84d2f2897024a50cafeb768e2 |
| update-kurari-ex-nightly.yml | 現行EXはSheets管理 | 2b23dfd02ff0c71675c3bbb28d39ccf23c84df17 |
| check-kurari-ex-nightly-stale.yml | 旧EXの監視・復旧不要 | 8caa2ed32874dfb5824b66db0f8520d356710cff |
| incident-stale-queue-cleanup.yml | 旧個別障害手動処理不要 | 73e96432286b4b85241b60b7881e4c91e0d7123c |

停止は旧待機Runの解消を意味しない。監視と自動復旧の安全停止は維持する。旧EXデータを最新値として扱わない。表示・当日素材の契約は変更しない。Slack的中通知は維持。回帰試験では保全した定義を参照し、4件が現行実行ディレクトリに存在しないことを検査する。

## 未解決・保留

- 旧queued Run 45414870392 / 34748581842: 通常キャンセル拒否、jobs 0。監視・復旧HOLDを維持。GitHub側の状態解消と再確認が必要。
- STEP06-D: 全会場の実TXT受入・保存証拠監査は別途。
- STEP06-F: 依存パッケージ・Actionsランタイムの安全性監査は別PR。

## STEP06-F runtime maintenance
Active workflow and composite action references are pinned to reviewed full commit SHAs for Node 24 action runtime. The application/script Node version remains 22; no dependency versions or lockfile changes in this runtime-only patch. QA reports npm audit for all and production dependencies separately, without automatic fixes; findings are warnings pending separate remediation, whereas an unavailable/invalid audit fails the check. Historical workflows remain byte-identical. Existing update, publication, Slack hit notification and recovery safety contracts are unchanged.
