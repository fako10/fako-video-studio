// Modèle « BrandedStory » : une vidéo verticale aux couleurs de la marque, construite comme une suite
// de scènes typées (titre, points clés, quiz, appel à l'action). Utilisé par les types de vidéos
// Explication d'un concept, Invitation au groupe et Récap hebdomadaire.
import { Ajv } from 'ajv';

export type StoryAudio = { fileName: string; durationSeconds: number };
export type StoryTheme = { primary: string; secondary: string; accent: string; background: string; text: string };

type SceneBase = {
    /** Texte lu par la voix off (sert aussi à la synthèse). */
    narrationText: string | null;
    narration: StoryAudio | null;
    /** Durée minimale de la scène, même sans narration. */
    minSeconds: number;
};

export type TitleScene = SceneBase & { kind: 'title'; kicker: string | null; title: string; subtitle: string | null };
export type PointsScene = SceneBase & { kind: 'points'; heading: string; points: string[] };
export type QuizScene = SceneBase & {
    kind: 'quiz'; question: string; options: { id: string; text: string }[]; correctOptionId: string;
    explanation: string | null; imageFileName: string | null;
    /** Lecture de la bonne réponse (et de l'explication), après le compte à rebours. */
    revealNarrationText: string | null; revealNarration: StoryAudio | null; countdownSeconds: number;
    /** Temps supplémentaire après la réponse (pour atteindre la durée minimale de la vidéo). */
    revealHoldSeconds?: number;
};
export type CtaScene = SceneBase & { kind: 'cta'; heading: string; text: string | null; url: string; qrFileName: string | null };
export type StoryScene = TitleScene | PointsScene | QuizScene | CtaScene;

export type BrandedStoryProps = {
    schemaVersion: 1;
    language: string;
    brand: { name: string; website: string; logoFileName: string | null };
    theme: StoryTheme;
    /** Libellé discret affiché en haut (« Explication », « Quiz », « Récap de la semaine »…). */
    label: string;
    scenes: StoryScene[];
    fps: number; width: number; height: number;
    interSceneSilenceSeconds: number;
    /** Fond sonore joué en boucle sous toute la vidéo (stories). */
    backgroundAudio?: { fileName: string; volume: number } | null;
    /** « story » : marges haute et basse élargies pour les interfaces des stories (barre de progression, réponse). */
    layout?: 'video' | 'story';
};

const NARRATION_BUFFER = 0.4;
const REVEAL_MIN_SECONDS = 3;

/** Durées (en secondes) des parties d'une scène quiz : question, compte à rebours, révélation. */
export function quizSceneParts(scene: QuizScene) {
    const question = Math.max(scene.minSeconds, (scene.narration?.durationSeconds ?? 0) + NARRATION_BUFFER);
    const reveal = Math.max(REVEAL_MIN_SECONDS, (scene.revealNarration?.durationSeconds ?? 0) + NARRATION_BUFFER) + (scene.revealHoldSeconds ?? 0);
    return { question, countdown: scene.countdownSeconds, reveal };
}

/** Durée d'une scène : jamais plus courte que sa narration (on n'en coupe jamais la fin). */
export function sceneSeconds(scene: StoryScene): number {
    if (scene.kind === 'quiz') {
        const parts = quizSceneParts(scene);
        return parts.question + parts.countdown + parts.reveal;
    }
    return Math.max(scene.minSeconds, (scene.narration?.durationSeconds ?? 0) + NARRATION_BUFFER);
}

export function storyDurationInFrames(props: BrandedStoryProps): number {
    const silence = props.interSceneSilenceSeconds;
    return props.scenes.reduce((total, scene) => total + Math.round((sceneSeconds(scene) + silence) * props.fps), 0);
}

export function storyDurationSeconds(props: BrandedStoryProps): number {
    return storyDurationInFrames(props) / props.fps;
}

const hex = { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' };
const text = (max: number) => ({ type: 'string', minLength: 1, maxLength: max });
const nullable = (schema: object) => ({ anyOf: [schema, { type: 'null' }] });
const fileName = { type: 'string', minLength: 1, maxLength: 300, pattern: '^[A-Za-z0-9_.-]+$' };
const audio = nullable({ type: 'object', additionalProperties: false, required: ['fileName', 'durationSeconds'], properties: { fileName, durationSeconds: { type: 'number', exclusiveMinimum: 0 } } });
const base = { narrationText: nullable(text(5000)), narration: audio, minSeconds: { type: 'number', minimum: 0.5, maximum: 600 } };
const scene = { oneOf: [
    { type: 'object', additionalProperties: false, required: ['kind', 'kicker', 'title', 'subtitle', 'narrationText', 'narration', 'minSeconds'],
        properties: { kind: { const: 'title' }, kicker: nullable(text(120)), title: text(200), subtitle: nullable(text(300)), ...base } },
    { type: 'object', additionalProperties: false, required: ['kind', 'heading', 'points', 'narrationText', 'narration', 'minSeconds'],
        properties: { kind: { const: 'points' }, heading: text(200), points: { type: 'array', minItems: 1, maxItems: 6, items: text(220) }, ...base } },
    { type: 'object', additionalProperties: false,
        required: ['kind', 'question', 'options', 'correctOptionId', 'explanation', 'imageFileName', 'revealNarrationText', 'revealNarration', 'countdownSeconds', 'narrationText', 'narration', 'minSeconds'],
        properties: {
            kind: { const: 'quiz' }, question: text(1000),
            options: { type: 'array', minItems: 2, maxItems: 6, items: { type: 'object', additionalProperties: false, required: ['id', 'text'], properties: { id: text(100), text: text(500) } } },
            correctOptionId: text(100), explanation: nullable(text(2000)), imageFileName: nullable(fileName),
            revealNarrationText: nullable(text(5000)), revealNarration: audio, countdownSeconds: { type: 'number', minimum: 0, maximum: 30 },
            revealHoldSeconds: { type: 'number', minimum: 0, maximum: 120 }, ...base
        } },
    { type: 'object', additionalProperties: false, required: ['kind', 'heading', 'text', 'url', 'qrFileName', 'narrationText', 'narration', 'minSeconds'],
        properties: { kind: { const: 'cta' }, heading: text(200), text: nullable(text(400)), url: text(300), qrFileName: nullable(fileName), ...base } }
] };

const validateProps = new Ajv({ allErrors: true }).compile({
    type: 'object', additionalProperties: false,
    required: ['schemaVersion', 'language', 'brand', 'theme', 'label', 'scenes', 'fps', 'width', 'height', 'interSceneSilenceSeconds'],
    properties: {
        schemaVersion: { const: 1 }, language: { type: 'string', pattern: '^[a-z]{2}$' },
        brand: { type: 'object', additionalProperties: false, required: ['name', 'website', 'logoFileName'], properties: { name: text(100), website: text(200), logoFileName: nullable(fileName) } },
        theme: { type: 'object', additionalProperties: false, required: ['primary', 'secondary', 'accent', 'background', 'text'], properties: { primary: hex, secondary: hex, accent: hex, background: hex, text: hex } },
        label: text(80),
        scenes: { type: 'array', minItems: 1, maxItems: 200, items: scene },
        fps: { type: 'integer', minimum: 1, maximum: 60 }, width: { type: 'integer', minimum: 1 }, height: { type: 'integer', minimum: 1 },
        interSceneSilenceSeconds: { type: 'number', minimum: 0, maximum: 5 },
        backgroundAudio: nullable({ type: 'object', additionalProperties: false, required: ['fileName', 'volume'], properties: { fileName, volume: { type: 'number', minimum: 0, maximum: 1 } } }),
        layout: { enum: ['video', 'story'] }
    }
});

export class StoryTemplateError extends Error {
    constructor(public readonly code: string) { super(code); }
}

export function assertBrandedStoryProps(props: unknown): asserts props is BrandedStoryProps {
    if (!validateProps(props)) throw new StoryTemplateError(`INVALID_STORY_PROPS: ${(validateProps.errors ?? []).slice(0, 3).map(e => `${e.instancePath} ${e.message}`).join('; ')}`);
    const story = props as BrandedStoryProps;
    for (const item of story.scenes) {
        if (item.kind === 'quiz' && !item.options.some(option => option.id === item.correctOptionId)) throw new StoryTemplateError('CORRECT_OPTION_NOT_FOUND');
    }
}

/** Couleur de texte lisible (noir ou blanc) sur un fond donné. */
export function readableOn(background: string): '#ffffff' | '#0b1020' {
    const value = parseInt(background.slice(1), 16);
    const [r, g, b] = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map(c => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return luminance > 0.4 ? '#0b1020' : '#ffffff';
}
