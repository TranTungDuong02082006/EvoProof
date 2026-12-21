# EvoProof · Live Cloud Acceptance on 2026-12-21

- **Forge Production:** `2.5.0` (deployed with Node `v24.24.0`, Forge CLI `16.2.0`; `forge lint -e production`: **0 issues**).
  - `2.4.0`: initial deploy of `main` @ `5cb2dec`.
  - `2.5.0`: `History` table responsive fix in `frontend/src/style.css` (removed `min-width: 620px`, prevented `Open →` clipping inside narrow Jira issue panel).
- **Azure Remote Runner (`evoproof-runner`, `EVOPROOF-RUNNER-RG`, `malaysiawest`):**
  - Resized to free-tier **`Standard_B2ats_v2`** (2 vCPU / 1 GiB RAM, 750h/month allowance) with persistent **2 GiB swapfile** (`vm.swappiness=10`).
  - Release: `/opt/evoproof/releases/5cb2dec35b05ce455f96cd21c4b5f01816d3599b`
  - Config: `EVO_MAX_CONCURRENT=1`, `parallelProbes=true`, `EVO_GITHUB_REPOSITORIES='{"*":{"trantungduong02082006/evoproof-payment-cloud-lab":1495801824}}'`
  - Verification:
    - `smoke-remote.sh`: **6/6 PASS** (TLS valid until Mar 8, 2027 GMT)
    - `check-sandbox.sh` (`runsc release-20261207.0`): **9/9 PASS**
    - 3 sequential real gVisor `runsc` jobs: **3/3 PASS, 0 errors** (`1784 ms`, `1100 ms`, `1090 ms`; `581 MiB` available RAM, `21 MiB / 2.0 GiB` swap).
- **Live Jira Cloud (`evoproof-dev.atlassian.net`, `EVC-1`):**
  - Run `a05b9ee0-ae01-295e-8ba8-b26c4377a9d1` (`2026-12-21 14:02:04 ICT`): **`Ready for review`** on PR #1 `H2` (`3edc19c17e4d1aba6760e95438c4be5e3e7a1e05`), `evidence_digest: b346af7aa6396e0be19f92d9f4ca08212152c660ec3f730d162bcc789bbd4a24`.
  - History accurately distinguishes current `Completed` runs from prior `H1` (`6ae3ff36ce`) `Stale` runs and `Timed out` run `e2f734d7-eabb-b084-ab63-1ce6a44269d7`, with **`Approve` locked** on stale/unverified runs.
- **Distribution:** Production sharing enabled (`product=jira` install link saved in [docs/codegeist-2026-submission.md](../codegeist-2026-submission.md)).
- **Remaining:** Independent-site fresh install test, external MCP OAuth parity check, and public YouTube Demo Video (< 5 min).
