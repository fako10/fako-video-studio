#!/usr/bin/env bash
# Supervision (toutes les 5 minutes via fako-monitor.timer) : services actifs, vidéos et publications
# en échec, espace disque. Sort avec le code 1 dès qu'un point mérite une revue (visible dans
# « systemctl --failed » et « journalctl -u fako-monitor »). N'envoie aucune notification lui-même.
set -euo pipefail

DB_URL="${DATABASE_URL%%\?*}"
DISK_WARN_PERCENT="${FAKO_DISK_WARN_PERCENT:-80}"
problems=0
count() { psql "$DB_URL" --tuples-only --no-align --command="$1" | tr -d '[:space:]'; }
check() { # libellé, valeur
    echo "$1 : $2"
    [ "$2" -gt 0 ] && problems=1 || true
}

echo "=== Fako Video Studio — supervision $(date -u +%Y-%m-%dT%H:%M:%SZ) ==="

echo "--- Services ---"
services="fako-api fako-web fako-worker"
# Ces deux-là s'arrêtent d'eux-mêmes quand ils sont désactivés : on ne les surveille que s'ils sont activés.
[ "${SCHEDULER_ENABLED:-false}" = true ] && services="$services fako-scheduler"
[ "${SOCIAL_PUBLISHING_ENABLED:-false}" = true ] && services="$services fako-publisher"
for service in $services; do
    state="$(systemctl is-active "$service" || true)"
    echo "$service : $state"
    [ "$state" = active ] || problems=1
done

echo "--- Base de données ---"
check "Vidéos en échec (dernières 24 h)" "$(count "SELECT COUNT(*) FROM \"Video\" WHERE status = 'FAILED' AND \"updatedAt\" > now() - interval '24 hours';")"
check "Créneaux en échec (dernières 24 h)" "$(count "SELECT COUNT(*) FROM \"ScheduledSlot\" WHERE status = 'FAILED' AND \"createdAt\" > now() - interval '24 hours';")"
check "Publications bloquées" "$(count "SELECT COUNT(*) FROM \"SocialPublication\" WHERE status = 'BLOCKED';")"
check "Publications au résultat inconnu (décision humaine requise)" "$(count "SELECT COUNT(*) FROM \"SocialPublication\" WHERE status = 'OUTCOME_UNKNOWN';")"
echo "Vidéos à valider : $(count "SELECT COUNT(*) FROM \"Video\" WHERE status = 'WAITING_APPROVAL';")"

echo "--- Espace disque ---"
usage="$(df --output=pcent "${FAKO_DATA_DIR:-/var/lib/fako}" | tail -1 | tr -dc '0-9')"
echo "${FAKO_DATA_DIR:-/var/lib/fako} : ${usage}% utilisé"
[ "${usage:-0}" -lt "$DISK_WARN_PERCENT" ] || { echo "  -> ALERTE : au-delà de ${DISK_WARN_PERCENT}%"; problems=1; }

echo "=== $([ "$problems" -eq 0 ] && echo 'Rien à signaler' || echo 'Au moins un point nécessite une revue') ==="
exit "$problems"
