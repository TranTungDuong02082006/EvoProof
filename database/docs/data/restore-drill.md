# DB-1 migration and restore

## Local rehearsal

Run `npm ci`, `npm run typecheck`, and `npm test` from the worktree. The test runner starts a pinned PostgreSQL 18 binary on loopback. When using `TEST_DATABASE_URL`, point it at a disposable empty database where the test identity can create roles and schemas. The suite changes tables and creates test data.

For a fresh application database, run `DATABASE_URL=… npm run db:migrate` using the designated migration identity with permission to create the schema and the cluster roles on first setup. Review `evoproof.schema_migrations` for sequential versions and checksums. Provision tenant and login memberships through the operator workflow. The request login inherits `evoproof_request`, the worker uses `evoproof_scheduler`, and the installation flag writer uses `evoproof_operator`. The seed/provisioning identity manages installation creation. Keep login roles away from table ownership and BYPASSRLS. The request service sets the tenant setting from verified context in each transaction. Keep the database login private to that service.

The additive upgrades apply tenant roles and RLS to populated v1 PostgreSQL tables and add permanent publication failure records in v3. Record tuple counts by installation/status, exact attempt/job identifiers, result and scope digests, and events before deploying. Compare identical queries after migration. A separate process runs the pre-v3 job reader before and after the v3 migration. The synthetic historical fixture exercises Passport bytes and decision linkage in a test-only derived backfill whose worker is killed at a committed checkpoint and restarted. Keep the previous reader available until both readers agree. A failed checksum or validation stops promotion. Repair the cause and re-run checks before switching readers. Preserve the old canonical source through the compatibility window.

## Isolated live restore (X01)

1. Pause dispatch and publication. Stop old workers and invalidate their credentials or close their access to the restore target. Record a time boundary and independent disabled/deleted-installation records.
2. Restore into an isolated database with new connection credentials. Verify migration checksums, grants and counts. Reapply disable/deletion records through the target boundary before allowing workers or request traffic. A reinstall receives a fresh installation identity.
3. With workers stopped, expire pre-restore leases. Reap jobs past budget/deadline or associated with a disabled installation. Reclaim eligible jobs with a fresh worker session identifier and generation. Demonstrate an old lease cannot renew, fail or publish.
4. Compare remote rows to Forge run, active attempt, scope and accepted-result digests. Quarantine mismatches. For results within the agreed publication window, use the matching generation and exact result for the still-active attempt. Acknowledge the result only after the immutable Passport is readable. Verify earlier decisions through exact report history.
5. Exercise disable, quiesce and purge in a disposable installation. Confirm absence of request-visible jobs and results on the disabled identity, verify reinstall isolation, and apply the separately authorized data-deletion policy. Resume traffic only after reconciliation passes.

Supply one publication window to result lookup, pending-result listing and cleanup. Base it on measured Forge outage and delivery lag. DB-1 keeps job receipts, permanent publication failure records, and operational history after temporary result cleanup. The disposition of those durable rows follows the separately approved retry and deletion policy.

Record release SHA, SQL ledger, backup age, measured recovery time, counts, denied-operation checks, quarantined rows, and exact report and decision digests. The local suite covers schema upgrade and lifecycle semantics. The hosted restore and its measurements need Mingpham’s sign-off.
