# V2.1 implementation

The production entry remains `frontend/index.html` → `src/main.tsx`. React 18 and TypeScript run inside the existing Custom UI resource. The production build resolves no modules, fonts or styles from lab, workbench or design review directories. No backend, manifest, shared contract, deployment or infrastructure changes.

## Workflow ownership

- **Contract** — main.tsx owns Jira context, source approval, linked scenario preview, digest-bound approval, switching base and candidate, submission and retry. A catalog candidate starts empty. Editing the PR URL or backlog clears the preview. A linked contract uses the resolver's latest-head request with no catalog SHA pair. Scope-identical retries reuse request_id. A fresh request or changed scope has a new ID. Preparation after a receipt is explicit.
- **Client and lifecycle** — client.ts retains the Forge calls and the explicit development-only mock import. Workspace.tsx coordinates the selected run, rerun identity, failures and view changes. Separate assessment and stress selections avoid opening the previous assessment as a trial. The existing useAssessment hook cancels previous reads and schedules another read only for queued or running jobs. The delay is 1.5 seconds in the foreground and 10 seconds when hidden.
- **Passport** — passport.tsx renders the scoped run header, check list, recommendation, selected finding and human decision. verdict.ts uses the linked server verdict and distinguishes stale, pending, unavailable, advisory and failed states. assurance.ts checks run, attempt, issue, base, candidate, contract, pack, PR identity, check revisions, duplicate IDs and stored decision scope. The catalog guard expects the current five checks. Future packs need a deliberate review of this guard.
- **Human review** — reviewer.tsx retains the controlled form inside a native dialog. It preserves the draft on rejection, checks the returned decision against the submitted candidate, contract, rationale and available digest, then rereads the run. Recorded decisions are historical evidence. They grant no merge permission. The server remains responsible for Jira authorization, source freshness and head validation.
- **History** — history.tsx retains cursor pagination and run ID lookup. A and B follow selection order. One summary page loads per request. Detailed reports load only when opened or compared. Comparison requires compatible completed reports and matches ID and criterion. Missing observations appear as Unavailable and are excluded from the changed numerator and denominator. Expand any check for both observations.
- **Evolution** — evolution.tsx retains backlog confirmation, shared base, two trial inputs and retry. The matrix uses each trial's changed_modules and checks. Source membership implies no dependency edge. The architecture row compares measured results for the selected pair only. Linked PR contracts direct new backlog verification to the PR flow.

## How to read the evidence

| Surface | Candidate | Mutated copy |
| --- | --- | --- |
| Fixture suite | candidate-suite | mutation.mutated_suite |
| Independent retry | idempotency | mutation.witness |

[Runner implementation](../../backend/verify.js) and [presentation mapping](../../frontend/src/observations.ts) use the original SHA as the mutation source. The altered snapshot has no independent Git SHA. The suite and retry must pass and the guard must be supported before the mutation is attempted. The witness can fail on the altered copy even when the original works. A failing witness plus a passing altered suite demonstrates missed behavior. If both fail, the suite detected the change. The parent check retains its own status. Absent probes have no measured status or duration. A returned not_verified result remains distinct.

The inspector highlights assertion values only for a recognizable actual/expected diff. Other output stays literal. Source, command, duration and log fields are conditional. The raw report remains inspectable within the backend response limit. Payment rows use structured trace.expected and trace.observed, with amount comparisons against input.payment for initial/retry and input.freshPayment for fresh. Missing events or receipts are never synthesized. The linked server uses [paymentVerdict](../../contracts/scenario.js). A nonblocking advisory backlog failure may coexist with readiness for human review.

## UI and dependencies

The vector mark is used in navigation and public/icon.svg. Local IBM Plex Sans Variable replaces Inter and IBM Plex Mono remains. Fontsource distributes the Sans font under OFL-1.1. Native details, summary, form controls and dialog replace the two Radix dependencies. Persistent labels and disclosures replace floating help, avoiding portal clipping inside short frames. Lucide remains for status and action icons. No visualization library, state library or CDN was added.

Style.css contains local aliases and primitives, panels.css supplies container layouts, evidence.css handles the matrix and comparisons, and controls.css covers integrated forms, tables, focus and host sizing. Technical labels wrap and exact run IDs are available under Run identity. The local developer sample switch uses URL parameters. The application has no gallery or palette selector.
