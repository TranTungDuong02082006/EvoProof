#!/usr/bin/env bash
# Isolation acceptance for the verifier sandbox (OPS-1 runner choice, OPS-2 evidence).
# Uses the SAME docker flags as backend/sandbox.js on ai-backend, so a pass here is
# evidence about the real sandbox. Run on the runner host as a docker-group user:
#
#   ops/scripts/check-sandbox.sh "$EVO_VERIFIER_IMAGE"
#
# Checks: gVisor runtime, no network, read-only root, read-only snapshot mount,
# unprivileged uid, memory cap, timeout cleanup leaves no container behind.
set -euo pipefail

IMAGE="${1:-${EVO_VERIFIER_IMAGE:-}}"
[[ "$IMAGE" =~ ^[a-zA-Z0-9./:_-]+@sha256:[a-f0-9]{64}$ ]] || {
  echo "usage: $0 <image@sha256:digest>  (see pin-verifier-image.sh)" >&2; exit 2; }

PASS=0; FAIL=0
ok()   { echo "PASS  $*"; PASS=$((PASS+1)); }
bad()  { echo "FAIL  $*"; FAIL=$((FAIL+1)); }

SNAP="$(mktemp -d "${TMPDIR:-/tmp}/evoproof-check-XXXXXX")"
chmod 0755 "$SNAP"
echo 'export const marker = 1;' > "$SNAP/marker.ts"
chmod 0644 "$SNAP/marker.ts"
NAME="evoproof-check-$$"
cleanup() { docker rm -f "$NAME" "$NAME-timeout" >/dev/null 2>&1 || true; rm -rf "$SNAP"; }
trap cleanup EXIT

# Flags copied from backend/sandbox.js (keep in sync).
FLAGS=(--pull=never --runtime=runsc --network=none --read-only --cap-drop=ALL
       --security-opt=no-new-privileges=true --memory=128m --cpus=1 --pids-limit=32
       --user=65534:65534 --mount "type=bind,src=$SNAP,dst=/snapshot,readonly")

PROBE=$(cat <<'JS'
const fs = require('node:fs'), os = require('node:os');
const r = {};
r.uid = process.getuid();
r.interfaces = Object.keys(os.networkInterfaces()).filter(n => n !== 'lo');
try { fs.writeFileSync('/probe-write', 'x'); r.rootWritable = true; } catch { r.rootWritable = false; }
try { fs.writeFileSync('/snapshot/probe-write', 'x'); r.snapshotWritable = true; } catch { r.snapshotWritable = false; }
r.snapshotReadable = fs.existsSync('/snapshot/marker.ts');
r.kernel = fs.readFileSync('/proc/version', 'utf8').trim();
fetch('https://1.1.1.1', { signal: AbortSignal.timeout(3000) })
  .then(() => { r.egress = true; }, () => { r.egress = false; })
  .finally(() => console.log(JSON.stringify(r)));
JS
)

# Run without --rm so the runtime can be inspected, then remove.
docker create --name "$NAME" "${FLAGS[@]}" --entrypoint=node "$IMAGE" -e "$PROBE" >/dev/null
RUNTIME="$(docker inspect --format '{{.HostConfig.Runtime}}' "$NAME")"
OUT="$(docker start -a "$NAME")"
docker rm -f "$NAME" >/dev/null
echo "probe output: $OUT"

[[ "$RUNTIME" == "runsc" ]] && ok "runtime is gVisor (runsc)" || bad "runtime is '$RUNTIME', expected runsc"

field() { node -e "const r=JSON.parse(process.argv[1]); console.log(JSON.stringify(r[process.argv[2]]))" "$OUT" "$1"; }
[[ "$(field uid)" == "65534" ]]            && ok "runs as uid 65534"            || bad "uid is $(field uid)"
[[ "$(field interfaces)" == "[]" ]]        && ok "no network interfaces"         || bad "interfaces: $(field interfaces)"
[[ "$(field egress)" == "false" ]]         && ok "outbound network blocked"      || bad "outbound network reachable"
[[ "$(field rootWritable)" == "false" ]]   && ok "root filesystem read-only"     || bad "root filesystem writable"
[[ "$(field snapshotWritable)" == "false" ]] && ok "snapshot mount read-only"    || bad "snapshot mount writable"
[[ "$(field snapshotReadable)" == "true" ]] && ok "snapshot readable by uid 65534" || bad "snapshot not readable (check TMPDIR permissions)"

# Memory cap: allocating well over 128 MB must kill the process.
if docker run --rm "${FLAGS[@]}" --entrypoint=node "$IMAGE" \
     -e 'const a=[]; for (let i=0;i<64;i++) a.push(Buffer.alloc(8*1024*1024,1)); console.log("survived")' \
     >/dev/null 2>&1; then
  bad "512 MB allocation survived the 128 MB limit"
else
  ok "memory limit enforced"
fi

# Timeout cleanup, mirroring sandbox.js: client timeout, then docker rm -f by name.
docker create --name "$NAME-timeout" "${FLAGS[@]}" --entrypoint=node "$IMAGE" -e 'setTimeout(()=>{},60000)' >/dev/null
docker start "$NAME-timeout" >/dev/null
sleep 2
docker rm -f "$NAME-timeout" >/dev/null 2>&1 || true
if docker ps -a --format '{{.Names}}' | grep -qx "$NAME-timeout"; then
  bad "timed-out container still present"
else
  ok "timed-out container removed"
fi

echo
echo "image: $IMAGE"
echo "host:  $(uname -sr) · docker $(docker version --format '{{.Server.Version}}') · $(runsc --version 2>/dev/null | head -n1)"
echo "result: $PASS passed, $FAIL failed"
[[ $FAIL -eq 0 ]]
