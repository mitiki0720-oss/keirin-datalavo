# STEP11-12D-04C-03B — Queue incident / safe alternate trigger

Observed incident: ordinary cancellation for 45414870392 and 34748581842 failed in run 49059168804 ("Cannot cancel a workflow run that has not been queued yet."). REST run metadata still reported queued, zero jobs. The older workflow used concurrency group pages, not the current keirin-today-race-data. Do not infer the old run can never start. Do not force cancel, delete history, retry ancient runs, or ignore them by ID. Contact GitHub Support with the three run URLs and ask for terminal state reconciliation without rerun or deletion.

The read-only monitor scans all queued runs independently of the 26-hour schedule history and directly checks both incident IDs. A prior rejection plus unchanged metadata and zero jobs is a continuing conflict signature, not an internal diagnosis. Slack uses per-run system incident IDs, with existing reservation/delivery dedup. A fresh explicit terminal readback is required for recovery notices; generic vanished old IDs remain held absent terminal evidence.

Alternate trigger: the existing recovery controller (recover-today-race-data.yml), workflow_dispatch on main, dry_run=true by default. A live request requires dry_run=false and expected_date equal to the current JST date; all existing freshness, active run, cooldown, time window and near-slot gates still apply, including direct checks of known incident records. No alternate data writer or concurrency group is introduced. External caller may use an appropriately scoped Actions credential via GitHub's workflow dispatch API; do not store credentials in this repository or chat. External scheduler setup remains separate; GitHub-wide outage cannot be solved by this trigger. A successful dispatch is not successful publication. No test request is permitted to fabricate stale snapshots or overwrite historical evidence. While incident runs remain nonterminal, live recovery remains HOLD. Manual update observed in 49059277619 is independent evidence, not proof of safe automated bypass.

Support references:
- https://github.com/mitiki0720-oss/keirin-datalavo/actions/runs/45414870392
- https://github.com/mitiki0720-oss/keirin-datalavo/actions/runs/34748581842
- https://github.com/mitiki0720-oss/keirin-datalavo/actions/runs/49059168804
