#!/usr/bin/env bash
# ProductPilot AI — one-shot setup for a fresh Ubuntu 22.04 / 24.04 server.
#
#   sudo bash deploy/setup.sh
#
# It installs Node 24 and Caddy, clones this repository into /opt/productpilot,
# keeps data on /var/lib/productpilot, makes a systemd service, and puts HTTPS
# in front with a free sslip.io name.
#
# Optional: APP_HOST=studio.example.com to use your own name,
#           REPO_URL=... BRANCH=... to use another copy of the code.
set -euo pipefail

APP_DIR=/opt/productpilot
DATA_ROOT=/var/lib/productpilot
SERVICE_USER=productpilot
REPO_URL="${REPO_URL:-https://github.com/Snehpandya6300/productpilot-ai.git}"
BRANCH="${BRANCH:-main}"

step() { printf '\n\033[1m==> %s\033[0m\n' "$1"; }
fail() { printf '\n\033[31mError: %s\033[0m\n' "$1" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || fail "Run this with sudo."

step "Installing base packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl ca-certificates gnupg git ufw

step "Installing Node.js 24"
if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi
node --version

step "Installing Caddy (free HTTPS certificate)"
if ! command -v caddy >/dev/null 2>&1; then
  apt-get install -y debian-keyring debian-archive-keyring apt-transport-https
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
    | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
    > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

step "Creating the service user and folders"
id -u "$SERVICE_USER" >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin "$SERVICE_USER"
mkdir -p "$DATA_ROOT/data" "$DATA_ROOT/storage"
chown -R "$SERVICE_USER:$SERVICE_USER" "$DATA_ROOT"

step "Getting the code"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch --quiet origin "$BRANCH"
  git -C "$APP_DIR" reset --hard --quiet "origin/$BRANCH"
else
  git clone --quiet --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
fi
chown -R "$SERVICE_USER:$SERVICE_USER" "$APP_DIR"

step "Installing dependencies (about a minute)"
sudo -u "$SERVICE_USER" bash -c "cd '$APP_DIR' && npm ci --omit=dev --no-audit --no-fund"

step "Writing the settings file"
ENV_FILE="$APP_DIR/.env"
ADMIN_PASSWORD=""
if [ -f "$ENV_FILE" ]; then
  ADMIN_PASSWORD="$(grep -m1 '^ADMIN_PASSWORD=' "$ENV_FILE" | cut -d= -f2- || true)"
fi
if [ -z "$ADMIN_PASSWORD" ]; then
  ADMIN_PASSWORD="$(node -e "console.log(require('crypto').randomBytes(9).toString('base64url'))")"
fi
cat > "$ENV_FILE" <<ENV
PORT=3000
HOST=127.0.0.1
NODE_ENV=production
DATA_DIR=$DATA_ROOT/data
STORAGE_ROOT=$DATA_ROOT/storage
MAX_UPLOAD_MB=20
ADMIN_PASSWORD=$ADMIN_PASSWORD
IMAGE_PROVIDER=openai
IMAGE_BASE_URL=https://api.openai.com/v1
OPENAI_IMAGE_MODEL=gpt-image-2.6-sunburst
IMAGE_API_KEY=
CLOUDFLARE_ACCOUNT_ID=
CLOUDFLARE_API_TOKEN=
ASSISTANT_BASE_URL=
ASSISTANT_MODEL=
ASSISTANT_API_KEY=
ENV
chown "$SERVICE_USER:$SERVICE_USER" "$ENV_FILE"
chmod 600 "$ENV_FILE"

step "Creating the service"
cat > /etc/systemd/system/productpilot.service <<UNIT
[Unit]
Description=ProductPilot AI studio
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$SERVICE_USER
Group=$SERVICE_USER
WorkingDirectory=$APP_DIR
Environment=NODE_ENV=production
ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning src/server.js
Restart=always
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
UMask=0077

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now productpilot
sleep 3
systemctl is-active --quiet productpilot || fail "The service did not start. Run: journalctl -u productpilot -n 50"

step "Finding this machine's public address"
IP="$(curl -fsS --max-time 10 https://api.ipify.org || true)"
[ -n "$IP" ] || fail "Could not read the public IP. Run again with APP_HOST=your.host.example"
APP_HOST="${APP_HOST:-${IP//./-}.sslip.io}"

step "Putting HTTPS in front"
cat > /etc/caddy/Caddyfile <<CADDY
$APP_HOST {
	encode zstd gzip
	reverse_proxy 127.0.0.1:3000
}
CADDY
systemctl restart caddy

step "Opening the firewall"
ufw allow OpenSSH >/dev/null 2>&1 || true
ufw allow 80/tcp >/dev/null 2>&1 || true
ufw allow 443/tcp >/dev/null 2>&1 || true
ufw --force enable >/dev/null 2>&1 || true
# Oracle images keep their own iptables rules that block 80 and 443.
for port in 80 443; do
  iptables -C INPUT -p tcp --dport "$port" -j ACCEPT 2>/dev/null \
    || iptables -I INPUT 6 -m state --state NEW -p tcp --dport "$port" -j ACCEPT \
    || true
done
if command -v netfilter-persistent >/dev/null 2>&1; then netfilter-persistent save >/dev/null 2>&1 || true; fi

step "Checking the app"
code=""
for i in $(seq 1 20); do
  code="$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/api/health || true)"
  [ "$code" = "200" ] && break
  sleep 2
done
[ "$code" = "200" ] || fail "The app answers $code. Run: journalctl -u productpilot -n 50"

printf '\n\033[1mReady.\033[0m\n\n'
printf '  Studio       https://%s\n' "$APP_HOST"
printf '  Admin pass   %s\n' "$ADMIN_PASSWORD"
printf '  Code         %s\n' "$APP_DIR"
printf '  Data         %s\n' "$DATA_ROOT"
printf '\n  Open the link, go to Settings, type the admin password, then paste your\n'
printf '  image provider key, or switch to Cloudflare and paste the token.\n\n'
printf '  To update later: sudo bash %s/deploy/setup.sh   (keeps the data)\n\n' "$APP_DIR"
