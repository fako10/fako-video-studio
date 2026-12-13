#!/usr/bin/env bash
# Supprime les fichiers vidéo plus anciens que QUIZ_VIDEO_RETENTION_DAYS (90 jours par défaut) qui ne
# sont plus utilisés par une publication en cours. Sans --confirm : essai à blanc (liste seulement).
#
#   sudo -u fako bash -c 'set -a; . /etc/fako/fako.env; set +a; /opt/fako/app/infrastructure/vps/prune-videos.sh'
set -euo pipefail
cd /opt/fako/app
npm run --silent db:prune-old-quiz-videos --workspace=@fako/api -- "$@"
