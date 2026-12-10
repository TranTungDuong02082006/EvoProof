# OPS-1 evidence

Fill one row per check. A check counts as passed only with a command or reproduction step, the observed result, and a confirmation from the reviewer named in `mvp-task-contracts.md` §5 (Dương for the real environment, dk0z for the setup guide).

| Check | Commit / version | Environment | Date (ICT) | Tester | Result | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| Local setup from `setup-local.md` by a second member | | laptop OS / Node | | dk0z | | |
| `doctor.sh --runner` on runner host | | Azure VM (Malaysia West) | | Mingpham | Pending | Not run yet on the Azure host |
| `check-sandbox.sh` all PASS | runner at `ai-backend` 36d979d | Azure VM, gVisor, image `node@sha256:f3690d9d…b48f` | 2026-12-09 | Dương | PASS 9/9 | [Dương's runner record](runner-2026-12-09.md) |
| `smoke-remote.sh https://<host>` 5/5 | `deploy-server` 7b16681 script | Azure runner over HTTPS, from macOS laptop | 2026-12-10 | Mingpham (Dương also 2026-12-09) | PASS 5/5 | health 200; submit/status/result without token 401; unexposed path 404; TLS valid to 2027-03-08 |
| `forge deploy -e production` + dev-site install | Forge production v2 (deploy by Dương 2026-12-08), upgraded to 2.1.0 (source [`40c4819`](https://github.com/TranTungDuong02082006/EvoProof/commit/40c481973af492626ec8e6a1193368281e8fdd22)) | app …753d, dev-site Jira | 2026-12-10 | Mingpham (install; site admin) | PASS | `forge install` granted read:jira-work, read:jira-user, storage:app, egress to the runner only; `forge install list` = production, Up-to-date; EvoProof panel renders on EVO-2 |
| Independent site install from share link | | site alias | | independent admin | | |
| External MCP tools enabled + OAuth (Claude Code version) | Forge 2.1.0 | dev-site, Claude Code 2.1.341 | 2026-12-10 | Mingpham | PASS | Admin → Site settings → Connected apps → EvoProof: "Expose tools to MCP-compatible apps" Enabled. `claude mcp add` + `/mcp` OAuth as admin. First tool call returned `MCP_UNAUTHENTICATED: User consent required` with a one-time consent URL; after consent, calls succeed. |
| A1 allowed `get_engineering_context` | Forge 2.1.0 | dev-site, account **admin/lead** | 2026-12-11 | Mingpham | PASS (as admin); **reviewer run by dk0z still required** | ok=true, approved contract version 92d3d782…401b, 2 criteria, catalog billing-v1 with 6 revisions, issue_url = dev-site browse URL |
| A2 `request_assessment` (baseline → fixed) | Forge 2.1.0, runner 36d979d | dev-site + Azure runner, account admin/lead | 2026-12-11 | Mingpham | PASS | run 7f4f8d34-b6d8-21c7-5dc1-c589e48ed3fe, attempt 42285262…; queued → running → completed. Same request_id again returns the same run (idempotent). |
| A3 `get_assessment` = Jira panel | same | same | 2026-12-11 | Mingpham | PASS | evidence_status=available, 5/5 checks passed (baseline-suite 2740 ms, candidate-suite 720, idempotency 682, mutation killed 718, boundary passed); Passport panel shows Completed, fixed f1d9d5934c / baseline dafa741c81, 5 passed 0 failed 0 not verified |
| D2 wrong-scope `get_assessment` (partial) | same | same | 2026-12-11 | Mingpham | PASS, partial | run 7f4f8d34… requested under EVO-1 → `not_found`; unknown run under EVO-2 → `not_found`; no data returned. EVO-1 may not exist, so the full D2 still needs a second real issue with its own run. |
| Negative `request_assessment` inputs | same | same | 2026-12-11 | Mingpham | PASS | wrong contract_version → `stale_contract`; unknown candidate SHA → `unsupported_revision` |
| D1 denied `get_engineering_context` | Forge 2.1.0 | dev-site, Claude Code, account **denied** (private window) | 2026-12-11 | Mingpham | PASS (stopped at OAuth consent; see note) | `/mcp` OAuth OK, then the tool call returned `MCP_UNAUTHENTICATED: User consent required`. The consent page refused: "You don't have access to this app. This application is in development - only the owner of this application may grant it access." No issue data returned and nothing reached the runner. |
| Redacted trace committed | — | — | 2026-12-11 | Mingpham | PASS (admin calls) | [traces-2026-12-11.md](traces-2026-12-11.md). D1 added; add reviewer A1 when run. |

### Pre-checks (supporting, not acceptance)

| Check | Commit / version | Environment | Date (ICT) | Tester | Result | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| Denied account can't open space EVO in Jira | — | dev-site, Jira web, private window | 2026-12-04 | Mingpham | PASS | "You don't have permission to view this space", 404 on `/jira/software/projects/EVO`. Jira-level only; D1 over MCP is still required. |
| Contributor access from CLI | `ai-backend` 36d979d, Forge CLI 16.0.0, Node 24.23.0 | macOS laptop | 2026-12-07 | Mingpham | PASS | `forge whoami` = admin; `forge environments list` shows development, staging, production for app …753d |
| `forge lint -e production` | `ai-backend` 36d979d | macOS laptop, `EVO_REMOTE_URL` dummy | 2026-12-07 | Mingpham | PASS | "No issues found" |
| Runner health during the assessment | — | Azure runner | 2026-12-11 | Mingpham | PASS | `/healthz` 200 ×6 while the run was in progress |

### Findings to follow up (OPS-2)

- **Cold start:** the first probe of the run took 2740 ms, the rest about 700 ms. Dương's first run on 2026-12-09 returned `not_verified`, then three reruns passed. The probe timeout is 12 s (`server.js`), so a plain timeout is unlikely. `verify.js` turns any sandbox error into "Probe could not finish" **without logging the cause**. Mitigation on the ops side: the systemd unit now runs a warm-up sandbox in `ExecStartPre` and refuses to start if the image or runsc is broken. The runner logging change is tracked in [`baf56b0`](https://github.com/TranTungDuong02082006/EvoProof/commit/baf56b0646f6081f2e7cd5c4df97398d8b2297af). It adds JSON journal events for future probe errors with the Forge run ID, exit code, signal and bounded stderr.
- Forge 2.1.0 was deployed from the source recorded at [`40c4819`](https://github.com/TranTungDuong02082006/EvoProof/commit/40c481973af492626ec8e6a1193368281e8fdd22). Rebuilding the frontend from the locked dependencies reproduced the deployed `dist` byte for byte.
- **Probe logging verified:** `baf56b0` passes `npm test` 14/14 (re-run by Mingpham 2026-12-11). It is not deployed yet; the VM still runs 36d979d. Dương checked the journal for the 2026-12-09 `not_verified` window: 91 lines, no warnings or errors, so the first-run cause is still unknown. Redeploy the runner at `baf56b0` so the next failure is logged.
- **Forge 2.1.0 rebuild check:** at `baf56b0`, `npm --prefix frontend run build` then `forge lint -e production` with the real runner URL gives 0 errors. Without the build, lint fails with "missing resource 'frontend/dist'", so the build step is required before every deploy.
- **Deadline 2027-01-05:** lint warns that the manifest must declare `app.rovo` when it uses `rovo:mcp` modules; after that date deploys will fail. Owner: ai-backend (manifest).
- **D1 was blocked by app distribution, not by Jira permissions.** The app isn't shared yet, so only its owner and contributors can grant OAuth consent. That means: (a) **dk0z can't run reviewer A1 until sharing is on** (or until they're added as a contributor, which would weaken the test); (b) once sharing is enabled for the independent site, this gate disappears, and **D1 must be re-run** so the Jira permission check (`read:jira-work` with no project access) is what refuses the denied account.

## Redaction rules for traces

Before anything is committed or posted:
- Delete `Authorization` headers, Forge Invocation Tokens, OAuth codes or tokens, and API tokens. Replace them with `<redacted-token>`.
- Replace account IDs and emails with the role names `admin`, `lead`, `reviewer` or `denied`.
- Replace site hostnames with `dev-site` or `independent-site`. Shorten the app ID to its last 4 characters.
- Keep run IDs, attempt IDs, SHAs, error codes, timings and status values. They are the evidence.
- Store raw captures only in `ops/traces/`, which is git-ignored, and delete them after judging.

## Trace template

```
check:        D1 denied get_engineering_context
when:         2026-12-__T__:__+07:00
client:       Claude Code <version>, account=denied
request:      get_engineering_context {"issue_key":"EVO-2"}
response:     {"ok":false,"error":{"code":"<code>"}}
forge log:    <redacted lines from forge logs -e production>
remote log:   n/a (request should not reach the remote)
conclusion:   denied before any issue data returned — PASS/FAIL
```
