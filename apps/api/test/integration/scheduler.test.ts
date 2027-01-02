import { test } from 'node:test';
import './_test-env.js';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPrismaClient } from '@fako/db';
import { LocalMediaStorage, MockContentSourceProvider, mockQuestion, type ContentSourceProvider, type SourceQuestion } from '@fako/content-sources';
import { requestWeeklyBatch, runWeeklyBatch, runWeeklyBatchTick, zonedTimeToUtc, type SchedulerConfig } from '@fako/video-pipeline';
import { buildApp } from '../../src/app.js';

const TZ = 'Europe/Brussels';
const TOKEN = 'test-scheduler-token-1234567890123456789';
const headers = { authorization: `Bearer ${TOKEN}` };

function nlQuestion(id: string, category = 'Voorrang'): SourceQuestion {
    return { ...mockQuestion, id, language: 'nl', category };
}

// Deux projets d'une même marque (FR et NL), chacun avec un programme « Quiz du jour » à 09:00,
// 16:00 et 21:00 tous les jours, générés par semaine entière.
async function fixture(slots = ['09:00', '16:00', '21:00']) {
    const prisma = createPrismaClient();
    const mediaRoot = await mkdtemp(join(tmpdir(), 'fako-sched-media-'));
    const mediaStorage = new LocalMediaStorage(mediaRoot);
    const brand = await prisma.brand.create({ data: { slug: `brand-${randomUUID()}`, name: 'Scheduler brand' } });
    const projects = [];
    for (const language of ['fr', 'nl']) {
        const project = await prisma.project.create({ data: { name: `Scheduler ${language} ${randomUUID()}`, brandId: brand.id, language, timezone: TZ, contentSource: 'rijpermis' } });
        await prisma.projectVoice.create({ data: { projectId: project.id, language, voiceId: `v-${language}`, model: 'eleven_multilingual_v2', settings: {} } });
        const program = await prisma.program.create({ data: { projectId: project.id, videoType: 'daily-quiz', name: 'Quiz du jour', enabled: true, slots } });
        projects.push({ project, program, language });
    }
    const projectIds = projects.map(p => p.project.id);
    const config: SchedulerConfig = { minLeadMinutes: 30, projectIds };
    const deps = (provider: ContentSourceProvider) => ({ contentSourceFor: () => provider, mediaStorage });
    // Exécute directement la génération d'une semaine pour un projet (comme le bouton de l'admin).
    const runWeek = async (projectId: string, provider: ContentSourceProvider, week: string, now: Date) => {
        const { batch } = await requestWeeklyBatch(prisma, { projectId, week, trigger: 'MANUAL', requestedBy: 'admin', now });
        return runWeeklyBatch(prisma, deps(provider), batch.id, config, now);
    };
    return {
        prisma, mediaStorage, projects, projectIds, config, deps, runWeek,
        byLanguage: (language: string) => projects.find(p => p.language === language)!,
        cleanup: async () => {
            await prisma.weeklyBatch.deleteMany({ where: { projectId: { in: projectIds } } });
            await prisma.scheduledSlot.deleteMany({ where: { projectId: { in: projectIds } } });
            await prisma.video.deleteMany({ where: { projectId: { in: projectIds } } });
            await prisma.program.deleteMany({ where: { projectId: { in: projectIds } } });
            await prisma.projectVoice.deleteMany({ where: { projectId: { in: projectIds } } });
            await prisma.project.deleteMany({ where: { id: { in: projectIds } } });
            await prisma.brand.delete({ where: { id: brand.id } });
            await prisma.$disconnect();
            await rm(mediaRoot, { recursive: true, force: true });
        }
    };
}

// Semaine du lundi 19/01/2026 ; « avant » = jeudi 15/01 à 12:00 (heure de Bruxelles).
const WEEK = '2026-01-19';
const BEFORE = zonedTimeToUtc(2026, 1, 15, 12, 0, TZ);
const questions = (prefix: string, count: number, language: 'fr' | 'nl') =>
    Array.from({ length: count }, (_, i) => ({ ...mockQuestion, id: `${prefix}-${i}`, language, category: `Thème ${i % 4}`,
        question: `Question ${prefix}-${i} ?`, contentHash: `sha256:${createHash('sha256').update(`${prefix}-${i}`).digest('hex')}` }));

test('la semaine entière est préparée d\'un coup : 7 jours x 3 créneaux, chacun avec son heure de publication', async () => {
    const f = await fixture();
    const fr = f.byLanguage('fr');
    const provider = new MockContentSourceProvider(questions('fr', 50, 'fr'));
    try {
        const { batch, summary } = await f.runWeek(fr.project.id, provider, WEEK, BEFORE);
        assert.equal(batch.status, 'DONE');
        assert.equal(summary!.dispatched, 21);
        assert.equal(summary!.failed, 0);
        assert.equal(summary!.weekEnd, '2026-01-25');
        const slots = await f.prisma.scheduledSlot.findMany({ where: { programId: fr.program.id }, orderBy: { scheduledAt: 'asc' } });
        assert.equal(slots.length, 21);
        assert.equal(slots[0].scheduledAt.toISOString(), '2026-01-19T08:00:00.000Z');
        assert.equal(slots.at(-1)!.scheduledAt.toISOString(), '2026-01-25T20:00:00.000Z');
        assert.ok(slots.every(s => s.status === 'DISPATCHED' && s.videoId));
        const videos = await f.prisma.video.findMany({ where: { projectId: fr.project.id } });
        assert.equal(videos.length, 21);
        const used = videos.flatMap(v => [v.questionId, ...((v.content as { extraQuestions?: { questionId: string }[] }).extraQuestions ?? []).map(e => e.questionId)]);
        assert.equal(used.length, 42, 'deux questions par quiz');
        assert.equal(new Set(used).size, 42, 'aucune question répétée dans la semaine, deuxièmes questions comprises');
        assert.ok(videos.every(v => v.status === 'PENDING' && v.validationStatus === 'PENDING_APPROVAL'), 'jamais validée ni publiée automatiquement');
        assert.equal(await f.prisma.video.count({ where: { projectId: f.byLanguage('nl').project.id } }), 0, 'seul le projet demandé est concerné');
    } finally { await f.cleanup(); }
});

test('relancer une semaine ne refait que les créneaux en échec, dont la vidéo a échoué ou a été rejetée', async () => {
    const f = await fixture(['09:00']);
    const fr = f.byLanguage('fr');
    try {
        // Première passe : aucune question disponible, les 7 créneaux échouent.
        const first = await f.runWeek(fr.project.id, new MockContentSourceProvider([]), WEEK, BEFORE);
        assert.deepEqual([first.summary!.dispatched, first.summary!.failed], [0, 7]);
        assert.match(first.summary!.failures[0].reason, /No RijPermis question available/);
        // Deuxième passe : tout réussit ; puis le rendu de deux vidéos échoue (par ex. clé ElevenLabs invalide).
        const provider = new MockContentSourceProvider(questions('fr', 30, 'fr'));
        const ok = await f.runWeek(fr.project.id, provider, WEEK, BEFORE);
        assert.deepEqual([ok.summary!.dispatched, ok.summary!.failed], [7, 0]);
        const rendered = await f.prisma.scheduledSlot.findMany({ where: { programId: fr.program.id }, orderBy: { scheduledAt: 'asc' }, take: 2 });
        await f.prisma.video.updateMany({ where: { id: { in: rendered.map(s => s.videoId!) } }, data: { status: 'FAILED', errorMessage: 'TTS_HTTP_401' } });
        // Une autre est rejetée dans l'admin (par ex. questions fictives) : elle est refaite aussi.
        const third = await f.prisma.scheduledSlot.findMany({ where: { programId: fr.program.id }, orderBy: { scheduledAt: 'asc' }, skip: 2, take: 1 });
        await f.prisma.video.update({ where: { id: third[0].videoId! }, data: { status: 'WAITING_APPROVAL', validationStatus: 'REJECTED' } });

        const second = await f.runWeek(fr.project.id, provider, WEEK, BEFORE);
        assert.deepEqual([second.summary!.dispatched, second.summary!.existing, second.summary!.failed], [3, 4, 0]);
        const slots = await f.prisma.scheduledSlot.findMany({ where: { programId: fr.program.id }, include: { video: true } });
        assert.equal(slots.length, 7);
        assert.ok(slots.every(s => s.status === 'DISPATCHED' && s.video && s.video.status !== 'FAILED' && s.video.validationStatus !== 'REJECTED'));
        assert.equal(await f.prisma.video.count({ where: { projectId: fr.project.id } }), 10, '7 vidéos actives + les 3 anciennes, conservées');
    } finally { await f.cleanup(); }
});

test('semaine en cours : les créneaux déjà passés ou trop proches ne sont pas générés', async () => {
    const f = await fixture();
    const fr = f.byLanguage('fr');
    const provider = new MockContentSourceProvider(questions('fr', 30, 'fr'));
    try {
        // Jeudi 22/01 à 15:45 : il reste jeudi 21:00 (16:00 est à moins de 30 min), puis vendredi → dimanche.
        const now = zonedTimeToUtc(2026, 1, 22, 15, 45, TZ);
        const { batch } = await requestWeeklyBatch(f.prisma, { projectId: fr.project.id, week: 'current', trigger: 'MANUAL', now });
        assert.equal(batch.weekStart.toISOString().slice(0, 10), WEEK);
        const { summary } = await runWeeklyBatch(f.prisma, f.deps(provider), batch.id, f.config, now);
        assert.equal(summary!.dispatched, 1 + 3 * 3);
        assert.equal(summary!.tooLate, 3 * 3 + 2);
        assert.equal(await f.prisma.scheduledSlot.count({ where: { programId: fr.program.id } }), 10, 'aucun créneau passé n\'est réservé');
    } finally { await f.cleanup(); }
});

test('le récap hebdomadaire passe en dernier et reprend les questions de la même semaine', async () => {
    const f = await fixture(['16:00']);
    const fr = f.byLanguage('fr');
    const provider = new MockContentSourceProvider(questions('fr', 30, 'fr'));
    try {
        // Créé avant le quiz : l'ordre d'exécution ne doit pas dépendre de l'ordre de création.
        await f.prisma.program.create({ data: { projectId: fr.project.id, videoType: 'weekly-recap', name: 'Récap', enabled: true, slots: ['18:00'], daysOfWeek: [7],
            createdAt: new Date('2020-01-01T00:00:00.000Z'), params: { conceptCount: 5, quizCount: 14, hashtags: [], captionIntro: '' } } });
        const { summary, slots } = await f.runWeek(fr.project.id, provider, WEEK, BEFORE);
        assert.equal(summary!.failed, 0, JSON.stringify(summary!.failures));
        assert.equal(slots.at(-1)!.videoType, 'weekly-recap');
        const recap = await f.prisma.video.findFirstOrThrow({ where: { projectId: fr.project.id, videoType: 'weekly-recap' } });
        const quizIds = (await f.prisma.video.findMany({ where: { projectId: fr.project.id, videoType: 'daily-quiz' } }))
            .flatMap(v => [v.questionId, ...((v.content as { extraQuestions?: { questionId: string }[] }).extraQuestions ?? []).map(e => e.questionId)]).sort();
        const content = recap.content as { periodStart: string; periodEnd: string; questions: { id: string }[] };
        assert.deepEqual(content.questions.map(q => q.id).sort(), quizIds);
        assert.equal(content.periodStart.slice(0, 10), WEEK);
        assert.equal(content.periodEnd.slice(0, 10), '2026-01-25');
    } finally { await f.cleanup(); }
});

test('stories : une par question du quiz du même jour, préparées après les quiz, et refaites si le quiz est refait', async () => {
    const f = await fixture(['16:00']);
    const fr = f.byLanguage('fr');
    const provider = new MockContentSourceProvider(questions('fr', 60, 'fr'));
    try {
        // Créé avant le quiz : l'ordre d'exécution ne dépend pas de l'ordre de création.
        const stories = await f.prisma.program.create({ data: { projectId: fr.project.id, videoType: 'quiz-story', name: 'Stories quiz', enabled: true,
            slots: ['19:00', '12:00'], createdAt: new Date('2020-01-01T00:00:00.000Z'), minDurationSeconds: 15, maxDurationSeconds: 15 } });
        const first = await f.runWeek(fr.project.id, provider, WEEK, BEFORE);
        assert.equal(first.summary!.failed, 0, JSON.stringify(first.summary!.failures));
        assert.equal(first.summary!.dispatched, 7 + 14);
        const storySlots = await f.prisma.scheduledSlot.findMany({ where: { programId: stories.id }, include: { video: true }, orderBy: { scheduledAt: 'asc' } });
        assert.equal(storySlots.length, 14);
        const monday = await f.prisma.scheduledSlot.findFirstOrThrow({ where: { programId: fr.program.id, scheduledDate: new Date(`${WEEK}T00:00:00.000Z`) }, include: { video: true } });
        const quizQuestions = [monday.video!.questionId, (monday.video!.content as { extraQuestions: { questionId: string }[] }).extraQuestions[0].questionId];
        const [noon, evening] = storySlots.slice(0, 2).map(s => s.video!.content as { sourceVideoId: string; questionIndex: number; questionId: string });
        assert.deepEqual([noon.questionId, evening.questionId], quizQuestions, '12:00 → 1re question, 19:00 → 2e question');
        assert.equal(noon.sourceVideoId, monday.videoId);
        assert.equal(storySlots[0].video!.videoType, 'quiz-story');

        // Le quiz du lundi est rejeté puis refait : ses deux stories sont refaites avec les nouvelles questions.
        await f.prisma.video.update({ where: { id: monday.videoId! }, data: { validationStatus: 'REJECTED' } });
        const second = await f.runWeek(fr.project.id, provider, WEEK, BEFORE);
        assert.deepEqual([second.summary!.dispatched, second.summary!.failed], [3, 0], '1 quiz + 2 stories');
        const newMonday = await f.prisma.scheduledSlot.findFirstOrThrow({ where: { id: monday.id } });
        const refreshed = await f.prisma.scheduledSlot.findMany({ where: { programId: stories.id, scheduledDate: new Date(`${WEEK}T00:00:00.000Z`) }, include: { video: true } });
        assert.ok(refreshed.every(s => (s.video!.content as { sourceVideoId: string }).sourceVideoId === newMonday.videoId));
    } finally { await f.cleanup(); }
});

test('génération automatique : la semaine suivante est demandée une seule fois, à partir du jour et de l\'heure réglés', async () => {
    const f = await fixture(['09:00']);
    const provider = new MockContentSourceProvider([...questions('fr', 10, 'fr'), ...questions('nl', 10, 'nl')]);
    try {
        await f.prisma.project.update({ where: { id: f.byLanguage('nl').project.id }, data: { weeklyBatchEnabled: false } });
        // Samedi 17/01, 09:59 : pas encore (réglage par défaut : samedi 10:00).
        assert.equal((await runWeeklyBatchTick(f.prisma, f.deps(provider), f.config, zonedTimeToUtc(2026, 1, 17, 9, 59, TZ))).length, 0);
        const due = zonedTimeToUtc(2026, 1, 17, 10, 0, TZ);
        const results = await runWeeklyBatchTick(f.prisma, f.deps(provider), f.config, due);
        assert.equal(results.length, 1, 'le projet NL a désactivé la génération automatique');
        assert.equal(results[0].batch.trigger, 'AUTO');
        assert.equal(results[0].batch.projectId, f.byLanguage('fr').project.id);
        assert.equal(results[0].batch.weekStart.toISOString().slice(0, 10), WEEK);
        assert.equal(results[0].summary!.dispatched, 7);
        // Ticks suivants du week-end : rien de nouveau.
        assert.equal((await runWeeklyBatchTick(f.prisma, f.deps(provider), f.config, zonedTimeToUtc(2026, 1, 18, 20, 0, TZ))).length, 0);
        assert.equal(await f.prisma.weeklyBatch.count({ where: { projectId: { in: f.projectIds } } }), 1);
    } finally { await f.cleanup(); }
});

test('le tick exécute aussi les demandes du bouton, et reprend un lot interrompu sans doublon', async () => {
    const f = await fixture(['09:00']);
    const fr = f.byLanguage('fr');
    const provider = new MockContentSourceProvider(questions('fr', 10, 'fr'));
    try {
        await f.prisma.project.updateMany({ where: { id: { in: f.projectIds } }, data: { weeklyBatchEnabled: false } });
        const { batch } = await requestWeeklyBatch(f.prisma, { projectId: fr.project.id, week: WEEK, trigger: 'MANUAL', now: BEFORE });
        const again = await requestWeeklyBatch(f.prisma, { projectId: fr.project.id, week: WEEK, trigger: 'MANUAL', now: BEFORE });
        assert.equal(again.created, false, 'un double clic ne crée pas deux demandes');
        // Lot interrompu après 2 créneaux (arrêt du service) : il est resté RUNNING.
        const partial = await runWeeklyBatch(f.prisma, f.deps(provider), batch.id, f.config, BEFORE);
        assert.equal(partial.summary!.dispatched, 7);
        const kept = await f.prisma.scheduledSlot.findMany({ where: { programId: fr.program.id }, orderBy: { scheduledAt: 'asc' } });
        await f.prisma.scheduledSlot.deleteMany({ where: { id: { in: kept.slice(2).map(s => s.id) } } });
        await f.prisma.video.deleteMany({ where: { id: { in: kept.slice(2).map(s => s.videoId!) } } });
        await f.prisma.weeklyBatch.update({ where: { id: batch.id }, data: { status: 'RUNNING' } });
        const [resumed] = await runWeeklyBatchTick(f.prisma, f.deps(provider), f.config, BEFORE);
        assert.equal(resumed.batch.id, batch.id);
        assert.equal(resumed.batch.status, 'DONE');
        assert.deepEqual([resumed.summary!.dispatched, resumed.summary!.existing], [5, 2]);
        assert.equal(await f.prisma.video.count({ where: { projectId: fr.project.id, status: { not: 'FAILED' } } }), 7);
    } finally { await f.cleanup(); }
});

test('une voix manquante fait échouer les créneaux clairement, sans bloquer la semaine', async () => {
    const f = await fixture(['09:00']);
    const fr = f.byLanguage('fr');
    await f.prisma.projectVoice.deleteMany({ where: { projectId: fr.project.id } });
    try {
        const { batch, summary } = await f.runWeek(fr.project.id, new MockContentSourceProvider(questions('fr', 10, 'fr')), WEEK, BEFORE);
        assert.equal(batch.status, 'DONE');
        assert.equal(summary!.failed, 7);
        assert.match(summary!.failures[0].reason, /Configure a voice/);
    } finally { await f.cleanup(); }
});

test('un programme désactivé ou d\'un type inconnu ne génère rien', async () => {
    const f = await fixture(['09:00']);
    const provider = new MockContentSourceProvider(questions('fr', 10, 'fr'));
    try {
        await f.prisma.program.update({ where: { id: f.byLanguage('nl').program.id }, data: { enabled: false } });
        await f.prisma.program.update({ where: { id: f.byLanguage('fr').program.id }, data: { videoType: 'does-not-exist' } });
        const fr = await f.runWeek(f.byLanguage('fr').project.id, provider, WEEK, BEFORE);
        assert.equal(fr.summary!.failed, 7);
        assert.match(fr.summary!.failures[0].reason, /Unknown video type/);
        const nl = await f.runWeek(f.byLanguage('nl').project.id, provider, WEEK, BEFORE);
        assert.equal(nl.summary!.dispatched + nl.summary!.failed, 0);
        assert.equal(await f.prisma.video.count({ where: { projectId: { in: f.projectIds } } }), 0);
    } finally { await f.cleanup(); }
});

test('API : bouton « Générer la semaine », historique des lots et filtre des vidéos par semaine', async () => {
    const f = await fixture(['09:00']);
    const fr = f.byLanguage('fr');
    const app = buildApp({ prisma: f.prisma, projectsToken: TOKEN, quizVideoEnabled: true, quizVideoToken: TOKEN, schedulerToken: TOKEN });
    try {
        const url = `/projects/${fr.project.id}/weekly-batches`;
        assert.equal((await app.inject({ method: 'POST', url, payload: { week: 'next' } })).statusCode, 401);
        assert.equal((await app.inject({ method: 'POST', url, headers, payload: { week: 'later' } })).statusCode, 400);
        const created = await app.inject({ method: 'POST', url, headers, payload: { week: 'next', requestedBy: 'admin' } });
        assert.equal(created.statusCode, 202);
        assert.equal(created.json().status, 'REQUESTED');
        assert.equal(created.json().trigger, 'MANUAL');
        assert.equal((await app.inject({ method: 'POST', url, headers, payload: { week: 'next' } })).statusCode, 200, 'demande déjà en attente');
        assert.equal((await app.inject({ url, headers })).json().weeklyBatches.length, 1);

        await f.runWeek(fr.project.id, new MockContentSourceProvider(questions('fr', 10, 'fr')), WEEK, BEFORE);
        const list = await app.inject({ url: `/projects/${fr.project.id}/quiz-videos?week=${WEEK}&limit=50`, headers });
        assert.equal(list.statusCode, 200);
        const { quizVideos, total } = list.json();
        assert.equal(total, 7);
        const planned = quizVideos.map((v: { scheduledSlot: { scheduledAt: string } }) => v.scheduledSlot.scheduledAt);
        assert.deepEqual(planned, [...planned].sort(), 'dans l\'ordre de publication');
        assert.equal((await app.inject({ url: `/projects/${fr.project.id}/quiz-videos?week=2026-01-26`, headers })).json().total, 0);

        const settings = await app.inject({ method: 'PATCH', url: `/projects/${fr.project.id}`, headers, payload: { weeklyBatchEnabled: false, weeklyBatchDay: 7, weeklyBatchTime: '20:30' } });
        assert.equal(settings.statusCode, 200);
        assert.deepEqual([settings.json().weeklyBatchEnabled, settings.json().weeklyBatchDay, settings.json().weeklyBatchTime], [false, 7, '20:30']);
        assert.equal((await app.inject({ method: 'PATCH', url: `/projects/${fr.project.id}`, headers, payload: { weeklyBatchTime: '25:00' } })).statusCode, 400);
    } finally { await app.close(); await f.cleanup(); }
});

test('le rapport quotidien reflète les créneaux générés', async () => {
    const f = await fixture(['09:00']);
    const fr = f.byLanguage('fr');
    const app = buildApp({ prisma: f.prisma, schedulerToken: TOKEN });
    try {
        await f.runWeek(fr.project.id, new MockContentSourceProvider([mockQuestion]), WEEK, BEFORE);
        const url = `/projects/${fr.project.id}/scheduler/days/2026-01-19`;
        assert.equal((await app.inject(url)).statusCode, 401);
        const report = await app.inject({ url, headers });
        assert.equal(report.statusCode, 200);
        const body = report.json();
        assert.equal(body.planned, 1);
        assert.equal(body.jobsCreated, 1);
        assert.deepEqual(body.byLanguage, { fr: 1 });
        assert.deepEqual(body.byVideoType, { 'daily-quiz': 1 });
        assert.equal(body.questionsUsed[0].questionId, mockQuestion.id);
        assert.equal(body.slots[0].programName, 'Quiz du jour');
    } finally { await app.close(); await f.cleanup(); }
});
