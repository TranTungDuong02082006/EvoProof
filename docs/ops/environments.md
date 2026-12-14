# EvoProof · Environment design (OPS-1)

**Owner** — Mingpham (deploy-server)
**Status** — Proposed. Decisions marked *Proposed* need a team OK before money is spent.
**Based on** — [MVP task contracts](../../mvp-task-contracts.md) §5 · [Production proposal](../../proposal-production.md) §3, §6 · `contracts/backend.md` on `ai-backend` · `docs/data/restore-drill.md` on `database`

## 1. Environments

| Environment | Purpose | Jira site | Forge environment | Remote/runner | Job store | Who uses it |
| --- | --- | --- | --- | --- | --- | --- |
| **Local** | Develop and test each branch without cloud access | none | none, or `forge tunnel` against `development` | `npm run verify:demo` (no sandbox) on any OS. The full sandbox needs Linux + gVisor. | Disk (`.evoproof/jobs`) and embedded PostgreSQL in the `database` tests | Everyone |
| **Development** | Integration on a real Jira site, used by the team only | Team dev site | `development` (per contributor) | Shared runner host, `dev` service | Disk → PostgreSQL once integrated | Team |
| **Shared (production)** | What judges and independent testers install through the install link | Independent site(s), with no team member as admin | `production`, the only Forge environment that can be shared by link | Shared runner host, `prod` service | Same as development, in a separate directory or database | Judges, independent admin |

The production Forge environment is the only one that produces a shareable install link ([Forge distribution](https://developer.atlassian.com/platform/forge/distribute-your-apps/#start-sharing-your-app)), so G1 and G6 must run against `production`.

## 2. Topology

```
 Jira Cloud site ── issue panel (Custom UI) ──┐
                                              ▼
 External MCP client ── OAuth ──► Rovo MCP ─► Forge functions (Node 24) ── KVS / Custom Entity Store
 (Claude Code)                                │   Async Events consumer (180 s)
                                              │
                                              ▼ Forge Remote, HTTPS + Forge Invocation Token
 ┌───────────── Runner host (Ubuntu 24.04 VM) ────────────────────────────────────────────┐
 │ Caddy :443 (TLS) ─► evoproof-remote (systemd, node backend/server.js, 127.0.0.1:8080)  │
 │                         │ docker CLI                                                   │
 │                         ▼                                                              │
 │   docker run --runtime=runsc --network=none --read-only --cap-drop=ALL                 │
 │              --user=65534 --memory=128m --cpus=1 --pids-limit=32                       │
 │              <EVO_VERIFIER_IMAGE pinned by digest>   (one container per probe)         │
 │                                                                                        │
 │   /var/lib/evoproof/jobs       disk job store (EVO_JOB_DIR)                            │
 │   /var/lib/evoproof/snapshots  probe snapshots (TMPDIR)                                │
 │   PostgreSQL 18 (localhost)    job store, once the database adapter is wired in        │
 └────────────────────────────────────────────────────────────────────────────────────────┘
```

Egress: the remote process needs outbound HTTPS to `forge.cdn.prod.atlassian-dev.net` to fetch the Forge JWKS (`backend/forge-token.js`). Sandbox containers have no network.

## 3. Decisions

| # | Decision | Status | Reason |
| --- | --- | --- | --- |
| D1 | **Runner host:** one Ubuntu 24.04 LTS VM, 2 vCPU / 4 GB / 40 GB, any cloud with a public IPv4 | **Decided: Azure** (Malaysia West). VM `evoproof-runner`, size Standard_B2als_v2 (2 vCPU, 4 GiB, 40 GiB Standard SSD), Standard-SKU **static** public IP, runs the runner since 2026-12-09. Subscription: Azure for Students, owner Dương; runner resources are isolated in resource group `evoproof-runner-rg`. **Open:** a cost budget with alerts scoped to that resource group (set by the subscription owner). | `sandbox.js` needs Docker with the `runsc` runtime, which managed container platforms (Cloud Run, Fly, Render, App Runner) don't provide. gVisor's default `systrap` platform needs no nested virtualization, so any ordinary VM works. Each probe is capped at 128 MB / 1 CPU, so a small VM handles the demo targets. |
| D2 | **The remote runs on the host under systemd, not in a container** | Proposed | The remote runs `docker` and bind-mounts **host** paths (snapshot directory and `backend/probes.js`). Inside a container, those paths wouldn't exist on the host, and mounting the Docker socket into a container gives no real isolation. |
| D3 | **Snapshots go in `TMPDIR=/var/lib/evoproof/snapshots`, without `PrivateTmp`** | Required | `verify.js` writes snapshots to `os.tmpdir()`. systemd's `PrivateTmp` would hide them from the Docker daemon, so the bind mount would fail. |
| D4 | **Verifier image:** official `node:24-slim`, pinned by digest and preloaded | Proposed | `sandbox.js` needs `name@sha256:…`, runs with `--pull=never`, and only needs `node`: the probe file is mounted from the repo. Pin with `ops/scripts/pin-verifier-image.sh`. Later: build a signed image in CI. |
| D5 | **Job store:** disk adapter now (`EVO_JOB_DIR`), PostgreSQL 18 on the same host once the `database` adapter is integrated | Proposed. Needs Dương and Long Ha. | `contracts/backend.md` calls the disk adapter fine for a single-process host. `database` built and tested the Postgres store against PostgreSQL 18. One host keeps cost and latency low. |
| D6 | **TLS:** Caddy with automatic HTTPS. Hostname is a team domain or `<ip>.sslip.io` if there's no domain. | **Hostname decided:** Azure DNS label (see D8). Certificate valid to 2027-03-08. To confirm: Caddy and the `ops/caddy/Caddyfile` exposure rules are in use. | Forge Remote needs a public HTTPS `baseUrl`. Caddy handles certificates automatically and limits exposure to `/healthz` and `/v1/*`. |
| D7 | **Release CI:** GitHub Actions | Per proposal | Starts with `.github/workflows/ops.yml`: lints shell scripts and reports merge conflicts between role branches. |
| D8 | **`EVO_REMOTE_URL`:** choose the *final* runner hostname before the first `forge deploy`. Option A: wait for the host, deploy once. Option B: deploy now with the final hostname (or a temporary one) to test install, panel and MCP OAuth early. | **Decided 2026-12-09:** `https://evoproof-runner-753d.malaysiawest.cloudapp.azure.com` (Azure DNS name label, set up by Dương, in production since Forge v2) | It is the app's only egress destination and is baked in at deploy time. Changing it later means every installed site must accept a permission upgrade. A team-owned domain lets B use the final name before the VM exists (point DNS later). Dương confirmed B covers install + `get_engineering_context`. `request_assessment` / `get_assessment` need the real runner. |

## 4. Atlassian accounts and sites

| Item | Purpose | Notes |
| --- | --- | --- |
| **Dev site** `evoproof-dev.atlassian.net` (**created**) | Development and the first production install | Jira, Confluence and Rovo on Standard; Rovo enabled for all apps. Space **EVO** exists; test issue **EVO-2**. 5 free Jira seats, all used (see §4a). |
| **Independent site** | G1 fresh install, G6 link test, judge rehearsal | Its admin must **not** be a Forge app contributor. Use a separate Atlassian account. Never install the app here before the G1 run. |
| Account **admin** | Site admin, enables external MCP tools | One per site |
| Account **lead** | Approves contracts | Needs *Administer Projects* on EVO (`approveContract`) |
| Account **reviewer** | Records decisions | Needs *Edit Issues* but **not** *Administer Projects*. This tests the issue-panel permission assumption early. |
| Account **denied** | Negative test | Can log in to the site but has no *Browse Projects* on EVO. Its MCP and panel calls must be refused. |
| Forge **app owner** | `forge register`, owns the app ID | Dương (owns the manifest). Registered 2026-12-06, app ID …753d (`ai-backend` 36d979d). Mingpham is an **Admin contributor** on the app. That is enough to deploy and install; Developer Space membership is only needed to create new apps. |

### 4a. Dev site seat plan (as set up)

| Seat | Test role | Status |
| --- | --- | --- |
| Mingpham (main account) | site/org admin + **lead** | Active |
| dk0z | **reviewer** (Jira *User*; can edit issues, not a space admin) | Active |
| Long Ha | member | Invited, must log in once |
| Dương | member | Invited, must log in once |
| Separate test account | **denied** (Jira *User*, not in EVO) | Verified: opening EVO shows "You don't have permission to view this space" |

The free plan's 5 seats are used. Don't approve extra access requests.

## 5. Permissions, config and secrets matrix

| Name | Kind | Used by | Where it lives | Who sets it | Secret? |
| --- | --- | --- | --- | --- | --- |
| `EVO_FORGE_APP_ID` | config | The remote, to verify the token's audience. (`manifest.yml` now holds the ID literally.) | `/etc/evoproof/remote.env` only | Copied from `manifest.yml` `app.id` by Mingpham | No, but must equal `manifest.yml`. Write it as …753d in docs and evidence. |
| `EVO_REMOTE_URL` | config | `manifest.yml` `remotes.baseUrl`; required by every Forge CLI command | Shell env (`ops/env/forge.env`) | Team decision (D8), set by Mingpham | No |
| `EVO_VERIFIER_IMAGE` | config | Remote sandbox | `/etc/evoproof/remote.env` | Mingpham, using `pin-verifier-image.sh` | No |
| `EVO_JOB_DIR` | config | Remote disk store | `/etc/evoproof/remote.env` | Mingpham | No |
| `PORT` | config | Remote | `/etc/evoproof/remote.env` (8080, loopback only behind Caddy) | Mingpham | No |
| `TMPDIR` | config | Snapshot location (D3) | systemd unit | Mingpham | No |
| `EVO_REMOTE_HOST` | config | Caddy site address | `/etc/caddy/evoproof.env` | Mingpham | No |
| `DATABASE_URL` | **secret** | `npm run db:migrate`, later the Postgres job store | `/etc/evoproof/remote.env` (0640, `root:evoproof`). Never committed. | Mingpham + Long Ha | **Yes** |
| PostgreSQL role passwords (`evoproof_request`, `evoproof_scheduler`, `evoproof_operator` logins) | **secret** | Database branch roles (see `restore-drill.md`) | Host only | Long Ha defines roles; Mingpham stores them | **Yes** |
| Forge CLI login (`forge login` API token) | **secret** | Deploying | Each developer's keychain, set by `forge login` | Each contributor | **Yes**. Personal, never shared. |
| SSH key to runner host | **secret** | Operating the host | Personal `~/.ssh`, added to `authorized_keys` | Mingpham adds teammates | **Yes** |
| Cloud provider credentials | **secret** | Creating the VM | Provider console, MFA on | Mingpham | **Yes** |
| GitHub Actions secrets | **secret** | Future deploy and sign jobs | GitHub repo settings | Repo owner (Dương) | **Yes**. None needed yet. |

Rules:
- Only `*.example` templates are committed. `ops/.gitignore` blocks real env files.
- Sandbox containers get **no** environment variables and no secrets. `sandbox.js` passes none, so keep it that way.
- Logs and traces are redacted before sharing: no tokens, no `Authorization` headers, no account emails. See `docs/ops/evidence/ops-1.md`.

## 6. Network exposure

| Port | Open to | Why |
| --- | --- | --- |
| 22/tcp | Team IPs if practical, otherwise anywhere with key-only auth | SSH |
| 80, 443/tcp | Anywhere | Caddy: certificate challenge and Forge Remote calls |
| 8080/tcp | Loopback only (blocked by ufw) | Remote. The server binds all interfaces, so the firewall is what keeps it private. |
| 5432/tcp | Loopback only | PostgreSQL |

## 7. What OPS-1 does *not* cover

- Signed verifier images, quotas, the disable switch, recovery drills and timing measurements belong to OPS-2 and OPS-3.
- Manifest changes belong to Dương. Everything here works with the manifest as it is on `ai-backend`.
