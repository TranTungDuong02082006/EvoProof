# Integration audit · 15 December 2026

Baseline main 7790b92, matching local origin/main. No tracked edits. Created local integration/evoproof-v21. Untracked lab, workbench, workbench-v21 and design reviews remain separate. Recent work added scenario-bound PR checks, evidence-derived payment verdicts and stable request identity across storage key ordering. No remote changes requested.

Reviewed AGENTS, product and research proposals, MVP ownership and backend plan, next-release gates, operations notes, manifest, locks, contracts, Forge and runner implementation, frontend sources, samples, tests and design docs. Compared the V2.1 gallery, capture scripts and review with its workbench sources. The proposal explicitly specifies React Custom UI. The manifest wins over older setup notes mentioning a placeholder or variable app ID.

## Critical blockers

- No local Forge CLI or configured runner URL, no connected Jira or Forge tool and no evidence that this local build is installed. Prior site evidence concerns a different build. Live acceptance requires authorized hosting and accounts.
- The approved workbench uses lab/data, V2 styles, a singleton mock client, fixed identifiers, saved trials and simulated approvals. Shipping that entry would disconnect the real permission and review flow. Integrate only presentation into the existing client lifecycle.

## High priority

- Preserve previewContract → digest-bound approveContract, latest-head requests, catalog requests, stable retry IDs, assessment polling, pagination and review confirmation. Keep EDIT_ISSUES and ADMINISTER_PROJECTS on Forge. No scopes, identity, runner or API changes.
- V2.1 implies some findings from sample wording, assumes a provider switch and assumes all observations exist. Bind candidate checks to their SHA and use nested mutation probes only on the altered copy. Show measured payment fields, source and server verdict. Guard stale, unavailable, incomplete and mismatched responses.
- History returns summaries without per-check totals or decisions. Fetch two reports on explicit comparison. A saved stress fixture is not a real trial run. Keep the supported catalog form and separate PR scenario.
- Retire persisted appearance overrides in production. Enable host tokens through Bridge, isolate brand variables, avoid iframe viewport-height feedback and check long identifiers at narrow widths. Preserve keyboard access to the reviewer dialog and raw evidence.

## Ordinary work

Port the approved SVG, local fonts, layout, statuses, matrix and comparison controls. Reuse React 18, TypeScript, Vite, Lucide and native controls. Audit bundle contents and Vite directive warnings. Baseline build passes and backend passes 22 tests. Locked Chromium 1223 missing locally, so use Playwright's configured Chrome executable override for baseline and comparison.

## Optional follow-up

Evaluate a full Atlaskit styling pipeline only if additional platform controls justify it. Assess field performance, screen readers, actual auto-sizing and real account permissions in the hosted environment before release.
