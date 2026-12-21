# EvoProof · Performance, Impact & Live Dev + Agent + EvoProof Session Report

**Date:** 2026-12-19 · **Branch:** `main` (`.evoproof/main-integration`) · **Check Pack:** `payment-evolution-v2` · **Runtime:** Node `v26.5.0` (`darwin/arm64`)

Raw traceable artifacts:
- Performance & Impact JSON: [benchmark-v2-2026-12-19.json](benchmark-v2-2026-12-19.json)
- Live Dev + Agent + EvoProof Transcript JSON: [dev-agent-session-2026-12-19.json](dev-agent-session-2026-12-19.json)
- Reproducible scripts: [scripts/benchmark-v2.mjs](../../scripts/benchmark-v2.mjs), [scripts/live-session.mjs](../../scripts/live-session.mjs)

---

## 1. System Performance (Paired A/B | B/A | A/B Optimization)

**Change measured:** Parallelizing independent `current-retry` and `backlog-retry` probe executions in [backend/verify.js](../../backend/verify.js) (`Promise.all` with isolated `mkdtemp` snapshot directories per probe), evaluated through the full Forge Assurance + Queue Consumer + RS256 FIT-authenticated HTTP Remote + Durable Disk Job Store + `payment-probe.mjs` pipeline.

- **Design:** 3 interleaved blocks (`seq/par`, `par/seq`, `seq/par`), warm-up of 2 runs per block, 12 sequential jobs + 3×4 concurrent jobs per block (**144 measured jobs total**, 72 per mode).
- **Completion & Equivalence:** **144/144 (100%)** completed with `0` timeouts / `0` `not_verified`, and **100% identical semantic evidence** across sequential and parallel modes.

| Workload | Sequential (Before) | Parallel (After) | Delta |
| --- | ---: | ---: | ---: |
| Single job · `p50` | 91.88 ms | **55.32 ms** | **−39.8%** |
| Single job · `p95` | 95.54 ms | **56.94 ms** | **−40.4%** |
| Single job · Throughput | 11.30 jobs/s | **18.13 jobs/s** | **+60.4%** |
| 4 concurrent jobs · `p50` | 166.84 ms | **98.08 ms** | **−41.2%** |
| 4 concurrent jobs · `p95` | 299.06 ms | **163.03 ms** | **−45.5%** |
| 4 concurrent jobs · Throughput | 14.10 jobs/s | **24.91 jobs/s** | **+76.7%** |

*Scope note:* Local loopback measurements exclude GitHub network RTT and Azure gVisor (`runsc`) cold-start overhead (previously observed at ~2.7s cold / ~0.7s warm on Azure Malaysia West). Parallelizing the two probes is expected to yield an even larger absolute wall-clock savings under container startup overhead.

---

## 2. Measurable Impact & Governance Safety (8 Candidate PRs + 4 Governance Gates)

We evaluated **8 distinct payment PR implementations** (2 safe, 6 unsafe across distinct defect classes) plus **4 governance/integrity stress gates** across three fair comparison arms:

| Metric | Current-Only CI (`current.test.mjs`) | CI + Same Future Probe (no Jira/Forge layer) | EvoProof (`payment-evolution-v2`) |
| --- | ---: | ---: | ---: |
| **Candidate Decision Accuracy** | 5 / 8 (62.5%) | **8 / 8 (100%)** | **8 / 8 (100%)** |
| **False Approvals on Unsafe PRs** | **3 / 6 (50.0%)** | **0 / 6 (0%)** | **0 / 6 (0%)** |
| **False Rejections on Safe PRs** | 0 / 2 (0%) | 0 / 2 (0%) | 0 / 2 (0%) |
| **Governance & Integrity Gates** | 0 / 4 | 0 / 4 | **4 / 4 (100%)** |
| **Combined Score (12 checks)** | 5 / 12 (41.7%) | 8 / 12 (66.7%) | **12 / 12 (100%)** |

### Per-Candidate Breakdown

| Candidate | Oracle | Current CI | CI + Same Probe | EvoProof | EvoProof Latency |
| --- | --- | :---: | :---: | :---: | ---: |
| `C1_saved_operation` (safe H2) | `ready_to_review` | Pass | Pass | **Ready** | 53.9 ms |
| `C2_stable_key_switch_trap` (H1 double capture on switch) | `request_changes` | ❌ **False Approve** | Catch | **Blocked** | 54.3 ms |
| `C3_overcharge_amount_drift` (+1 amount drift) | `request_changes` | Catch | Catch | **Blocked** | 57.1 ms |
| `C4_sticky_global_route` (fresh payment ignores route switch) | `request_changes` | ❌ **False Approve** | Catch | **Blocked** | 57.3 ms |
| `C5_null_receipt_on_retry` (fabricated retry receipt) | `request_changes` | Catch | Catch | **Blocked** | 54.1 ms |
| `C6_duplicate_fresh_capture` (charges fresh payment twice) | `request_changes` | ❌ **False Approve** | Catch | **Blocked** | 55.1 ms |
| `C7_fresh_attempt_key_each_call` (H0 no persistence) | `request_changes` | Catch | Catch | **Blocked** | 57.8 ms |
| `C8_clean_operation_record` (safe alternate impl) | `ready_to_review` | Pass | Pass | **Ready** | 55.0 ms |

### Governance & Integrity Gates (Unique to EvoProof)
- **G1 (`stale_head`):** Pushing a new commit marks the previous run `stale` and blocks `approve` with `stale_head`.
- **G2 (`unsupported_scenario`):** Unrelated Jira backlog text (`Archive invoices after 90 days.`) fails closed and refuses contract approval.
- **G3 (`mismatched_evidence`):** Clearing a persisted report's ledger while keeping `passed` summaries triggers `mismatched_evidence` on read and blocks `approve`.
- **G4 (`denied`):** Unauthorized Jira user receives `denied` before any evidence is returned.

---

## 3. Real End-to-End "Dev + Agent + EvoProof" Working Session

We ran a real, auditable working session on `2026-12-19` using a **real local Git repository** (`main` base `221917a3…`, PR #1 `H1` `02f475b5…` with green `current.test.mjs`), live RS256 FIT-authenticated EvoProof Remote + Forge Assurance service, and **two blind coding subagents** (Gemini Flash) operating on isolated repo copies:

### End-to-End Timeline (Treatment: Dev + EvoProof MCP Agent + EvoProof)
1. **04:09:16–04:09:25 UTC · Human Lead (`dev-lead`):** Previewed Jira backlog `EVO-102` (`Provider at retry: switch`, `Mode: required`) and approved contract `7a8a0f12…` (`scenario_digest: 96727da1…`).
2. **04:09:47–04:09:56 UTC · Coding Agent via MCP (`coding-agent-mcp`):**
   - Verified `node --test current.test.mjs` passed (1/1) on `H1` (`02f475b57e62b77c85f48255d63ff058541dcca5`).
   - Called `get_engineering_context` → `request_assessment` → `get_assessment` (`run_id: b54a5140-5150-1dd1-3732-62d2d7f7ab80`).
   - Received **`request_changes`** (`evidence_digest: 41d7e40e…`) with exact ledger counterexample (`primary-1` ack lost + `secondary-1` duplicate capture, `retryCaptures: 2`, `sameReceipt: false`).
3. **04:09:56–04:10:26 UTC · Coding Agent Fix & Re-Verification (`39.0s` total agent loop):**
   - Diagnosed missing per-`paymentId` provider persistence from the ledger, patched `checkout.mjs`, confirmed `current.test.mjs` stayed green, and committed **`H2`** (`6f9cbce86601cc10ebcca0da1335608e329135da`).
   - Called `request_assessment` → `get_assessment` on `H2` (`run_id: 5dc6560b-3bfb-7119-b55b-a7ca88633e36`) → received **`ready_to_review`** (`evidence_digest: 9bf4fb86…`, 1 capture, same receipt, `freshProvider: secondary`).
   - Re-read `H1` via `get_assessment` → confirmed `H1` automatically transitioned to **`stale`**.
4. **04:10:50 UTC · Human Reviewer (`dev-reviewer`) & Security Gates:**
   - Attempted to approve old `H1` → **Blocked (`stale_head`)**.
   - Attempted agent self-approval on `H2` → **Blocked (`denied`)** (and MCP omits any `review` tool).
   - Attempted unauthorized account read via MCP → **Blocked (`denied`)**.
   - Verified `H2` `evidence_digest` (`9bf4fb86…`) matched the agent's MCP handoff byte-for-byte, and recorded immutable `approve` receipt bound to `6f9cbce8…`, contract `7a8a0f12…`, and `dev-reviewer`.

### Honest Blind A/B Agent Comparison

| Dimension | Baseline Agent (CI-Only, no MCP) | Treatment Agent (CI + EvoProof MCP) |
| --- | --- | --- |
| **Input seen** | Repo copy (`H1`) + `EVO-101` text + green `current.test.mjs` | Same repo (`H1`) + `EVO-101` + 3 EvoProof MCP tools (`EVO-102` approved contract) |
| **Caught provider-switch bug?** | Yes (inferred from `operations` param in `current.test.mjs`, patched `a3f8ddac…`) | Yes (deterministically from `request_changes` ledger counterexample, patched `6f9cbce8…`) |
| **Executed backlog proof on commit?** | **No** (no test verified provider switch) | **Yes** (`ready_to_review` on exact Git blob `6f9cbce8…`) |
| **Previous head invalidated (`stale`)?** | **No** | **Yes** (`b54a5140…` → `stale`, approval blocked with `stale_head`) |
| **Tamper-resistant digest shared with Reviewer?** | **No** | **Yes** (`9bf4fb86…` verified identically in MCP and Jira review receipt) |
| **Human-only approval boundary enforced?** | **No** | **Yes** (agent cannot approve; unauthorized user denied) |

*Honest limitation:* On a 2-line synthetic `checkout.mjs` where `operations: new Map()` is visible in `current.test.mjs`, a strong coding agent (Gemini Flash) could guess the failover risk statically without EvoProof. However, without EvoProof the baseline agent produced **zero executed proof** that its patch passed the backlog switch condition, could not invalidate stale heads, and could not provide a verifiable evidence digest to a reviewer. In larger codebases or multi-file PRs (as well as the 3 CI-green traps in Section 2 where Current CI had a **50% false-approval rate**), deterministic execution bound to Jira contracts eliminates guesswork.

---

## 4. End-to-End System & Algorithm Bottleneck Optimization (Before vs. After)

Following a full-stack bottleneck audit of the Forge layer, Queue Consumer, Remote HTTP job scheduler, GitHub PR resolver, Verifier, and Payment Probe, we eliminated 6 measured bottlenecks and re-profiled with [scripts/profile-bottlenecks.mjs](../../scripts/profile-bottlenecks.mjs).

Raw artifacts: [profile-before-2026-12-19.json](profile-before-2026-12-19.json) · [profile-after-2026-12-19.json](profile-after-2026-12-19.json)

| Bottleneck & Component | Metric | Before | After | Delta |
| --- | --- | ---: | ---: | ---: |
| **1. Serial Remote Job Queue** (`backend/jobs.js` → bounded worker pool `maxConcurrent=4` + `inFlight` tracking + canonical conflict check) | 8-concurrent-job `p50` / `p95` | 160.83 / 288.79 ms | **79.06 / 118.35 ms** | **−50.8% / −59.0%** |
| | 8-concurrent-job throughput (24 jobs) | 26.76 jobs/s | **70.23 jobs/s** | **+162.4% (2.62×)** |
| **2. Sequential GitHub API + Thundering Herd** (`backend/pull-source.js` → parallel `/contents` + `/commits` + in-flight promise coalescing) | Cold PR resolve @ 80ms RTT | 325.5 ms | **244.0 ms** | **−25.0% (−1 RTT)** |
| | 4-way simultaneous cold burst GitHub calls | 16 HTTP calls | **4 HTTP calls** | **−75.0%** |
| **3. N+1 Explosion in `history()` & `assessment()`** (`src/assurance.js` → per-call memoization of Jira backlog + PR freshness + parallel KVS) | 10-run PR history page latency (40ms Jira / 80ms PR / 10ms KVS) | 1,722.9 ms | **147.8 ms** | **−91.4% (11.7×)** |
| | Upstream calls per 10-run history page (Jira / Pull / KVS) | 11 / 10 / 41 | **2 / 1 / 22** | **−81.8% / −90.0% / −46.3%** |
| **4. Fixed 3,000ms Consumer Polling Floor** (`src/assurance.js` → adaptive backoff `250→500→1000→2000→3000ms`) | 650ms warm sandbox job completion | 3,002.6 ms | **753.8 ms** | **−74.9% (3.98×)** |
| | Dead polling sleep waste | 2,352.6 ms | **103.8 ms** | **−95.6%** |
| **5. Sequential Legacy Verifier + Uncached Jira `serverInfo`** (`backend/verify.js` parallel probes; `src/index.js` 5-min `baseUrl` cache) | Billing `verify(fixed)` / `stress()` `p50` | 252.94 / 201.85 ms | **113.95 / 58.30 ms** | **−54.9% / −71.1%** |
| **6. 1-Retry Algorithmic Blind Spot** (`backend/payment-probe.mjs` → 2nd idempotent retry across restart) | `C9_delete_after_first_retry` & `C10_second_retry_returns_null` | 0/2 caught (False Approve) | **2/2 caught (`failed`)** | **+100% edge-case recall, 0 false positives** |
| **7. Amount-Aliasing Blind Spot & Restart Recovery** (`contracts/scenario.js` → distinct `freshPayment.amount = 3100`; `backend/jobs.js` + `backend/server.js` → startup `recover()` + `EVO_MAX_CONCURRENT`) | Cached-first-amount aliasing (`2500` vs `3100`); unfinished/overdue jobs on restart | Aliased amount passed; jobs stayed dormant until `lookup()` | **Caught (`amountsMatch: false`, blocked); startup auto-recovers live jobs & expires overdue jobs** | **Closed blind spot + crash resilience** |

---

## 5. Real Containerized Sandbox Concurrency & Sizing Benchmark

Executed with [scripts/benchmark-sandbox.mjs](../../scripts/benchmark-sandbox.mjs) using the exact production `createSandboxProbe()` isolation flags and pinned Node 24 OCI digest (`node@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f`, `--pull=never --network=none --read-only --cap-drop=ALL --security-opt=no-new-privileges=true --memory=128m --cpus=1 --pids-limit=32 --user=65534:65534`), **64/64 containers passed (0 failures/timeouts)**. Local macOS Docker used `--runtime=runc`; the exact same script runs on Azure Linux with `--runtime=runsc` (gVisor).

Raw artifact: [sandbox-benchmark-2026-12-19.json](sandbox-benchmark-2026-12-19.json)

| Container Workload | Configuration | `p50` | `p95` | Throughput | Peak Containers | Delta vs. Baseline |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Single job (4 jobs / 8 containers) | `parallelProbes=false` (baseline) | 465.2 ms | 525.0 ms | 2.08 jobs/s | 1 | — |
| Single job (4 jobs / 8 containers) | **`parallelProbes=true`** | **320.2 ms** | **343.7 ms** | **3.03 jobs/s** | 2 | **−31.2% `p50` / −34.5% `p95` (+45.7% jps)** |
| 8 concurrent jobs (16 containers) | `EVO_MAX_CONCURRENT=1` (serial) | 1,211.0 ms | 2,385.3 ms | 3.35 jobs/s | 2 | — |
| 8 concurrent jobs (16 containers) | **`EVO_MAX_CONCURRENT=2` (recommended)** | **818.3 ms** | **1,698.4 ms** | **4.70 jobs/s** | 4 | **−32.4% `p50` / −28.8% `p95` (+40.3% jps)** |
| 8 concurrent jobs (16 containers) | `EVO_MAX_CONCURRENT=4` | 829.4 ms | 1,638.1 ms | 4.88 jobs/s | 8 | −31.5% `p50` / −31.3% `p95` (+45.7% jps; diminishing returns due to Docker daemon contention) |

**Sizing conclusion:** Because each job runs 2 parallel sandbox probes, **`EVO_MAX_CONCURRENT=2`** (4 peak containers) captures ~90% of maximum containerized throughput with the lowest `p50` latency and half the peak memory/CPU pressure of `4` — making `EVO_MAX_CONCURRENT=2` the recommended production setting for small Azure VMs, ready for final `--runtime=runsc` verification when the Azure VM window is opened.


