#!/usr/bin/env bash
# Définit (ou change) le mot de passe de l'admin. À lancer en root après le premier déploiement.
# Le mot de passe est saisi sans être affiché ; seul son hachage (scrypt) est enregistré.
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "À lancer en root." >&2; exit 1; }
ENV_FILE=/etc/fako/fako.env
read -rsp "Nouveau mot de passe de l'admin (12 caractères minimum) : " PASSWORD; echo
read -rsp "Confirmez : " CONFIRM; echo
[ "$PASSWORD" = "$CONFIRM" ] || { echo "Les deux saisies diffèrent." >&2; exit 1; }
HASH="$(cd /opt/fako/app && sudo -u fako node apps/web/dist/hash-password.js "$PASSWORD")"
[[ "$HASH" =~ ^scrypt:[0-9a-f]+:[0-9a-f]+$ ]] || { echo "Échec du hachage." >&2; exit 1; }
sed -i "s|^ADMIN_PASSWORD_HASH=.*|ADMIN_PASSWORD_HASH=${HASH}|" "$ENV_FILE"
systemctl restart fako-web
echo "Mot de passe enregistré, admin redémarrée."
