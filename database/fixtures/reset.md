# Reset and verify the EvoProof billing fixtures

Use the `database` checkout with DB-2, Git, and Node.js 22.23.2 or the project’s Node.js 24 runtime. From the checkout root, run `npm ci`. All fixture sources, seeds, and public demo expectations are checked in. The local runner uses public npm dependencies and requires zero Jira, Forge, or team credentials.

1. If rehearsing the issue setup, copy the English [billing seed](seed/billing.md) into a Jira story and its linked backlog story. The [contract template](seed/contract.json) supplies stable rule IDs.
2. Run `npm run fixture:verify -- control` twice. Each run reconstructs and checks out the pinned Git commit in a fresh temporary directory and uses a clean payment ledger. Both runs should report one payment and the same payment ID on retry.
3. Use `npm run fixture:verify -- <scenario>` for the other cases. Check the reported revision and observed fields against the printed scope and the independent [demo expectations](oracles/demo-v1.json).
4. For the alternate case, run `npm run fixture:verify -- alternate`. Confirm the report records key `judge-retry`, amount `49`, two provider ledger entries, and a failing candidate suite. Compare it with the main defect case, which uses key `first`, amount `25`, and a green candidate suite.
5. Run `npm run fixture:verify -- direct-trial` and `npm run fixture:verify -- adapter-trial`. Both use the same regression and second-provider acceptance checks. Compare the structured `probeInputs` printed for each side. Their changed modules and domain-boundary outcomes differ. Save real Passport references through the hosted flow when Dương’s adapter is connected.

| Scenario | Expected local observation |
| --- | --- |
| `control` | Green suite, one payment |
| `defect` and `repair` | Green suites, two versus one payment |
| `weak-tests` | Green candidate and mutant suites, one versus two payments |
| `forbidden-import` | Failed boundary rule with a resolved edge and source line |
| `unresolved-import` | Boundary rule unverified |
| `timeout` | Unverified after the controlled child-process deadline |
| `alternate` | Two payments and a failing retry test on the alternate input |
| `direct-trial` and `adapter-trial` | Both pass behavior checks. The direct trial imports infrastructure. |

## Fixture maintenance

The [revision manifest](catalog/revisions.json) pins synthetic Git commits, source digests, runner profile, dependency-free fixture lockfile, check pack, seed, scenario declarations, and independent expectations. Each synthetic commit is reconstructed from its four pinned source files with a fixed author and UTC timestamp. The repair’s predecessor is an explicit catalog link. The reconstructed commit IDs are distinct from the SHA-256 adapter identifiers in the backend catalog.

Six snapshots are byte-for-byte copies of the constructed EvoProof fixtures at backend commit `f445cbb`; the manifest retains their registered backend digests. The broken, mutant and unresolved variants are constructed locally and need backend-owner registration before shared use. The permission record covers project-local development and verification. Shared registration and distribution depend on scope approval and rights confirmation by the catalog owner. Use `npm run fixture:pin` only when consciously reviewing and updating frozen inputs. It checks copied bytes against the existing backend registrations.

The local runner is for the registered demo TypeScript fixtures. The timeout is a deliberate runner-delay probe. Run the installed verifier on the release-candidate path for G4 and keep raw held-out evidence outside this demo catalog.
