#!/usr/bin/env bash
# Déploie (ou met à jour) Fako Video Studio sur le serveur. À lancer en root :
#
#   bash deploy.sh [branche]
#
# Premier lancement : clone le dépôt dans /opt/fako/app (clé de déploiement GitHub de l'utilisateur
# fako, voir README). Ensuite : récupère la dernière version de la branche, installe les dépendances,
# compile, applique les migrations de la base, met à jour la configuration de départ (sans jamais
# écraser un réglage existant), puis redémarre les services et vérifie qu'ils répondent.
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "À lancer en root." >&2; exit 1; }

REPO="${FAKO_REPO:-git@github.com:fako10/fako-video-studio.git}"
BRANCH="${1:-}"
APP_DIR=/opt/fako/app
SERVICES="fako-api fako-web fako-worker fako-scheduler fako-publisher"
LOG() { printf '\n==> %s\n' "$1"; }
as_fako() { sudo -u fako -H bash -c "set -euo pipefail; set -a; . /etc/fako/fako.env; set +a; cd $APP_DIR; $1"; }

[ -f /etc/fako/fako.env ] || { echo "/etc/fako/fako.env absent : lancez d'abord install.sh." >&2; exit 1; }

LOG "Code source"
sudo -u fako -H bash -c 'mkdir -p ~/.ssh && chmod 700 ~/.ssh && (grep -q "^github.com " ~/.ssh/known_hosts 2>/dev/null || ssh-keyscan -t ed25519 github.com >> ~/.ssh/known_hosts 2>/dev/null)'
if [ ! -d "$APP_DIR/.git" ]; then
    sudo -u fako -H git clone ${BRANCH:+--branch "$BRANCH"} "$REPO" "$APP_DIR"
else
    sudo -u fako -H git -C "$APP_DIR" fetch --prune origin
    [ -n "$BRANCH" ] && sudo -u fako -H git -C "$APP_DIR" checkout "$BRANCH"
    sudo -u fako -H git -C "$APP_DIR" pull --ff-only
fi
sudo -u fako -H git -C "$APP_DIR" log --oneline -1

LOG "Dépendances et compilation"
as_fako "npm ci --include=dev --no-audit --no-fund && npm run build"

LOG "Navigateur de rendu (Remotion)"
# Téléchargé dans /opt/fako/app/node_modules/.remotion : c'est là que le worker (dossier de travail
# /opt/fako/app) le cherche.
as_fako "npx remotion browser ensure"

LOG "Base de données : migrations et configuration de départ"
as_fako "npx prisma migrate deploy --schema apps/api/prisma/schema.prisma && npm run db:seed --workspace=@fako/api"

LOG "Redémarrage des services"
systemctl daemon-reload
# L'admin ne peut pas démarrer sans mot de passe : premier déploiement -> set-admin-password.sh.
if ! grep -q '^ADMIN_PASSWORD_HASH=scrypt:' /etc/fako/fako.env; then
    echo "  Mot de passe de l'admin non défini : l'admin ne démarrera qu'après set-admin-password.sh."
    systemctl stop fako-web || true
    SERVICES="${SERVICES/fako-web /}"
    NO_ADMIN=1
fi
systemctl restart $SERVICES

LOG "Vérifications"
sleep 5
failed=0
set -a; . /etc/fako/fako.env; set +a
# Le planificateur et le publicateur s'arrêtent d'eux-mêmes quand ils sont désactivés dans fako.env.
[ "${SCHEDULER_ENABLED:-false}" = true ] || SERVICES="${SERVICES/fako-scheduler/}"
[ "${SOCIAL_PUBLISHING_ENABLED:-false}" = true ] || SERVICES="${SERVICES/fako-publisher/}"
for service in $SERVICES; do
    state="$(systemctl is-active "$service" || true)"
    printf '  %-16s %s\n' "$service" "$state"
    [ "$state" = active ] || failed=1
done
curl -fsS http://127.0.0.1:3000/health >/dev/null && echo "  API             répond" || { echo "  API             NE RÉPOND PAS"; failed=1; }
if [ -z "${NO_ADMIN:-}" ]; then
    curl -fsS -o /dev/null http://127.0.0.1:3100/login && echo "  Admin           répond" || { echo "  Admin           NE RÉPOND PAS"; failed=1; }
else
    echo "  Admin           à démarrer : bash $APP_DIR/infrastructure/vps/set-admin-password.sh"
fi
if [ "$failed" -ne 0 ]; then
    echo; echo "Un service pose problème. Journaux : journalctl -u <service> -n 50 --no-pager" >&2
    exit 1
fi
echo; echo "Déploiement terminé."
