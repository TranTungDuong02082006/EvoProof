#!/usr/bin/env bash
# Smoke-test a deployed EvoProof remote from anywhere (laptop, CI, the host itself).
#
#   ops/scripts/smoke-remote.sh https://runner.example.com
#
# Expectations come from backend/server.js and the Caddy public route allowlist:
#   GET  /healthz                 -> 200
#   POST /v1/pull     (no token)  -> 401 unauthenticated
#   POST /v1/jobs     (no token)  -> 401 unauthenticated
#   GET  /v1/jobs/<64 hex> (no token) -> 401 unauthenticated
#   GET  /other path              -> 404 (Caddy only exposes the remote interface)
# It never sends a real Forge token, so it is safe to run against production.
set -euo pipefail

URL="${1:?usage: $0 https://host}"
URL="${URL%/}"
PASS=0; FAIL=0

check() { # name expected_status method path [body]
  local name=$1 want=$2 method=$3 path=$4 body=${5:-}
  local args=(-s -o /dev/null -w '%{http_code} %{time_total}' -X "$method" --max-time 10)
  [[ -n "$body" ]] && args+=(-H 'Content-Type: application/json' --data "$body")
  local out code secs
  out="$(curl "${args[@]}" "$URL$path" || echo "000 0")"
  code=${out%% *}; secs=${out#* }
  if [[ "$code" == "$want" ]]; then
    echo "PASS  $name -> $code (${secs}s)"; PASS=$((PASS+1))
  else
    echo "FAIL  $name -> $code, expected $want (${secs}s)"; FAIL=$((FAIL+1))
  fi
}

[[ "$URL" == https://* ]] || echo "WARN  $URL is not HTTPS; Forge Remote requires HTTPS"

check "health"                   200 GET  /healthz
check "pull without token"       401 POST /v1/pull '{}'
check "submit without token"     401 POST /v1/jobs '{}'
FAKE_JOB=0000000000000000000000000000000000000000000000000000000000000000  # route needs 64 hex chars
check "status without token"     401 GET  "/v1/jobs/$FAKE_JOB"
check "result without token"     401 GET  "/v1/jobs/$FAKE_JOB/result"
check "unexposed path"           404 GET  /admin

if [[ "$URL" == https://* ]]; then
  host="${URL#https://}"; host="${host%%/*}"
  expiry="$(echo | openssl s_client -servername "$host" -connect "$host:443" 2>/dev/null \
            | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2 || true)"
  [[ -n "$expiry" ]] && echo "INFO  TLS certificate valid until $expiry"
fi

echo "result: $PASS passed, $FAIL failed"
[[ $FAIL -eq 0 ]]
