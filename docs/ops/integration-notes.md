# EvoProof · Branch integration notes

**Purpose** — Keep merges into `main` predictable. Maintained by deploy-server. Regenerate the conflict table with `ops/scripts/merge-check.sh`.
**Last checked** — 2026-12-01 against `origin/ai-backend` f445cbb and `origin/database` b547619. `frontend` doesn't exist yet.

## 1. Conflict map

| Pair | Result | Files |
| --- | --- | --- |
| main ↔ ai-backend | clean | |
| main ↔ database | clean | |
| deploy-server ↔ ai-backend | clean | |
| deploy-server ↔ database | clean | |
| **ai-backend ↔ database** | **3 conflicts** | `.gitignore`, `package.json`, `package-lock.json` |

The 24 shared files under `fixtures/billing/` are **byte-identical** on both branches, so they merge cleanly.

**How deploy-server stays conflict-free:** it only adds files under `ops/`, `docs/ops/` and `.github/workflows/`. It never edits the root `package.json`, `.gitignore`, `manifest.yml`, `src/`, `backend/`, `packages/` or `fixtures/`. Ignore rules for its own files live in `ops/.gitignore`.

## 2. Rehearsed resolution (tested)

`ai-backend` was merged with `database` in a scratch worktree and the three conflicts were resolved as shown below. Results:

| Check | Result |
| --- | --- |
| `npm run test:backend` (node:test) | 10/10 pass |
| `npm run test:data` (vitest) | 12 files / 38 tests pass, **after fix 2c** |
| `npm run typecheck` | pass |
| `npm run verify:demo` | pass |

### 2a. `.gitignore`: union of both

```
node_modules/
coverage/
__pycache__/
.env
.evoproof/
```

### 2b. `package.json`: one root package, scripts namespaced by suite

```json
{
  "name": "evoproof",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "engines": { "node": ">=24" },
  "scripts": {
    "test": "npm run test:backend && npm run test:data",
    "test:backend": "node --disable-warning=ExperimentalWarning --test test/*.test.js",
    "test:data": "vitest run",
    "typecheck": "tsc --noEmit",
    "verify:demo": "node --disable-warning=ExperimentalWarning backend/demo.js",
    "start:remote": "node backend/server.js",
    "catalog:generate": "node backend/write-catalog.js",
    "research:score": "node research/score-agent-study.js",
    "db:migrate": "node --experimental-strip-types packages/persistence/src/postgres/cli.ts",
    "fixture:verify": "node --disable-warning=ExperimentalWarning --experimental-strip-types fixtures/src/cli.ts",
    "fixture:pin": "node --disable-warning=ExperimentalWarning --experimental-strip-types fixtures/src/pin.ts"
  },
  "dependencies": {
    "@forge/api": "^8.5.1",
    "@forge/events": "^3.0.11",
    "@forge/kvs": "^2.1.3",
    "@forge/resolver": "^2.0.2",
    "json-canonicalize": "3.0.1",
    "pg": "8.23.1",
    "zod": "4.6.7"
  },
  "devDependencies": {
    "@types/node": "22.20.7",
    "@types/pg": "8.23.1",
    "embedded-postgres": "18.7.0-beta.19",
    "typescript": "5.9.3",
    "vitest": "5.1.2"
  }
}
```

### 2c. `vitest.config.ts`: one-line change, needed after the merge

Without it, Vitest collects `test/backend.test.js` and `test/research.test.js`, which are `node:test` suites, and reports 2 failed files.

```ts
exclude: [...configDefaults.exclude, 'fixtures/billing/**', 'test/**'],
```

### 2d. `package-lock.json`: don't hand-merge it

Take either side, delete it, and run `npm install` on Node 24 to regenerate it. Commit the result in the same merge commit.

## 3. Suggested merge order

1. **database → main** first: it has the most files and no conflict with main.
2. **ai-backend → main**: apply resolutions 2a–2d in this PR. Owner Dương; Long Ha reviews the `vitest.config.ts` line.
3. **deploy-server → main**: any time, conflict-free.
4. **frontend → main**: once it exists, run `ops/scripts/merge-check.sh` first. Likely hotspots are `manifest.yml` (resource path for the Custom UI build) and root `package.json` (a React build script). Agree on a `static/` or `ui/` folder with Dương before starting.

## 4. Open decisions that affect integration (not conflicts yet)

| Topic | `ai-backend` | `database` | Who decides |
| --- | --- | --- | --- |
| Language | JavaScript (ESM) | TypeScript via `--experimental-strip-types` | Dương + Long Ha |
| Test runner | `node --test` | Vitest | Both can coexist (see 2b); pick one later if wanted |
| Forge storage | `@forge/kvs` | Custom Entity Store transaction spike, pending an installed app | Dương + Long Ha, after the OPS-1 install exists |
| Remote job store | Disk adapter (`EVO_JOB_DIR`) | PostgreSQL store with leases and RLS | Long Ha wires the adapter. The host is ready for both. |
| `@types/node` | (none) | 22.x | Bump to 24.x to match the runtime (low risk) |
| Fixture catalog | 6 revisions | 9 revisions (adds broken, mutant, unresolved) | Long Ha owns the catalog (DB-2) |
