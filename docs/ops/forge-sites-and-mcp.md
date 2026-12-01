# EvoProof · Sites, Forge app and MCP smoke (OPS-1)

This is the runbook for the OPS-1 platform acceptance:

> On the independent site, an admin installs the smoke build through the production link, enables the tools and calls them successfully through an external OAuth client. Include one test from an account without permission, with a redacted trace. (Dương owns the smoke action and manifest.)

It is also Stage 1, the platform spike, in `proposal-production.md` §7, and step B1 of the `ai-backend` plan. Do it **before** expanding UI or verifier scope. Record every step in [evidence/ops-1.md](evidence/ops-1.md).

**Order matters:** `manifest.yml` reads `${EVO_REMOTE_URL}` at deploy time, so bring up the runner host's HTTPS endpoint (step 3) before the first `forge deploy` (step 4).

## Step 1 · Sites and accounts (Mingpham)

1. Create the **dev site**: a free Atlassian developer site with Jira, e.g. `evoproof-dev`.
2. Create the **independent site** with a **separate Atlassian account** that is not, and will never be, a Forge contributor on the app. That account is its admin.
3. On each site, create project **EVO** (Jira Software, team-managed is fine) and the accounts from [environments.md §4](environments.md#4-atlassian-accounts-and-sites):
   - **lead**: *Administer Projects* on EVO
   - **reviewer**: *Edit Issues* only
   - **denied**: site access with no *Browse Projects* on EVO. Easiest: put EVO on a permission scheme that grants browse to a group the denied user isn't in.
4. Seed issues from `fixtures/seed/billing.md` / `contract.json` on the `database` branch (Long Ha owns the content). For the smoke test, one issue such as `EVO-1` is enough.

## Step 2 · Register the app (Dương, with Mingpham)

```bash
forge login
forge register            # prints the app ID: ari:cloud:ecosystem::app/<uuid>
```

- Put the ID in `ops/env/forge.env` and in `/etc/evoproof/remote.env` on the host. **The two must be the same.** The remote rejects Forge tokens for any other app.
- In the [developer console](https://developer.atlassian.com/console/myapps/), add Mingpham, Long Ha and dk0z as contributors.
- `manifest.yml` declares `app.id: ${EVO_FORGE_APP_ID}`, so don't commit a hard-coded ID.

## Step 3 · Runner host and HTTPS (Mingpham)

```bash
# on a fresh Ubuntu 24.04 VM, from a checkout of the deploy-server branch:
sudo EVO_REMOTE_HOST=<domain or ip-with-dashes>.sslip.io ops/scripts/provision-runner-host.sh
ops/scripts/pin-verifier-image.sh                      # paste the output into /etc/evoproof/remote.env
sudoedit /etc/evoproof/remote.env                      # EVO_FORGE_APP_ID from step 2
ops/scripts/check-sandbox.sh "<EVO_VERIFIER_IMAGE>"    # all PASS → save output as evidence
sudo ops/scripts/deploy-remote.sh origin/ai-backend    # until integration lands on main
```

From your laptop: `ops/scripts/smoke-remote.sh https://<host>` should pass 5 of 5.

## Step 4 · Deploy to production and install on the dev site (Dương or Mingpham)

```bash
set -a; . ops/env/forge.env; set +a       # EVO_FORGE_APP_ID, EVO_REMOTE_URL=https://<host>
forge lint
forge deploy -e production
forge install -e production --site <dev-site>.atlassian.net --product jira
```

Then:
- Open `EVO-1` and confirm the EvoProof panel loads.
- Check `forge logs -e production` and `journalctl -u evoproof-remote`.

## Step 5 · Share link and fresh install (independent admin)

1. In the developer console, go to the app → **Distribution** and enable sharing. Copy the **installation link**. Only the production environment can be shared. ([Forge distribution](https://developer.atlassian.com/platform/forge/distribute-your-apps/#start-sharing-your-app))
2. The **independent admin** opens the link and installs on the independent site, using only the written guide, with no help from the team. Note the time taken and any confusing step. This is the G1 rehearsal.

## Step 6 · Enable MCP tools and connect an external client (independent admin + tester)

The site admin must allow the app's MCP tools for external AI clients, and each user then completes OAuth. External exposure is in **Preview**, and the console menus may change. Follow the official guide exactly and write the exact clicks you used into the evidence file: [Connect to a third-party AI client](https://developer.atlassian.com/platform/forge/build-a-hello-world-rovo-mcp/#connect-to-a-third-party-ai-client-preview).

Client: **Claude Code** (the first client named in the proposal). Record its version (`claude --version`). Add the MCP server URL that the guide gives you, then complete the OAuth consent as the **reviewer** account.

## Step 7 · Allowed and denied calls (tester)

| # | Account | Call | Expected |
| --- | --- | --- | --- |
| A1 | reviewer | `get_engineering_context` with `issue_key=EVO-1` | Contract/criteria payload, or a structured "not approved yet" result. **No auth error.** |
| A2 | reviewer | `request_assessment` with an approved base/candidate pair (from `get_engineering_context`) | Run ID + attempt ID + Jira link |
| A3 | reviewer | `get_assessment` with that run ID | Same run as the Jira panel shows |
| D1 | denied | `get_engineering_context` with `issue_key=EVO-1` | Structured **denied** error, no issue data |
| D2 | reviewer | `get_assessment` with a run ID from a different issue | Denied, or a wrong-scope error |

For each call, capture:
- the client transcript
- the matching `forge logs -e production` lines
- for A2/A3, the remote `journalctl -u evoproof-remote` lines

Then **redact** before committing, using the rules in the evidence file.

If A1 fails because of the issue panel's edit-permission requirement or because of MCP Preview limits, stop and tell Dương immediately. Those are the plan's top platform risks and could change the design.
