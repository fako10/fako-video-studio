-- Vidéos quotidiennes d'au moins une minute (visée 60 à 90 s). Seuls les programmes encore à leurs
-- durées d'origine sont modifiés : une durée déjà réglée dans l'admin est conservée.
UPDATE "Program" SET "minDurationSeconds" = 60, "maxDurationSeconds" = 90, "updatedAt" = CURRENT_TIMESTAMP
WHERE ("videoType" IN ('daily-quiz', 'explain-concept') AND "minDurationSeconds" = 30 AND "maxDurationSeconds" = 60)
   OR ("videoType" = 'group-invite' AND "minDurationSeconds" = 20 AND "maxDurationSeconds" = 40);
