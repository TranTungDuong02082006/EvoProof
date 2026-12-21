# EvoProof · Cloud E2E Deploy Runbook & Codegeist 2026 Video Script

**Target Release:** `main` @ `5cb2dec` · **Azure VM:** `evoproof-runner` (`EVOPROOF-RUNNER-RG`, `malaysiawest`, `Standard_B2als_v2` / 2 vCPU) · **Endpoint:** `https://evoproof-runner-753d.malaysiawest.cloudapp.azure.com`

---

## 1. One-Shot Azure Runner & Forge Production Deploy

> **Cost note:** `evoproof-runner` is currently `VM deallocated`. Because the VM has **2 vCPUs** (`Standard_B2als_v2`), set `EVO_MAX_CONCURRENT=2` to match the measured container sweet spot (4 peak containers).

### A. Start Azure VM & Deploy `5cb2dec`
```bash
# 1. Start the runner VM
az vm start -g EVOPROOF-RUNNER-RG -n evoproof-runner

# 2. SSH into the VM (replace <user> if different)
ssh <user>@evoproof-runner-753d.malaysiawest.cloudapp.azure.com
```

On the Azure VM:
```bash
# 3. Ensure /etc/evoproof/remote.env has the fresh-judge-site public demo allowlist and concurrency cap
sudo grep -E '^(EVO_MAX_CONCURRENT|EVO_GITHUB_REPOSITORIES)=' /etc/evoproof/remote.env || true
# Update/add these two lines:
# EVO_MAX_CONCURRENT=2
# EVO_GITHUB_REPOSITORIES='{"*":{"trantungduong02082006/evoproof-payment-cloud-lab":1495801824}}'

# 4. Deploy exact commit 5cb2dec (auto-restarts systemd + runs smoke-remote.sh)
sudo /opt/evoproof/app/ops/scripts/deploy-remote.sh 5cb2dec

# 5. Run real gVisor sandbox check (9/9) and gVisor concurrency benchmark
IMAGE="$(sudo sed -n 's/^EVO_VERIFIER_IMAGE=//p' /etc/evoproof/remote.env)"
sudo /opt/evoproof/app/ops/scripts/check-sandbox.sh "$IMAGE"
node /opt/evoproof/app/scripts/benchmark-sandbox.mjs --runtime=runsc --image="$IMAGE"
```

### B. Deploy Forge Production (Node 24 + Forge CLI)
From a machine with `forge` CLI authenticated and Node 24:
```bash
git checkout main && git pull origin main
npm --prefix frontend ci && npm --prefix frontend run build
export EVO_REMOTE_URL=https://evoproof-runner-753d.malaysiawest.cloudapp.azure.com
forge lint -e production
forge deploy -e production
```

### C. Enable Forge Distribution Sharing & Run Independent Site E2E
1. Go to **Atlassian Developer Console → EvoProof (`…753d`) → Distribution → Start sharing**.
2. Copy the **production installation link** into [docs/codegeist-2026-submission.md](../codegeist-2026-submission.md) and the Devpost form.
3. On an **independent Jira Cloud site** (not a contributor account), install using that link and run the checklist:
   - [ ] Create `TEST-1` (current retry issue) and `TEST-2` (backlog issue with `Scenario: capture-ack-lost`, `Provider at retry: keep`, `Max captures: 1`, `Same receipt: true`, `Fresh payment provider: current`, `Mode: required`).
   - [ ] Preview → Approve → Verify `https://github.com/TranTungDuong02082006/evoproof-payment-cloud-lab/pull/1`.
   - [ ] Change `TEST-2` to `Provider at retry: switch` → verify **Stale contract** appears → re-approve → verify (`Ready for review` on fixed `H2`, or `Request changes` with HTML ledger table on unfixed `H1`).
   - [ ] Change `TEST-2` to `Archive invoices after 90 days.` → verify preview refuses with **Not verified** (`unsupported_scenario`).
   - [ ] Record `Approve` decision on verified `H2` and verify `evidence_digest` matches.
   - [ ] Enable MCP tools (**Admin → Site settings → Connected apps → EvoProof → Tools**) and verify `get_engineering_context` → `request_assessment` → `get_assessment` return the exact same `evidence_digest` (and re-test denied account `D1`).

---

## 2. Codegeist 2026 Demo Video Script (Target: ~3 min 45 sec, Public YouTube)

**Goal:** Show the problem, the live Jira → PR → Sandbox → MCP loop, the measurable impact, and human-governed approval in under 5 minutes.

| Time | Visual on Screen | Narration / Key Message |
| --- | --- | --- |
| **0:00 – 0:25** | Title slide or split screen: GitHub PR #1 **CI green** next to EvoProof **Request changes** (2 captures in ledger). | *"A pull request can pass every CI test today and still double-charge customers the moment an upcoming Jira backlog change lands. This is EvoProof — Jira-governed, executable verification for pull requests and coding agents, built on Atlassian Forge."* |
| **0:25 – 0:55** | Open Jira issue `TEST-1` + backlog `TEST-2` showing the structured `capture-ack-lost` block (`keep` vs `switch`). | *"Instead of relying on prose-only AI review comments, a project lead approves a structured scenario directly from Jira. Because EvoProof parses and hashes the Jira contract, changing the requirement automatically marks prior runs stale — and unsupported requests like 'archive invoices after 90 days' fail closed."* |
| **0:55 – 1:45** | Open EvoProof Passport panel: Preview → Approve `keep` (green) → switch `TEST-2` to `switch` → Preview → Approve → Verify PR `H1` → **Request changes** with HTML ledger table (`primary-1` ack lost + `secondary-1` duplicate capture) & disabled **Approve** button. | *"On the exact same PR commit where CI is green, switching the approved Jira backlog condition from keep to switch flips the executed verdict to Request changes. The ledger pinpoints the exact double capture inside an isolated gVisor sandbox, and approval stays locked."* |
| **1:45 – 2:35** | Coding agent terminal calling the 3 Atlassian MCP tools (`get_engineering_context`, `request_assessment`, `get_assessment`) → patching `checkout.mjs` → committing `H2` → re-verifying (`Ready for review`, `H1` becomes `stale`). | *"EvoProof exposes three Atlassian MCP tools backed by the exact same Jira permissions. A coding agent pulls the counterexample ledger, fixes the code, pushes H2, and re-verifies in seconds. The old H1 run automatically turns stale, and MCP intentionally omits any approve tool."* |
| **2:35 – 3:15** | Jira Passport refreshed on `H2`: matching `evidence_digest`, HTML ledger green, reviewer clicks **Approve** → **Record decision**. | *"Back in Jira, the reviewer sees the exact same evidence digest from the agent handoff, confirms H2 passes both current and backlog probes, and records an auditable approval receipt bound to the exact commit SHA."* |
| **3:15 – 3:45** | Slide summarizing measured results (benchmark table + 28/28, 38/38, 21/21 green) + architecture diagram + install link. | *"In our benchmarks across 8 payment PR candidates and 4 governance gates, current CI falsely approved 50% of unsafe PRs while EvoProof caught 100% with zero false approvals. Full pipeline optimization cut history latency by 91%, consumer polling waste by 95%, and containerized p95 by 34%. Thanks for watching!"* |
