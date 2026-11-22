# EvoProof Production Proposal

**Status** — Proposed hackathon release, 22 November 2026

**Companion** — [Research proposal](proposal-research.md)

## 1. Product scope

EvoProof helps a TypeScript team decide whether a specific change is ready to merge. Jira hosts the approved contract, evidence and decision. The coding agent retrieves context, requests a run and reads the result through Atlassian MCP. A reviewer controls policy and approves the revision.

The Codegeist submission covers a Jira Forge app, an owned TypeScript fixture, revision-bound verification, the Engineering Assurance Passport, an external MCP round trip and re-verification. Add an executed Evolution Stress Test after the main loop works. Supply another supported scenario beyond the one shown in the video. Private repositories, arbitrary code execution, generic AI review, Bitbucket merge checks and other languages are future scope.

## 2. UI and UX requirements

| Surface | Required behavior and acceptance |
| --- | --- |
| **Jira onboarding** | Start from a Jira work item. Select an approved fixture and immutable base and candidate revisions. A fresh site admin can follow an English guide and perform a real second run on another candidate. |
| **Engineering Contract** | Show source Jira issue, accepted criteria, rule, policy version and approval owner. Authorized reviewers approve new versions. A source change flags the existing contract as stale for new runs and retains historical evidence. |
| **Engineering Assurance Passport** | Lead with review action, checked commit and contract version. Show behavior, test effectiveness and architecture evidence. Open details for source reference, command, expected and observed outcome, file/line and bounded logs. |
| **Run state and history** | Show queued, running, completed, failed and timed out. Display skipped or failed-to-run checks as *Not verified*. A newer commit or contract makes the older report visibly stale. Allow comparison and explicit retry. |
| **Evolution Stress Test** | Show the selected backlog criterion, two comparably evaluated revisions, check results, affected modules and boundaries. Record trial applicability and describe any inconclusive result. |
| **Human decision** | Record approve, request changes or need more evidence with reviewer, timestamp and exact run. A later revision requires its own decision. |

Use English copy, keyboard-operable controls, visible loading and error states, and status indicators that include text. The first screen should answer what was checked, what still needs review and where to find the evidence. The proposed issue panel requires issue edit permission to open. Test a regular reviewer account early and revisit the Jira surface if that assumption fails. [Jira issue panel](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-issue-panel/)

## 3. Proposed stack

| Layer | Technology | Ownership |
| --- | --- | --- |
| Jira experience | Forge Jira issue panel, React and TypeScript Custom UI, Forge bridge and resolvers | Issue context, Passport, approvals and history. |
| Forge backend | Node.js 24, TypeScript, Forge KVS and Async Events | Canonical contract, permissions, run lifecycle and normalized evidence. |
| Agent interface | Forge actions exposed by rovo:mcp, Atlassian-hosted per-app endpoint and OAuth | Authorized context, assessment submission and evidence retrieval. Start with Claude Code. |
| Remote service | Forge Remote, Fastify on Node.js 24, PostgreSQL | Authenticated job intake, durable job leases and bounded result delivery. |
| Worker | Disposable Linux sandbox in a pinned OCI image with gVisor on a dedicated host, TypeScript compiler API, Vitest, targeted mutation checker | Run independent checks on approved snapshots. Evaluate StrykerJS for the mutation check if the spike supports its runtime and evidence needs. |
| Engineering toolchain | npm workspaces and lockfile, Vitest, Playwright where the UI surface allows it, GitHub Actions | Reproducible builds, contract and integration validation, deploy checks. |

Confirm pinned versions and hosting after measuring boot time, isolation and cost. Spike PostgreSQL and runner hosting with the smallest reliable deployment first. Forge Remote supplies a signed invocation context. The remote must verify it before accepting a request. [Forge Node runtime](https://developer.atlassian.com/platform/forge/function-reference/nodejs-runtime/) · [Forge Remote essentials](https://developer.atlassian.com/platform/forge/remote/essentials/) · [gVisor security model](https://gvisor.dev/docs/architecture_guide/security/)

## 4. Server, runs and data

1. Forge checks the caller's Jira permissions, installation, issue, role and approved fixture. Bind each run to issue, base SHA, candidate SHA, contract version, check pack version and run type. Retries reuse the original submission identity. An explicit re-run creates a separately identified attempt.
2. An async consumer submits work to the remote and reconciles with bounded backoff and a deadline. The remote validates the Forge Invocation Token and installation, then acknowledges quickly and leases the job to a worker. Periodic reconciliation recovers missed or duplicate dispatch. Only results matching the active attempt can transition that attempt.
3. Run baseline and candidate regression checks, a targeted behavioral probe and the approved import constraint. A surviving, behavior-changing mutant supports a test weakness. A defect claim requires independent failure on the candidate. Unresolved imports, missing harnesses, timeout and unsupported scenarios show the affected check as unverified.
4. Persist immutable evidence with run ID, SHAs, policy and checker versions, runner image digest, tool status, actual command, timings and evidence excerpts. Job completion means a report exists. Individual checks have independent passed, failed or unverified outcomes. Reviewer decisions attach to a specific run.

| Remote interface | Minimum semantics |
| --- | --- |
| POST /v1/jobs | Forge-only submit. Validate run identity, installation and idempotency. Return a job receipt. |
| GET /v1/jobs/{jobId} | Verify ownership. Return state, terminal result reference or actionable error. |
| GET /v1/jobs/{jobId}/result | Verify ownership and attempt identity. Return bounded, immutable structured evidence or explicit unavailability. |
| GET /healthz | Minimal service health. Keep detailed readiness on the operator surface. |

Deliver versioned request and response schemas, error codes, retry rules and integration tests. Use short Forge requests and a separate runner lifetime. Confirm queue and invocation limits in the spike. [Forge Async Events](https://developer.atlassian.com/platform/forge/runtime-reference/async-events-api/) · [Invocation limits](https://developer.atlassian.com/platform/forge/limits-invocation/)

## 5. Atlassian MCP deliverables

| Action | Inputs | Output |
| --- | --- | --- |
| get_engineering_context | issue_key | Approved criteria and rules, sources, contract version, stale state and supported fixture refs. |
| request_assessment | issue_key, base_sha, candidate_sha, contract_version | Authorized run ID, status and Jira link. Invalid references and stale policies return structured errors. |
| get_assessment | issue_key, run_id | Status, checked revision, priority evidence and Jira link. |

Expose actions through the app's rovo:mcp module. Validate issue and run access on every invocation. Use versioned schemas, bounded redacted outputs and meaningful errors for denied, stale, unsupported or unavailable requests. The agent cannot approve a policy, register fixture commits or record a reviewer decision through these tools. Keep permissions and version checks in the service.

Acceptance requires an independent site install, admin-enabled tools, user OAuth and an external client reading context, requesting a run and retrieving the same evidence shown in Jira. Show the change in evidence on a second revision. Exercise request denial with a user lacking issue permission. External exposure is in Preview. Record the tested client, version and admin steps in the reviewer guide. [Rovo MCP manifest](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/) · [Official external client setup](https://developer.atlassian.com/platform/forge/build-a-hello-world-rovo-mcp/#connect-to-a-third-party-ai-client-preview)

## 6. Deployment and operations

- Resolve only approved fixture revisions. Development can register reviewed commits to demonstrate a live agent loop. Judges can choose multiple immutable candidates and run actual analysis without repo write credentials. Keep the trusted check pack outside candidate control.
- Execute in disposable workers without secrets or outbound network. Use a read-only root filesystem, bounded writable workspace, prebuilt dependencies and CPU, memory, runtime and log caps. Fetch approved source outside the sandbox. Test isolation and tenant boundaries before sharing.
- Forge is the system of record for review history and bounded evidence. Propose seven days for transient remote artifacts, with judge-visible evidence retained in Forge throughout judging. Document cleanup and support structured, redacted tracing by run ID.
- Measure queue time, execution, timeouts and cost. Enforce per-install quotas, concurrency limits and the ability to disable new runs. Keep the runner and dashboard available throughout judging. Proposed demo targets are under five seconds to acknowledge, 90 seconds for standard verification and three minutes for a trial.
- Recover from worker outages with explicit unverified status and safe retry. Retain prior contracts and evidence through deployments. Verify production configuration, fresh installation and error paths before publishing.

## 7. Deliverables and order

| Stage | Deliverable | Acceptance |
| --- | --- | --- |
| 1. Platform spike | Shareable Jira app and minimal rovo:mcp tool | Independent install, OAuth, authorized and denied calls, persisted Forge trace. |
| 2. Runner spike | Owned fixture, reproducible checks, isolation and report schema | Baseline, weakened-test, fixed and timeout cases produce distinct correct evidence. |
| 3. Product slice | Jira UI, Forge orchestration, remote API and worker, MCP actions, approvals and history | Jira and MCP read the same run. An agent-revised candidate updates the evidence and the reviewer can act. |
| 4. Research and evolution | Controlled trial, held-out evaluation artifacts and limits | Report observed results using the [research protocol](proposal-research.md). |
| 5. Submission | Production install link, English setup and test guide, hosted runner, working fixtures, public YouTube video under five minutes, Devpost description and MCP write-up | Fresh admin can reproduce the claimed workflow, including the alternate fixture. |

Validate unit and contract tests for status, permissions and idempotency, fixture integration runs and production installation. Keep the main Jira/MCP loop and correctness gates ahead of demo expansion. Confirm owners, pilot inputs, budget and runner host before implementation. The submission deadline is **23 December 2026 at 03:00 ICT**. Target Apps for Software Teams and Best App with Atlassian MCP. [Codegeist rules](https://codegeist2026.devpost.com/rules) · [Forge distribution](https://developer.atlassian.com/platform/forge/distribute-your-apps/#start-sharing-your-app)
