# CES transaction spike (P03)

Status is pending an installed EvoProof development app. The local ReviewStore suite exercises the transaction contract independently of the installed SDK.

## Manifest handoff

Use one custom entity for review records. Minimum attributes are `version` (integer), `value` (any), `partition` (string), and `order_key` (string). Add one custom index partitioned by `partition` and ranged by `order_key` for contract history. For dispatch reconciliation add `pending_partition` (string) and `next_action_at` (string) and index them as partition and range. Populate the dispatch partition only while pending. Carry the issue identity in the intent and require direct attempt and run reads before dispatch. Final index and creation shapes belong to the spike.

Use an exact key read for receipts, attempts, reports and decisions. Use one operation per key. An update matches its expected version, a guard checks the version, and a create must fail if its key exists. The missing-record condition is a spike assertion. Verify it independently from checking an existing record's version. Preserve exact report bytes and digests on retry. [CES transactions](https://developer.atlassian.com/platform/forge/storage-reference/entities-transactions/) · [Manifest definitions](https://developer.atlassian.com/platform/forge/storage-reference/entities-manifest/)

## Installed verification

1. Record release SHA, site alias, SDK version and manifest checksum. Start with empty synthetic keys in two installations. Seed an issue, its approved contract and a dispatched attempt.
2. Barrier-release simultaneous approvals and reruns from the same predecessor. Verify one winner and direct reads of each affected key. Give a loser a unique side-effect key to prove rollback when a condition fails at the end of a transaction.
3. Run publication and rerun in both orders. Run decision and target selection in both orders. Verify an obsolete run/attempt is unable to create a new Passport or decision. Check identical publication replay and digest conflict on the same attempt.
4. Skip one enqueue. Discover the intent using the pending index and measure time until visible. Retry discovery, then direct-read the intent and attempt. Confirm the intent is absent from the pending index after acknowledgement. Probe cross-installation reads.
5. Record measured serialized sizes and check the boundary with real normalized Passports. The local budget is 200 KiB for a Passport and 220 KiB for a logical store value. The documented CES limits include 240 KiB per value, 31 levels of object depth, 25 distinct operations per transaction, and a 4 MB transaction payload. [Forge limits](https://developer.atlassian.com/platform/forge/limits-kvs-ce/)

Exercise disable while a final publication is in flight. Force loss of the coordinator's PostgreSQL session before the final store operation settles. A PostgreSQL advisory lock releases with its session, and a separate CES operation may still finish. Hosted sign-off requires a final-store condition that rejects publication ordered after disable, or an equivalent durable fence that survives session loss. [PostgreSQL lock lifetime](https://www.postgresql.org/docs/18/explicit-locking.html)

Capture winning and losing outcomes, exact direct-read assertions, index delay, measured payload size, and any SDK conditions whose behavior differs from the documented shape. Dương owns manifest and adapter integration once the installed transaction shape passes.
