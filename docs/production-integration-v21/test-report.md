# Validation record · 15 December 2026

Node 24.15.0, React 18.3.1, TypeScript 5.9.3, Vite 7.3.8, Bridge 7.4.0, Playwright 1.60.0, Windows and installed Chrome. Source baseline 7790b92.

## Results

| Check | Result | Scope |
| --- | --- | --- |
| Root npm test | 22 passed, 0 failed or skipped | Existing backend, local HTTP runner, payment evidence, authorization, stale, source, diagnostics and research tests. Ran before frontend edits. No root or backend inputs changed. |
| Baseline UI | 20 passed with Chrome | Default locked Chromium headless shell 1223 was absent. All 20 initially failed to launch. Chrome override resolved the environment issue. |
| Integrated UI | 38 passed, 0 failed, 50.8 s on final paired-worker run | Original 20 workflows retained with updated dialog, grid, heading and matrix locators. Added 18 cases. |
| TypeScript and Vite | Passed | Strict TypeScript including a separate unused-locals check. Manifest asset built at frontend/dist. |
| Simulated Forge host + real local backend | Passed | Production client path without mock flag. Replaced Bridge module in the test browser. Real assurance service, consumer, loopback HTTP jobs, verifier and payment probe ran against the repository H1 fixture. Jira identity, GitHub API, storage and authentication supplied by test adapters. |
| Dist smoke | Passed | Loaded built JS, CSS, icon and local fonts in a browser using an intercepted origin with self-only script, style and font policy. Mock flag still requires Jira. Scanned the three JS chunks for fixture, gallery and preference markers. |
| Visual inspection | Passed locally | 31 screen captures, one matrix detail, one executed runner screenshot and five V2.1 comparison images. No horizontal page overflow at tested widths. |
| Dependency tree and whitespace | Passed | npm ls --depth=0 and git diff --check. Windows Git reports line-ending conversion notices. |
| Actual Jira and Forge | Not run | No configured CLI, runner environment or authorized deployment for this build. No live mutations. |

The additional cases cover exact cell mapping, altered copy and original separation, absent probes, incorrect revision, amount inputs, contract confirmation and revision swap, queued/running/completed states, stale contract, permission denial, unsupported PR scenario, preview invalidation, missing comparison data, advisory outcome, stale head, unavailable freshness, failed run, need-more-evidence, runtime theme changes and long values. Existing cases cover pagination, retry after lost receipt, reviewer rationale, PR eligibility, duplicate and wrong amount, timeout, empty/error states and observed/inconclusive trials.

The local integration test receives a server request_changes verdict, checks that approval is disabled, reads the ledger, records request_changes against the local service and verifies the returned reviewer. It exercises the production client's resolver names, theme switch and router call. It does not load the real Bridge transport, Forge KVS, real Jira user or hosted runner.

## Findings addressed

A repeated stale message made the UI test ambiguous. The verdict and read-only dialog now give distinct guidance. New tests needed Node's JSON import attribute and a focusable button target for keyboard activation. Long auto-sized frames placed a centered dialog outside the visible host area. The top-anchored dialog passed the same local-runner test. History's clipped caption still expanded document height in Chrome. Preventing wrapping and clipping overflow removed the extra height, verified at 1440 × 900. The frame canvas now matches the selected theme during short running and error states. These last canvas changes were checked with targeted captures, a new production build and the dist smoke.

The matrix comparison uses the same weak sample as V2.1. Desktop comparisons use 1440 × 900. Passport also ran at 1920 × 1080 and 1280 × 800. The four workspaces and PR payment view ran at 390 px and in actual local HTML iframes at 600 and 900 px. Narrow captures extend vertically for review. Live Jira resize and nested scrolling remain open. A 390 px stress case used a 256-character statement, long reviewer ID and file path. Real Jira issue titles are host chrome and were not available.

## Accessibility, performance and warnings

Keyboard tests cover disclosure, matrix selection, dialog Escape and focus return. Forms have labels, errors use alerts, statuses include words, comparisons have headers and reduced motion disables animation. Measured fallback text contrast against the side surface for primary, secondary, muted, selection and status text ranged from 5.30 to 13.67 in light and 7.39 to 14.76 in dark. This is a sample of color pairs. No full WCAG certification, screen-reader session, real high-contrast host, Safari or Firefox validation was performed.

Main JS changed from 269.32 kB (86.24 gzip) to 216.39 kB (68.30 gzip). Two additional Bridge-related chunks are 30.04 and 69.37 kB before compression. CSS grew from 27.22 kB (6.43 gzip) to 40.47 kB (9.50 gzip). Local font subsets load by Unicode range. A single Chrome dev-server smoke pass measured navigation to the selected workspace element at roughly 0.39–0.92 s across eight URLs, including mock delays. No claim about field performance. History avoids per-row requests. Polling remains sequential, slows on hidden tabs and stops after completion.

Radix module-level directive warnings disappeared with the unused dependencies. Rollup still reports ignored use-client directives on lucide-react context.mjs and Icon.mjs. These mark React client boundaries. This Vite entry mounts entirely through createRoot with no React Server Components compilation. The browser checks exercised the rendered icons and built entry. No warning filter or CSP relaxation was added. The baseline prototype's mock adapter is outside the production graph. Browser test workers also emitted a NO_COLOR / FORCE_COLOR console formatting notice.

## Reproduce from the repository root

Install only when needed. The dependency lockfiles are present.

```powershell
npm ci
npm --prefix frontend ci
```

Start the review server in its own terminal. Keep port 5173 for these test URLs. If the current preview is still running, reuse it.

```powershell
npm --prefix frontend run dev -- --port 5173 --strictPort
```

Run checks in a second terminal. The Chrome path below is the executable used here. The standalone scripts use the installed Chrome channel. The approved V2.1 screenshots are included in screenshots/reference and stay unchanged during capture.

```powershell
$env:EVO_BROWSER_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm test
node frontend/node_modules/typescript/bin/tsc -p frontend --noUnusedLocals
npm --prefix frontend run build
npm.cmd --prefix frontend run test:ui -- --workers=2
node frontend/scripts/local-integration.mjs
node docs/production-integration-v21/bundle.cjs
node docs/production-integration-v21/capture.cjs
npm --prefix frontend ls --depth=0
git diff --check
```

The browser workflows use local samples. No deployment, token or external Jira data is needed for these commands. The [hosted validation gate](jira-compatibility.md) is independent.
