// Type de vidéo « Quiz du jour » : une question de la source de contenu du projet (rotation sans
// répétition), narrée puis rendue avec le template BrandedStory, aux couleurs de la marque.
import { join } from 'node:path';
import type { Prisma } from '@prisma/client';
import { getVideoMetadata } from '@remotion/renderer';
import { snapshotHash, type ContentSourceProvider, type Language, type MediaStorage, type SourceQuestion } from '@fako/content-sources';
import { renderQuizVideo, stageImage } from '@fako/media-engine';
import { buildQuizVideoProps, type QuizVideoProps } from '@fako/video-templates';
import type { RenderAndMeasure, VideoTypeModule } from '../contract.js';
import { renderStory, type DraftScene } from '../story/render.js';
import { displayUrl, storyStrings } from '../story/i18n.js';
import { VideoRequestError } from '../errors.js';
import { getQuestionUsageStats, type UsageStats } from './rotation.js';
import { selectRijPermisQuestion } from './select.js';

export * from './rotation.js';
export * from './select.js';

export const DAILY_QUIZ = 'daily-quiz';

export type DailyQuizParams = {
    /** Hashtags ajoutés à la légende de publication. */
    hashtags: string[];
    /** Phrase d'accroche ajoutée avant la question dans la légende. */
    captionIntro: string;
};

/** Ancien rendu QuizDuJour (palette fixe), conservé pour les appels existants ; le quiz du jour utilise BrandedStory. */
export const renderAndMeasureQuizVideo: RenderAndMeasure = async (props, outputPath, publicDir) => {
    await renderQuizVideo(props as QuizVideoProps, { outputPath, publicDir });
    const meta = await getVideoMetadata(outputPath);
    if (!meta.durationInSeconds || !Number.isFinite(meta.durationInSeconds)) throw new Error('QUIZ_VIDEO_INVALID_DURATION');
    return { durationInSeconds: meta.durationInSeconds };
};

/** Question supplémentaire d'un quiz (la première est tracée sur la ligne Video elle-même). */
export type ExtraQuestion = {
    questionId: string; contentHash: string; snapshotHash: string; category: string; snapshot: SourceQuestion;
    imageKey?: string; imageHash?: string; imageMimeType?: string;
};
export type DailyQuizContent = { questionId: string; extraQuestions?: ExtraQuestion[] };

export function extraQuestionsOf(content: unknown): ExtraQuestion[] {
    const extras = (content as Partial<DailyQuizContent> | null)?.extraQuestions;
    return Array.isArray(extras) ? extras : [];
}

function markUsed(usage: UsageStats, question: SourceQuestion) {
    const now = new Date();
    const previous = usage.byQuestion.get(question.id);
    usage.byQuestion.set(question.id, { count: (previous?.count ?? 0) + 1, lastUsedAt: now });
    usage.byCategory.set(question.category, now);
}

// La question complète vient déjà de la sélection : une seule requête, plus un téléchargement
// d'image éventuel (budget de 60 requêtes/minute de l'API RijPermis).
async function stageSourceImage(provider: ContentSourceProvider, mediaStorage: MediaStorage | undefined, question: SourceQuestion) {
    if (!mediaStorage) return {};
    const image = await provider.downloadImage(question);
    if (!image) return {};
    const stored = await mediaStorage.writeImage(image.bytes, image.extension);
    return { imageKey: stored.key, imageHash: stored.hash, imageMimeType: image.mimeType };
}

export const dailyQuiz: VideoTypeModule<DailyQuizParams> = {
    id: DAILY_QUIZ,
    label: 'Quiz du jour',
    description: 'Deux questions de la source de contenu du projet, sans répétition, avec révélation des bonnes réponses.',
    paramsSchema: {
        type: 'object', additionalProperties: false,
        required: ['hashtags', 'captionIntro'],
        properties: {
            hashtags: { type: 'array', maxItems: 30, items: { type: 'string', pattern: '^#?[\\p{L}\\p{N}_]{1,100}$' } },
            captionIntro: { type: 'string', maxLength: 300 }
        }
    },
    defaultParams: { hashtags: [], captionIntro: '' },
    defaultDuration: { minSeconds: 60, maxSeconds: 90 },
    requiresContentSource: true,

    // Deux questions par vidéo (pour dépasser la minute) : la première est tracée sur la ligne Video
    // comme avant ; la seconde, choisie par la même rotation, est conservée avec sa propre trace dans
    // content.extraQuestions et compte elle aussi comme « utilisée ».
    async prepare(context, deps) {
        const provider = deps.contentSource;
        if (!provider) throw new VideoRequestError(409, 'No content source configured for this project');
        const language = context.language as Language;
        const usage = await getQuestionUsageStats(context.prisma, context.project.id, language);
        const question = await selectRijPermisQuestion(provider, language, { usage, questionId: context.questionId });
        markUsed(usage, question);
        const second = await selectRijPermisQuestion(provider, language, { usage });
        const image = await stageSourceImage(provider, deps.mediaStorage, question);
        const extra: ExtraQuestion[] = [];
        if (second.id !== question.id && second.contentHash !== question.contentHash) {
            extra.push({ questionId: second.id, contentHash: second.contentHash, snapshotHash: snapshotHash(second), category: second.category,
                snapshot: second, ...(await stageSourceImage(provider, deps.mediaStorage, second)) });
        }
        const content: DailyQuizContent = { questionId: question.id, extraQuestions: extra };
        return {
            title: question.question.slice(0, 300),
            content: content as unknown as Prisma.InputJsonObject,
            source: {
                sourceId: provider.sourceId, origin: provider.origin, questionId: question.id,
                contentHash: question.contentHash, snapshotHash: snapshotHash(question), category: question.category,
                snapshot: question as unknown as Prisma.InputJsonObject, fetchedAt: new Date(), ...image
            }
        };
    },

    // Habillé comme les autres vidéos (BrandedStory : couleurs, polices et logo de la marque).
    // L'énoncé, les propositions et la bonne réponse sont repris tels quels de la source ;
    // l'explication n'apparaît que si la source en fournit une approuvée.
    async render(input, deps, outputPath) {
        const { video, brand } = input;
        if (!video.snapshot) throw new Error('QUIZ_VIDEO_MISSING_SNAPSHOT');
        const t = storyStrings(video.language);
        const entries = [
            { question: video.snapshot as unknown as SourceQuestion, imageKey: video.imageKey },
            ...extraQuestionsOf(video.content).map(extra => ({ question: extra.snapshot, imageKey: extra.imageKey ?? null }))
        ];
        const quizScenes: DraftScene[] = [];
        for (const entry of entries) {
            const checked = buildQuizVideoProps(entry.question, { imageFileName: null });
            const imageFileName = entry.imageKey && entry.question.image ? await stageImage(join(deps.mediaRoot, entry.imageKey), deps.publicDir) : null;
            const letters = checked.options.map((_, index) => String.fromCharCode(65 + index));
            const correctIndex = checked.options.findIndex(option => option.id === checked.correctOptionId);
            quizScenes.push({
                kind: 'quiz', question: checked.question, options: checked.options, correctOptionId: checked.correctOptionId,
                explanation: checked.explanation, imageFileName, countdownSeconds: checked.durations.countdownSeconds, minSeconds: 4,
                narrationText: [entries.length > 1 ? t.questionNumber(quizScenes.length + 1) : null, checked.question,
                    ...checked.options.map((option, index) => t.option(letters[index], option.text))].filter(Boolean).join(' '),
                revealNarrationText: [t.answerIs(letters[correctIndex], checked.options[correctIndex].text), checked.explanation].filter(Boolean).join(' ')
            });
        }
        const url = brand.websiteUrl;
        const category = (video.snapshot as unknown as SourceQuestion).category;
        return renderStory(input, deps, outputPath, {
            label: t.quizLabel,
            minTotalSeconds: input.program?.minDurationSeconds,
            scenes: [
                { kind: 'title', kicker: t.quizKicker, title: quizScenes.length > 1 ? t.quizTitleMany(quizScenes.length) : t.quizTitle, subtitle: category || null,
                    narrationText: quizScenes.length > 1 ? t.quizIntroMany(quizScenes.length) : t.quizIntro, minSeconds: 2.5 },
                ...quizScenes,
                { kind: 'cta', heading: t.defaultCta(brand.name), text: t.defaultCtaText, url: url ? displayUrl(url) : brand.name, qrUrl: url,
                    narrationText: t.quizOutro(brand.name), minSeconds: 4 }
            ]
        });
    },

    caption(video, brand, params) {
        const question = video.snapshot as unknown as SourceQuestion | null;
        const intro = params.captionIntro?.trim();
        const questions = [question?.question, ...extraQuestionsOf(video.content).map(extra => extra.snapshot.question)].filter(Boolean);
        const text = [intro, questions.map((q, i) => (questions.length > 1 ? `${i + 1}. ${q}` : q)).join('\n'), brand.websiteUrl].filter(Boolean).join('\n\n');
        const hashtags = (params.hashtags ?? []).map(tag => tag.startsWith('#') ? tag : `#${tag}`);
        return { caption: text.slice(0, 2200), hashtags };
    }
};
