# Jira and Forge compatibility

## Architecture

The [Jira issue panel](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-issue-panel/) is the host module. [Forge Custom UI](https://developer.atlassian.com/platform/forge/extend-ui-with-custom-options/) renders local browser assets in an iframe. [UI Kit](https://developer.atlassian.com/platform/forge/ui-kit/) is a separate rendering option. The project proposal and [manifest](../../manifest.yml) already choose a resource and resolver. Keep Custom UI. The [Forge platform](https://developer.atlassian.com/platform/forge/) supplies the app lifecycle and permissions.

The resource passport points at frontend/dist with icon.svg and relative Vite assets. The panel omits viewportSize to retain automatic resizing. Only standalone previews use viewport-height filling. Content wraps inside 600 and 900 px frames and stacks on smaller screens. Comparison tables keep semantic headers. A review dialog opens near the top of tall frames, scrolls internally and returns focus on Escape.

[Forge Bridge](https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/) supplies view.getContext and invoke. Source links use [router.open](https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/router/) for HTTPS destinations. The context key selects the issue. Forge resolvers authorize the caller and validate the request. No frontend authorization substitute, new scopes, app ID change, remote change, external fonts or CSP exception. The supported PR is resolved server-side. Local testing does not certify live routing prompts or identity.

## Atlassian controls and theme

[Atlassian Design System](https://atlassian.design/) defines conventions. [Component options](https://atlassian.design/components) include Atlaskit packages. Tokens are semantic values separate from those React implementations. [Forge theming](https://developer.atlassian.com/platform/forge/design-tokens-and-theming/) uses view.theme.enable() and the runtime data-color-mode attribute. Scoped aliases on #root read host surfaces, text, borders, hover, disabled, focus, success, information, warning and danger values. Champagne marks brand actions and workbench selection. No --ds-* variable is reassigned. The selector and local preference are development-only. OS preference is a fallback when the host supplies no explicit mode.

| Candidate | Decision |
| --- | --- |
| Atlaskit button, textfield, select, checkbox, dropdown and tabs | Native controls with labels, browser validation, visible focus and current-page navigation. No custom menu keyboard model. |
| Modal dialog, tooltip and Radix portals | Native dialog, internal scrolling, persistent descriptions and details disclosures. Retain existing reviewer form logic. Native title hints are supplemental only. |
| Dynamic table, lozenges, flags, progress and empty states | Semantic tables, status text with icons, polite status regions, visible inline retry and error alerts. Keep matrix cells and file comparisons custom. |

React 18 and TypeScript align with [ADS setup](https://atlassian.design/get-started/develop/atlassians). The documented Compiled styling path for Vite is experimental. Adding that pipeline would introduce asset ordering, runtime style, CSP, upgrade and licensing checks for controls already covered here. The [ADS license](https://atlassian.design/license) and individual package terms require review if adopting assets or packages. No Atlaskit bundle size was assumed or measured. The retained native path was measured against the repository baseline.

## Hosted acceptance still required

No Forge CLI on PATH or in root node_modules, no configured EVO_REMOTE_URL in this shell and no connected Jira/Forge tool. No credentials were read. [Earlier operations evidence](../ops/evidence/ops-1.md) describes an older team installation. It cannot validate this build.

After explicit approval for development deployment, the registered app contributor should confirm access, the authorized development site and its matching runner. Use the existing registration. Do not create a new app. Use the [team operations guide](../ops/forge-sites-and-mcp.md) and [Forge CLI](https://developer.atlassian.com/platform/forge/cli-reference/deploy/).

```powershell
forge whoami
forge install list
$env:EVO_REMOTE_URL = '<approved HTTPS development runner>'
npm --prefix frontend run build
forge lint --environment development
forge deploy --environment development
```

Deployment needs approval. A new installation or upgrade needs separate authorization. Only when required, use `forge install --environment development --site <approved-site>.atlassian.net --product Jira` or add `--upgrade` for an existing installation requiring upgrade. No production command is needed.

Verify issue context, real resize and scroll, runtime light/dark/high contrast, keyboard, permissions for admin/editor/denied accounts, source links, CSP console and resolver traces. On an explicitly authorized test issue, verify a linked PR and catalog run, compare request scope against the runner, change the head, check that stale evidence blocks review, and confirm the recorded decision after reopening. No live verification or review was authorized in this task.
