# DB-1 local verification

| Item | Observed result |
| --- | --- |
| Baseline | `main` at `81f8b47`, implementation in the linked `database` worktree |
| Runtime | Node.js 22.23.2, Vitest 5.1.2, disposable PostgreSQL 18.7 |
| `npm run typecheck` | Exit 0 |
| `npm test` | Exit 0. Five test files, 20 tests passed. |
| Dependency install audit | Clean installation reported zero vulnerabilities. |
| Forge adapter evidence | Local conditional store and restart tests passed. Installed CES transaction and index behavior is pending. |

The real PostgreSQL rehearsal includes fresh and concurrent migration, upgrade on populated v1 tables, ledger rollback, competing claims across 20 connections, retries, a completion that waits beyond its deadline, atomic rollback on result-insert failure, disable racing completion, and role isolation across reused connections. The retention test shows exact lookup becoming unavailable before the cleanup sweep and confirms receipt replay after cleanup.

The file-backed review rehearsal includes concurrent approval and rerun, replay after rerun, revoked permissions, exact attempt reads, missed-dispatch recovery, both publication and rerun orders, stale decisions, and exact Passport and decision reads after reopening the store. The synthetic historical fixture exercises the side-by-side reader and restartable derived checkpoint.

The review follow-up reproduced publication from a cached result after disable, a pending page blocked by oversized evidence, and JSONB rejecting an embedded NUL. The regression suite now exercises both local disable and publication orders, durable failure recording after payload cleanup, cursor progression, unacknowledgeable permanent failures, and validation ahead of the completion transaction. The migration rehearsal kills and restarts a test-only backfill process and runs the pre-v3 job reader through a restricted role before and after v3.

The local evidence supports the persistence handoff. A PostgreSQL session loss can release the local lock while a separate store write remains in flight. The hosted spike must verify durable fencing under that failure. The [installed CES spike](../../packages/persistence/spikes/ces-contract.md), Dương’s Jira/MCP integration and Mingpham’s [hosted restore](restore-drill.md) gate DB-1 sign-off.
