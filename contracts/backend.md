# EvoProof backend integration contract

Use Node.js 24. Run `npm ci`, `npm test` and `npm run verify:demo`. The demo launches the checked-in TypeScript test suites and independent probes against the fixture snapshots. It does not call Jira or an LLM. Regenerate the public revision catalog with `npm run catalog:generate` when authorized fixture contents change.

## Jira and MCP

The Jira issue-panel resolver uses the following operations. Responses are `{ ok: true, data }` or `{ ok: false, error: { code } }`.

| Resolver | Payload |
| --- | --- |
| context | issue_key |
| approveContract | issue_key, confirmed: true, optional backlog_issue_key |
| request | issue_key, contract_version, base_sha, candidate_sha, optional request_id |
| assessment | issue_key, run_id |
| history | issue_key, optional cursor |
| review | issue_key, run_id, decision, optional rationale |

To request a stress test from Jira, also send `type: "stress"` and `trial_shas` containing two distinct approved revisions. Supply the associated backlog issue when approving the contract. The approved profile has fixed criterion text for the included billing fixture. Changes to the issue's summary or description require reapproval. Approval requires Jira Administer Projects permission. A review decision requires Jira Edit Issues permission. Approval requires a completed assessment with passing checks.

The Atlassian Rovo MCP module exposes `get_engineering_context`, `request_assessment` and `get_assessment` through the same services. An explicit rerun should supply a fresh request_id. Resending the same request_id with the same scope returns the existing request. Without request_id, equivalent requests share a run. Request and assessment return run and attempt IDs. History uses an opaque cursor. Render run status and check status separately. An older contract can remain visible as stale. The current issue-panel resource is a backend integration placeholder for the frontend branch.

## Remote and persistence

The remote accepts POST `/v1/jobs`, GET `/v1/jobs/{job_id}` and GET `/v1/jobs/{job_id}/result` with a Forge Invocation Token. GET `/healthz` reports HTTP process availability. Use the same trusted app ID on Forge and the remote. Job IDs are scoped by installation and attempt. The Forge consumer only accepts a bounded report for its own scope. Its polling deadline is 150 seconds.

The Forge side uses KVS for snapshots and run records. The checked-in remote disk adapter is usable for a **single-process integration host** with a persistent directory. A caller can recover pending work after restart by retrying submission or polling the job. The database branch owns the production job-store adapter and retention. Coordinate the adapter via get(id) and write(id, value, options), with atomic create-if-absent and durable reads and writes. Validate representative restart and lease behavior once it is attached.

The verifier supports the bundled TypeScript fixture profile and a literal import boundary. Content-addressed catalog entries are SHA-256 fixture hashes, rather than Git commit IDs. The trusted check pack and the independent probes live outside the candidate snapshot. The two evolution trial patches are pre-authored. Both pass the common behavioral checks, and the report shows which modules changed. Candidate CI and independent evidence have separate fields.

## Shared environment handoff

- Install the Forge CLI under Node.js 24, use the registered app ID as `EVO_FORGE_APP_ID` and set `EVO_REMOTE_URL` to the deployed HTTPS runner before `forge lint` or deployment. The two values in the manifest are read from the CLI environment. Set the same app ID for the remote process.
- Run `npm run start:remote` with `EVO_FORGE_APP_ID`, `EVO_VERIFIER_IMAGE` (a preloaded Node.js 24+ OCI image pinned by digest), `EVO_JOB_DIR` (persistent) and optional `PORT` (8080 by default). The running worker requires Docker with the Linux runsc runtime. Validate fixture mounts, loopback/egress isolation, timeout cleanup and host reachability on the deploy host before sharing.
- After enabling the tools in Atlassian Administration, connect an external MCP client with OAuth and repeat the flow on the independent Jira site. Use an allowed issue and a denied issue. Compare the MCP run receipt with the Jira view. The hosted flow, external consent, actual worker sandbox and evaluator sessions require the shared environment and remain release acceptance checks. [Official external MCP setup](https://developer.atlassian.com/platform/forge/build-a-hello-world-rovo-mcp/#connect-to-a-third-party-ai-client-preview)

## Agent study scoring

Run `npm run research:score -- path/to/study.json` on the recorded study sessions after the independent oracle scores them. The JSON envelope contains `version`, `protocol_version` and `sessions`. Each session needs `task_id`, `arm` (baseline or live_mcp), numeric `repeat`, `outcome` (completed, incomplete, timeout or tool_error), and stable `context_ref`, `budget_ref` and `oracle_ref`. Completed sessions also require `commit_ref` and boolean `result.acceptance`, `result.regression` and `result.architecture`. The scorer rejects missing or inconsistent pairs, counts incomplete sessions against the assigned arm, and reports task-level paired differences. Keep raw timings, tool traces and reviewer decisions in the evaluation artifacts described in the [Research Proposal](../proposal-research.md).
