# Freeze the study before collection

1. Dương and dk0z rehearse a development task using the pinned baseline and Jira/MCP/runner build. Capture a successful path, failed or missing path, registration wait, and treatment equivalence. Keep the rehearsal outside the held-out roster.
2. Long Ha and Dương choose full or compact with dk0z’s recruitment evidence. Full uses 12 approved TypeScript tasks across at least two repositories and 6–8 reviewers. Compact uses at least six paired tasks and three crossover reviewers, keeps the three required slices, and records the reason. Confirm source grants and consent under the evaluator’s access policy. Confirm that a treatment participant cannot read the reference labels, hidden checks, or identity mapping.
3. Two evaluators make independent judgments and adjudicate each case before outcome access. Record ambiguity visibly. Add private permission and consent references. Approve thresholds before opening held-out results. The proposed gains are 0.10 for both agent success and reviewer agreement. Both safeguards allow zero additional attributed blocking regressions or confident wrong approvals.
4. Generate the schedule with [the collection forms](../collection/forms.md). Write its `design` into `study.json` and populate both schedule files. In `study.json`, populate `controls` with `runner_ref`, `prompt_ref`, `toolchain_ref`, `deviation_policy_ref`, `consent_policy_ref`, `scope_approval_ref`, and `dev_rehearsal_ref`. Populate `thresholds` with `agent_gain`, `reviewer_gain`, `additional_blocking_regressions`, and `additional_confident_wrong_approvals`.
5. Run the freeze command with outcome, submission, oracle result, reviewer response, trial and deviation files empty. It regenerates the roster from the recorded seed and checks the independent label inventory and design. It writes a private, non-overwriting `freeze.json` of the static inputs’ checksums. Archive that manifest in evaluator-controlled storage. A changed frozen input requires recorded adjudication and a new freeze before any new outcomes are opened. The live consent status can change, and withdrawals should follow the approved deletion policy.

```bash
umask 077
python3 -m research.freeze /path/to/private/study
python3 -m research.validate /path/to/private/study
python3 -m research.export_redacted /path/to/private/study /path/to/private/pseudonym.key > /path/to/private/analysis.json
python3 -m research.analyze /path/to/private/analysis.json /path/to/private/analysis-output
```

Hash the final private inputs, redacted export, and summary with the analysis Git revision. Have a second evaluator reproduce the metrics and reconcile the complete roster. Link the independently signed G4 trial evidence before releasing G5. Apply the approved retention and deletion policy to recordings and source data. The synthetic rehearsal is separate from consent, real freeze, and release.
