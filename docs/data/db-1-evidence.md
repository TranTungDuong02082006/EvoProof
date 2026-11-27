# DB-1 local verification

| Item | Observed result |
| --- | --- |
| Baseline | `main` at `81f8b47`, implementation in the linked `database` worktree |
| Runtime | Node.js 22.23.2, Vitest 5.1.2, disposable PostgreSQL 18.7 |
| `npm run typecheck` | Exit 0 |
| `npm test` | Exit 0. Five test files, 16 tests passed. |
| Dependency install audit | Clean installation reported zero vulnerabilities. |
| Forge adapter evidence | Local conditional store and restart tests passed. Installed CES transaction and index behavior is pending. |

The real PostgreSQL rehearsal includes fresh and concurrent migration, upgrade on populated v1 tables, ledger rollback, competing claims across 20 connections, retries, a completion that waits beyond its deadline, atomic rollback on result-insert failure, disable racing completion, and role isolation across reused connections. The retention test shows exact lookup becoming unavailable before the cleanup sweep and confirms receipt replay after cleanup.

The file-backed review rehearsal includes concurrent approval and rerun, replay after rerun, revoked permissions, exact attempt reads, missed-dispatch recovery, both publication and rerun orders, stale decisions, and exact Passport and decision reads after reopening the store. The synthetic historical fixture exercises the side-by-side reader and restartable derived checkpoint.

The local evidence supports the persistence handoff. The [installed CES spike](../../packages/persistence/spikes/ces-contract.md), Dương’s Jira/MCP integration and Mingpham’s [hosted restore](restore-drill.md) gate DB-1 sign-off.
