#!/usr/bin/env bash
# Installation du serveur Fako Video Studio sur Ubuntu 24.04, sans Docker.
# À lancer en root, une seule fois (relançable sans risque : chaque étape vérifie ce qui existe déjà).
#
#   bash install.sh
#
# Ce script installe les paquets système, crée l'utilisateur « fako », la base PostgreSQL, les
# dossiers de données, le fichier de configuration /etc/fako/fako.env (secrets générés ici, jamais
# affichés), les services systemd et le site Nginx. Il ne récupère pas le code : voir deploy.sh.
set -euo pipefail

[ "$(id -u)" -eq 0 ] || { echo "À lancer en root." >&2; exit 1; }
. /etc/os-release
[ "${VERSION_ID:-}" = "24.04" ] || echo "Attention : prévu pour Ubuntu 24.04 (détecté : ${VERSION_ID:-inconnu})."

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
DOMAIN="${FAKO_DOMAIN:-fako-video-studio.com}"
APP_USER=fako
APP_HOME=/opt/fako
APP_DIR=$APP_HOME/app
DATA_DIR=/var/lib/fako
BACKUP_DIR=/var/backups/fako
ENV_FILE=/etc/fako/fako.env
LOG() { printf '\n==> %s\n' "$1"; }
hex() { openssl rand -hex "$1"; }

LOG "Paquets système"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q ca-certificates curl gnupg git openssl ufw nginx certbot python3-certbot-nginx \
    postgresql postgresql-contrib build-essential \
    fonts-dejavu fonts-liberation fonts-noto-core fonts-noto-color-emoji \
    libnss3 libdbus-1-3 libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 libdrm2 libgbm1 libasound2t64 \
    libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libpango-1.0-0 libcairo2

LOG "Node.js 22"
if ! command -v node >/dev/null || ! node -v | grep -q '^v22\.'; then
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
    apt-get install -y -q nodejs
fi
node -v

LOG "Utilisateur ${APP_USER} et dossiers"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --create-home --home-dir "$APP_HOME" --shell /bin/bash "$APP_USER"
install -d -o "$APP_USER" -g "$APP_USER" -m 750 "$APP_HOME" "$DATA_DIR" \
    "$DATA_DIR/storage" "$DATA_DIR/storage/audio" "$DATA_DIR/storage/audio-cache" "$DATA_DIR/storage/quiz-videos" \
    "$DATA_DIR/storage/rijpermis-images" "$DATA_DIR/remotion-public"
install -d -o "$APP_USER" -g "$APP_USER" -m 700 "$BACKUP_DIR" "$APP_HOME/.ssh"
install -d -o root -g "$APP_USER" -m 750 /etc/fako

LOG "PostgreSQL"
systemctl enable --now postgresql
DB_PASSWORD=""
if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='fako'" | grep -q 1; then
    DB_PASSWORD="$(hex 24)"
    sudo -u postgres psql -q -c "CREATE ROLE fako LOGIN PASSWORD '${DB_PASSWORD}'"
fi
sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='fako'" | grep -q 1 || sudo -u postgres createdb -O fako fako

LOG "Configuration ${ENV_FILE}"
if [ ! -f "$ENV_FILE" ]; then
    [ -n "$DB_PASSWORD" ] || { echo "Le rôle PostgreSQL « fako » existe déjà mais ${ENV_FILE} est absent : redéfinissez son mot de passe (ALTER ROLE) et créez le fichier à la main." >&2; exit 1; }
    sed -e "s|__DB_PASSWORD__|${DB_PASSWORD}|" \
        -e "s|__API_TOKEN__|$(hex 32)|" \
        -e "s|__SESSION_KEY__|$(hex 32)|" \
        -e "s|__SOCIAL_KEY__|$(hex 32)|" \
        -e "s|__DOMAIN__|${DOMAIN}|g" \
        "$SCRIPT_DIR/fako.env.example" > "$ENV_FILE"
    chown root:"$APP_USER" "$ENV_FILE"
    chmod 640 "$ENV_FILE"
    echo "Créé (secrets générés, non affichés)."
else
    echo "Déjà présent : non modifié."
fi

LOG "Services systemd"
install -m 644 "$SCRIPT_DIR"/systemd/*.service "$SCRIPT_DIR"/systemd/*.timer "$SCRIPT_DIR"/systemd/fako.target /etc/systemd/system/
systemctl daemon-reload
systemctl enable fako.target fako-api fako-web fako-worker fako-scheduler fako-publisher
systemctl enable --now fako-backup.timer fako-monitor.timer
# Le nettoyage des vieilles vidéos reste à activer à la main, après un essai à blanc (voir README).

LOG "Nginx"
sed "s|__DOMAIN__|${DOMAIN}|g" "$SCRIPT_DIR/nginx/fako-video-studio.conf" > /etc/nginx/sites-available/fako-video-studio.conf
ln -sf /etc/nginx/sites-available/fako-video-studio.conf /etc/nginx/sites-enabled/fako-video-studio.conf
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable --now nginx
systemctl reload nginx

LOG "Pare-feu"
ufw allow OpenSSH >/dev/null
ufw allow 'Nginx Full' >/dev/null
ufw --force enable >/dev/null
ufw status | head -5

LOG "Installation terminée"
cat <<NEXT
Étapes suivantes (voir infrastructure/vps/README.md) :
  1. Premier déploiement :      bash ${APP_DIR}/infrastructure/vps/deploy.sh
  2. Mot de passe de l'admin :  bash ${APP_DIR}/infrastructure/vps/set-admin-password.sh
  3. HTTPS :                    certbot --nginx -d ${DOMAIN} -d www.${DOMAIN} --redirect
NEXT
