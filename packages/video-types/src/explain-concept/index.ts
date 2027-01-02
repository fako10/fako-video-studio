// Type « Explication d'un concept » : une notion du code de la route expliquée en 30 à 60 secondes.
// Le thème est choisi en rotation parmi les catégories de questions de la source de contenu (ou une
// liste de thèmes fournie dans les paramètres) ; le texte est écrit par l'IA à partir des
// explications officielles des questions de ce thème, puis toujours relu à la validation.
import type { PrismaClient } from '@prisma/client';
import type { ContentSourceProvider, Language, SourceQuestion } from '@fako/content-sources';
import { WORDS_PER_SECOND, type TextGenerator } from '../ai.js';
import type { VideoTypeModule } from '../contract.js';
import { VideoRequestError } from '../errors.js';
import { listFullCatalogue } from '../daily-quiz/select.js';
import { renderStory } from '../story/render.js';
import { displayUrl, storyStrings } from '../story/i18n.js';

export const EXPLAIN_CONCEPT = 'explain-concept';

export type ExplainConceptParams = {
    /** Thèmes imposés (sinon : catégories de la source de contenu). */
    themes: string[];
    /** Autorise l'IA à écrire sans faits issus de la source (contenu signalé « non sourcé » à la validation). */
    allowGeneralKnowledge: boolean;
    /** Pays dont le code de la route s'applique (pour l'IA). */
    country: string;
    hashtags: string[];
    captionIntro: string;
    ctaHeading: string;
    ctaText: string;
};

export type ConceptScript = {
    title: string; hook: string; points: string[]; tip: string;
    narration: { intro: string; points: string; tip: string; outro: string };
};

export type ConceptContent = {
    topic: string; sourced: boolean;
    facts: { questionId: string; text: string }[];
    script: ConceptScript;
};

const MAX_FACTS = 8;

const scriptSchema = {
    type: 'object', additionalProperties: false, required: ['title', 'hook', 'points', 'tip', 'narration'],
    properties: {
        title: { type: 'string' }, hook: { type: 'string' },
        points: { type: 'array', items: { type: 'string' } }, tip: { type: 'string' },
        narration: { type: 'object', additionalProperties: false, required: ['intro', 'points', 'tip', 'outro'],
            properties: { intro: { type: 'string' }, points: { type: 'string' }, tip: { type: 'string' }, outro: { type: 'string' } } }
    }
};

export function checkConceptScript(script: ConceptScript) {
    const ok = script.title.length > 0 && script.title.length <= 90 && script.hook.length <= 200 && script.tip.length <= 220
        && script.points.length >= 2 && script.points.length <= 4 && script.points.every(point => point.length > 0 && point.length <= 160)
        && Object.values(script.narration).every(text => text.length > 0 && text.length <= 1200);
    if (!ok) throw new VideoRequestError(502, 'AI script does not respect the expected format');
    return script;
}

/** Thèmes déjà traités par ce projet, du plus ancien au plus récent (pour la rotation). */
async function topicUsage(prisma: PrismaClient, projectId: string) {
    const rows = await prisma.video.findMany({
        where: { projectId, videoType: EXPLAIN_CONCEPT, status: { not: 'FAILED' } },
        select: { content: true, createdAt: true }, orderBy: { createdAt: 'asc' }
    });
    const lastUsed = new Map<string, number>();
    for (const row of rows) {
        const topic = (row.content as Partial<ConceptContent>)?.topic;
        if (topic) lastUsed.set(topic.toLowerCase(), row.createdAt.getTime());
    }
    return lastUsed;
}

function pickLeastRecent(candidates: string[], lastUsed: Map<string, number>) {
    return [...candidates].sort((a, b) => (lastUsed.get(a.toLowerCase()) ?? 0) - (lastUsed.get(b.toLowerCase()) ?? 0))[0];
}

function factsFrom(questions: SourceQuestion[]) {
    return questions
        .filter(question => question.explanation?.status === 'APPROVED')
        .slice(0, MAX_FACTS)
        .map(question => ({ questionId: question.id, text: `${question.question} → ${question.options.filter(o => question.correctOptionIds.includes(o.id)).map(o => o.text).join(', ')}. ${question.explanation!.text}` }));
}

async function chooseTopic(provider: ContentSourceProvider | undefined, language: Language, params: ExplainConceptParams, lastUsed: Map<string, number>) {
    const catalogue = provider ? await listFullCatalogue(provider, language) : [];
    if (params.themes.length) {
        const topic = pickLeastRecent(params.themes, lastUsed);
        const words = topic.toLowerCase().split(/\s+/).filter(word => word.length > 3);
        const related = catalogue.filter(q => words.some(word => `${q.category} ${q.question}`.toLowerCase().includes(word)));
        return { topic, facts: factsFrom(related) };
    }
    const byCategory = new Map<string, SourceQuestion[]>();
    for (const question of catalogue) byCategory.set(question.category, [...(byCategory.get(question.category) ?? []), question]);
    const usable = [...byCategory.entries()].filter(([, questions]) => factsFrom(questions).length >= 2).map(([category]) => category);
    if (!usable.length) throw new VideoRequestError(409, 'No theme available: configure themes or a content source with approved explanations');
    const topic = pickLeastRecent(usable, lastUsed);
    return { topic, facts: factsFrom(byCategory.get(topic)!) };
}

export async function writeConceptScript(generator: TextGenerator, input: {
    topic: string; language: string; brandName: string; country: string; facts: ConceptContent['facts'];
    minSeconds: number; maxSeconds: number; sourced: boolean;
}) {
    const targetWords = Math.round(((input.minSeconds + input.maxSeconds) / 2) * WORDS_PER_SECOND);
    const { value } = await generator.generateJson<ConceptScript>({
        name: 'concept_script', schema: scriptSchema,
        instructions: [
            'You write the script of a short vertical educational video for people preparing their driving licence theory exam.',
            `Write only in the language "${input.language}", in a friendly, clear tone, addressing the viewer informally.`,
            input.sourced
                ? 'Use ONLY the supplied facts. Never add a rule, number, fine or exception that is not in the facts.'
                : `No facts are supplied: rely only on well-established, uncontroversial driving rules of ${input.country}. Never state fines, numbers or exceptions you are not certain of.`,
            'Structure: a catchy title (max 60 characters), a one-sentence hook, 3 key points (max 120 characters each), one practical tip.',
            `The four narration parts (intro, points, tip, outro) together must total about ${targetWords} words. The outro invites the viewer to practise on ${input.brandName}.`,
            'Narration is read aloud: no emojis, no lists, no abbreviations.'
        ].join('\n'),
        input: { topic: input.topic, facts: input.facts.map(fact => fact.text), brand: input.brandName }
    });
    return checkConceptScript(value);
}

export const explainConcept: VideoTypeModule<ExplainConceptParams> = {
    id: EXPLAIN_CONCEPT,
    label: 'Explication d\'un concept',
    description: 'Une notion du code de la route expliquée simplement, écrite par l\'IA à partir des explications officielles des questions.',
    paramsSchema: {
        type: 'object', additionalProperties: false,
        required: ['themes', 'allowGeneralKnowledge', 'country', 'hashtags', 'captionIntro', 'ctaHeading', 'ctaText'],
        properties: {
            themes: { type: 'array', maxItems: 200, items: { type: 'string', minLength: 2, maxLength: 120 } },
            allowGeneralKnowledge: { type: 'boolean' },
            country: { type: 'string', minLength: 2, maxLength: 60 },
            hashtags: { type: 'array', maxItems: 30, items: { type: 'string', pattern: '^#?[\\p{L}\\p{N}_]{1,100}$' } },
            captionIntro: { type: 'string', maxLength: 300 },
            ctaHeading: { type: 'string', maxLength: 120 },
            ctaText: { type: 'string', maxLength: 300 }
        }
    },
    defaultParams: { themes: [], allowGeneralKnowledge: false, country: 'Belgique', hashtags: [], captionIntro: '', ctaHeading: '', ctaText: '' },
    defaultDuration: { minSeconds: 60, maxSeconds: 90 },
    requiresContentSource: false,

    async prepare(context, deps) {
        if (!deps.textGenerator) throw new VideoRequestError(409, 'AI text generation is not configured (AI_PROVIDER=openai)');
        if (!deps.contentSource && !context.params.themes.length) throw new VideoRequestError(409, 'Configure themes or a content source for this project');
        const lastUsed = await topicUsage(context.prisma, context.project.id);
        const { topic, facts } = await chooseTopic(deps.contentSource, context.language as Language, context.params, lastUsed);
        const sourced = facts.length >= 2;
        if (!sourced && !context.params.allowGeneralKnowledge) throw new VideoRequestError(409, `Not enough sourced facts for the theme "${topic}"`);
        const script = await writeConceptScript(deps.textGenerator, {
            topic, language: context.language, brandName: context.brand.name, country: context.params.country, facts,
            minSeconds: context.program?.minDurationSeconds ?? 60, maxSeconds: context.program?.maxDurationSeconds ?? 90, sourced
        });
        const content: ConceptContent = { topic, sourced, facts, script };
        return { title: script.title, content: content as never };
    },

    async render(input, deps, outputPath) {
        const t = storyStrings(input.video.language);
        const { script } = input.video.content as unknown as ConceptContent;
        const params = { ...explainConcept.defaultParams, ...(input.program?.params as Partial<ExplainConceptParams> ?? {}) };
        const url = input.brand.websiteUrl;
        return renderStory(input, deps, outputPath, {
            minTotalSeconds: input.program?.minDurationSeconds,
            label: t.conceptLabel,
            scenes: [
                { kind: 'title', kicker: t.conceptKicker, title: script.title, subtitle: script.hook, narrationText: script.narration.intro, minSeconds: 3 },
                { kind: 'points', heading: t.remember, points: script.points, narrationText: script.narration.points, minSeconds: 6 },
                { kind: 'title', kicker: t.tip, title: script.tip, subtitle: null, narrationText: script.narration.tip, minSeconds: 3 },
                { kind: 'cta', heading: params.ctaHeading || t.defaultCta(input.brand.name), text: params.ctaText || t.defaultCtaText,
                    url: url ? displayUrl(url) : input.brand.name, qrUrl: url, narrationText: script.narration.outro, minSeconds: 4 }
            ]
        });
    },

    caption(video, brand, params) {
        const content = video.content as unknown as Partial<ConceptContent>;
        const text = [params.captionIntro?.trim(), content.script?.title, content.script?.hook, brand.websiteUrl].filter(Boolean).join('\n\n');
        return { caption: text.slice(0, 2200), hashtags: params.hashtags.map(tag => (tag.startsWith('#') ? tag : `#${tag}`)) };
    }
};
