// Type « Story quiz » : une mini-vidéo de 15 secondes pour les stories, par question du Quiz du jour.
// Image fixe aux couleurs de la marque (question, propositions, image de la question), fond sonore
// généré, et la bonne réponse qui s'allume pendant les 3 dernières secondes. Pas de voix off.
// Chaque créneau du programme correspond à une question du quiz du même jour : le 1er créneau à la
// 1re question, le 2e à la 2e. Les stories sont donc préparées après les quiz de la semaine.
import { join } from 'node:path';
import type { SourceQuestion } from '@fako/content-sources';
import { stageAmbientPad, stageImage } from '@fako/media-engine';
import { buildQuizVideoProps } from '@fako/video-templates';
import type { VideoTypeModule } from '../contract.js';
import { VideoRequestError } from '../errors.js';
import { DAILY_QUIZ, extraQuestionsOf, type ExtraQuestion } from '../daily-quiz/index.js';
import { renderStory } from '../story/render.js';
import { storyStrings } from '../story/i18n.js';

export const QUIZ_STORY = 'quiz-story';
const STORY_SECONDS = 15;
const REVEAL_SECONDS = 3;

export type QuizStoryParams = { hashtags: string[]; captionIntro: string };
export type QuizStoryContent = {
    /** Vidéo Quiz du jour d'où vient la question (une story est refaite si ce quiz a été refait). */
    sourceVideoId: string; questionIndex: number; questionId: string; question: SourceQuestion; imageKey: string | null;
};

export const quizStory: VideoTypeModule<QuizStoryParams> = {
    id: QUIZ_STORY,
    label: 'Story quiz',
    description: 'Mini-vidéo de 15 s pour les stories : une question du Quiz du jour du même jour, avec la bonne réponse à la fin et un fond sonore.',
    paramsSchema: {
        type: 'object', additionalProperties: false, required: ['hashtags', 'captionIntro'],
        properties: {
            hashtags: { type: 'array', maxItems: 30, items: { type: 'string', pattern: '^#?[\\p{L}\\p{N}_]{1,100}$' } },
            captionIntro: { type: 'string', maxLength: 300 }
        }
    },
    defaultParams: { hashtags: [], captionIntro: '' },
    defaultDuration: { minSeconds: STORY_SECONDS, maxSeconds: STORY_SECONDS },
    requiresContentSource: false,

    async prepare(context) {
        const { prisma, project, program } = context;
        const slot = context.slot;
        if (!slot) throw new VideoRequestError(409, 'A story is generated for a slot of the weekly batch');
        const index = Math.max(0, [...(program?.slots ?? [])].sort().indexOf(slot.slotTime));
        const quiz = await prisma.video.findFirst({
            where: { projectId: project.id, videoType: DAILY_QUIZ, status: { not: 'FAILED' }, validationStatus: { not: 'REJECTED' },
                scheduledSlot: { scheduledDate: new Date(`${slot.scheduledDate}T00:00:00.000Z`) } },
            orderBy: { createdAt: 'desc' }
        });
        if (!quiz?.snapshot) throw new VideoRequestError(409, 'No daily quiz this day: generate the quiz first');
        const entries: { questionId: string; question: SourceQuestion; imageKey: string | null }[] = [
            { questionId: quiz.questionId ?? '', question: quiz.snapshot as unknown as SourceQuestion, imageKey: quiz.imageKey },
            ...extraQuestionsOf(quiz.content).map((extra: ExtraQuestion) => ({ questionId: extra.questionId, question: extra.snapshot, imageKey: extra.imageKey ?? null }))
        ];
        const entry = entries[index];
        if (!entry) throw new VideoRequestError(409, `The daily quiz of this day has no question ${index + 1}`);
        const content: QuizStoryContent = { sourceVideoId: quiz.id, questionIndex: index, questionId: entry.questionId, question: entry.question, imageKey: entry.imageKey };
        return { title: entry.question.question.slice(0, 300), content: content as never };
    },

    async render(input, deps, outputPath) {
        const content = input.video.content as unknown as QuizStoryContent;
        const checked = buildQuizVideoProps(content.question, { imageFileName: null });
        const imageFileName = content.imageKey && content.question.image ? await stageImage(join(deps.mediaRoot, content.imageKey), deps.publicDir) : null;
        const t = storyStrings(input.video.language);
        return renderStory(input, deps, outputPath, {
            label: t.quizKicker,
            layout: 'story',
            interSceneSilenceSeconds: 0,
            backgroundAudio: { fileName: await stageAmbientPad(deps.publicDir, STORY_SECONDS), volume: 0.5 },
            scenes: [{
                kind: 'quiz', question: checked.question, options: checked.options, correctOptionId: checked.correctOptionId,
                explanation: null, imageFileName, countdownSeconds: 0, minSeconds: STORY_SECONDS - REVEAL_SECONDS,
                narrationText: null, revealNarrationText: null
            }]
        });
    },

    caption(video, brand, params) {
        const content = video.content as unknown as Partial<QuizStoryContent>;
        const text = [params.captionIntro?.trim(), content.question?.question, brand.websiteUrl].filter(Boolean).join('\n\n');
        return { caption: text.slice(0, 2200), hashtags: params.hashtags.map(tag => (tag.startsWith('#') ? tag : `#${tag}`)) };
    }
};
