import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';
import type { QuizVideoProps } from '@fako/video-templates';

export type RenderQuizVideoOptions = { outputPath: string; entryPoint?: string; compositionId?: string; publicDir?: string; concurrency?: number | null };

// Mission 15 section 3: left unset, Remotion's own default uses every available CPU core for a single
// render — fine on a developer machine, but a real risk of starving the rest of the stack (API,
// PostgreSQL, Redis, the worker's other three queues) on a modest VPS. QUIZ_VIDEO_RENDER_CONCURRENCY
// governs this independently of QUIZ_VIDEO_WORKER_CONCURRENCY (how many videos render in *parallel*,
// at the BullMQ level) — this one bounds how many threads/tabs Remotion uses *within* a single render.
function defaultConcurrency(): number | null {
    const raw = process.env.QUIZ_VIDEO_RENDER_CONCURRENCY;
    if (raw === undefined || raw === '') return 1;
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < 1) throw new Error('QUIZ_VIDEO_RENDER_CONCURRENCY must be a positive integer');
    return value;
}

const defaultEntryPoint = resolve(import.meta.dirname, '../../video-templates/src/entry.ts');
export const defaultPublicDir = resolve(import.meta.dirname, '../../video-templates/public');

// Navigateur utilisé par Remotion. Par défaut, Remotion télécharge sa propre version ; sur un serveur
// sans accès à ce téléchargement, REMOTION_BROWSER_EXECUTABLE pointe vers un Chrome déjà installé
// (REMOTION_CHROME_MODE=chrome-for-testing pour un Chrome complet plutôt que « headless shell »).
function browserOptions() {
    const browserExecutable = process.env.REMOTION_BROWSER_EXECUTABLE || null;
    const chromeMode = process.env.REMOTION_CHROME_MODE === 'chrome-for-testing' ? 'chrome-for-testing' as const : 'headless-shell' as const;
    return browserExecutable ? { browserExecutable, chromeMode } : {};
}

const bundles = new Map<string, Promise<string>>();

// Le bundle webpack est coûteux (plusieurs secondes) : il est construit une fois par processus et
// par dossier public, puis réutilisé pour tous les rendus.
function bundleOnce(entryPoint: string, publicDir: string) {
    const key = `${entryPoint}::${publicDir}`;
    let serveUrl = bundles.get(key);
    if (!serveUrl) {
        // This repo writes explicit ".js" extensions on every relative import (NodeNext style), including
        // in the .tsx composition sources that webpack bundles here; teach it to also try .ts/.tsx.
        // Remotion copie le dossier public dans le bundle au moment du bundle : les fichiers déposés
        // ensuite (voix off, images, QR codes de chaque nouvelle vidéo) n'y seraient pas, d'où des 404
        // dès la deuxième vidéo d'un même processus. Un lien symbolique garde le dossier vivant.
        serveUrl = bundle({
            entryPoint, publicDir, symlinkPublicDir: true,
            webpackOverride: config => ({
                ...config,
                resolve: { ...config.resolve, extensionAlias: { ...config.resolve?.extensionAlias, '.js': ['.ts', '.tsx', '.js'] } }
            })
        });
        serveUrl.catch(() => bundles.delete(key));
        // Sous Windows, Remotion copie toujours le dossier (pas de lien) : pas de cache, un bundle par rendu.
        if (process.platform !== 'win32') bundles.set(key, serveUrl);
    }
    return serveUrl;
}

// Rendu MP4 local et reproductible d'une composition Remotion du projet, à partir de props déjà validées.
// Aucun appel réseau, hormis l'éventuel téléchargement initial du navigateur par Remotion.
export async function renderComposition(compositionId: string, inputProps: Record<string, unknown>, options: Omit<RenderQuizVideoOptions, 'compositionId'>): Promise<{ outputPath: string }> {
    const entryPoint = options.entryPoint ?? defaultEntryPoint;
    const outputPath = resolve(options.outputPath);
    // The publicDir must be known at bundle time; it is linked (not copied) so files staged later stay visible.
    const serveUrl = await bundleOnce(entryPoint, options.publicDir ?? defaultPublicDir);
    const browser = browserOptions();
    const composition = await selectComposition({ serveUrl, id: compositionId, inputProps, ...browser });
    await mkdir(dirname(outputPath), { recursive: true });
    const concurrency = options.concurrency !== undefined ? options.concurrency : defaultConcurrency();
    await renderMedia({ composition, serveUrl, codec: 'h264', outputLocation: outputPath, inputProps, concurrency, ...browser });
    return { outputPath };
}

export async function renderQuizVideo(quiz: QuizVideoProps, options: RenderQuizVideoOptions): Promise<{ outputPath: string }> {
    return renderComposition(options.compositionId ?? 'QuizDuJour', quiz as unknown as Record<string, unknown>, options);
}
