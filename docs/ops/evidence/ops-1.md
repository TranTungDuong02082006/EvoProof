# OPS-1 evidence

Fill one row per check. A check counts as passed only with a command or reproduction step, the observed result, and a confirmation from the reviewer named in `mvp-task-contracts.md` §5 (Dương for the real environment, dk0z for the setup guide).

| Check | Commit / version | Environment | Date (ICT) | Tester | Result | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| Local setup from `setup-local.md` by a second member | | laptop OS / Node | | dk0z | | |
| `doctor.sh --runner` on runner host | | host / provider | | Mingpham | | |
| `check-sandbox.sh` all PASS | | image digest, runsc version | | Mingpham | | |
| `smoke-remote.sh https://<host>` 5/5 | | | | Mingpham | | |
| `forge deploy -e production` + dev-site install | | app ID (last 4 chars only) | | | | |
| Independent site install from share link | | site alias | | independent admin | | |
| External MCP tools enabled + OAuth (Claude Code version) | | | | | | |
| A1 allowed `get_engineering_context` | | | | | | |
| D1 denied `get_engineering_context` | | | | | | |
| Redacted trace committed | | | | | | |

### Pre-checks (supporting, not acceptance)

| Check | Commit / version | Environment | Date (ICT) | Tester | Result | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| Denied account can't open space EVO in Jira | — | dev-site, Jira web, private window | 2026-12-04 | Mingpham | PASS | "You don't have permission to view this space", 404 on `/jira/software/projects/EVO`. Jira-level only; D1 over MCP is still required. |
| Contributor access from CLI | `ai-backend` 36d979d, Forge CLI 16.0.0, Node 24.23.0 | macOS laptop | 2026-12-07 | Mingpham | PASS | `forge whoami` = admin; `forge environments list` shows development, staging, production for app …753d |
| `forge lint -e production` | `ai-backend` 36d979d | macOS laptop, `EVO_REMOTE_URL` dummy | 2026-12-07 | Mingpham | PASS | "No issues found" |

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
