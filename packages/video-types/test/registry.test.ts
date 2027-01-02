import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultRegistry, dailyQuiz, VideoRequestError, VideoTypeRegistry, type VideoTypeModule } from '../src/index.js';

test('le registre par défaut contient le Quiz du jour', () => {
    const registry = createDefaultRegistry();
    assert.ok(registry.has('daily-quiz'));
    assert.equal(registry.get('daily-quiz'), dailyQuiz);
});

test('un type inconnu est refusé avec une erreur 422', () => {
    assert.throws(() => createDefaultRegistry().get('nope'), (error: unknown) => error instanceof VideoRequestError && error.statusCode === 422);
});

test('les paramètres sont complétés par les valeurs par défaut puis validés', () => {
    const registry = createDefaultRegistry();
    assert.deepEqual(registry.resolveParams('daily-quiz', {}), { hashtags: [], captionIntro: '' });
    assert.deepEqual(registry.resolveParams('daily-quiz', { hashtags: ['permis'] }), { hashtags: ['permis'], captionIntro: '' });
    assert.throws(() => registry.resolveParams('daily-quiz', { inconnu: true }), (error: unknown) => error instanceof VideoRequestError && error.statusCode === 400);
});

test('un nouveau type s\'enregistre sans rien modifier d\'autre, et un identifiant ne peut pas être enregistré deux fois', () => {
    const custom: VideoTypeModule<{ message: string }> = {
        id: 'invitation-test', label: 'Test', description: 'Test', requiresContentSource: false,
        paramsSchema: { type: 'object', required: ['message'], properties: { message: { type: 'string' } } },
        defaultParams: { message: 'Bonjour' }, defaultDuration: { minSeconds: 20, maxSeconds: 40 },
        prepare: async () => ({ content: {} }), render: async () => ({ durationSeconds: 1 }), caption: () => ({ caption: '', hashtags: [] })
    };
    const registry = new VideoTypeRegistry().register(custom);
    assert.deepEqual(registry.resolveParams('invitation-test', {}), { message: 'Bonjour' });
    assert.throws(() => registry.register(custom));
    assert.throws(() => new VideoTypeRegistry().register({ ...custom, id: 'Bad Id' }));
});

test('la légende du quiz reprend l\'accroche, la question, le site de la marque et les hashtags', () => {
    const caption = dailyQuiz.caption(
        { snapshot: { question: 'Qui a la priorité ?' } } as never,
        { slug: 'rijpermis', name: 'RijPermis', websiteUrl: 'https://rijpermis.be', colors: {} as never },
        { hashtags: ['permis', '#quiz'], captionIntro: 'Quiz du jour !' }
    );
    assert.equal(caption.caption, 'Quiz du jour !\n\nQui a la priorité ?\n\nhttps://rijpermis.be');
    assert.deepEqual(caption.hashtags, ['#permis', '#quiz']);
});

test('durée minimale : le manque est ajouté après les réponses des quiz, sinon aux points clés et à l\'écran final', async () => {
    const { extendToMinimum } = await import('../src/story/render.js');
    const { sceneSeconds } = await import('@fako/video-templates');
    const base = { narrationText: null, narration: null };
    const quiz = { ...base, kind: 'quiz' as const, question: 'Q ?', options: [{ id: 'A', text: 'a' }, { id: 'B', text: 'b' }], correctOptionId: 'A', explanation: null,
        imageFileName: null, revealNarrationText: null, revealNarration: null, countdownSeconds: 3, minSeconds: 4 };
    const title = { ...base, kind: 'title' as const, kicker: null, title: 'T', subtitle: null, minSeconds: 3 };
    const cta = { ...base, kind: 'cta' as const, heading: 'H', text: null, url: 'x.be', qrFileName: null, minSeconds: 4 };
    const total = (scenes: Parameters<typeof extendToMinimum>[0]) => scenes.reduce((sum, s) => sum + sceneSeconds(s) + 0.35, 0);

    const quizzes = extendToMinimum([title, quiz, quiz, cta], 0.35, 60);
    assert.ok(total(quizzes) >= 60);
    assert.deepEqual(quizzes.map(s => s.kind === 'quiz' ? (s.revealHoldSeconds ?? 0) > 0 : s.minSeconds), [3, true, true, 4], 'seuls les quiz sont allongés');

    const points = { ...base, kind: 'points' as const, heading: 'P', points: ['a'], minSeconds: 5 };
    const story = extendToMinimum([title, points, cta], 0.35, 60);
    assert.ok(total(story) >= 60);
    assert.equal(story[0].minSeconds, 3, 'le titre ne bouge pas');

    const long = [title, points, cta];
    assert.equal(extendToMinimum(long, 0.35, 5), long, 'déjà assez longue : inchangée');
    assert.equal(extendToMinimum(long, 0.35, undefined), long);
});
