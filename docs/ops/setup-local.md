# EvoProof · Local setup

Goal (OPS-1 acceptance): another team member can set up and run the project locally from this page alone. dk0z is the designated tester. Record the result in [evidence/ops-1.md](evidence/ops-1.md).

Verified on 2026-12-01, macOS 15 (arm64), Node 24.12.0, npm 11.6.2.

## 1. Prerequisites

| Tool | Version | Needed for |
| --- | --- | --- |
| Node.js | **24.x** | Everything (Forge runtime is `nodejs24.x`) |
| git | ≥ 2.38 | `ops/scripts/merge-check.sh` |
| Forge CLI | latest: `npm install -g @forge/cli` | Deploy, tunnel, lint |
| Docker | any recent | Optional locally: `postgres.local.yml`. Required on the runner host. |

Check your machine:

```bash
ops/scripts/doctor.sh
```

## 2. Get the code

```bash
git clone https://github.com/TranTungDuong02082006/EvoProof.git
cd EvoProof
git fetch --all
```

Until the role branches are merged, each branch is a separate Node package. Use one worktree per branch so you can run them side by side without switching:

```bash
git worktree add ../evoproof-ai-backend origin/ai-backend
git worktree add ../evoproof-database  origin/database
```

## 3. Run each branch

**ai-backend** (Forge backend, verifier, remote). 10 tests, about 2 s.

```bash
cd ../evoproof-ai-backend
npm ci
npm test                 # node:test suites in test/
npm run verify:demo      # runs fixture suites + independent probes locally, prints a Passport-shaped report
```

`verify:demo` uses the local probe (no sandbox), so it works on macOS. To start the remote locally (health check and auth only, since probes need gVisor):

```bash
EVO_FORGE_APP_ID=ari:cloud:ecosystem::app/11111111-2222-3333-4444-555555555555 \
EVO_VERIFIER_IMAGE=node@sha256:$(printf 'a%.0s' $(seq 64)) \
EVO_JOB_DIR=.evoproof/jobs PORT=18080 npm run start:remote
# in another terminal, from the deploy-server checkout:
ops/scripts/smoke-remote.sh http://127.0.0.1:18080    # expect 5 passed (plus an HTTPS warning)
```

**database** (persistence, fixtures, research). Typecheck plus 38 tests, about 10 s. The first `npm ci` downloads an embedded PostgreSQL 18.

```bash
cd ../evoproof-database
npm ci
npm run typecheck
npm test                 # vitest; starts a disposable PostgreSQL on loopback
```

Optional: rehearse migrations against a real PostgreSQL 18:

```bash
docker compose -f <deploy-server checkout>/ops/compose/postgres.local.yml up -d
DATABASE_URL=postgres://evoproof:evoproof@127.0.0.1:5433/evoproof npm run db:migrate
docker compose -f <deploy-server checkout>/ops/compose/postgres.local.yml down -v
```

**frontend.** The branch doesn't exist yet. The current issue-panel resource is a placeholder at `static/backend-integration/` on `ai-backend`.

## 4. Forge locally

Needs the app registered (see [forge-sites-and-mcp.md](forge-sites-and-mcp.md)) and you added as a contributor.

```bash
forge login                                   # personal Atlassian API token, stored by the CLI
cp ops/env/forge.env.example ops/env/forge.env  # fill EVO_REMOTE_URL (app ID is already in manifest.yml)
set -a; . ops/env/forge.env; set +a
cd ../evoproof-ai-backend
forge lint -e development
forge deploy -e development
forge tunnel                                  # live-reload against your development install
```

## 5. Before opening a PR

```bash
ops/scripts/merge-check.sh            # conflicts between role branches and main
ops/scripts/merge-check.sh --strict   # fail if *your* branch conflicts
```

## Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| `EVO_FORGE_APP_ID is required` | The remote needs an `ari:cloud:ecosystem::app/<uuid>` value, even locally |
| `EVO_VERIFIER_IMAGE must pin an OCI image digest` | Use `name@sha256:<64 hex>`. Any well-formed value works for a local health/auth check. |
| Remote probes fail on macOS | Expected. `--runtime=runsc` only exists on the Linux runner host. Use `npm run verify:demo` locally. |
| `npm ci` in `database` is slow the first time | It downloads the embedded PostgreSQL binary once |
| Forge: `could not find environment variable 'EVO_REMOTE_URL'` | Every Forge command loads the manifest. Export `EVO_REMOTE_URL` (a dummy like `https://example.invalid` is fine for lint and read-only commands; never deploy with it). |
| Forge: `No environment was given and you don't have a default development environment` | Pass `-e development` or `-e production`, or run `forge settings set default-environment development` |
| `forge: command not found` in one tool but not your terminal | That tool was started before `~/.npm-global/bin` was added to `PATH`. Restart it from a new terminal tab. |
| `forge developer-spaces list` says you're not a member | Fine if you're a contributor on the app. Check with `forge environments list` inside the `ai-backend` checkout. |
