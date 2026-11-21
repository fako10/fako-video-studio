import { test } from 'node:test';
import './_test-env.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createPrismaClient } from '@fako/db';
import { mockQuestion } from '@fako/content-sources';
import { buildApp } from '../../src/app.js';

const TOKEN = 'test-video-publishing-token-1234567890';
const headers = { authorization: `Bearer ${TOKEN}` };

async function fixture() {
    const prisma = createPrismaClient();
    const app = buildApp({ prisma, projectsToken: TOKEN, socialPublishingEnabled: false });
    const brand = await prisma.brand.create({ data: { slug: `b-${randomUUID().slice(0, 8)}`, name: 'RijPermis', websiteUrl: 'https://rijpermis.be' } });
    const project = await prisma.project.create({ data: { name: `Pub ${randomUUID()}`, brandId: brand.id, language: 'fr' } });
    const program = await prisma.program.create({ data: {
        projectId: project.id, videoType: 'daily-quiz', name: 'Quiz du jour', platforms: ['TIKTOK', 'INSTAGRAM'],
        params: { hashtags: ['permis'], captionIntro: 'Quiz du jour !' }
    } });
    const video = await prisma.video.create({ data: {
        projectId: project.id, programId: program.id, videoType: 'daily-quiz', requestId: randomUUID(), language: 'fr', status: 'WAITING_APPROVAL',
        snapshot: { ...mockQuestion }, questionId: mockQuestion.id, fileKey: `${randomUUID()}.mp4`,
        voiceId: 'v', ttsModel: 'm', voiceSettings: {}
    } });
    const slotAt = new Date(Date.now() + 24 * 3600 * 1000);
    await prisma.scheduledSlot.create({ data: {
        projectId: project.id, programId: program.id, videoId: video.id, language: 'fr', status: 'DISPATCHED',
        scheduledDate: new Date(`${slotAt.toISOString().slice(0, 10)}T00:00:00.000Z`), slotTime: '16:00', scheduledAt: slotAt
    } });
    const account = (platform: 'TIKTOK' | 'INSTAGRAM' | 'FACEBOOK', languages: string[], status: 'CONNECTED' | 'EXPIRED' = 'CONNECTED') =>
        prisma.socialAccount.create({ data: { projectId: project.id, platform, externalAccountId: randomUUID(), languages, status, displayName: platform } });
    const tiktok = await account('TIKTOK', ['fr']);
    const instagramNl = await account('INSTAGRAM', ['nl']);
    const facebook = await account('FACEBOOK', ['fr']);
    return {
        prisma, app, project, video, slotAt, tiktok, instagramNl, facebook,
        cleanup: async () => {
            await prisma.socialPublication.deleteMany({ where: { projectId: project.id } });
            await prisma.socialAccount.deleteMany({ where: { projectId: project.id } });
            await prisma.scheduledSlot.deleteMany({ where: { projectId: project.id } });
            await prisma.video.deleteMany({ where: { projectId: project.id } });
            await prisma.program.deleteMany({ where: { projectId: project.id } });
            await prisma.projectVoice.deleteMany({ where: { projectId: project.id } });
            await prisma.project.delete({ where: { id: project.id } });
            await prisma.brand.delete({ where: { id: brand.id } });
            await app.close();
            await prisma.$disconnect();
        }
    };
}

test('le plan de publication propose la légende du type, l\'heure du créneau et les comptes éligibles', async () => {
    const f = await fixture();
    try {
        assert.equal((await f.app.inject(`/videos/${f.video.id}/publication-plan`)).statusCode, 401);
        const plan = (await f.app.inject({ url: `/videos/${f.video.id}/publication-plan`, headers })).json();
        assert.match(plan.caption, /^Quiz du jour !/);
        assert.match(plan.caption, /rijpermis\.be/);
        assert.deepEqual(plan.hashtags, ['#permis']);
        assert.equal(plan.suggestedScheduledAt, f.slotAt.toISOString());
        assert.equal(plan.publishingEnabled, false);
        const byPlatform = Object.fromEntries(plan.accounts.map((a: { platform: string }) => [a.platform, a]));
        assert.equal(byPlatform.TIKTOK.selectedByDefault, true);
        assert.equal(byPlatform.INSTAGRAM.eligible, false, 'compte réservé au néerlandais');
        assert.equal(byPlatform.FACEBOOK.eligible, true);
        assert.equal(byPlatform.FACEBOOK.selectedByDefault, false, 'Facebook ne fait pas partie des réseaux du programme');
    } finally { await f.cleanup(); }
});

test('valider et programmer : tout est vérifié avant d\'approuver, puis une publication par compte, sans doublon', async () => {
    const f = await fixture();
    const url = `/videos/${f.video.id}/approve-and-schedule`;
    const base = { reviewedBy: 'admin', caption: 'Quiz du jour !', hashtags: ['#permis'] };
    try {
        const refused = await f.app.inject({ method: 'POST', url, headers, payload: { ...base, scheduledAt: f.slotAt.toISOString(), socialAccountIds: [f.tiktok.id, f.instagramNl.id] } });
        assert.equal(refused.statusCode, 409);
        const past = await f.app.inject({ method: 'POST', url, headers, payload: { ...base, scheduledAt: new Date(Date.now() - 60_000).toISOString(), socialAccountIds: [f.tiktok.id] } });
        assert.equal(past.statusCode, 400);
        assert.equal((await f.prisma.video.findUniqueOrThrow({ where: { id: f.video.id } })).validationStatus, 'PENDING_APPROVAL', 'aucune approbation après un refus');

        const payload = { ...base, scheduledAt: f.slotAt.toISOString(), socialAccountIds: [f.tiktok.id, f.facebook.id] };
        const ok = await f.app.inject({ method: 'POST', url, headers, payload });
        assert.equal(ok.statusCode, 200, ok.body);
        const body = ok.json();
        assert.equal(body.video.validationStatus, 'APPROVED');
        assert.equal(body.publications.length, 2);
        assert.ok(body.publications.every((p: { status: string; scheduledAt: string }) => p.status === 'SCHEDULED' && p.scheduledAt === f.slotAt.toISOString()));

        const again = await f.app.inject({ method: 'POST', url, headers, payload });
        assert.equal(again.statusCode, 200);
        assert.equal(await f.prisma.socialPublication.count({ where: { videoId: f.video.id } }), 2, 'un second clic ne crée aucun doublon');
    } finally { await f.cleanup(); }
});

test('valider sans programmer reste possible (aucun compte choisi)', async () => {
    const f = await fixture();
    try {
        const ok = await f.app.inject({ method: 'POST', url: `/videos/${f.video.id}/approve-and-schedule`, headers, payload: { reviewedBy: 'admin', caption: 'x', hashtags: [], socialAccountIds: [] } });
        assert.equal(ok.statusCode, 200, ok.body);
        assert.equal(ok.json().publications.length, 0);
        assert.equal(ok.json().video.status, 'COMPLETED');
    } finally { await f.cleanup(); }
});

test('la voix du projet se configure pour sa langue', async () => {
    const f = await fixture();
    try {
        const put = await f.app.inject({ method: 'PUT', url: `/projects/${f.project.id}/voice`, headers, payload: { voiceId: 'abcDEF123', model: 'eleven_multilingual_v2' } });
        assert.equal(put.statusCode, 200, put.body);
        assert.equal(put.json().language, 'fr');
        const project = (await f.app.inject({ url: `/projects/${f.project.id}`, headers })).json();
        assert.equal(project.voices[0].voiceId, 'abcDEF123');
        assert.equal(project.brand.name, 'RijPermis');
    } finally { await f.cleanup(); }
});
