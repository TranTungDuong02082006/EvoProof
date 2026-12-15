# EvoProof V2.1 integration review

**[Inspect the Proof Matrix](http://127.0.0.1:5173/?mock=1&view=passport&run=00000000-0000-4000-8000-000000000001)** · [Contract](http://127.0.0.1:5173/?mock=1&view=contract) · [Payment defect](http://127.0.0.1:5173/?mock=1&view=passport&scenario=pull-fail) · [History](http://127.0.0.1:5173/?mock=1&view=history) · [Evolution report](http://127.0.0.1:5173/?mock=1&view=evolution&scenario=trial-observed) · [Configure a trial](http://127.0.0.1:5173/?mock=1&view=evolution)

The preview runs the production React components with explicit development data. Reloading resets sample decisions. For the closest dark comparison, set Appearance to Night in local mode. On the real panel Jira controls the theme. Local approval is for the integration code and visuals. Hosted acceptance is outstanding.

| Workspace | Approved V2.1 | Integrated dark | Integrated light | Panel |
| --- | --- | --- | --- | --- |
| passport | [Reference](screenshots/reference/passport.png) | [1440 × 900](screenshots/passport-1440-dark.png) | [Day](screenshots/passport-1440-light.png) | [600](screenshots/passport-600-dark.png) · [900](screenshots/passport-900-dark.png) · [390](screenshots/passport-390-dark.png) |
| payment | [Reference](screenshots/reference/payment.png) | [1440 × 900](screenshots/payment-1440-dark.png) | [Day](screenshots/payment-1440-light.png) | [600](screenshots/payment-600-dark.png) · [900](screenshots/payment-900-dark.png) · [390](screenshots/payment-390-dark.png) |
| contract | [Reference](screenshots/reference/contract.png) | [1440 × 900](screenshots/contract-1440-dark.png) | [Day](screenshots/contract-1440-light.png) | [600](screenshots/contract-600-dark.png) · [900](screenshots/contract-900-dark.png) · [390](screenshots/contract-390-dark.png) |
| history | [Reference](screenshots/reference/history.png) | [1440 × 900](screenshots/history-1440-dark.png) | [Day](screenshots/history-1440-light.png) | [600](screenshots/history-600-dark.png) · [900](screenshots/history-900-dark.png) · [390](screenshots/history-390-dark.png) |
| evolution | [Reference](screenshots/reference/evolution.png) | [1440 × 900](screenshots/evolution-1440-dark.png) | [Day](screenshots/evolution-1440-light.png) | [600](screenshots/evolution-600-dark.png) · [900](screenshots/evolution-900-dark.png) · [390](screenshots/evolution-390-dark.png) |

[Matrix detail](screenshots/matrix.png) · [Executed local runner](screenshots/local-runner.png) · [Wrong amount](screenshots/amount-1440-dark.png) · [Inconclusive](screenshots/inconclusive-1440-dark.png) · [Running](screenshots/loading-900-dark.png) · [Unavailable](screenshots/error-900-light.png)

## Review path

1. Select the candidate retry probe and the mutated witness. Compare their statuses, actual assertion values and snapshot labels. The weakness concerns test coverage. [Open the separate confirmed candidate defect](http://127.0.0.1:5173/?mock=1&view=passport&run=00000000-0000-4000-8000-000000000002).
2. Open the payment defect. Switch between capture count and receipt identity. Compare with the [advisory result](http://127.0.0.1:5173/?mock=1&view=passport&scenario=pull-advisory) and [verified head](http://127.0.0.1:5173/?mock=1&view=passport&scenario=pull-fixed). In the contract sample, expand Link a GitHub pull request and use `https://github.com/example/billing/pull/2` with `EVO-102`. This development fixture accepts only that example URL.
3. In History, load more, select weak then the current fixed run, choose Compare selected and expand Test effectiveness. Two of five outcomes change. Try the stale contract to see the incompatible scope guard.
4. Compare the observed trial pair and inspect the boundary, then open the inconclusive case. Only catalog trials use this workflow.
5. Open Review decision and try the keyboard, rationale, Escape and denied state. The sample records decisions only in memory.

## Intentional differences

The production shell removes palette, gallery, frame and scenario controls. The PR form and catalog choices use real scope. A candidate is never preselected for submission. The check list adds current PR behavior, measured revision and exact details. History displays only fields present in its summary API and loads the selected pair on demand. Trial source and revision names come from the report and catalog. The review dialog is positioned near its trigger on tall Jira frames. Missing evidence, long paths, small panels and real ledger detail can add vertical scrolling.

## Sample links

- **contract** — [unapproved](http://127.0.0.1:5173/?mock=1&view=contract&scenario=unapproved) · [approval-denied](http://127.0.0.1:5173/?mock=1&view=contract&scenario=approval-denied) · [stale](http://127.0.0.1:5173/?mock=1&view=contract&scenario=stale) · [empty](http://127.0.0.1:5173/?mock=1&view=contract&scenario=empty) · [denied](http://127.0.0.1:5173/?mock=1&view=contract&scenario=denied) · [unavailable](http://127.0.0.1:5173/?mock=1&view=contract&scenario=unavailable) · [request-stale](http://127.0.0.1:5173/?mock=1&view=contract&scenario=request-stale) · [request-denied](http://127.0.0.1:5173/?mock=1&view=contract&scenario=request-denied) · [request-unavailable](http://127.0.0.1:5173/?mock=1&view=contract&scenario=request-unavailable) · [request-retry](http://127.0.0.1:5173/?mock=1&view=contract&scenario=request-retry) · [unsupported-scenario](http://127.0.0.1:5173/?mock=1&view=contract&scenario=unsupported-scenario) · [pull-fixed](http://127.0.0.1:5173/?mock=1&view=contract&scenario=pull-fixed) · [long-data](http://127.0.0.1:5173/?mock=1&view=contract&scenario=long-data)
- **passport** — [running](http://127.0.0.1:5173/?mock=1&view=passport&scenario=running) · [failed](http://127.0.0.1:5173/?mock=1&view=passport&scenario=failed) · [timeout](http://127.0.0.1:5173/?mock=1&view=passport&scenario=timeout) · [review-denied](http://127.0.0.1:5173/?mock=1&view=passport&scenario=review-denied) · [assessment-unavailable](http://127.0.0.1:5173/?mock=1&view=passport&scenario=assessment-unavailable) · [mismatched-evidence](http://127.0.0.1:5173/?mock=1&view=passport&scenario=mismatched-evidence) · [wrong-revision](http://127.0.0.1:5173/?mock=1&view=passport&scenario=wrong-revision) · [missing-evidence](http://127.0.0.1:5173/?mock=1&view=passport&scenario=missing-evidence) · [pull-fail](http://127.0.0.1:5173/?mock=1&view=passport&scenario=pull-fail) · [pull-amount](http://127.0.0.1:5173/?mock=1&view=passport&scenario=pull-amount) · [pull-fixed](http://127.0.0.1:5173/?mock=1&view=passport&scenario=pull-fixed) · [pull-advisory](http://127.0.0.1:5173/?mock=1&view=passport&scenario=pull-advisory) · [freshness-unavailable](http://127.0.0.1:5173/?mock=1&view=passport&scenario=freshness-unavailable) · [stale-head](http://127.0.0.1:5173/?mock=1&view=passport&scenario=stale-head) · [long-data](http://127.0.0.1:5173/?mock=1&view=passport&scenario=long-data)
- **history** — [history-unavailable](http://127.0.0.1:5173/?mock=1&view=history&scenario=history-unavailable) · [empty-history](http://127.0.0.1:5173/?mock=1&view=history&scenario=empty-history)
- **evolution** — [trial-observed](http://127.0.0.1:5173/?mock=1&view=evolution&scenario=trial-observed) · [trial-inconclusive](http://127.0.0.1:5173/?mock=1&view=evolution&scenario=trial-inconclusive) · [inconclusive](http://127.0.0.1:5173/?mock=1&view=evolution&scenario=inconclusive) · [pull-fixed](http://127.0.0.1:5173/?mock=1&view=evolution&scenario=pull-fixed)

## Approval checklist

- [ ] Review the four integrated workspaces, evidence semantics and light/dark comparisons.
- [ ] Confirm the registered app contributor, Jira development site, runner and test accounts.
- [ ] Separately authorize a development deployment and any required installation or upgrade.
- [ ] Complete hosted checks in [Jira compatibility](jira-compatibility.md), including allowed and denied accounts. Obtain approval before real writes.
- [x] Publish the integration to the frontend branch for review. Deployment remains a separate approval.

[Audit](audit.md) · [Implementation](implementation.md) · [Test report and reproduction commands](test-report.md) · [Jira compatibility and deployment gate](jira-compatibility.md)
