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
| notify-slack-quality.yml | 品質通知 | 監視完了＋定期 |
| update-kurari-ex-nightly.yml | EX夜間更新 | 定期＋手動、依存監査未完 |
| check-kurari-ex-nightly-stale.yml | EX鮮度・復旧 | 定期＋手動、依存監査未完 |
| web-step1-qa.yml | 総合QA | main宛PR＋手動、read-only |
| incident-stale-queue-cleanup.yml | 特定障害の保守 | 手動のみ、既存制限維持 |

更新→公開→監視→品質通知、更新→的中通知の workflow_run 連携は維持。復旧・監視のrun ID、ファイル名・workflow名・安全ゲートを変更しない。EXの利用目的・書込み範囲は別監査。

## 開発時のQA

新規ブランチ名を総合QAのYAMLに逐次追加しない。main宛PRを作成・更新すると総合QAが走る。必要に応じてmain上の workflow_dispatch から対象refを選ぶ。main以外をベースとする隔離検証は専用試験または手動QAとし、mainへの統合・公開は実際の対象コミットの合格確認後のみ。既存のテスト内容・公開ゲートは変更しない。

## 履歴用ワークフロー

`workflow-archive/step3-05-index08-review-qa.yml` は旧単一ブランチ専用の隔離研究QA。元blob dd1040fe9106cd97990f54ab157d181df37ee7f3 と同一内容で保全。歴史ブランチ step3/index08-review-frame-20261209 にも同じ定義が存在する。再実施が必要な場合は隔離ブランチで元のYAMLを使用し、main運用に混入させない。INDEX08の研究区分、テストスクリプト、データは変更しない。

GitHub Actionsのサイドバーには旧ブランチ・実行履歴由来の項目が残る場合がある。履歴表示だけを理由にRunを削除しない。未統合のNONDEPLOY監査PR、ブランチ、公式原本、予想原本、状態台帳は一括削除しない。

## 未解決・保留

- 旧queued Run 45414870392 / 34748581842: 通常キャンセル拒否、jobs 0。監視・復旧HOLDを維持。GitHub側の状態解消と再確認が必要。
- STEP06-D: 全会場の実TXT受入・保存証拠監査は別途。
- STEP06-F: 依存パッケージ・Actionsランタイムの安全性監査は別PR。
