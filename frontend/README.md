# EvoProof frontend

FE-1 implements the Jira Engineering Contract panel with React and TypeScript. The frontend uses the existing `context`, `approveContract` and `request` resolvers described in `contracts/backend.md`. Approval authorization remains enforced by Forge.

The [frontend design draft](design.md) covers the current screen, appearance behavior, component choices, acceptance states and planned Passport and evolution screens.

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

Open a supported Jira issue with a description and select the EvoProof issue panel. Depending on the Jira issue layout, find it under the issue's app controls. Confirm the billing contract with a user who has Administer Projects permission, select a candidate revision and request verification. The current frontend ends at the receipt. The backend also exposes assessment and history operations for the FE-2 integration.

The contract and catalog can load through Forge before the runner is operational. An assessment needs the runner to execute successfully. Keep the app ID consistent between the Forge deployment and the remote service. Follow the runner setup in [the backend contract](../contracts/backend.md).

## Change the appearance

Use **Appearance** in the panel header. **Night** selects the dark palette, **Day** selects the light palette, and **Auto** follows Jira's theme or the local system preference. Your selection persists in this browser when storage is available. Theme changes are local interface preferences.

## Local development

From this directory, install with `npm ci`, run `npm run dev`, and open `http://127.0.0.1:5173/?mock=1` for the local sample. Without the explicit development-only mock flag, the panel requires Jira issue context through the Forge bridge.

Use `&scenario=unapproved`, `stale`, `denied`, `approval-denied`, `request-denied`, `request-stale`, `request-unavailable`, `empty` or `unavailable` to exercise those states in local preview. Reloading resets sample data. Local sample requests produce mock receipts.

Run `npm run build` before deploying Forge from the repository root. The manifest serves `frontend/dist`. Validate with a real Jira user who has Administer Projects permission and a user who lacks it. Check that changed issue sources require confirmation and that the selected revision hashes and approved contract version reach the request resolver.

FE-1 ends at the run receipt. Passport evidence, history, run polling and reviewer decisions belong to FE-2.

The UI uses Radix Collapsible and Tooltip for accessible disclosure and help, Lucide React for icons, and bundled Inter and IBM Plex Mono fonts. Color tokens follow the active Jira theme through the Forge bridge. The local preview toolbar lets reviewers switch between contract, permission and service states. Contract and run identifiers can be copied directly.

Provide the user with the local preview before uploading frontend changes to GitHub, as recorded in the repository's `AGENTS.md`.
