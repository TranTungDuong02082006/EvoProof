# EvoProof frontend

For the V2.1 integration, start with the [local preview and review checklist](../docs/production-integration-v21/review.md) and [Jira integration notes](../docs/production-integration-v21/jira-compatibility.md). The manifest already specifies the registered app ID. The deployment procedure below is reference material for an authorized release operator only.

The React and TypeScript panel implements Contract, Passport, History and Evolution using the existing `context`, `approveContract`, `request`, `assessment`, `history` and `review` resolvers in `contracts/backend.md`. Authorization remains enforced by Forge. Shared tokens and interaction rules are documented in [design-system.md](design-system.md).

The [frontend design](design.md) covers screen structure, appearance behavior, component choices and integration acceptance.

## Test inside Jira with the real backend

The real frontend opens inside a Jira issue on a site where the Forge app is installed. Forge supplies the issue and caller context to the panel. The standalone development URL opens the connection guidance unless the explicit sample flag is set.

You need Node.js 24, the Forge CLI, access to the team's registered app, a development Jira site where you can install it, and the runner's deployed HTTPS URL. Dương owns the Forge app and Mingpham owns the runner environment. The app registration must permit your Atlassian account to deploy. [Forge setup](https://developer.atlassian.com/platform/forge/getting-started/)

Install the CLI once and log in with your own Atlassian account using the interactive prompt.

```powershell
npm install -g @forge/cli
forge login
```

Set these values in your PowerShell session using the team's actual app ID and runner URL. The app ID has the form `ari:cloud:ecosystem::app/...`.

```powershell
Set-Location 'D:\Codevs\hackathon\EvoProof'
$env:EVO_FORGE_APP_ID = '<registered Forge app ID>'
$env:EVO_REMOTE_URL = '<deployed HTTPS runner URL>'
npm ci
npm --prefix frontend ci
npm --prefix frontend run build
forge lint
forge deploy --environment development
forge install --environment development --site '<team-site>.atlassian.net' --product Jira
```

Deployment uploads the built app to Forge. Installation adds that deployment to the selected Jira site. For an existing installation that needs a version or scope upgrade, use `forge install --upgrade` with the same environment, site and product options. These commands use the manifest's app registration and remote configuration. [Forge deploy](https://developer.atlassian.com/platform/forge/cli-reference/deploy/), [Forge install](https://developer.atlassian.com/platform/forge/cli-reference/install/)

Open a supported Jira issue with a description and select the EvoProof issue panel. Depending on the Jira issue layout, find it under the issue's app controls. Confirm the billing contract with a user who has Administer Projects permission, select a candidate revision and request verification. The Passport follows progress and shows check evidence. Use History to open previous runs, load more, compare two assessment reports or paste a run ID from an agent. A user with Edit Issues permission can record a decision on a current terminal run. Approval requires all checks to pass. In Evolution, confirm a linked backlog issue and choose two trial revisions.

The contract and catalog can load through Forge before the runner is operational. An assessment needs the runner to execute successfully. Keep the app ID consistent between the Forge deployment and the remote service. Follow the runner setup in [the backend contract](../contracts/backend.md).

## Change the appearance

Production follows Jira through Forge Bridge. In development with `?mock=1`, **Appearance** offers Night, Day and Auto. This local preference has no effect in production.

## Local development

From this directory, install with `npm ci`, run `npm run dev`, and open `http://127.0.0.1:5173/?mock=1` for the local sample. Without the explicit development-only mock flag, the panel requires Jira issue context through the Forge bridge.

Use `&scenario=unapproved`, `stale`, `denied`, `approval-denied`, `request-denied`, `request-stale`, `request-unavailable`, `empty` or `unavailable` to exercise those states in local preview. Reloading resets sample data. Local sample requests produce mock receipts.

Run `npm run build` before deploying Forge from the repository root. The manifest serves `frontend/dist`. Validate with a real Jira user who has Administer Projects permission and a user who lacks it. Check that changed issue sources require confirmation and that the selected revision hashes and approved contract version reach the request resolver.

Use `&view=passport`, `&view=history` or `&view=evolution` to open those destinations directly. `&run=<full run ID>` opens a specific run together with `view=passport`. Additional sample scenarios include `timeout`, `failed`, `running`, `review-denied`, `assessment-unavailable`, `history-unavailable`, `empty-history`, `request-retry`, `inconclusive` and `mismatched-evidence`. A reload resets sample requests and decisions. The lost-receipt scenario accepts the first request but reports a connection failure, allowing safe retry to be exercised. The inconclusive evolution sample uses a timeout harness in the verifier.

Preview check evidence is generated from the actual fixture verifier into `src/sample-reports.json`. Regenerate it with `npm run samples:generate` after authorized fixture/check-pack changes. The sample only supports the generated evolution pair against the baseline; unsupported sample trial scopes return an error. Production sends all supported scopes to Forge.

Run `npm run test:ui` for browser workflow checks. Install the test browser once with `npx playwright install chromium`, or set `EVO_BROWSER_PATH` to an existing Chromium executable. The suite uses the local dev server at port 5173 and reuses it when already running. Test artifacts are under the ignored root `.evoproof/ui-results/`. Local preview does not establish hosted Jira acceptance; repeat the flow with real allowed and denied accounts and the deployed runner.

V2.1 uses native disclosure and dialog controls, Lucide icons and bundled IBM Plex Sans and Mono fonts. Choose local scenarios via URL. The [implementation notes](../docs/production-integration-v21/implementation.md) cover the new components, report mapping and controls.

Provide the user with the local preview before uploading frontend changes to GitHub, as recorded in the repository's `AGENTS.md`.
