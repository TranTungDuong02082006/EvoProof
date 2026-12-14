#!/usr/bin/env bash
# Pull the verifier base image, resolve its immutable digest, confirm Node 24+,
# and print the EVO_VERIFIER_IMAGE line for /etc/evoproof/remote.env.
# backend/sandbox.js requires `name@sha256:<64 hex>` and runs with --pull=never,
# so the image must be pulled on the runner host before the remote starts.
#
#   ops/scripts/pin-verifier-image.sh            # node:24-slim
#   ops/scripts/pin-verifier-image.sh node:24.11-slim
set -euo pipefail

SOURCE="${1:-node:24-slim}"

docker pull "$SOURCE" >/dev/null
PINNED="$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$SOURCE" | head -n1)"
[[ "$PINNED" =~ ^[a-zA-Z0-9./:_-]+@sha256:[a-f0-9]{64}$ ]] || {
  echo "error: could not resolve a digest for $SOURCE (got '$PINNED')" >&2; exit 1; }

NODE_VERSION="$(docker run --rm --pull=never --network=none --entrypoint=node "$PINNED" -p 'process.versions.node')"
[[ "${NODE_VERSION%%.*}" -ge 24 ]] || { echo "error: $PINNED has Node $NODE_VERSION, need 24+" >&2; exit 1; }

echo "# $SOURCE resolved $(date -u +%Y-%m-%dT%H:%M:%SZ), Node $NODE_VERSION" >&2
echo "EVO_VERIFIER_IMAGE=$PINNED"
