# G0-A baseline record: `main` 7790b92

Plan reference: [implementation-plan.md](../../next-release/implementation-plan.md), package G0-A. Recorded by Mingpham, 2026-12-14/15 (ICT).

## Commit

| Item | Value |
| --- | --- |
| Baseline | `main` 7790b92 "Preserve request scope across Forge storage key ordering" |
| Contains | database b547619, frontend ef8dbf3, ai-backend baf56b0, deploy-server 021e262, plus the PR-verification commits 99c11f4..7790b92 |
| Forge production | 2.1.0, deployed from 40c4819 (before the PR-verification work). **`main` is not deployed yet.** |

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

## Open: runner unreachable

On 2026-12-15 about 00:00 ICT, the runner hostname still resolves to the VM's static IP, but TCP 443 and 22 both time out. The laptop's own internet works. This looks like the VM is stopped or deallocated, or a network security group change. Possibly the Azure for Students credit ran out or auto-shutdown kicked in. The subscription owner (Dương) needs to check it. Until then, the Jira panel and MCP calls can't run new assessments.
