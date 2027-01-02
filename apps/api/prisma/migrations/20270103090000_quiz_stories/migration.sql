-- Stories : un programme « Stories quiz » par projet qui a un Quiz du jour, actif si le quiz l'est.
-- Deux créneaux (12:00 et 19:00) : une story par question du quiz du même jour.
INSERT INTO "Program" ("id", "projectId", "videoType", "name", "enabled", "slots", "daysOfWeek", "minDurationSeconds", "maxDurationSeconds", "platforms", "params", "createdAt", "updatedAt")
SELECT gen_random_uuid(), p."projectId", 'quiz-story', 'Stories quiz', p."enabled", ARRAY['12:00', '19:00'], p."daysOfWeek", 15, 15,
       ARRAY[]::"SocialPlatform"[], jsonb_build_object('hashtags', COALESCE(p."params"->'hashtags', '[]'::jsonb), 'captionIntro', ''), now(), now()
FROM "Program" p
WHERE p."videoType" = 'daily-quiz'
  AND NOT EXISTS (SELECT 1 FROM "Program" q WHERE q."projectId" = p."projectId" AND q."videoType" = 'quiz-story')
ON CONFLICT ("projectId", "name") DO NOTHING;
