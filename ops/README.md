# EvoProof ops (deploy-server)

Environment, deployment, runner isolation and release tooling. Owner: Mingpham.

| Start here | What it covers |
| --- | --- |
| [docs/ops/environments.md](../docs/ops/environments.md) | Environments, topology, decisions, permissions/config/secrets matrix |
| [docs/ops/setup-local.md](../docs/ops/setup-local.md) | Run every branch locally |
| [docs/ops/forge-sites-and-mcp.md](../docs/ops/forge-sites-and-mcp.md) | Sites, app registration, production deploy, share link, MCP OAuth, allowed/denied tests |
| [docs/ops/integration-notes.md](../docs/ops/integration-notes.md) | Branch conflicts and the rehearsed merge resolution |
| [docs/ops/evidence/ops-1.md](../docs/ops/evidence/ops-1.md) | OPS-1 acceptance record and redaction rules |

| Path | Purpose | Runs on |
| --- | --- | --- |
| `scripts/doctor.sh [--runner]` | Prerequisite check | laptop / host |
| `scripts/merge-check.sh [--strict]` | Conflicts between role branches and main | laptop / CI |
| `scripts/provision-runner-host.sh` | Docker + gVisor + Node 24 + Caddy + ufw + service user | Ubuntu 24.04 host (root) |
| `scripts/pin-verifier-image.sh` | Resolve `EVO_VERIFIER_IMAGE` digest | host |
| `scripts/check-sandbox.sh` | Isolation acceptance using `sandbox.js` flags | host |
| `scripts/deploy-remote.sh <ref>` | Deploy a git ref as an immutable release, restart, smoke | host (root) |
| `scripts/smoke-remote.sh <url>` | Health, auth-required and exposure checks | anywhere |
| `systemd/evoproof-remote.service` | Remote service unit | host |
| `caddy/Caddyfile` | TLS + exposes only `/healthz` and `/v1/jobs*` | host |
| `compose/postgres.local.yml` | Local PostgreSQL 18 for migration rehearsal | laptop |
| `env/*.env.example` | Config templates (real files git-ignored) | — |
