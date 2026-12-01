#!/usr/bin/env bash
# Deploy a specific git ref of the EvoProof remote to the runner host and smoke-test it.
# Run as root on the host after provision-runner-host.sh:
#
#   sudo ops/scripts/deploy-remote.sh origin/ai-backend      # until integration lands on main
#   sudo ops/scripts/deploy-remote.sh <release-sha>          # for releases (OPS-3)
#
# Each deploy goes to /opt/evoproof/releases/<sha>; /opt/evoproof/app is a symlink, so
# rollback = re-run with the previous sha. The deployed sha is written to RELEASE.
set -euo pipefail

REF="${1:?usage: $0 <git-ref>}"
REPO_URL="${REPO_URL:-https://github.com/TranTungDuong02082006/EvoProof.git}"
BASE=/opt/evoproof
MIRROR="$BASE/repo.git"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

[[ $EUID -eq 0 ]] || { echo "run as root" >&2; exit 1; }

# Refuse to start without real config (template placeholders contain all zeros).
grep -qE '^EVO_FORGE_APP_ID=ari:cloud:ecosystem::app/[0-9a-f-]{36}$' /etc/evoproof/remote.env \
  && ! grep -q 'app/00000000-0000' /etc/evoproof/remote.env \
  || { echo "error: set EVO_FORGE_APP_ID in /etc/evoproof/remote.env" >&2; exit 1; }
IMAGE="$(sed -n 's/^EVO_VERIFIER_IMAGE=//p' /etc/evoproof/remote.env)"
[[ "$IMAGE" =~ @sha256:[a-f0-9]{64}$ && "$IMAGE" != *@sha256:0000000000* ]] \
  || { echo "error: set EVO_VERIFIER_IMAGE (run pin-verifier-image.sh)" >&2; exit 1; }
docker image inspect "$IMAGE" >/dev/null 2>&1 \
  || { echo "error: $IMAGE is not pulled on this host (sandbox uses --pull=never)" >&2; exit 1; }

if [[ ! -d "$MIRROR" ]]; then git clone --mirror -q "$REPO_URL" "$MIRROR"; fi
git -C "$MIRROR" fetch -q --prune origin '+refs/heads/*:refs/remotes/origin/*' '+refs/heads/*:refs/heads/*'
SHA="$(git -C "$MIRROR" rev-parse --verify "$REF^{commit}")"
DEST="$BASE/releases/$SHA"

if [[ ! -d "$DEST" ]]; then
  mkdir -p "$DEST"
  git -C "$MIRROR" archive "$SHA" | tar -x -C "$DEST"
  [[ -f "$DEST/backend/server.js" ]] || { echo "error: $REF has no backend/server.js" >&2; rm -rf "$DEST"; exit 1; }
  (cd "$DEST" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund)
  echo "$SHA" > "$DEST/RELEASE"
  chown -R root:root "$DEST"
  chmod -R a+rX "$DEST"   # probes.js is bind-mounted into the sandbox as uid 65534
fi

ln -sfn "$DEST" "$BASE/app"
systemctl restart evoproof-remote.service
sleep 2
systemctl --no-pager --lines=5 status evoproof-remote.service || true

HOST="$(sed -n 's/^EVO_REMOTE_HOST=//p' /etc/caddy/evoproof.env)"
echo "deployed $SHA ($REF)"
"$HERE/smoke-remote.sh" "https://$HOST"
