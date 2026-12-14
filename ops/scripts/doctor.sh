#!/usr/bin/env bash
# Check a developer machine (or the runner host with --runner) for EvoProof prerequisites.
# Works with macOS bash 3.2 and Linux.
#
#   ops/scripts/doctor.sh            # laptop: Node 24, npm, git, Forge CLI, Docker
#   ops/scripts/doctor.sh --runner   # runner host: also Docker runsc runtime, Caddy, service
set -uo pipefail

MODE="${1:-local}"
FAIL=0
ok()   { echo "  ok    $*"; }
warn() { echo "  warn  $*"; }
bad()  { echo "  FAIL  $*"; FAIL=1; }
has()  { command -v "$1" >/dev/null 2>&1; }

echo "EvoProof doctor ($MODE)"

if has node; then
  major="$(node -p 'process.versions.node.split(".")[0]')"
  if [ "$major" -ge 24 ]; then ok "node $(node -v)"; else bad "node $(node -v) — need 24+ (backend and Forge runtime are nodejs24.x)"; fi
else bad "node not found — install Node.js 24"; fi

has npm && ok "npm $(npm -v)" || bad "npm not found"

if has git; then
  gv="$(git --version | awk '{print $3}')"
  ok "git $gv"
  case "$gv" in 1.*|2.[0-9].*|2.[0-2][0-9].*|2.3[0-7].*) warn "git < 2.38: ops/scripts/merge-check.sh needs merge-tree --write-tree";; esac
else bad "git not found"; fi

if has forge; then ok "forge CLI $(forge --version 2>/dev/null | head -n1)"
else warn "forge CLI not found — npm install -g @forge/cli (needed to deploy, tunnel or lint)"; fi

if has docker && docker info >/dev/null 2>&1; then
  ok "docker $(docker version --format '{{.Server.Version}}' 2>/dev/null)"
  if docker info --format '{{json .Runtimes}}' 2>/dev/null | grep -q '"runsc"'; then ok "runsc runtime registered"
  elif [ "$MODE" = "--runner" ]; then bad "runsc runtime missing — run provision-runner-host.sh"
  else warn "no runsc runtime — fine locally; full sandbox runs only on the Linux runner host"; fi
else
  if [ "$MODE" = "--runner" ]; then bad "docker not running"; else warn "docker not running — only needed for postgres.local.yml or sandbox checks"; fi
fi

if [ "$MODE" = "--runner" ]; then
  has caddy && ok "caddy $(caddy version | awk '{print $1}')" || bad "caddy not found"
  [ -r /etc/evoproof/remote.env ] && ok "/etc/evoproof/remote.env readable" || bad "/etc/evoproof/remote.env missing or unreadable"
  systemctl is-enabled evoproof-remote.service >/dev/null 2>&1 && ok "evoproof-remote enabled ($(systemctl is-active evoproof-remote.service))" \
    || bad "evoproof-remote.service not installed"
fi

repo="$(cd "$(dirname "$0")/../.." && pwd)"
if [ -f "$repo/ops/env/forge.env" ]; then ok "ops/env/forge.env present"
else warn "ops/env/forge.env missing — copy ops/env/forge.env.example before forge deploy"; fi

[ $FAIL -eq 0 ] && echo "doctor: ready" || echo "doctor: fix the FAIL items above"
exit $FAIL
