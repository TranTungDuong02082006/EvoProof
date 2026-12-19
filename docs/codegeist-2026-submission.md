# Codegeist 2026 Submission Packet · EvoProof

- **Category:** Apps for Software Teams
- **Bonus Track:** Best App with Atlassian MCP (`rovo:mcp`)
- **Forge App ID:** `ari:cloud:ecosystem::app/ee035763-9705-4459-809a-e60f642b753d`
- **Forge Installation Link:** `[PASTE PRODUCTION DISTRIBUTION LINK AFTER ENABLING SHARING]`
- **Demo Video (< 5 min, Public YouTube):** `[PASTE YOUTUBE URL]`
- **Public Demo PR:** `https://github.com/TranTungDuong02082006/evoproof-payment-cloud-lab/pull/1`

---

## Devpost Story Draft

### Inspiration
Software teams ship code faster than ever with coding agents, yet one failure mode keeps slipping past green CI: a pull request satisfies *today's* test suite while silently breaking a *planned backlog change* already approved in Jira. When a payment retry fix passes single-provider CI tests but double-charges customers the moment a scheduled provider-routing change lands, neither green CI nor prose-only AI code review catches it deterministically. We built **EvoProof** so approved Jira backlog requirements directly drive executable verification on the exact PR commit — giving both human reviewers and coding agents the same tamper-resistant proof before merge.

### What it does
EvoProof is an **Atlassian Forge** app (`jira:issuePanel` + `rovo:mcp`) that turns approved Jira requirements into deterministic, revision-bound verification:
- **Lead-Approved Engineering Contracts in Jira:** Project leads preview and approve a structured scenario block directly from a backlog Jira issue (with `ADMINISTER_PROJECTS` enforcement and semantic digesting). Changing the Jira requirement automatically marks prior runs `stale`; unsupported requirements fail closed (`unsupported_scenario`).
- **Exact GitHub PR Head Verification:** EvoProof binds each run to a GitHub PR's exact `base_sha`, `head_sha`, Git tree blob (`100644`, anti-symlink), and SHA-256 snapshot digest, executing independent behavioral probes inside an isolated gVisor (`runsc`) sandbox.
- **Tamper-Resistant Verification Passport:** Both the Remote runner and Forge independently recompute verdicts from the raw payment ledger and receipts (`payment-evolution-v2`). Reviewers immediately see the server-enforced verdict (`Ready for review`, `Request changes`, `Stale evidence`, or `Not verified`), a structured ledger table pinpointing double captures, receipt mismatches, or amount drift (e.g. charging `2501` for `2500`), and an auditable `Record decision` gate that locks `Approve` until all required checks pass.
- **Shared Evidence for Coding Agents via Atlassian MCP (`rovo:mcp`):** External coding agents connect over Atlassian MCP (`get_engineering_context`, `request_assessment`, `get_assessment`) with the user's Jira permissions. Agents read the exact counterexample ledger, fix the PR, push a new commit, and re-verify — automatically marking the previous head `stale` while keeping human approval strictly inside Jira.

### How we built it
- **Atlassian Forge (`nodejs24.x`):** `jira:issuePanel` Custom UI (React + TypeScript + Vite), `rovo:mcp` with `app.rovo` metadata, `consumer` on Forge Queues (`timeoutSeconds: 180`), Forge KVS for canonical contracts, immutable evidence digests, and append-only review receipts, and Forge Remote (`inScopeEUD: true`).
- **Least-Privilege Auth & Zero-Trust Verification:** Jira operations use `api.asUser().requestJira` with explicit `ADMINISTER_PROJECTS` and `EDIT_ISSUES` checks. Forge Remote validates RS256 Forge Invocation Tokens against Atlassian JWKS and enforces per-installation + explicit public-demo repository allowlists.
- **Isolated Execution:** Verifier probes run in Docker + gVisor (`runsc`, `--network=none`, `--read-only`, `--cap-drop=ALL`, `--memory=128m`, `--pids-limit=32`, UID `65534`, digest-pinned Node 24 image).
- **Measured Performance & Real Dev + Agent + EvoProof Session:** Parallelizing independent `current-retry` and `backlog-retry` probes in `backend/verify.js` reduced single-job verification latency by **−39.8% p50** (`91.88 → 55.32 ms`) / **−40.4% p95** (`95.54 → 56.94 ms`) and 4-concurrent-job `p95` by **−45.5%** (`299.06 → 163.03 ms`, **+76.7% throughput**) across 144 paired jobs with 100% completion and identical semantic evidence. Across 8 realistic payment PR candidates + 4 governance gates, current-only CI falsely approved **3/6 (50%)** unsafe PRs while EvoProof achieved **8/8 (100%)** candidate accuracy (**0% false approvals**) and **4/4 (100%)** governance/integrity gates. In a live Dev + Agent + EvoProof session on a real Git PR (`H1 → H2`), a coding agent completed the MCP counterexample → fix → commit → re-verify loop in **39 seconds**, invalidated `H1` (`stale_head`), and handed a matching `evidence_digest` to the human reviewer. Full report: [docs/next-release/performance-impact-session-2026-12-19.md](next-release/performance-impact-session-2026-12-19.md).

### Challenges we ran into
- **Forge KVS Key Reordering:** Forge KVS can return object fields in a different key order on read, initially triggering false `request_conflict` errors. We solved this with recursive canonical JSON digesting (`canonicalDigest`) and regression tests covering reordered storage reads.
- **Evidence Integrity Against Tampered Summaries:** An early audit showed a modified report with an empty ledger could retain a passing summary. We upgraded to `payment-evolution-v2`, where Forge recomputes all observations from raw ledger events and receipts both on ingestion and on read — verified against 11 tamper variants.
- **Fresh Judge Installations vs. Multi-Tenant Repo Isolation:** Strict per-installation repository allowlists blocked freshly installed judge sites from testing the public demo PR. We introduced an explicit `"*"` allowlist tier restricted to immutable numeric GitHub repository IDs for synthetic public demo repos while keeping private repos strictly isolated per installation.

### Accomplishments that we're proud of
- **Same SHA, Different Jira Requirement → Different Executed Verdict:** Proved end-to-end on real GitHub commits and Jira Cloud (`Forge 2.3.0`) that changing only the approved Jira backlog scenario (`keep` vs `switch`) flips the exact same commit from `Ready for review` to `Request changes` with a 2-capture ledger counterexample.
- **Real Dev + Agent + EvoProof Loop:** Demonstrated a real coding agent using EvoProof's MCP tools to diagnose a CI-green failure from the ledger counterexample, patch the code, verify the new commit, invalidate the stale head, and hand verified evidence to the human reviewer.
- **End-to-End Automated Verification:** Root backend/Forge integration tests, PostgreSQL persistence/RLS tests, and Playwright Chrome UI tests all pass with zero warnings or skipped assertions.

### What we learned
- Executable counterexamples (raw ledger rows + receipts + exact SHA) change both human and agent behavior far more reliably than prose review comments.
- Keeping human approval out of MCP while sharing read/verify evidence creates a clean governance boundary between autonomous coding agents and engineering leads.

### What's next
- Add a second domain check pack (e.g., webhook / state-machine idempotency) with external-authored oracles.
- Publish informational GitHub Check Runs linking PR heads directly back to the Jira Passport run.
- Enable the PostgreSQL persistence adapter (`database/packages/persistence`) with multi-worker lease fencing for high-concurrency enterprise deployments.

---

## Bonus Track Write-Up: Best App with Atlassian MCP

EvoProof declares a `rovo:mcp` module (`evoproof-mcp`) with `app.rovo` discovery metadata and exposes three actions (`get_engineering_context`, `request_assessment`, `get_assessment`) backed by the exact same `createAssurance` domain service and Jira user permissions (`api.asUser()`) as the Jira Passport UI:
1. **`get_engineering_context`**: Returns the approved Jira contract, criteria, `contract_version`, and linked PR binding for an authorized issue.
2. **`request_assessment`**: Triggers deterministic verification for the linked PR head (with optimistic `expected_head_sha` and `request_id` idempotency) and returns a `run_id` / `attempt_id`.
3. **`get_assessment`**: Returns the live status, server-derived `verdict`, `evidence_digest`, and full structured payment `ledger` / `receipts` counterexample.

Crucially, `review` / `approve` is **intentionally excluded from MCP** so coding agents can inspect evidence and iterate on fixes autonomously, while final release approval remains human-governed inside Jira.

---

## Pre-Submit Operations Checklist (Before Dec 22, 2026 12:00 PM PT)

- [ ] Push `main` (including allowlist fix, verifier optimization, UX polish, README, and benchmark/session evidence) to `origin/main`.
- [ ] Rebuild `frontend/dist` and run `forge deploy -e production` with Node 24 (`EVO_REMOTE_URL=https://evoproof-runner-753d.malaysiawest.cloudapp.azure.com`).
- [ ] Start Azure VM `evoproof-runner`, deploy latest `main` via `ops/scripts/deploy-remote.sh`, set `EVO_GITHUB_REPOSITORIES='{"*":{"trantungduong02082006/evoproof-payment-cloud-lab":1495801824}}'` in `/etc/evoproof/remote.env`, run `smoke-remote.sh` (6/6) and `check-sandbox.sh` (9/9).
- [ ] Ensure runner uptime budget/schedule covers the entire **Judging Period (Jan 5 – Feb 3, 2027)**.
- [ ] Enable **Forge Distribution Sharing** in Atlassian Developer Console and paste the production installation link above.
- [ ] Install on an **independent Jira Cloud site** using the share link, verify H1 `keep` → H1 `switch` → H1 `stale` → H2 `switch` + Approve, and verify external MCP OAuth + denied-account `D1`.
- [ ] Record and upload a public YouTube Demo Video (< 5 minutes) and submit on Devpost.
