-- Génération hebdomadaire : réglages par projet et historique des lots.
ALTER TABLE "Project" ADD COLUMN "weeklyBatchEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Project" ADD COLUMN "weeklyBatchDay" INTEGER NOT NULL DEFAULT 6;
ALTER TABLE "Project" ADD COLUMN "weeklyBatchTime" VARCHAR(5) NOT NULL DEFAULT '10:00';

-- Les vidéos ne sont plus générées la veille de chaque créneau, mais par semaine entière.
ALTER TABLE "Program" DROP COLUMN "leadDays";

CREATE TYPE "WeeklyBatchStatus" AS ENUM ('REQUESTED', 'RUNNING', 'DONE', 'FAILED');
CREATE TYPE "WeeklyBatchTrigger" AS ENUM ('AUTO', 'MANUAL');

CREATE TABLE "WeeklyBatch" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "weekStart" DATE NOT NULL,
    "trigger" "WeeklyBatchTrigger" NOT NULL,
    "status" "WeeklyBatchStatus" NOT NULL DEFAULT 'REQUESTED',
    "requestedBy" VARCHAR(200),
    "summary" JSONB NOT NULL DEFAULT '{}',
    "error" VARCHAR(2000),
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    CONSTRAINT "WeeklyBatch_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WeeklyBatch_projectId_weekStart_idx" ON "WeeklyBatch"("projectId", "weekStart");
CREATE INDEX "WeeklyBatch_status_requestedAt_idx" ON "WeeklyBatch"("status", "requestedAt");

ALTER TABLE "WeeklyBatch" ADD CONSTRAINT "WeeklyBatch_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
