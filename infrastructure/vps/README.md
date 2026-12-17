# Déploiement sur le VPS (Ubuntu 24.04, sans Docker)

| Élément | Emplacement |
| --- | --- |
| Code | `/opt/fako/app` (utilisateur système `fako`) |
| Configuration et secrets | `/etc/fako/fako.env` (root:fako, 640) |
| Vidéos, audio, images | `/var/lib/fako/storage` |
| Sauvegardes | `/var/backups/fako` (14 jours) |
| Services | `fako-api` (3000), `fako-web` (3100), `fako-worker`, `fako-scheduler`, `fako-publisher` |
| Site | Nginx → `https://fako-video-studio.com/admin` |

Seul Nginx est exposé sur Internet (ports 80 et 443, plus SSH). L'API n'est joignable publiquement
que pour `/public/quiz-video-links/` (liens temporaires lus par Instagram).

## Première installation

Toutes les commandes se lancent en root sur le VPS.

1. Créer l'utilisateur `fako` et sa clé de déploiement GitHub (lecture seule) :

       apt-get install -y git
       id fako || useradd --system --create-home --home-dir /opt/fako --shell /bin/bash fako
       sudo -u fako -H bash -c 'mkdir -p ~/.ssh && chmod 700 ~/.ssh && ssh-keygen -t ed25519 -N "" -C fako-vps -f ~/.ssh/id_ed25519'
       cat /opt/fako/.ssh/id_ed25519.pub

   Sur GitHub : dépôt → Settings → Deploy keys → Add deploy key, coller la clé affichée, **sans**
   cocher « Allow write access ».

2. Récupérer le code :

       sudo -u fako -H bash -c 'ssh-keyscan -t ed25519 github.com >> ~/.ssh/known_hosts && git clone --branch etape-5-deploiement git@github.com:fako10/fako-video-studio.git /opt/fako/app'

3. Installer le serveur (paquets, PostgreSQL, configuration, services, Nginx, pare-feu) :

       bash /opt/fako/app/infrastructure/vps/install.sh

4. Premier déploiement (dépendances, compilation, base de données, démarrage) :

       bash /opt/fako/app/infrastructure/vps/deploy.sh

5. Mot de passe de l'admin (12 caractères minimum) :

       bash /opt/fako/app/infrastructure/vps/set-admin-password.sh

6. HTTPS (le domaine doit déjà pointer vers le VPS) :

       certbot --nginx -d fako-video-studio.com -d www.fako-video-studio.com --redirect

   Le certificat se renouvelle tout seul (minuteur `certbot.timer`).

7. Ouvrir `https://fako-video-studio.com/admin` et se connecter avec `admin` et le mot de passe choisi.

## Mettre à jour

    bash /opt/fako/app/infrastructure/vps/deploy.sh

Récupère la dernière version de la branche en place, compile, applique les migrations, redémarre et
vérifie les services. Pour changer de branche : `deploy.sh <branche>`.

## Commandes utiles

| Besoin | Commande |
| --- | --- |
| État des services | `systemctl status 'fako-*' --no-pager` |
| Journaux d'un service | `journalctl -u fako-worker -n 100 --no-pager` (ou `-f` pour suivre) |
| Redémarrer tout | `systemctl restart fako-api fako-web fako-worker fako-scheduler fako-publisher` |
| Supervision | `journalctl -u fako-monitor -n 30 --no-pager` |
| Sauvegarde immédiate | `systemctl start fako-backup && journalctl -u fako-backup -n 20 --no-pager` |
| Vérifier une sauvegarde | `bash /opt/fako/app/infrastructure/vps/restore-check.sh /var/backups/fako/fako-db-….dump` |
| Modifier la configuration | `nano /etc/fako/fako.env`, puis redémarrer les services |

## Mode simulation, puis production réelle

Le serveur démarre en **simulation** : questions, voix et réseaux sociaux simulés, aucun coût.
Pour tester : dans l'admin, renseigner une voix (n'importe quel identifiant en simulation) dans
Projets, activer les programmes voulus dans Programmes, puis cliquer sur « Générer la semaine ».
Les vidéos de toute la semaine sont préparées dans la minute, puis rendues une à une.

Pour passer en réel, dans `/etc/fako/fako.env` puis redémarrer les services :

1. **Contenu** : `RIJPERMIS_MOCK_MODE=false`, `RIJPERMIS_API_ENABLED=true`, `RIJPERMIS_API_BASE_URL`, `RIJPERMIS_API_KEY`.
2. **Voix** : `QUIZ_VIDEO_TTS_PROVIDER=elevenlabs`, `ELEVENLABS_API_KEY` ; dans l'admin, le vrai identifiant de voix de chaque projet.
3. **IA** : `AI_PROVIDER=openai`, `OPENAI_API_KEY` (nécessaire pour les vidéos « Explication d'un concept »).
4. **Réseaux sociaux** : identifiants des apps développeur, `SOCIAL_MOCK_MODE=false`, connexion des comptes dans l'admin,
   puis `SOCIAL_PUBLISHING_ENABLED=true` en dernier.
5. Une fois tout en réel : `FAKO_ALLOW_MOCK_IN_PRODUCTION=false`.

## Nettoyage des anciennes vidéos

Après 90 jours (`QUIZ_VIDEO_RETENTION_DAYS`), les fichiers des vidéos qui ne servent plus à aucune
publication peuvent être supprimés. Faire d'abord un essai à blanc, puis activer le minuteur :

    sudo -u fako bash -c 'set -a; . /etc/fako/fako.env; set +a; /opt/fako/app/infrastructure/vps/prune-videos.sh'
    systemctl enable --now fako-prune-videos.timer

## Sécurité SSH (recommandé)

Une fois une clé SSH personnelle installée pour root (`ssh-copy-id root@62.171.178.212` depuis ton PC)
et testée, désactiver la connexion par mot de passe : dans `/etc/ssh/sshd_config`, mettre
`PasswordAuthentication no` et `PermitRootLogin prohibit-password`, puis `systemctl restart ssh`.
