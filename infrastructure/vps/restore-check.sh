#!/usr/bin/env bash
# Vérifie une sauvegarde en la restaurant dans une base jetable (jamais dans la base « fako »).
# Échoue si la base cible existe déjà. À lancer en root :
#
#   bash restore-check.sh /var/backups/fako/fako-db-AAAAMMJJTHHMMSSZ.dump
set -euo pipefail
BACKUP="${1:?Usage : restore-check.sh <sauvegarde.dump> [base_cible]}"
TARGET_DB="${2:-fako_restore_check}"
[ -s "$BACKUP" ] || { echo "Sauvegarde absente ou vide : $BACKUP" >&2; exit 1; }
LOG() { printf '%s [fako-restore-check] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1"; }

LOG "création de la base jetable ${TARGET_DB}"
sudo -u postgres createdb -O fako "$TARGET_DB"
LOG "restauration de ${BACKUP}"
sudo -u postgres pg_restore --dbname="$TARGET_DB" --no-owner --exit-on-error --single-transaction < "$BACKUP"
LOG "nombre de lignes :"
sudo -u postgres psql -d "$TARGET_DB" -c "SELECT 'Project' AS table, count(*) FROM \"Project\" UNION ALL SELECT 'Program', count(*) FROM \"Program\" UNION ALL SELECT 'Video', count(*) FROM \"Video\" UNION ALL SELECT 'SocialPublication', count(*) FROM \"SocialPublication\";"
LOG "à supprimer après vérification : sudo -u postgres dropdb ${TARGET_DB}"
