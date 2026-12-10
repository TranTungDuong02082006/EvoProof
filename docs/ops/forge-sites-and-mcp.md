# EvoProof · Sites, Forge app and MCP smoke (OPS-1)

This is the runbook for the OPS-1 platform acceptance:

> On the independent site, an admin installs the smoke build through the production link, enables the tools and calls them successfully through an external OAuth client. Include one test from an account without permission, with a redacted trace. (Dương owns the smoke action and manifest.)

It is also Stage 1, the platform spike, in `proposal-production.md` §7, and step B1 of the `ai-backend` plan. Do it **before** expanding UI or verifier scope. Record every step in [evidence/ops-1.md](evidence/ops-1.md).

## Progress (2026-12-11)

| Step | State |
| --- | --- |
| 1 Dev site, space, accounts | **Done.** Independent site: next, now that production exists. |
| 2 Register the app | **Done** by Dương (…753d). Mingpham is Admin contributor. |
| 3 Runner host | **Running** on Azure (Malaysia West) at `evoproof-runner-753d.malaysiawest.cloudapp.azure.com`, set up by Dương. smoke 5/5, sandbox 9/9. |
| 4 Deploy + install on dev site | **Done.** Forge production 2.1.0 installed on dev-site; Passport panel works on EVO-2. |
| 5 Share link + independent install | Not started |
| 6 MCP tools + OAuth | **Done** for admin. |
| 7 Calls | A1 (admin), A2, A3, negative inputs: **PASS**. D2 partial. **D1 and A1 as reviewer still to do.** See [evidence/ops-1.md](evidence/ops-1.md). |

## Prerequisites (each person who deploys)

| Tool | Version | Check |
| --- | --- | --- |
| Node.js | **24.22.1+** (22.23.4+ also works for the CLI; the app runs on `nodejs24.x`) | `node -v` |
| Forge CLI | **13.3.0+** (Rovo MCP needs it). Install without sudo: `npm config set prefix ~/.npm-global`, add `~/.npm-global/bin` to `PATH`, `npm install -g @forge/cli@latest` | `forge --version` |
| Login | API token from id.atlassian.com → Security → API tokens → **Create API token with scopes** → app **Forge**. `forge login` stores it in the OS keychain until it expires. | `forge whoami` |

If Claude Code or another tool says `forge: command not found` while your terminal finds it, that tool was started before the `PATH` change. Start it from a new terminal tab.

## Step 1 · Sites and accounts (Mingpham)

1. **Dev site:** `evoproof-dev.atlassian.net`, created from the Cloud Developer Bundle (go.atlassian.com/cloud-dev). Rovo: Atlassian Administration → AI and Rovo → *Rovo features are available for all apps*.
2. **Space EVO** with test issue **EVO-2**, "Billing: repeated payment requests must not charge twice".
3. **Accounts:** see the seat plan in [environments.md §4a](environments.md#4a-dev-site-seat-plan-as-set-up). Invited people show **Invited** in Admin → Users until they sign in to the site once, even if already added to the space.
4. **Denied account:** invite as Jira **User**, with **no app space** selected. Verify by opening EVO in a private window: "You don't have permission to view this space".
5. **Independent site:** create it **after** the first production deploy (it is only useful once a share link exists). Requirements:
   - owned by a **separate Atlassian account** that is not, and never becomes, a contributor on the app;
   - Jira **and Rovo** (Standard or higher), otherwise the MCP tools cannot be enabled;
   - its own space and test issue. It has its own free seats.

## Step 2 · Register the app (Dương) · done

- Dương registered the app with `forge register` and committed the literal `app.id` to `manifest.yml` (`ai-backend` 36d979d). Registration needs a **Developer Space** in the Developer Console.
- Dương added Mingpham as **Admin contributor** (developer console → app → Contributors). `forge developer-spaces list` still reports "not a member" for a contributor-only account. That is expected and doesn't block deploy or install.
- Copy the full ID into `/etc/evoproof/remote.env` on the runner host. Everywhere else, write **…753d**.

## Step 3 · Runner host and HTTPS (Mingpham)

```bash
# on a fresh Ubuntu 24.04 VM, from a checkout of the deploy-server branch:
sudo EVO_REMOTE_HOST=<host from D8> ops/scripts/provision-runner-host.sh
ops/scripts/pin-verifier-image.sh                      # paste the output into /etc/evoproof/remote.env
sudoedit /etc/evoproof/remote.env                      # EVO_FORGE_APP_ID = manifest.yml app.id
ops/scripts/check-sandbox.sh "<EVO_VERIFIER_IMAGE>"    # all PASS → save output as evidence
sudo ops/scripts/deploy-remote.sh origin/ai-backend    # until integration lands on main
```

From your laptop: `ops/scripts/smoke-remote.sh https://<host>` should pass 5 of 5.

## Step 4 · Deploy to production and install on the dev site (Mingpham or Dương)

Deploy from an `ai-backend` checkout, not from `deploy-server`:

```bash
git -C ~/Desktop/EvoProof worktree add --detach ../EvoProof-ai-backend origin/ai-backend   # once
cd ~/Desktop/EvoProof-ai-backend && git fetch && git checkout --detach origin/ai-backend && npm ci
export EVO_REMOTE_URL=https://<host from D8>   # needed by EVERY forge command
forge lint -e production                       # -e is required: there is no default dev environment
forge deploy -e production
forge install -e production --site evoproof-dev.atlassian.net --product jira
```

Notes:
- **Only a site admin can install.** A contributor who isn't site admin gets "Insufficient permissions to install app". The site admin can install a version someone else deployed without the manifest: `forge install -e production --site <site> --product jira --app-id-override <uuid>` (UUID only, no `ari:` prefix).
- Without `EVO_REMOTE_URL` the CLI fails with "could not find environment variable 'EVO_REMOTE_URL'". For read-only commands (`forge environments list`, `forge lint`) before D8 is decided, `https://example.invalid` works. **Never deploy with it.**
- `ai-backend` ships a placeholder panel (`static/backend-integration`). `frontend` points `resources.passport` at `frontend/dist`, which must be built first. Until the merge, smoke tests use the placeholder.

Then:
- Open **EVO-2**, click the apps button (hexagon) under the issue title → **EvoProof**. Jira doesn't add app panels to issues automatically.
- Check `forge logs -e production` and, once the runner exists, `journalctl -u evoproof-remote`.

## Step 5 · Share link and fresh install (independent admin)

1. In the developer console, go to the app → **Distribution** and enable sharing (currently **Not sharing**). Copy the **installation link**. Only the production environment can be shared. ([Forge distribution](https://developer.atlassian.com/platform/forge/distribute-your-apps/#start-sharing-your-app))
2. The **independent admin** opens the link and installs on the independent site, using only the written guide, with no help from the team. Note the time taken and any confusing step. This is the G1 rehearsal.

## Step 6 · Enable MCP tools and connect an external client (site admin + tester)

External MCP exposure is in **Preview**, and menus may change. Write the exact clicks you used into the evidence file. Official guide: [Connect to a third-party AI client](https://developer.atlassian.com/platform/forge/build-a-hello-world-rovo-mcp/#connect-to-a-third-party-ai-client-preview).

1. **Site admin:** Atlassian Administration → *the site* → **Site settings** → **Connected apps** → EvoProof → scroll to **TOOLS** → **Expose tools to MCP-compatible apps** → enable. One switch covers all three tools.
2. **Tester:** in Claude Code (record `claude --version`):
   ```bash
   claude mcp add --transport http evoproof https://mcp.atlassian.com/forge/<app-uuid>
   ```
   `<app-uuid>` is the part of `app.id` after `app/`. **Restart Claude Code** so it loads the new server, then run `/mcp`, select `evoproof`, and complete OAuth **as the test account for that call** (reviewer for A1–A3, denied for D1).
3. **First call per user:** it returns `MCP_UNAUTHENTICATED: User consent required` with a consent URL (`id.atlassian.com/outboundAuth/start…`). Open it signed in as the same Atlassian account and accept (`read:jira-user`, `read:jira-work`, `offline_access`). After that, calls work.
4. **Before A2:** the issue needs an approved contract. A user with *Administer Projects* opens the EvoProof panel → **Contract**, ticks the confirmation and clicks **Approve contract**. `get_engineering_context` then returns `contract.version`.

The Claude Code account and the Atlassian account are separate: Claude Code is only the client, and the Atlassian account chosen at OAuth decides what EvoProof allows.

## Step 7 · Allowed and denied calls (tester)

| # | Account | Call | Expected |
| --- | --- | --- | --- |
| A1 | reviewer | `get_engineering_context` with `issue_key=EVO-2` | Contract/criteria payload, or a structured "not approved yet" result. **No auth error.** |
| A2 | reviewer | `request_assessment` with an approved base/candidate pair (from `get_engineering_context`) | Run ID + attempt ID + Jira link. **Needs the real runner.** |
| A3 | reviewer | `get_assessment` with that run ID | Same run as the Jira panel shows. **Needs the real runner.** |
| D1 | denied | `get_engineering_context` with `issue_key=EVO-2` | Structured **denied** error, no issue data |
| D2 | reviewer | `get_assessment` with a run ID from a different issue | Denied, or a wrong-scope error |

A1 and D1 can run with D8 option B before the runner exists.

For each call, capture:
- the client transcript
- the matching `forge logs -e production` lines
- for A2/A3, the remote `journalctl -u evoproof-remote` lines

Then **redact** before committing, using the rules in the evidence file.

If A1 fails because of the issue panel's edit-permission requirement or because of MCP Preview limits, stop and tell Dương immediately. Those are the plan's top platform risks and could change the design.
