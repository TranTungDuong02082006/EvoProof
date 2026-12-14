#!/usr/bin/env bash
# Provision an Ubuntu 24.04 VM as the EvoProof runner host (OPS-1 / D1–D6).
# Idempotent: safe to re-run. Run as root ON THE HOST from a checkout of this repo:
#
#   sudo EVO_REMOTE_HOST=runner.example.com ops/scripts/provision-runner-host.sh
#
# Installs: Docker Engine, gVisor (runsc runtime), Node.js 24, Caddy, ufw rules,
# the `evoproof` service user, directories, env template and systemd unit.
# It does NOT deploy app code — use ops/scripts/deploy-remote.sh for that.
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
EVO_REMOTE_HOST="${EVO_REMOTE_HOST:-}"
SSH_ALLOW_FROM="${SSH_ALLOW_FROM:-any}"   # e.g. 203.0.113.0/24 to restrict SSH

log() { printf '\n==> %s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "run as root (sudo)"
. /etc/os-release
[[ "${ID:-}" == "ubuntu" ]] || die "expected Ubuntu, found ${ID:-unknown}"
[[ -n "$EVO_REMOTE_HOST" ]] || die "set EVO_REMOTE_HOST (domain or <ip-with-dashes>.sslip.io)"

export DEBIAN_FRONTEND=noninteractive
ARCH="$(dpkg --print-architecture)"

log "Base packages"
apt-get update -y
apt-get install -y ca-certificates curl gnupg ufw jq git debian-keyring debian-archive-keyring apt-transport-https
install -m 0755 -d /etc/apt/keyrings

log "Docker Engine (official repository)"
if [[ ! -f /etc/apt/keyrings/docker.asc ]]; then
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
fi
echo "deb [arch=${ARCH} signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
  > /etc/apt/sources.list.d/docker.list

log "gVisor (runsc)"
if [[ ! -f /usr/share/keyrings/gvisor-archive-keyring.gpg ]]; then
  curl -fsSL https://gvisor.dev/archive.key | gpg --dearmor -o /usr/share/keyrings/gvisor-archive-keyring.gpg
fi
echo "deb [arch=${ARCH} signed-by=/usr/share/keyrings/gvisor-archive-keyring.gpg] https://storage.googleapis.com/gvisor/releases release main" \
  > /etc/apt/sources.list.d/gvisor.list

log "Node.js 24 (NodeSource)"
if [[ ! -f /etc/apt/keyrings/nodesource.gpg ]]; then
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg
fi
echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_24.x nodistro main" \
  > /etc/apt/sources.list.d/nodesource.list

log "Caddy (official repository)"
if [[ ! -f /usr/share/keyrings/caddy-stable-archive-keyring.gpg ]]; then
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
fi
curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list

apt-get update -y
apt-get install -y docker-ce docker-ce-cli containerd.io runsc nodejs caddy

log "Register runsc with Docker"
runsc install            # adds the "runsc" runtime to /etc/docker/daemon.json
systemctl restart docker
docker info --format '{{json .Runtimes}}' | grep -q '"runsc"' || die "runsc runtime not registered with Docker"

node_major="$(node -p 'process.versions.node.split(".")[0]')"
[[ "$node_major" -ge 24 ]] || die "Node.js 24+ required, found $(node -v)"

log "Service user and directories"
id -u evoproof >/dev/null 2>&1 || useradd --system --home-dir /var/lib/evoproof --shell /usr/sbin/nologin evoproof
# Docker group membership is root-equivalent; accepted for the MVP host, which runs nothing else.
usermod -aG docker evoproof
install -d -m 0755 -o root -g root /opt/evoproof
install -d -m 0750 -o evoproof -g evoproof /var/lib/evoproof /var/lib/evoproof/jobs /var/lib/evoproof/.docker
# Snapshots must be traversable by the Docker daemon; verify.js chmods each one to 0755.
install -d -m 0755 -o evoproof -g evoproof /var/lib/evoproof/snapshots
install -d -m 0750 -o root -g evoproof /etc/evoproof
if [[ ! -f /etc/evoproof/remote.env ]]; then
  install -m 0640 -o root -g evoproof "$REPO_DIR/ops/env/remote.env.example" /etc/evoproof/remote.env
  echo "created /etc/evoproof/remote.env from template — fill EVO_FORGE_APP_ID and EVO_VERIFIER_IMAGE"
fi

log "systemd unit"
install -m 0644 "$REPO_DIR/ops/systemd/evoproof-remote.service" /etc/systemd/system/evoproof-remote.service
systemctl daemon-reload
systemctl enable evoproof-remote.service >/dev/null

log "Caddy"
install -d -m 0755 /var/log/caddy
chown caddy:caddy /var/log/caddy
install -m 0644 "$REPO_DIR/ops/caddy/Caddyfile" /etc/caddy/Caddyfile
printf 'EVO_REMOTE_HOST=%s\n' "$EVO_REMOTE_HOST" > /etc/caddy/evoproof.env
install -d -m 0755 /etc/systemd/system/caddy.service.d
cat > /etc/systemd/system/caddy.service.d/evoproof.conf <<'EOF'
[Service]
EnvironmentFile=/etc/caddy/evoproof.env
EOF
systemctl daemon-reload
EVO_REMOTE_HOST="$EVO_REMOTE_HOST" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
systemctl restart caddy

log "Firewall (ufw)"
ufw default deny incoming
ufw default allow outgoing
if [[ "$SSH_ALLOW_FROM" == "any" ]]; then ufw allow 22/tcp; else ufw allow from "$SSH_ALLOW_FROM" to any port 22 proto tcp; fi
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

log "Done"
cat <<EOF
Next steps:
  1. ops/scripts/pin-verifier-image.sh            -> put EVO_VERIFIER_IMAGE in /etc/evoproof/remote.env
  2. set EVO_FORGE_APP_ID in /etc/evoproof/remote.env (same value as forge deploy)
  3. ops/scripts/check-sandbox.sh "\$EVO_VERIFIER_IMAGE"   -> isolation evidence
  4. ops/scripts/deploy-remote.sh <git-ref>      -> install code, start service, smoke test
EOF
