import { test } from 'node:test';
import './_test-env.js';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createPrismaClient } from '@fako/db';
import { MockTTSProvider } from '@fako/ai-providers';
import { LocalMediaStorage, MockContentSourceProvider, mockQuestion, type SourceQuestion } from '@fako/content-sources';
import { LocalVideoStorage } from '@fako/media-engine';
import { generateVideo, requestVideo } from '@fako/video-pipeline';
import { sceneSeconds, type BrandedStoryProps } from '@fako/video-templates';
import type { ConceptContent, InviteContent, JsonRequest, RecapContent, TextGenerator } from '@fako/video-types';

const brandAssetsRoot = resolve(import.meta.dirname, '../../../../assets/brands');

function question(id: string, category: string, withExplanation = true): SourceQuestion {
    return { ...mockQuestion, id, category, question: `Question ${id} ?`, contentHash: `sha256:${createHash('sha256').update(id).digest('hex')}`,
        explanation: withExplanation ? { text: `Explication officielle ${id}.`, status: 'APPROVED' } : null };
}

const catalogue = [question('p1', 'Priorité'), question('p2', 'Priorité'), question('v1', 'Vitesse'), question('v2', 'Vitesse'), question('s1', 'Stationnement', false)];

const conceptScript = {
    title: 'La priorité de droite', hook: 'La règle de base aux carrefours.', points: ['Cède à droite.', 'Sauf signalisation contraire.', 'Ralentis à l\'approche.'],
    tip: 'Regarde toujours à droite en premier.', narration: { intro: 'Intro.', points: 'Points.', tip: 'Astuce.', outro: 'Entraîne-toi.' }
};

class FakeGenerator implements TextGenerator {
    readonly name = 'fake'; readonly model = 'fake-model';
    requests: JsonRequest[] = [];
    constructor(private readonly override?: (request: JsonRequest) => unknown) {}
    async generateJson<T>(request: JsonRequest) {
        this.requests.push(request);
        if (this.override) return { value: this.override(request) as T };
        if (request.name === 'concept_script') return { value: conceptScript as T };
        const input = request.input as { script: InviteContent['script'] };
        return { value: { ...input.script, title: `${input.script.title} (reformulé)` } as T };
    }
}

async function fixture() {
    const prisma = createPrismaClient();
    const dir = await mkdtemp(join(tmpdir(), 'fako-types-'));
    const brand = await prisma.brand.findUnique({ where: { slug: 'rijpermis' } }) ? null : await prisma.brand.create({ data: {
        slug: `rijpermis-${randomUUID().slice(0, 6)}`, name: 'RijPermis', websiteUrl: 'https://rijpermis.be', logoKey: 'rijpermis/logo.jpg',
        colors: { primary: '#1e6fe8', secondary: '#0a1540', accent: '#ff5a1f', background: '#ffffff', text: '#0a1540' }
    } });
    const project = await prisma.project.create({ data: { name: `Types ${randomUUID()}`, brandId: brand?.id, language: 'fr', contentSource: 'rijpermis' } });
    await prisma.projectVoice.create({ data: { projectId: project.id, language: 'fr', voiceId: 'v-fr', model: 'eleven_multilingual_v2', settings: {} } });
    const program = (videoType: string, params: object = {}, extra: object = {}) => prisma.program.create({ data: { projectId: project.id, videoType, name: `${videoType} ${randomUUID()}`, params, ...extra } });
    const provider = new MockContentSourceProvider(catalogue);
    const deps = (textGenerator?: TextGenerator) => ({ contentSourceFor: () => provider, mediaStorage: new LocalMediaStorage(join(dir, 'media')), brandAssetsRoot, textGenerator });
    const rendered: BrandedStoryProps[] = [];
    const renderDeps = {
        ttsProvider: new MockTTSProvider(), videoStorage: new LocalVideoStorage(join(dir, 'videos')), publicDir: join(dir, 'public'), mediaRoot: join(dir, 'media'), brandAssetsRoot,
        renderAndMeasure: async (props: unknown, outputPath: string) => {
            rendered.push(props as BrandedStoryProps);
            await writeFile(outputPath, 'fake mp4');
            return { durationInSeconds: 42 };
        }
    };
    return {
        prisma, project, program, deps, renderDeps, rendered, dir,
        cleanup: async () => {
            await prisma.video.deleteMany({ where: { projectId: project.id } });
            await prisma.program.deleteMany({ where: { projectId: project.id } });
            await prisma.projectVoice.deleteMany({ where: { projectId: project.id } });
            await prisma.project.delete({ where: { id: project.id } });
            if (brand) await prisma.brand.delete({ where: { id: brand.id } });
            await prisma.$disconnect();
            await rm(dir, { recursive: true, force: true });
        }
    };
}

test('Explication d\'un concept : thème choisi en rotation, script écrit à partir des faits sourcés, rendu aux couleurs de la marque', async () => {
    const f = await fixture();
    try {
        const program = await f.program('explain-concept');
        await assert.rejects(requestVideo(f.prisma, f.deps(), { projectId: f.project.id, programId: program.id, requestId: randomUUID() }), /AI text generation is not configured/);

        const generator = new FakeGenerator();
        const first = (await requestVideo(f.prisma, f.deps(generator), { projectId: f.project.id, programId: program.id, requestId: randomUUID() })).video;
        const second = (await requestVideo(f.prisma, f.deps(generator), { projectId: f.project.id, programId: program.id, requestId: randomUUID() })).video;
        const [a, b] = [first, second].map(v => v.content as unknown as ConceptContent);
        assert.equal(first.videoType, 'explain-concept');
        assert.equal(first.title, 'La priorité de droite');
        assert.ok(a.sourced);
        assert.equal(a.facts.length, 2, 'seules les questions avec une explication approuvée servent de faits');
        assert.notEqual(a.topic, b.topic, 'la catégorie suivante est choisie en rotation');
        assert.ok(!['Stationnement'].includes(a.topic), 'une catégorie sans explication approuvée n\'est jamais retenue');
        assert.match(generator.requests[0].instructions, /Use ONLY the supplied facts/);

        await generateVideo(f.prisma, first.id, f.renderDeps, { attempt: 1, maxAttempts: 3 });
        const done = await f.prisma.video.findUniqueOrThrow({ where: { id: first.id } });
        assert.equal(done.status, 'WAITING_APPROVAL');
        assert.equal(done.durationSeconds, 42);
        const props = f.rendered.at(-1)!;
        assert.deepEqual(props.scenes.map(s => s.kind), ['title', 'points', 'title', 'cta']);
        assert.equal(props.theme.primary, '#1e6fe8');
        assert.ok(props.brand.logoFileName, 'le logo de la marque est intégré');
        const cta = props.scenes.at(-1)!;
        assert.ok(cta.kind === 'cta' && cta.qrFileName && cta.url === 'rijpermis.be');
        await access(join(f.renderDeps.publicDir, (cta as { qrFileName: string }).qrFileName));
        assert.ok(props.scenes.every(s => s.narration), 'chaque scène a sa voix off');
    } finally { await f.cleanup(); }
});

test('Quiz du jour : habillé aux couleurs de la marque, question, propositions et réponse reprises telles quelles', async () => {
    const f = await fixture();
    try {
        const program = await f.program('daily-quiz', {}, { minDurationSeconds: 60, maxDurationSeconds: 90 });
        const { video } = await requestVideo(f.prisma, f.deps(), { projectId: f.project.id, programId: program.id, requestId: randomUUID() });
        const source = video.snapshot as unknown as SourceQuestion;
        await generateVideo(f.prisma, video.id, f.renderDeps, { attempt: 1, maxAttempts: 3 });
        assert.equal((await f.prisma.video.findUniqueOrThrow({ where: { id: video.id } })).status, 'WAITING_APPROVAL');
        const props = f.rendered.at(-1)!;
        assert.equal(props.label, 'Quiz');
        assert.deepEqual(props.scenes.map(s => s.kind), ['title', 'quiz', 'quiz', 'cta'], 'deux questions par vidéo');
        const extra = (video.content as { extraQuestions: { questionId: string; snapshot: SourceQuestion }[] }).extraQuestions;
        assert.equal(extra.length, 1);
        assert.notEqual(extra[0].questionId, source.id);
        const second = props.scenes[2];
        assert.ok(second.kind === 'quiz' && second.question === extra[0].snapshot.question);
        assert.match(second.narrationText!, /^Deuxième question\./);
        // Durée minimale du programme (60 s par défaut) : le manque est ajouté après les réponses.
        const total = props.scenes.reduce((sum, s) => sum + sceneSeconds(s) + props.interSceneSilenceSeconds, 0);
        assert.ok(total >= 59.9, `durée ${total}`);
        assert.ok(props.scenes.filter(s => s.kind === 'quiz').every(s => s.kind === 'quiz' && (s.revealHoldSeconds ?? 0) > 0));
        assert.equal(props.theme.primary, '#1e6fe8', 'palette de la marque du projet');
        assert.ok(props.brand.logoFileName, 'le logo de la marque est intégré');
        const quiz = props.scenes[1];
        assert.ok(quiz.kind === 'quiz');
        assert.equal(quiz.question, source.question);
        assert.deepEqual(quiz.options, source.options.map(o => ({ id: o.id, text: o.text })));
        assert.equal(quiz.correctOptionId, source.correctOptionIds[0]);
        assert.equal(quiz.explanation, source.explanation?.status === 'APPROVED' ? source.explanation.text : null);
        assert.match(quiz.revealNarrationText!, /La bonne réponse est/);
        assert.ok(props.scenes.every(s => s.narration), 'chaque scène a sa voix off');
    } finally { await f.cleanup(); }
});

test('Story quiz : 15 s, format story, fond sonore, sans voix off, bonne réponse à la fin', async () => {
    const f = await fixture();
    try {
        const quizProgram = await f.program('daily-quiz');
        const storyProgram = await f.program('quiz-story', {}, { slots: ['12:00', '19:00'] });
        const quiz = (await requestVideo(f.prisma, f.deps(), { projectId: f.project.id, programId: quizProgram.id, requestId: randomUUID() })).video;
        await f.prisma.scheduledSlot.create({ data: { projectId: f.project.id, programId: quizProgram.id, language: 'fr', scheduledDate: new Date('2027-01-04T00:00:00.000Z'),
            slotTime: '16:00', scheduledAt: new Date('2027-01-04T15:00:00.000Z'), status: 'DISPATCHED', videoId: quiz.id } });
        await assert.rejects(requestVideo(f.prisma, f.deps(), { projectId: f.project.id, programId: storyProgram.id, requestId: randomUUID(), slot: { scheduledDate: '2027-01-05', slotTime: '12:00' } }), /No daily quiz this day/);
        const story = (await requestVideo(f.prisma, f.deps(), { projectId: f.project.id, programId: storyProgram.id, requestId: randomUUID(), slot: { scheduledDate: '2027-01-04', slotTime: '19:00' } })).video;
        const extra = (quiz.content as { extraQuestions: { questionId: string }[] }).extraQuestions[0];
        assert.equal((story.content as { questionId: string }).questionId, extra.questionId, '19:00 = 2e créneau = 2e question');

        const ttsCalls = (f.renderDeps.ttsProvider as MockTTSProvider).calls;
        await generateVideo(f.prisma, story.id, f.renderDeps, { attempt: 1, maxAttempts: 3 });
        const props = f.rendered.at(-1)!;
        assert.equal(props.layout, 'story');
        assert.ok(props.backgroundAudio?.fileName.endsWith('.wav'));
        await access(join(f.renderDeps.publicDir, props.backgroundAudio!.fileName));
        assert.deepEqual(props.scenes.map(s => s.kind), ['quiz']);
        assert.equal(props.scenes.reduce((sum, s) => sum + sceneSeconds(s) + props.interSceneSilenceSeconds, 0), 15);
        assert.ok(props.scenes.every(s => !s.narration), 'pas de voix off');
        assert.equal((f.renderDeps.ttsProvider as MockTTSProvider).calls, ttsCalls, 'aucun crédit ElevenLabs consommé');
        await f.prisma.scheduledSlot.deleteMany({ where: { projectId: f.project.id } });
    } finally { await f.cleanup(); }
});

test('Explication d\'un concept : un script de l\'IA hors format est refusé', async () => {
    const f = await fixture();
    try {
        const program = await f.program('explain-concept');
        const generator = new FakeGenerator(() => ({ ...conceptScript, points: ['1', '2', '3', '4', '5', '6'] }));
        await assert.rejects(requestVideo(f.prisma, f.deps(generator), { projectId: f.project.id, programId: program.id, requestId: randomUUID() }), /expected format/);
    } finally { await f.cleanup(); }
});

test('Invitation au groupe : variantes en rotation sans IA, reformulation avec IA, lien et QR code vers le site', async () => {
    const f = await fixture();
    try {
        const program = await f.program('group-invite', { useAi: true });
        const v1 = (await requestVideo(f.prisma, f.deps(), { projectId: f.project.id, programId: program.id, requestId: randomUUID() })).video;
        const v2 = (await requestVideo(f.prisma, f.deps(), { projectId: f.project.id, programId: program.id, requestId: randomUUID() })).video;
        const [c1, c2] = [v1, v2].map(v => v.content as unknown as InviteContent);
        assert.equal(c1.variant, 0);
        assert.equal(c2.variant, 1);
        assert.equal(c1.aiRewritten, false);
        assert.match(c1.script.narration.steps, /RijPermis/);

        // IA en échec (crédit épuisé…) : la variante écrite à la main est utilisée, la vidéo n'échoue pas.
        const failing = new FakeGenerator(() => { throw new Error('AI_HTTP_429 (insufficient_quota)'); });
        const fallback = (await requestVideo(f.prisma, f.deps(failing), { projectId: f.project.id, programId: program.id, requestId: randomUUID() })).video;
        assert.equal((fallback.content as unknown as InviteContent).aiRewritten, false);
        assert.doesNotMatch((fallback.content as unknown as InviteContent).script.title, /reformulé/);

        const v3 = (await requestVideo(f.prisma, f.deps(new FakeGenerator()), { projectId: f.project.id, programId: program.id, requestId: randomUUID() })).video;
        const c3 = v3.content as unknown as InviteContent;
        assert.equal(c3.aiRewritten, true);
        assert.match(c3.script.title, /reformulé/);

        await generateVideo(f.prisma, v1.id, f.renderDeps, { attempt: 1, maxAttempts: 3 });
        const props = f.rendered.at(-1)!;
        assert.deepEqual(props.scenes.map(s => s.kind), ['title', 'points', 'cta']);
        assert.equal(props.label, 'Groupes');
    } finally { await f.cleanup(); }
});

test('Récap hebdomadaire : reprend les vidéos de la semaine et complète avec des questions peu utilisées', async () => {
    const f = await fixture();
    try {
        const generator = new FakeGenerator();
        const concept = await f.program('explain-concept');
        const quiz = await f.program('daily-quiz');
        const conceptVideo = (await requestVideo(f.prisma, f.deps(generator), { projectId: f.project.id, programId: concept.id, requestId: randomUUID() })).video;
        const quizVideo = (await requestVideo(f.prisma, f.deps(), { projectId: f.project.id, programId: quiz.id, requestId: randomUUID() })).video;
        await f.prisma.video.updateMany({ where: { id: { in: [conceptVideo.id, quizVideo.id] } }, data: { status: 'WAITING_APPROVAL' } });

        const recapProgram = await f.program('weekly-recap', { quizCount: 3, conceptCount: 5 }, { minDurationSeconds: 360, maxDurationSeconds: 600 });
        const recap = (await requestVideo(f.prisma, f.deps(), { projectId: f.project.id, programId: recapProgram.id, requestId: randomUUID() })).video;
        const content = recap.content as unknown as RecapContent;
        assert.equal(content.concepts.length, 1);
        assert.equal(content.concepts[0].title, 'La priorité de droite');
        assert.equal(content.questions.length, 3);
        assert.equal(content.questions[0].id, quizVideo.questionId, 'la question de la semaine vient en premier');
        assert.equal(new Set(content.questions.map(q => q.id)).size, 3, 'jamais deux fois la même question');

        await generateVideo(f.prisma, recap.id, f.renderDeps, { attempt: 1, maxAttempts: 3 });
        const props = f.rendered.at(-1)!;
        assert.deepEqual(props.scenes.map(s => s.kind), ['title', 'points', 'title', 'quiz', 'quiz', 'quiz', 'cta']);
        const quizScene = props.scenes[3];
        assert.ok(quizScene.kind === 'quiz' && quizScene.revealNarration && quizScene.revealNarrationText?.includes('La bonne réponse est'));
    } finally { await f.cleanup(); }
});

test('Récap hebdomadaire : sans contenu suffisant, la demande est refusée clairement', async () => {
    const f = await fixture();
    try {
        const recapProgram = await f.program('weekly-recap', { quizCount: 3 });
        const deps = { ...f.deps(), contentSourceFor: () => undefined };
        await assert.rejects(requestVideo(f.prisma, deps, { projectId: f.project.id, programId: recapProgram.id, requestId: randomUUID() }), /Not enough content/);
    } finally { await f.cleanup(); }
});
