#!/usr/bin/env bash
# Sauvegarde quotidienne : base PostgreSQL + fichiers produits (vidéos, audio, images).
# Lancé par fako-backup.timer (utilisateur fako, variables de /etc/fako/fako.env).
# N'affiche jamais de secret : seulement des chemins, des tailles et des codes de sortie.
set -euo pipefail
umask 077

BACKUP_DIR="${FAKO_BACKUP_DIR:-/var/backups/fako}"
RETENTION_DAYS="${FAKO_BACKUP_RETENTION_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DB_URL="${DATABASE_URL%%\?*}"   # sans le paramètre ?schema=… propre à Prisma
LOG() { printf '%s [fako-backup] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1"; }
mkdir -p "$BACKUP_DIR"

DB_BACKUP="$BACKUP_DIR/fako-db-${STAMP}.dump"
LOG "sauvegarde de la base -> ${DB_BACKUP}"
pg_dump --format=custom --dbname="$DB_URL" --file="$DB_BACKUP"
[ -s "$DB_BACKUP" ] || { LOG "ÉCHEC : ${DB_BACKUP} est vide"; rm -f "$DB_BACKUP"; exit 1; }
LOG "base ok, $(stat -c%s "$DB_BACKUP") octets"

# Les lignes Video/AudioAsset pointent vers ces fichiers : une base restaurée sans eux serait inutilisable.
FILES_BACKUP="$BACKUP_DIR/fako-files-${STAMP}.tar.gz"
LOG "archive des fichiers -> ${FILES_BACKUP}"
tar czf "$FILES_BACKUP" -C "${FAKO_DATA_DIR:-/var/lib/fako}" storage
[ -s "$FILES_BACKUP" ] || { LOG "ÉCHEC : ${FILES_BACKUP} est vide"; rm -f "$FILES_BACKUP"; exit 1; }
LOG "fichiers ok, $(stat -c%s "$FILES_BACKUP") octets"

LOG "suppression des sauvegardes de plus de ${RETENTION_DAYS} jours"
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'fako-*' -mtime "+${RETENTION_DAYS}" -print -delete
LOG "terminé"
