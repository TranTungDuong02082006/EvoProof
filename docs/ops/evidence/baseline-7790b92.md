# G0-A baseline record: `main` 7790b92

Plan reference: [implementation-plan.md](../../next-release/implementation-plan.md), package G0-A. Recorded by Mingpham, 2026-12-14/15 (ICT).

## Commit

| Item | Value |
| --- | --- |
| Baseline | `main` 7790b92 "Preserve request scope across Forge storage key ordering" |
| Contains | database b547619, frontend ef8dbf3, ai-backend baf56b0, deploy-server 021e262, plus the PR-verification commits 99c11f4..7790b92 |
| Forge production | 2.3.0 and the runner ran this commit on 2026-12-14 ([acceptance](../../next-release/cloud-acceptance-2026-12-14.md)). Current production is 2.5.0 ([2026-12-21](../../next-release/cloud-acceptance-2026-12-21.md)). |

## Gates

| Gate | Command | Where it runs | Result on 7790b92 |
| --- | --- | --- | --- |
| Root backend | `npm ci && npm test` | CI `Verification` + macOS laptop | PASS 22/22 |
| Database types | `npm run typecheck` (in `database/`) | CI + laptop | PASS |
| Database tests | `npm test` (in `database/`) | CI + laptop | PASS 38/38, 12 files |
| Research | `python3 -m unittest discover -s research/tests` (in `database/`) | CI + laptop | PASS |
| Frontend build | `npm --prefix frontend ci && npm --prefix frontend run build` | CI + laptop | PASS |
| Browser tests | `npm run test:ui` (in `frontend/`) | CI only | PASS |
| Ops | `ops.yml` (bash -n, ShellCheck, branch merge check) | CI | PASS |
| Forge lint | `EVO_REMOTE_URL=<runner URL> forge lint -e production` (after the frontend build) | laptop | PASS, no issues. The `app.rovo` warning is gone. |
| Remote smoke | `ops/scripts/smoke-remote.sh https://<runner>` (now 6 checks, incl. `/v1/pull`) | laptop | **FAIL 0/6**, see below |

CI runs on 7790b92: `Verification` 49213157753 and `ops` 49213157725, both success.

## Toolchain

| Tool | Version |
| --- | --- |
| Node | 24.23.0 (manifest runtime `nodejs24.x`, CI `node-version: 24`) |
| npm | 11.21.3 |
| Forge CLI | 16.0.0 |
| Python | 3.13.5 (laptop); CI uses the ubuntu-24.04 default |
| Packages | `evoproof` 0.1.0 (root), `evoproof-frontend` 0.1.0, `evoproof-data` (database) |
| Lockfiles | `package-lock.json`, `frontend/package-lock.json`, `database/package-lock.json` |

## Runner outage on 2026-12-14/15: explained

The 0/6 smoke result was a deliberate shutdown. The VM was deallocated at 14:32 ICT on 2026-12-14 to control cost, after a 6/6 smoke on this commit ([acceptance](../../next-release/cloud-acceptance-2026-12-14.md)).

## Follow-up on 2026-12-21

Checked by Mingpham from the macOS laptop, on `main` 62bf422 merged with this record.

| Check | Result |
| --- | --- |
| Root backend tests | PASS 28/28 |
| Database typecheck and tests | PASS, 38/38 |
| Frontend build | PASS |
| Remote smoke, about 15:54 ICT | **FAIL 0/6**, all timeouts. TCP 443, 80 and 22 still timed out at 16:10 ICT. Cause not confirmed. The same-day acceptance record reports 6/6 earlier. |
| MCP `get_engineering_context` on EVO-2 | PASS, returns the approved contract |
| MCP `get_engineering_context` on EVC-1 and EVC-2 | `not_found` |
| MCP `get_assessment` on EVC-1, run a05b9ee0 | `not_found`, so **digest parity is not checked yet** |

The app returns `not_found` when Jira answers 404. The connected account probably has no access to the EVC space. Not confirmed in Jira.
