# EvoProof frontend design

> This document describes the original screens. Use the [V2.1 integration review](../docs/production-integration-v21/review.md) for the current UI, controls, theme and release checks.

EvoProof gives a Jira reviewer the requirements, executed evidence and revision identity needed to decide whether a change is ready to merge. The interface should help the reviewer identify the evaluated code, understand each finding and record a decision that applies to that run.

dk0z owns the frontend. Dương owns the Forge resolver contract and backend integration. Long Ha reviews evidence presentation and persistence behavior. Mingpham supplies the shared deployment environment. This document describes the implemented Contract, Passport, History and Evolution screens. The [interface system](design-system.md) defines shared tokens, components and interaction rules. The [team task contract](../mvp-task-contracts.md) defines acceptance.

## Users and review flow

The reviewer opens EvoProof within a Jira issue. A project administrator confirms the engineering contract after reviewing its sources. A developer chooses supported base and candidate revisions and requests verification. The reviewer examines the resulting Passport and decides whether to approve, request changes or ask for more evidence. An external coding agent can use the same assessment through MCP and submit another supported revision after a repair.

An Engineering Contract holds approved acceptance criteria and architecture rules. The base revision is the comparison's starting point, and the candidate is the proposed change. A Passport is the evidence report for a particular run. A check pack identifies the version of the executable checks.

## Implementation coverage

| Task | Screen and behavior | Current coverage |
| --- | --- | --- |
| FE-1 | Contract, source references, approval, revision selection and run receipt | Implemented with a Forge client and explicit development samples. Shared Jira validation is pending. |
| FE-2 | Passport findings, run polling, history, comparisons, reruns and reviewer decisions | Implemented against the existing Forge resolvers, with development samples and browser checks. Shared Jira validation is pending. |
| FE-3 | Evolution Stress Test comparison, English walkthrough and demo video | Trial configuration and comparison UI implemented against the stress request/report contract. Hosted walkthrough and video remain pending. |

The supported profile is the owned TypeScript billing fixture. The current backend supplies fixed billing criterion statements and fingerprints the Jira source to detect changes. The frontend displays the contract returned by the backend. Source links let the administrator inspect the Jira issue before confirmation. [Backend integration contract](../contracts/backend.md)

## Engineering Contract screen

The header contains section links and an appearance selector. The contract card presents acceptance criteria and architecture rules with their rule identifiers and Jira source links. An expandable provenance section holds the complete contract version, approver, approval time and check pack. Copy controls retain the full underlying identifiers.

An initial contract requires a confirmation checkbox before approval. A stale contract explains that the source changed and asks the administrator to review it again. A denied approval shows the required Jira permission. Authorization is checked by the backend when the action runs.

The revision card offers the supported catalog entries in separate base and candidate fields. Names and abbreviated hashes support scanning, and the complete content hash appears below each field. The candidate begins unselected. Request verification becomes available when a current contract and both selections exist.

The run receipt retains the returned run state, run ID, attempt ID, submitted revisions and contract version. Failed submission retries retain the request identity for the same scope. A successful request opens its Passport. Returning to Contract lets the user open that Passport or unlock revision selection for another candidate. Run again on a report creates a fresh request identity.

A verification scope sidebar shows the source issue, fixture, check pack and supported revision count. It moves beneath the workflow on smaller screens.

## Passport screen

The Passport header should show the candidate, base, contract version and run state. It should expose stale scope before a reviewer acts. A completed run can contain failed or unverified checks, so completion and check outcomes need separate labels.

Group findings under behavior, test effectiveness and architecture. Each finding should explain the checked requirement, observed result, expected behavior and source rule. Expandable evidence should show the file and line, actual command, duration and bounded output when supplied by the backend. A confirmed candidate defect and a surviving behavior-changing mutant require distinct descriptions.

History should list exact runs and their contract and candidate references. Comparisons should preserve both runs' identities. Retry should reuse an uncertain submission, while an explicit rerun should create a fresh request identity. Reviewer actions should display the run being decided and preserve the server's permission and stale-scope checks.

## Evolution comparison

Show the backlog criterion above two trial columns. Both sides should display their revision, check results, changed modules and evidence. Disclose that the current trial patches are pre-authored. Present inconclusive outcomes when execution is incomplete. The database trial model also includes pending, incomparable and unverified states that need reconciliation with the shared backend response before implementation.

## Visual system

Use cool surfaces, indigo emphasis and clear separation between requirements, revision inputs and evidence. Inter provides interface typography, and IBM Plex Mono distinguishes hashes and rule identifiers. Both fonts are bundled with the build. Lucide icons accompany actions and section labels. Radix Collapsible supplies provenance disclosure, and Radix Tooltip supplies contextual help. [Lucide React](https://lucide.dev/guide/react/), [Radix accessibility](https://www.radix-ui.com/primitives/docs/overview/accessibility/)

The layout uses a maximum width of 1240px. Above 1000px, the workflow and 260px sidebar share a grid. At 1000px and below, the sidebar follows the workflow. At 600px and below, revision fields and footer actions stack. Long identifiers wrap within their container.

## Appearance behavior

| Setting | Behavior |
| --- | --- |
| Auto | Use Jira's active theme when Forge has supplied its color mode. Use the system preference locally. React to subsequent host or system changes. |
| Day | Apply the panel's light palette. |
| Night | Apply the panel's dark palette with readable text, borders, inputs, notices and statuses. |

Appearance is stored under `evoproof.appearance` in local browser storage. When storage is unavailable, the current session can still change appearance. Day and Night override panel colors, and selecting Auto restores the host's tokens. The Forge client enables the host theming bridge. [Forge design tokens and theming](https://developer.atlassian.com/platform/forge/design-tokens-and-theming/)

## Feedback and accessibility

| State | Required UI response |
| --- | --- |
| Loading | Announce that the issue and contract are loading, and disable repeated refresh. |
| No contract | Offer source review and confirmation before approval. |
| Stale contract | Explain the source change and block new verification until confirmation. |
| No supported revisions | Explain the empty catalog and offer refresh after it is populated. |
| Denied | Explain the required Jira access and retain useful issue context where available. |
| Service unavailable | Keep the action retryable and preserve uncertain request identity. |
| Timeout or incomplete check | Show Not verified, preserve the run identity and offer another run or trial configuration. |
| Successful request | Announce the receipt and move focus to its heading. |

Use native labeled inputs and buttons, keyboard-operable disclosures, visible focus rings and text alongside status colors. Respect reduced-motion preferences. Tooltips supplement visible instructions. Complete identifiers remain available to assistive technology and clipboard controls.

## Integration and acceptance

| Operation | Frontend use |
| --- | --- |
| `context` | Load the issue, contract, stale state and supported catalog. |
| `approveContract` | Confirm a contract with the server's permission checks. |
| `request` | Submit the selected revisions and retain a stable request ID across retries. |
| `assessment` | Run polling, report retrieval and independent retrieval of both compared runs. |
| `history` | Run navigation, cursor pagination, two-run selection and direct lookup by run ID. |
| `review` | Explicit reviewer decision and rationale bound to the selected run. |

Real execution requires the installed Forge issue panel, the registered app configuration and the hosted runner. Local sample mode requires the explicit development flag `?mock=1`. The production build uses the Forge bridge. [Run and test guide](README.md)

Before GitHub upload, provide a working local preview for the user to inspect. Before integrated sign-off, verify real Jira approval and denied access, request receipts, stale-source recovery, exact revisions and both appearance palettes. Repeat the same task with keyboard controls and a narrow viewport. FE-2 acceptance adds actual evidence retrieval, timeout reporting, reruns and decisions tied to exact runs.

## Integration decisions still pending

- Confirm the team's development Jira site, Forge app registration, contributor access and remote URL.
- Connect the database branch's persistence and richer trial model to the shared backend.
- Reconcile the database branch's richer evidence/trial fields before integrating that adapter. The current UI follows `src/assurance.js` and `backend/verify.js`; it never invents missing command or output fields.
- Validate the panel's layout and theme behavior inside Jira's actual iframe.
