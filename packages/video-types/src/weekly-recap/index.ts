// Type « Récap hebdomadaire » (vidéo longue, ~8 min) : reprend les concepts et les questions de la
// semaine du projet, complétés si besoin par des questions peu utilisées de la source de contenu.
// Aucun texte inventé : tout provient de vidéos déjà produites ou de la source officielle.
import type { Language, SourceQuestion } from '@fako/content-sources';
import type { VideoTypeModule } from '../contract.js';
import { VideoRequestError } from '../errors.js';
import { getQuestionUsageStats } from '../daily-quiz/rotation.js';
import { listFullCatalogue } from '../daily-quiz/select.js';
import { DAILY_QUIZ, extraQuestionsOf } from '../daily-quiz/index.js';
import { EXPLAIN_CONCEPT, type ConceptContent } from '../explain-concept/index.js';
import { renderStory, type DraftScene } from '../story/render.js';
import { displayUrl, storyStrings } from '../story/i18n.js';

export const WEEKLY_RECAP = 'weekly-recap';

export type WeeklyRecapParams = { conceptCount: number; quizCount: number; hashtags: string[]; captionIntro: string };

export type RecapQuestion = Pick<SourceQuestion, 'id' | 'question' | 'options' | 'correctOptionIds' | 'category'> & { explanation: string | null };
export type RecapConcept = { topic: string; title: string; points: string[]; narration: string };
export type RecapContent = { periodStart: string; periodEnd: string; concepts: RecapConcept[]; questions: RecapQuestion[] };

const WEEK_MS = 7 * 24 * 3600 * 1000;
const MAX_OPTIONS = 6;

function usable(question: SourceQuestion) {
    return question.correctOptionIds.length === 1 && question.options.length >= 2 && question.options.length <= MAX_OPTIONS;
}

function toRecapQuestion(question: SourceQuestion): RecapQuestion {
    return {
        id: question.id, question: question.question, options: question.options, correctOptionIds: question.correctOptionIds, category: question.category,
        explanation: question.explanation?.status === 'APPROVED' ? question.explanation.text : null
    };
}

export const weeklyRecap: VideoTypeModule<WeeklyRecapParams> = {
    id: WEEKLY_RECAP,
    label: 'Récap hebdomadaire',
    description: 'Vidéo longue qui reprend les concepts et les questions de la semaine, pour réviser d\'un coup.',
    paramsSchema: {
        type: 'object', additionalProperties: false, required: ['conceptCount', 'quizCount', 'hashtags', 'captionIntro'],
        properties: {
            conceptCount: { type: 'integer', minimum: 0, maximum: 14 },
            quizCount: { type: 'integer', minimum: 1, maximum: 40 },
            hashtags: { type: 'array', maxItems: 30, items: { type: 'string', pattern: '^#?[\\p{L}\\p{N}_]{1,100}$' } },
            captionIntro: { type: 'string', maxLength: 300 }
        }
    },
    defaultParams: { conceptCount: 5, quizCount: 14, hashtags: [], captionIntro: '' },
    defaultDuration: { minSeconds: 360, maxSeconds: 600 },
    requiresContentSource: false,

    async prepare(context, deps) {
        const { prisma, project, params } = context;
        // Dans un lot hebdomadaire, le récap reprend les vidéos programmées la même semaine (elles
        // viennent d'être préparées, avant le récap) ; sinon, celles produites les 7 derniers jours.
        const periodEnd = context.week ? new Date(`${context.week.end}T23:59:59.999Z`) : new Date();
        const periodStart = context.week ? new Date(`${context.week.start}T00:00:00.000Z`) : new Date(periodEnd.getTime() - WEEK_MS);
        const weekVideos = await prisma.video.findMany({
            where: context.week
                ? { projectId: project.id, videoType: { in: [EXPLAIN_CONCEPT, DAILY_QUIZ] }, status: { not: 'FAILED' }, validationStatus: { not: 'REJECTED' },
                    scheduledSlot: { scheduledDate: { gte: periodStart, lte: new Date(`${context.week.end}T00:00:00.000Z`) } } }
                : { projectId: project.id, createdAt: { gte: periodStart }, videoType: { in: [EXPLAIN_CONCEPT, DAILY_QUIZ] },
                    status: { in: ['WAITING_APPROVAL', 'COMPLETED'] }, validationStatus: { not: 'REJECTED' } },
            orderBy: { createdAt: 'asc' }
        });

        const concepts: RecapConcept[] = weekVideos.filter(v => v.videoType === EXPLAIN_CONCEPT).slice(-params.conceptCount).map(video => {
            const content = video.content as unknown as ConceptContent;
            return { topic: content.topic, title: content.script.title, points: content.script.points, narration: content.script.narration.points };
        });

        const questions: RecapQuestion[] = [];
        const seen = new Set<string>();
        for (const video of weekVideos.filter(v => v.videoType === DAILY_QUIZ && v.snapshot)) {
            for (const question of [video.snapshot as unknown as SourceQuestion, ...extraQuestionsOf(video.content).map(extra => extra.snapshot)]) {
                if (questions.length < params.quizCount && usable(question) && !seen.has(question.id)) { questions.push(toRecapQuestion(question)); seen.add(question.id); }
            }
        }
        // Complément : questions les moins utilisées de la source, pour atteindre la durée visée.
        if (questions.length < params.quizCount && deps.contentSource) {
            const usage = await getQuestionUsageStats(prisma, project.id, context.language as Language);
            const catalogue = (await listFullCatalogue(deps.contentSource, context.language as Language)).filter(q => usable(q) && !seen.has(q.id));
            catalogue.sort((a, b) => (usage.byQuestion.get(a.id)?.count ?? 0) - (usage.byQuestion.get(b.id)?.count ?? 0)
                || (usage.byQuestion.get(a.id)?.lastUsedAt.getTime() ?? 0) - (usage.byQuestion.get(b.id)?.lastUsedAt.getTime() ?? 0));
            for (const question of catalogue.slice(0, params.quizCount - questions.length)) questions.push(toRecapQuestion(question));
        }
        if (concepts.length + questions.length < 3) throw new VideoRequestError(409, 'Not enough content this week for a recap');

        const content: RecapContent = { periodStart: periodStart.toISOString(), periodEnd: periodEnd.toISOString(), concepts, questions };
        const t = storyStrings(context.language);
        return { title: `${t.recapKicker} · ${t.recapTitle(concepts.length, questions.length)}`.slice(0, 300), content: content as never };
    },

    async render(input, deps, outputPath) {
        const t = storyStrings(input.video.language);
        const content = input.video.content as unknown as RecapContent;
        const url = input.brand.websiteUrl;
        const scenes: DraftScene[] = [{
            kind: 'title', kicker: t.recapKicker, title: t.recapTitle(content.concepts.length, content.questions.length), subtitle: null,
            narrationText: `${t.recapKicker}. ${t.recapTitle(content.concepts.length, content.questions.length)}.`, minSeconds: 4
        }];
        for (const concept of content.concepts) {
            scenes.push({ kind: 'points', heading: concept.title, points: concept.points, narrationText: `${concept.title}. ${concept.narration}`, minSeconds: 8 });
        }
        if (content.questions.length) scenes.push({ kind: 'title', kicker: null, title: t.recapQuizIntro, subtitle: null, narrationText: `${t.recapQuizIntro} !`, minSeconds: 2 });
        for (const question of content.questions) {
            const letters = question.options.map((_, index) => String.fromCharCode(65 + index));
            const correctIndex = question.options.findIndex(option => option.id === question.correctOptionIds[0]);
            scenes.push({
                kind: 'quiz', question: question.question, options: question.options, correctOptionId: question.correctOptionIds[0],
                explanation: question.explanation, imageFileName: null, countdownSeconds: 3, minSeconds: 4,
                narrationText: [question.question, ...question.options.map((option, index) => t.option(letters[index], option.text))].join(' '),
                revealNarrationText: [t.answerIs(letters[correctIndex], question.options[correctIndex].text), question.explanation].filter(Boolean).join(' ')
            });
        }
        scenes.push({ kind: 'cta', heading: t.defaultCta(input.brand.name), text: t.defaultCtaText, url: url ? displayUrl(url) : input.brand.name, qrUrl: url,
            narrationText: t.recapOutro(input.brand.name), minSeconds: 5 });
        return renderStory(input, deps, outputPath, { label: t.recapLabel, scenes });
    },

    caption(video, brand, params) {
        const text = [params.captionIntro?.trim(), video.title, brand.websiteUrl].filter(Boolean).join('\n\n');
        return { caption: text.slice(0, 2200), hashtags: params.hashtags.map(tag => (tag.startsWith('#') ? tag : `#${tag}`)) };
    }
};
