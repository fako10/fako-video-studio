import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient, type WeeklyBatch } from '@prisma/client';
import { QUIZ_STORY, VideoRequestError, WEEKLY_RECAP } from '@fako/video-types';
import { addDays, computeWeekSlots, weekStartFor, weeklyBatchDueAt, type WeekChoice } from './schedule.js';
import { registryOf, type RequestDeps } from './deps.js';
import { requestVideo } from './request.js';

export type SchedulerConfig = {
    /** Un créneau qui tombe dans moins de ces minutes n'est plus généré (pas le temps de valider). */
    minLeadMinutes: number;
    /** Restreint le tick à certains projets (tests, relance manuelle). */
    projectIds?: string[];
};

export type SlotOutcome = {
    programId: string; projectId: string; videoType: string;
    scheduledDate: string; slotTime: string; language: string;
    status: 'DISPATCHED' | 'FAILED' | 'EXISTS' | 'TOO_LATE'; reason?: string; videoId?: string;
};

export type WeeklyBatchSummary = {
    weekStart: string; weekEnd: string;
    dispatched: number; existing: number; failed: number; tooLate: number;
    failures: { scheduledDate: string; slotTime: string; videoType: string; reason: string }[];
};

export type BatchOutcome = { batch: WeeklyBatch; summary?: WeeklyBatchSummary; slots: SlotOutcome[] };

const dateOnly = (date: string) => new Date(`${date}T00:00:00.000Z`);
const isoDate = (date: Date) => date.toISOString().slice(0, 10);

function isUniqueConstraintViolation(error: unknown): boolean {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/** Une story est périmée quand le quiz du même jour n'est plus celui dont elle a tiré sa question. */
async function staleStory(prisma: PrismaClient, projectId: string, scheduledDate: string, content: unknown) {
    const sourceVideoId = (content as { sourceVideoId?: unknown } | null)?.sourceVideoId;
    const quizSlot = await prisma.scheduledSlot.findFirst({
        where: { projectId, scheduledDate: dateOnly(scheduledDate), program: { videoType: 'daily-quiz' } }, select: { videoId: true }
    });
    return Boolean(quizSlot?.videoId) && quizSlot!.videoId !== sourceVideoId;
}

/**
 * Demande la génération d'une semaine (lundi → dimanche) : bouton de l'admin ou planificateur.
 * Une demande déjà en attente ou en cours pour la même semaine est réutilisée.
 */
export async function requestWeeklyBatch(prisma: PrismaClient, input: {
    projectId: string; week: WeekChoice | string; trigger: 'AUTO' | 'MANUAL'; requestedBy?: string; now?: Date;
}) {
    const project = await prisma.project.findUnique({ where: { id: input.projectId } });
    if (!project) throw new VideoRequestError(404, 'Project not found');
    const weekStart = input.week === 'current' || input.week === 'next' ? weekStartFor(input.now ?? new Date(), project.timezone, input.week) : input.week;
    const pending = await prisma.weeklyBatch.findFirst({ where: { projectId: project.id, weekStart: dateOnly(weekStart), status: { in: ['REQUESTED', 'RUNNING'] } } });
    if (pending) return { batch: pending, created: false };
    const batch = await prisma.weeklyBatch.create({ data: {
        projectId: project.id, weekStart: dateOnly(weekStart), trigger: input.trigger, requestedBy: input.requestedBy ?? null
    } });
    return { batch, created: true };
}

// Prépare toutes les vidéos d'une semaine pour un projet. Chaque créneau (programme, jour, heure)
// est réservé une seule fois grâce à l'index unique de ScheduledSlot ; relancer une semaine ne
// refait donc que les créneaux absents ou en échec. Les récaps passent en dernier, pour reprendre
// le contenu des autres vidéos de la semaine. Le rendu reste l'affaire du worker.
export async function runWeeklyBatch(prisma: PrismaClient, deps: RequestDeps, batchId: string, config: SchedulerConfig, now: Date = new Date()): Promise<BatchOutcome> {
    const registry = registryOf(deps);
    const started = await prisma.weeklyBatch.update({ where: { id: batchId }, data: { status: 'RUNNING', startedAt: now, error: null }, include: { project: true } });
    const { project } = started;
    const weekStart = isoDate(started.weekStart);
    const week = { start: weekStart, end: addDays(weekStart, 6) };
    const outcomes: SlotOutcome[] = [];

    try {
        const language = project.language ?? project.languages[0];
        if (!language) throw new VideoRequestError(409, 'No language configured for this project');
        // Ordre : d'abord les vidéos autonomes, puis les stories (tirées des quiz), puis les récaps.
        const rank = (videoType: string) => (videoType === WEEKLY_RECAP ? 2 : videoType === QUIZ_STORY ? 1 : 0);
        const programs = (await prisma.program.findMany({ where: { projectId: project.id, enabled: true }, orderBy: { createdAt: 'asc' } }))
            .sort((a, b) => rank(a.videoType) - rank(b.videoType));
        const minStart = now.getTime() + config.minLeadMinutes * 60_000;

        for (const program of programs) {
            const base = { programId: program.id, projectId: project.id, videoType: program.videoType, language };
            for (const slot of computeWeekSlots(weekStart, program, project.timezone)) {
                const where = { ...base, scheduledDate: slot.scheduledDate, slotTime: slot.slotTime };
                if (!registry.has(program.videoType)) {
                    outcomes.push({ ...where, status: 'FAILED', reason: `Unknown video type "${program.videoType}"` });
                    continue;
                }
                const existing = await prisma.scheduledSlot.findUnique({
                    where: { programId_scheduledDate_slotTime: { programId: program.id, scheduledDate: dateOnly(slot.scheduledDate), slotTime: slot.slotTime } },
                    include: { video: { select: { status: true, validationStatus: true, content: true } } }
                });
                // À refaire : créneau en échec ou interrompu, vidéo en échec, vidéo rejetée dans l'admin,
                // ou story dont le quiz du jour a été refait entre-temps (sa question n'existe plus).
                const retry = existing && (existing.status === 'FAILED' || existing.status === 'SKIPPED' || existing.status === 'PENDING'
                    || (existing.status === 'DISPATCHED' && (!existing.video || existing.video.status === 'FAILED' || existing.video.validationStatus === 'REJECTED'
                        || (program.videoType === QUIZ_STORY && existing.video.validationStatus !== 'APPROVED'
                            && await staleStory(prisma, project.id, slot.scheduledDate, existing.video.content)))));
                if (existing && !retry) { outcomes.push({ ...where, status: 'EXISTS', videoId: existing.videoId ?? undefined }); continue; }
                if (slot.scheduledAt.getTime() < minStart) { outcomes.push({ ...where, status: 'TOO_LATE' }); continue; }

                let claimedId: string;
                if (existing) {
                    const reclaimed = await prisma.scheduledSlot.updateMany({
                        where: { id: existing.id, status: existing.status, videoId: existing.videoId },
                        data: { status: 'PENDING', reason: null, videoId: null, dispatchedAt: null, scheduledAt: slot.scheduledAt }
                    });
                    if (reclaimed.count === 0) { outcomes.push({ ...where, status: 'EXISTS' }); continue; }
                    claimedId = existing.id;
                } else {
                    try {
                        claimedId = (await prisma.scheduledSlot.create({ data: {
                            projectId: project.id, programId: program.id, language,
                            scheduledDate: dateOnly(slot.scheduledDate), slotTime: slot.slotTime, scheduledAt: slot.scheduledAt, status: 'PENDING'
                        } })).id;
                    } catch (error) {
                        if (isUniqueConstraintViolation(error)) { outcomes.push({ ...where, status: 'EXISTS' }); continue; }
                        throw error;
                    }
                }

                try {
                    const { video } = await requestVideo(prisma, deps, { projectId: project.id, programId: program.id, requestId: randomUUID(), language, week,
                        slot: { scheduledDate: slot.scheduledDate, slotTime: slot.slotTime } });
                    await prisma.scheduledSlot.update({ where: { id: claimedId }, data: { status: 'DISPATCHED', videoId: video.id, dispatchedAt: new Date() } });
                    outcomes.push({ ...where, status: 'DISPATCHED', videoId: video.id });
                } catch (error) {
                    const reason = (error instanceof Error ? error.message : 'SCHEDULER_UNKNOWN_ERROR').slice(0, 500);
                    await prisma.scheduledSlot.update({ where: { id: claimedId }, data: { status: 'FAILED', reason } });
                    outcomes.push({ ...where, status: 'FAILED', reason });
                }
            }
        }

        const summary: WeeklyBatchSummary = {
            weekStart: week.start, weekEnd: week.end,
            dispatched: outcomes.filter(o => o.status === 'DISPATCHED').length,
            existing: outcomes.filter(o => o.status === 'EXISTS').length,
            failed: outcomes.filter(o => o.status === 'FAILED').length,
            tooLate: outcomes.filter(o => o.status === 'TOO_LATE').length,
            failures: outcomes.filter(o => o.status === 'FAILED').map(o => ({ scheduledDate: o.scheduledDate, slotTime: o.slotTime, videoType: o.videoType, reason: o.reason ?? '' }))
        };
        const batch = await prisma.weeklyBatch.update({ where: { id: batchId }, data: {
            status: 'DONE', finishedAt: new Date(), summary: summary as unknown as Prisma.InputJsonObject
        } });
        return { batch, summary, slots: outcomes };
    } catch (error) {
        const message = (error instanceof Error ? error.message : 'WEEKLY_BATCH_UNKNOWN_ERROR').slice(0, 2000);
        const batch = await prisma.weeklyBatch.update({ where: { id: batchId }, data: { status: 'FAILED', finishedAt: new Date(), error: message } });
        return { batch, slots: outcomes };
    }
}

// Tick du planificateur (chaque minute) :
//   1. pour chaque projet dont la génération automatique est active, demande la semaine suivante
//      dès que le jour et l'heure réglés sont passés (une seule fois par semaine) ;
//   2. exécute les demandes en attente (automatiques ou venues du bouton de l'admin), une à une.
// Un lot resté « en cours » après un arrêt du service est repris : il ne refait que ce qui manque.
export async function runWeeklyBatchTick(prisma: PrismaClient, deps: RequestDeps, config: SchedulerConfig, now: Date = new Date()): Promise<BatchOutcome[]> {
    const scope = config.projectIds ? { id: { in: config.projectIds } } : {};
    const projects = await prisma.project.findMany({ where: { ...scope, weeklyBatchEnabled: true, programs: { some: { enabled: true } } } });
    for (const project of projects) {
        const weekStart = weekStartFor(now, project.timezone, 'next');
        if (now < weeklyBatchDueAt(weekStart, project, project.timezone)) continue;
        const already = await prisma.weeklyBatch.findFirst({ where: { projectId: project.id, weekStart: dateOnly(weekStart) }, select: { id: true } });
        if (!already) await requestWeeklyBatch(prisma, { projectId: project.id, week: weekStart, trigger: 'AUTO', now });
    }

    const queue = await prisma.weeklyBatch.findMany({
        where: { status: { in: ['REQUESTED', 'RUNNING'] }, ...(config.projectIds ? { projectId: { in: config.projectIds } } : {}) },
        orderBy: { requestedAt: 'asc' }
    });
    const results: BatchOutcome[] = [];
    for (const batch of queue) results.push(await runWeeklyBatch(prisma, deps, batch.id, config, now));
    return results;
}
