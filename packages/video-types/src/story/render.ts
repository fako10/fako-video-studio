import { copyFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { getVideoMetadata } from '@remotion/renderer';
import { MeteringTTSProvider } from '@fako/ai-providers';
import { renderComposition, stageQrCode, synthesizeLine } from '@fako/media-engine';
import { assertBrandedStoryProps, sceneSeconds, type BrandedStoryProps, type StoryScene } from '@fako/video-templates';
import type { RenderAndMeasure, RenderDeps, RenderInput, RenderOutput } from '../contract.js';
import { displayUrl } from './i18n.js';

/** Scène telle que décrite par un module, avant synthèse vocale (les fichiers audio sont ajoutés au rendu). */
export type DraftScene = StoryScene extends infer S ? S extends StoryScene ? Omit<S, 'narration' | 'revealNarration' | 'qrFileName'> & { qrUrl?: string } : never : never;

export const renderAndMeasureStory: RenderAndMeasure = async (props, outputPath, publicDir) => {
    await renderComposition('BrandedStory', props as Record<string, unknown>, { outputPath, publicDir });
    const meta = await getVideoMetadata(outputPath);
    if (!meta.durationInSeconds || !Number.isFinite(meta.durationInSeconds)) throw new Error('STORY_VIDEO_INVALID_DURATION');
    return { durationInSeconds: meta.durationInSeconds };
};

async function stageLogo(logoPath: string | undefined, publicDir: string) {
    if (!logoPath) return null;
    const extension = extname(logoPath).slice(1).toLowerCase();
    if (!['png', 'jpg', 'jpeg', 'webp', 'svg'].includes(extension)) return null;
    const bytes = await readFile(logoPath).catch(() => null);
    if (!bytes) return null;
    const fileName = `logo-${createHash('sha256').update(bytes).digest('hex').slice(0, 24)}.${extension}`;
    await mkdir(publicDir, { recursive: true });
    await copyFile(logoPath, join(publicDir, fileName));
    return fileName;
}

// Transforme des scènes « brouillon » en vidéo : voix off de chaque texte (mesurée, jamais devinée),
// logo et QR codes déposés dans le dossier public, puis rendu de la composition BrandedStory.
// Durée minimale : si la vidéo, une fois les voix off mesurées, reste plus courte que la durée
// minimale du programme, le manque est ajouté là où il ne coupe rien : après la réponse des quiz
// (le temps de lire la bonne réponse), sinon sur les points clés et l'écran final (QR code).
export function extendToMinimum(scenes: StoryScene[], interSceneSilenceSeconds: number, minTotalSeconds: number | undefined): StoryScene[] {
    if (!minTotalSeconds) return scenes;
    const total = scenes.reduce((sum, scene) => sum + sceneSeconds(scene) + interSceneSilenceSeconds, 0);
    const missing = minTotalSeconds - total;
    if (missing <= 0.05) return scenes;
    const quizzes = scenes.filter(scene => scene.kind === 'quiz');
    const targets = quizzes.length ? quizzes : scenes.filter(scene => scene.kind === 'points' || scene.kind === 'cta');
    const pool = targets.length ? targets : scenes;
    const share = Math.ceil((missing / pool.length) * 10) / 10;
    return scenes.map(scene => {
        if (!pool.includes(scene)) return scene;
        if (scene.kind === 'quiz') return { ...scene, revealHoldSeconds: (scene.revealHoldSeconds ?? 0) + share };
        return { ...scene, minSeconds: Math.min(600, sceneSeconds(scene) + share) };
    });
}

export async function renderStory(input: RenderInput, deps: RenderDeps, outputPath: string, story: { label: string; scenes: DraftScene[]; minTotalSeconds?: number; layout?: 'video' | 'story'; interSceneSilenceSeconds?: number; backgroundAudio?: { fileName: string; volume: number } }): Promise<RenderOutput> {
    const { video, brand, voice } = input;
    const metering = new MeteringTTSProvider(deps.ttsProvider);
    const say = (text: string | null) => (text ? synthesizeLine(metering, text, video.language, voice, deps.publicDir) : Promise.resolve(null));

    const scenes: StoryScene[] = [];
    for (const draft of story.scenes) {
        const narration = await say(draft.narrationText);
        if (draft.kind === 'quiz') {
            scenes.push({ ...draft, narration, revealNarration: await say(draft.revealNarrationText) });
        } else if (draft.kind === 'cta') {
            const { qrUrl, ...rest } = draft;
            scenes.push({ ...rest, narration, qrFileName: qrUrl ? await stageQrCode(qrUrl, deps.publicDir) : null });
        } else {
            scenes.push({ ...draft, narration } as StoryScene);
        }
    }

    const props: BrandedStoryProps = {
        schemaVersion: 1, language: video.language, label: story.label,
        brand: { name: brand.name, website: brand.websiteUrl ? displayUrl(brand.websiteUrl) : brand.name, logoFileName: await stageLogo(brand.logoPath, deps.publicDir) },
        theme: brand.colors, scenes: extendToMinimum(scenes, story.interSceneSilenceSeconds ?? 0.35, story.minTotalSeconds), fps: 30, width: 1080, height: 1920,
        interSceneSilenceSeconds: story.interSceneSilenceSeconds ?? 0.35,
        ...(story.layout ? { layout: story.layout } : {}), ...(story.backgroundAudio ? { backgroundAudio: story.backgroundAudio } : {})
    };
    assertBrandedStoryProps(props);
    const render = deps.renderAndMeasure ?? renderAndMeasureStory;
    const { durationInSeconds } = await render(props, outputPath, deps.publicDir);
    return { durationSeconds: durationInSeconds, ttsUsage: metering.usage };
}
