# EvoProof

**Jira-governed, executable verification for pull requests and coding agents.**

Built on **Atlassian Forge** for **Codegeist 2026** (*Apps for Software Teams* · *Best App with Atlassian MCP*).

---

## The Problem

A pull request can pass every existing CI test today and still break an upcoming requirement the team has already approved in Jira.

For example, a payment retry fix may keep single-provider retries idempotent (`CI: green`), yet cause a **double capture** when a scheduled backlog change switches payment providers during retry. LLM code review tools can comment on diffs, but reviewers and coding agents still lack a **deterministic, replayable counterexample bound to the exact PR commit SHA and the exact approved Jira backlog condition**.

## What EvoProof Does

1. **Jira Backlog Controls Execution (`jira:issuePanel`)**: A project lead links a Jira issue, a backlog Jira issue, and a GitHub PR. EvoProof parses a structured scenario block from Jira ADF, shows a canonical preview, and hashes the approved contract (`source_digest` + `scenario_digest`). Unsupported requirements fail closed (`unsupported_scenario`).
2. **Exact PR Head Sandbox Verification (Forge Remote + gVisor)**: When verification is requested, Forge authenticates to the Remote runner with a Forge Invocation Token (RS256 JWKS). The runner resolves the open GitHub PR, verifies the Git commit tree (`100644` blob, anti-symlink), Git blob SHA-1, and SHA-256 snapshot digest, and executes deterministic behavioral probes inside an isolated gVisor (`runsc`) container (`--network=none`, `--read-only`, `--cap-drop=ALL`, pinned Node 24 OCI digest).
3. **Tamper-Resistant Verdict & Ledger Passport**: Both the Remote runner and Forge independently re-derive the verdict from the raw payment ledger and receipts (`payment-evolution-v2`). Tampered, empty, or contradictory reports are rejected as `mismatched_evidence` and cannot unlock approval.
4. **Shared Evidence Across Reviewers and Coding Agents (`rovo:mcp`)**: EvoProof exposes three Atlassian MCP tools (`get_engineering_context`, `request_assessment`, `get_assessment`) backed by the exact same service and Jira user permissions (`asUser()`). A coding agent can fetch the counterexample ledger by `run_id`, fix the PR, push a new commit (`H2`), and re-verify — automatically marking `H1` as `stale` while the reviewer records an auditable `approve` receipt bound to `H2` and `evidence_digest`.

---

## Architecture

```mermaid
flowchart LR
  Jira["Jira Work Item & Backlog (ADF)"] --> Forge["Forge App · Permissions, Contract, Verdict Integrity"]
  Passport["Jira Issue Panel · Verification Passport (React)"] <--> Forge
  Agent["External Coding Agent (Atlassian MCP · rovo:mcp)"] <--> Forge
  Forge --> Queue["Forge Queue (evoproof-assessment)"]
  Queue --> Remote["Forge Remote Runner · FIT Auth, PR Binding, Job Store"]
  GitHub["GitHub REST API · Open PR Head, Tree & Blob Verification"] <--> Remote
  Remote --> Sandbox["gVisor Sandbox (runsc) · Pinned Node 24, No Network, Read-Only"]
  Sandbox --> Remote
  Remote --> Queue
  Queue --> Forge
  Forge --> KVS["Forge KVS · Immutable Contracts, Evidence Digests, Review Receipts"]
```

---

## Codegeist 2026 · Judge Testing Guide

### Prerequisites
- A Jira Cloud test site with **Administer Projects** permission (to approve contracts) and **Edit Issues** permission (to record review decisions).
- Install EvoProof from the Forge Distribution link provided in the Devpost submission form.

### Step 1 — Create Two Jira Issues
1. **Current issue** (e.g., `TEST-1`):
   - Summary: `Ensure retried payments are captured only once`
   - Description: `Retrying a payment after a lost provider acknowledgement must keep the original receipt and avoid double charging.`
2. **Backlog issue** (e.g., `TEST-2`):
   - Summary: `Support provider switch during payment retry`
   - Description (paste verbatim):
     ```text
     Scenario: capture-ack-lost
     Provider at retry: keep
     Max captures: 1
     Same receipt: true
     Fresh payment provider: current
     Mode: required
     ```

### Step 2 — Run the Same-Head A/B/C Proof in Jira
Open `TEST-1` → click the **Apps** icon → select **EvoProof**.

1. **Case A (`keep` → Ready for review):**
   - In **Verify a GitHub pull request**, enter:
     - GitHub pull request URL: `https://github.com/TranTungDuong02082006/evoproof-payment-cloud-lab/pull/1`
     - Backlog Jira issue: `TEST-2`
   - Click **Preview Jira scenario** → verify the parsed canonical fields → click **Approve this scenario** → click **Verify latest PR commit**.
   - Inspect the **Verification Passport**: verdict updates to **Ready for review**, and **Approve** is enabled.
2. **Case B (`switch` → Request changes on an unsafe head, or Ready for review on the fixed head):**
   - Edit `TEST-2` description and change `Provider at retry: keep` to `Provider at retry: switch`.
   - Click **Refresh context** in EvoProof — notice the contract is automatically flagged **Stale contract**.
   - Preview and approve the updated scenario, then verify the PR head again. On an unfixed head (`H1`), CI is green yet EvoProof reports **Request changes** with an explicit ledger table showing **2 captures** (`primary-1` ack lost + `secondary-1` duplicate capture) and locks the **Approve** radio button. On the fixed head (`H2`), EvoProof reports **Ready for review** (1 capture, same receipt) and unlocks **Approve**.
3. **Case C (Unsupported requirement → Fail closed):**
   - Edit `TEST-2` description to `Archive invoices after 90 days.`
   - Click **Preview Jira scenario** — EvoProof refuses approval (`Not verified`) instead of silently falling back to a hardcoded check.
4. **Record an Auditable Decision:**
   - On a verified `Ready for review` run, choose **Approve**, add a short rationale, and click **Record decision**. The receipt binds your Jira account, exact PR head SHA, contract version, and `evidence_digest`.

### Step 3 — Optional: Verify External Atlassian MCP (`rovo:mcp`)
1. Site Admin: **Atlassian Administration → Site settings → Connected apps → EvoProof → Tools → Expose tools to MCP-compatible apps** (Enable).
2. Connect an MCP-compatible client (e.g., Claude Code):
   ```bash
   claude mcp add --transport http evoproof https://mcp.atlassian.com/forge/ee035763-9705-4459-809a-e60f642b753d
   ```
3. Complete Atlassian OAuth consent, then call:
   - `get_engineering_context` with `{ "issue_key": "TEST-1" }`
   - `request_assessment` with `{ "issue_key": "TEST-1", "contract_version": "<version>" }`
   - `get_assessment` with `{ "issue_key": "TEST-1", "run_id": "<run_id>" }`
4. Confirm the returned `verdict`, `candidate_sha`, `evidence_digest`, and payment ledger match the Jira Passport UI identically. Note that MCP intentionally omits any `approve` tool — human approval stays gated in Jira.

---

## Local Verification & Reproduction

Requires **Node.js 24+** (tested on Node 24.23.0 and Node 26.5.0).

```bash
# 1. Backend, Forge assurance, evidence-integrity, and GitHub PR integration tests
npm test

# 2. Persistence & PostgreSQL lifecycle/invariants test suite
npm --prefix database test

# 3. Build React Custom UI Passport and run Playwright browser tests
npm --prefix frontend run build
npm --prefix frontend run test:ui
```

---

## Security & Trust Boundaries

- **Forge Invocation Token (FIT)**: Every Remote endpoint (`/v1/pull`, `/v1/jobs`, `/v1/jobs/:id/result`) verifies RS256 signatures against Atlassian JWKS and binds `app.id` and `installationId`.
- **Repository Allowlist**: `EVO_GITHUB_REPOSITORIES` scopes repositories per Forge installation (`*` permitted strictly for explicit synthetic public demo repos pinned by immutable numeric GitHub `repository_id`). Private repos never leak across installations.
- **Exact Git Object Verification**: Before executing any candidate file, Remote verifies the commit tree entry (`mode: 100644`, `type: blob`, anti-symlink), Git blob SHA-1, and SHA-256 snapshot digest.
- **gVisor Sandbox**: Untrusted candidate code executes in `--runtime=runsc --network=none --read-only --cap-drop=ALL --security-opt=no-new-privileges=true --memory=128m --cpus=1 --pids-limit=32 --user=65534:65534` with a digest-pinned Node 24 image.
- **Zero-Trust Verdict Verification**: Forge re-evaluates `evaluatePaymentEvidence` on both receipt and read; tampered or missing ledger rows become `mismatched_evidence` / `not_verified` and block approval.

---

## Documentation Index

- Product & Architecture Spec: [docs/next-release/product.md](docs/next-release/product.md)
- Implementation & Proof Gates: [docs/next-release/implementation-plan.md](docs/next-release/implementation-plan.md)
- Live PR Proof & CI Control: [docs/next-release/pr-proof.md](docs/next-release/pr-proof.md)
- Cloud Acceptance Record: [docs/next-release/cloud-acceptance-2026-12-14.md](docs/next-release/cloud-acceptance-2026-12-14.md)
- Codegeist 2026 Submission Packet: [docs/codegeist-2026-submission.md](docs/codegeist-2026-submission.md)
- Operations & Runner Runbook: [ops/README.md](ops/README.md)
