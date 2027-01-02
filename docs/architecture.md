# Architecture de l'usine à vidéos

Fako Video Studio produit automatiquement des vidéos pour plusieurs projets, chacun avec ses
propres types de vidéos, son planning, sa voix et ses réseaux sociaux. Aucune vidéo n'est publiée
sans validation humaine.

## Modèle

| Notion | Table | Rôle |
| --- | --- | --- |
| Marque | `Brand` | Identité commune : nom, site, logo (`assets/brands/<slug>/…`), palette de couleurs |
| Projet | `Project` | Une chaîne de diffusion : marque, langue unique, fuseau horaire, source de contenu, voix, comptes sociaux |
| Type de vidéo | code (`packages/video-types`) | Module qui sait préparer, rendre et légender un genre de vidéo |
| Programme | `Program` | Un type de vidéo activé dans un projet : heures de publication, jours, durée, réseaux, paramètres du type |
| Vidéo | `Video` | Une exécution : contenu choisi, MP4, statut de validation, publications |
| Créneau | `ScheduledSlot` | Réservation unique (programme, date, heure) qui garantit une seule vidéo par créneau |
| Lot hebdomadaire | `WeeklyBatch` | Une génération de toutes les vidéos d'une semaine (lundi → dimanche) pour un projet |

## Cycle d'une vidéo

1. Les vidéos sont générées **par semaine entière** (lundi → dimanche). Une génération est demandée
   soit par le bouton « Générer la semaine » de l'admin (semaine prochaine, ou créneaux restants de la
   semaine en cours), soit automatiquement chaque semaine au jour et à l'heure réglés sur le projet
   (`Project.weeklyBatchDay` / `weeklyBatchTime`, par défaut le samedi à 10:00, pour la semaine suivante).
2. Le planificateur (`apps/scheduler`, `runWeeklyBatchTick`) exécute chaque minute les demandes en
   attente (`runWeeklyBatch`). Pour chaque programme actif et chaque créneau de la semaine, il réserve
   le créneau, puis `requestVideo` demande au module du type de préparer le contenu et crée une ligne
   `Video` (statut `PENDING`). Les récaps passent en dernier et reprennent le contenu de la même semaine.
   Relancer une semaine ne refait que les créneaux absents ou en échec ; un créneau qui tombe dans moins
   de `SCHEDULER_MIN_LEAD_MINUTES` (30 min) n'est pas généré.
3. Le worker (`apps/worker`) récupère la vidéo via la file `video-renders` (PostgreSQL, pg-boss),
   puis `generateVideo` délègue au module : narration ElevenLabs, rendu Remotion, stockage du MP4.
   La vidéo passe en `WAITING_APPROVAL`.
4. L'administrateur visionne la vidéo dans l'admin, puis la valide ou la rejette.
5. Une vidéo validée peut être programmée sur les réseaux du projet (moteur de publication existant).

## Types de vidéos livrés

| Identifiant | Nom | Contenu | Rendu |
| --- | --- | --- | --- |
| `daily-quiz` | Quiz du jour | Deux questions de la source de contenu, en rotation (la seconde tracée dans `content.extraQuestions`) | `BrandedStory` |
| `explain-concept` | Explication d'un concept | Un thème (catégorie de questions ou liste fournie), script écrit par l'IA à partir des explications officielles | Template `BrandedStory` |
| `group-invite` | Invitation au groupe | Publicité pour la fonctionnalité Groupes ; variantes en rotation, reformulées par l'IA si configurée | `BrandedStory` |
| `quiz-story` | Story quiz | Une question du quiz du même jour (1er créneau → 1re question, 2e → 2e), 15 s, réponse à la fin, fond sonore généré, sans voix off ; refaite si le quiz est refait | `BrandedStory` (format story) |
| `weekly-recap` | Récap hebdomadaire | Concepts et questions de la semaine, complétés par des questions peu utilisées (~8 min) | `BrandedStory` |

`BrandedStory` (`packages/video-templates/src/BrandedStory`) habille chaque vidéo aux couleurs de la
marque (palette de `Brand.colors`, logo de `assets/brands`) et enchaîne des scènes typées : titre,
points clés, quiz, appel à l'action avec QR code. Chaque scène dure au moins le temps de sa voix off.
Les polices Sora (titres) et Public Sans (texte), celles de rijpermis.be, sont embarquées dans le bundle
(`packages/video-templates/src/fonts.tsx`, paquets `@fontsource`, licence OFL) : rien n'est téléchargé au rendu.
Si une vidéo reste plus courte que la durée minimale de son programme (60 s pour les vidéos quotidiennes),
le manque est ajouté après les réponses des quiz, sinon sur les points clés et l'écran final (`extendToMinimum`).

L'IA (OpenAI, `AI_PROVIDER=openai`) n'écrit que le texte des concepts et des invitations. Pour les
concepts, elle n'utilise que les faits issus de la source, sauf si `allowGeneralKnowledge` est activé
sur le programme (contenu alors marqué « non sourcé »). Tout passe par la validation humaine.

Rendu sur un serveur sans téléchargement du navigateur de Remotion : définir
`REMOTION_BROWSER_EXECUTABLE` (chemin d'un Chrome installé) et `REMOTION_CHROME_MODE=chrome-for-testing`.

## Ajouter un type de vidéo

1. Créer `packages/video-types/src/<id>/index.ts` qui exporte un objet `VideoTypeModule` :
   `id`, `label`, `paramsSchema` (schéma JSON des paramètres), `defaultParams`, `defaultDuration`,
   `requiresContentSource`, et les fonctions `prepare`, `render` et `caption`.
2. L'enregistrer dans `createDefaultRegistry()` (`packages/video-types/src/index.ts`).
3. Créer un programme de ce type dans un projet (API `POST /projects/:id/programs`, puis admin).

Le planificateur, le worker, la validation et la publication n'ont rien à changer.

## Sources de contenu

`Project.contentSource` désigne la source utilisée par les types qui en ont besoin
(`requiresContentSource`). Les sources disponibles sont déclarées dans `contentSourcesByKey`
(`apps/scheduler/src/config.ts`) : `rijpermis` pour l'instant, `monpermisenpoche` à venir.

## API de configuration

Toutes protégées par le jeton administrateur `QUIZ_VIDEO_API_TOKEN`.

| Méthode | Route | Rôle |
| --- | --- | --- |
| GET | `/video-types` | Types de vidéos disponibles et schéma de leurs paramètres |
| GET, POST | `/brands` | Lister, créer une marque |
| GET, PATCH | `/brands/:id` | Lire, modifier une marque |
| GET, POST | `/projects/:id/programs` | Lister, créer un programme (paramètres validés par le type) |
| GET, PATCH | `/programs/:id` | Lire, modifier un programme (activation, créneaux, jours…) |
| GET | `/projects/:id/scheduler/days/:date` | Rapport de production d'une journée |

## Administration

L'admin (`apps/web`, servi sous `/admin`) permet, sans toucher au code :

- de choisir le projet courant (sélecteur en haut de chaque page) ;
- de gérer les marques (site, logo, palette), les projets (marque, langue, fuseau, source de contenu, voix ElevenLabs) et leurs programmes (type, créneaux, jours, avance, durée, réseaux, paramètres du type, activation) ;
- de visionner chaque vidéo avec son contenu à relire, puis de la **valider et programmer** en un clic : la légende proposée par le type de vidéo est modifiable, les comptes sociaux éligibles du projet sont cochés selon les réseaux du programme, et l'heure proposée est celle du créneau. Un double clic ne crée jamais deux publications.

API correspondante : `GET /videos/:id/publication-plan`, `POST /videos/:id/approve-and-schedule`, `PUT /projects/:id/voice`.

## Configuration initiale

`npm run db:seed --workspace=@fako/api` crée les marques RijPermis et MonPermisEnPoche, les projets
RijPermis FR, RijPermis NL et MonPermisEnPoche FR, et un programme « Quiz du jour » désactivé par
projet. Il ne modifie jamais une configuration existante.

## Téléchargement d'une semaine

Dans l'admin, la liste des vidéos filtrée sur une semaine propose « Télécharger toute la semaine (ZIP) » :
toutes les vidéos rendues de la semaine (validées ou à valider, stories comprises), un dossier par jour,
fichiers nommés `HHhMM-type-sujet-id.mp4` (heure locale du projet). L'archive est produite au fil de
l'eau, une vidéo à la fois (`apps/web/src/week-zip.ts`).
