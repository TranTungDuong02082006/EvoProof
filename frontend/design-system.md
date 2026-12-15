# EvoProof interface system

> Historical baseline. The [V2.1 implementation](../docs/production-integration-v21/implementation.md) supersedes the earlier palette, typography, layout and component choices below. See [Jira theming](../docs/production-integration-v21/jira-compatibility.md) for production behavior.

This document defines the shared visual and interaction rules for the Jira issue panel. It extends the product flow in [design.md](design.md) and the response contract in [../contracts/backend.md](../contracts/backend.md). The implementation is React 18, TypeScript and Forge Custom UI. Shared components live in `src/ui.tsx` and `src/evidence.tsx`; tokens and layout rules live in `src/style.css`.

## Principles

1. Put scope before conclusions: show the candidate, base, contract and run identity alongside findings.
2. Separate execution from assurance: a completed run can contain failed or unverified checks.
3. Keep evidence inspectable: show observations and provenance before a reviewer records a decision.
4. Preserve history: changing selection or requesting a rerun must never transfer a decision to another run.
5. Keep the same structure across Contract, Passport, History and Evolution: shared header, introduction, workflow strip, primary cards, current-scope sidebar and footer.

## Color tokens

Indigo identifies navigation and primary actions. Slate surfaces support long technical reports. Green is reserved for passing checks and recorded approval. Red identifies failed checks and requested changes. Amber identifies stale, incomplete or unverified evidence. Execution completion uses a neutral badge.

| Purpose | Light | Dark | CSS token |
| --- | --- | --- | --- |
| Canvas | `#f7f8fc` | `#11141d` | `--ds-surface` |
| Raised card | `#ffffff` | `#1a1f2c` | `--ds-surface-raised` |
| Primary text | `#22283b` | `#e3e7f1` | `--ds-text` |
| Secondary text | `#657087` | `#a3aec4` | `--ds-text-subtle` |
| Border | `#e5e7ef` | `#30384a` | `--ds-border` |
| Primary action | `#5851d4` | `#655adb` | `--ds-background-brand-bold` |
| Link / selected navigation | `#5750cb` | `#b1a8ff` | `--ds-link` |
| Success text | `#257553` | `#8cdbad` | `--ds-text-success` |
| Warning text | `#805500` | `#f0cb7b` | `--ds-text-warning` |
| Failure text | `#a13931` | `#ffb1aa` | `--ds-text-danger` |

Use paired semantic background and border tokens for status surfaces. Every status includes a text label and icon. Color alone never carries an outcome. Keep these tokens centralized; new screens must not invent local status colors.

Auto follows Jira's active theme when available, otherwise the operating system. Day and Night are explicit local overrides, stored under `evoproof.appearance`. Do not change the host Jira theme.

## Typography, spacing and surfaces

- Inter Variable for interface text; bundled IBM Plex Mono for hashes, rules, file locations and output.
- Body line height 1.6. Primary headings scale from 30 to 46 px. Card titles are 17 px; field and check titles 13–14 px; technical metadata 10–12 px.
- Spacing scale: 4, 8, 12, 16, 20, 24 and 32 px. Main cards use 26 px padding on desktop and 20 px on narrow viewports.
- Maximum page width 1240 px. Desktop has a flexible workflow and 260 px sticky scope sidebar separated by 25 px.
- Card radius 12 px, nested panel radius 8 px, input radius 7 px. Prefer thin borders and restrained shadows.
- Below 1000 px the scope sidebar follows the workflow. Below 600 px revision pairs, comparison identities and evolution columns stack. History tables scroll within their own container.

## Shared components

| Component | Rule |
| --- | --- |
| Navigation | Four workspace destinations, visible current-page indicator, native keyboard-operable buttons. |
| `PanelHeader` | Section icon, short eyebrow, descriptive title and optional secondary action. |
| `StatusBadge` | Text and icon with semantic tone. `Completed` stays neutral; `Passed` is green. |
| `CopyValue` | Full selectable hash or ID, labeled copy button and announced result. Abbreviation is permitted in table overviews; details retain the full value. |
| `RunIdentity` | Candidate/base pair followed by expandable run ID, attempt, contract, check pack and timestamp. |
| `EvidenceList` | Native disclosure for each check: title, finding category, status, observation, check purpose, rule and evaluated revision. Render location, duration, command and output only when supplied. |
| `ReviewerPanel` | Three native radio choices, optional rationale capped at 2000 characters, permission guidance and explicit submit. |
| Empty / error state | Name what is missing, explain the next action and provide a concrete retry or navigation control. |

## Screen structure and behavior

### Contract

Retain the criteria and source links, contract confirmation, supported revision selection and current issue scope. The candidate starts unselected. A successful request navigates to its Passport. Returning to Contract retains the receipt, with actions to open that exact Passport or choose another candidate.

### Passport

Order: run status and stale warning → exact revision identity → check outcome counts → grouped evidence → reviewer decision. Groups are Behavior & regression, Test effectiveness and Architecture. A surviving behavior-changing mutant is a test weakness; a failing independent behavioral probe on the candidate is a confirmed defect.

Poll pending runs every 1.5 seconds after the previous request completes; use 10 seconds in a hidden document. Stop on terminal status, read error, changed run or unmount. A read error clears actionable evidence and offers retry. Responses for a previous selection are discarded.

Only a current, completed assessment with a nonempty report and all checks passed enables Approve. Pending and stale reports disable decisions. Backend permissions and validation remain authoritative. Failed and timed-out runs can receive Request changes or Need more evidence after execution ends. A recorded decision belongs to its exact run, candidate and contract; it does not perform a Git merge.

### History and comparison

Fetch history using the backend's opaque cursor; do not synthesize pagination. Display the loaded rows by request time and permit loading more. Provide direct lookup by full run ID for users coming from an MCP client.

Two selected assessment runs can be compared. Read both reports separately and retain both identities. Compare check statuses only when both are completed and issue, base, fixture, contract and check pack match. Explain incompatible scopes. Missing checks display Not verified. Historical stale reports remain inspectable but cannot receive a new decision.

### Evolution

Confirm a contract with a linked backlog source before running trials. The form uses a shared base and two distinct supported revisions, and submits `type: stress` with two `trial_shas` through the existing request resolver. Adding a backlog is an explicit contract confirmation with source-review checkbox and permission guidance.

The report shows the criterion, disclosed trial source, execution outcome, exact trial hashes, changed modules and evidence in two equal columns. Preserve the server's inconclusive outcome. Behavioral comparability does not imply passing architecture checks. Stress reports cannot be approved through the assessment approval action. After an incomplete stress run, ask the user to choose the trial pair again because the assessment response does not include its original requested pair.

## Request identity and recovery

Initial submission retries reuse `request_id` for unchanged scope. An explicit Run again action starts with a fresh ID; retrying that uncertain rerun keeps that new ID. Scope changes create a fresh request identity. Never derive a rerun ID from a candidate hash alone.

## Accessibility and validation

Use native labels, radios, checkboxes, disclosures and tables. Maintain visible focus, announce loading and outcomes, and focus the page heading when changing destinations or selected runs. Preserve long IDs without page overflow. Support reduced motion and test both palettes with keyboard input and a narrow viewport.

`npm run build` checks TypeScript and production output. `npm run test:ui` exercises the browser workflows. An optional `EVO_BROWSER_PATH` selects an existing Chromium executable. Browser artifacts are written under the ignored root `.evoproof/ui-results/`.

Local samples require `?mock=1` in development. Their check reports are generated by the repository verifier using `npm run samples:generate`. Local requests and reviewer identities are samples, not a hosted Jira execution. Release acceptance still requires real Jira permissions, deployed runner, actual iframe/theme behavior and shared-environment validation. Provide a working local preview before uploading frontend changes to GitHub.
