import { Readable } from 'node:stream';
import yazl from 'yazl';
import type { ApiClient, QuizVideo } from './api-client.js';

const TYPE_FILE_LABELS: Record<string, string> = {
    'daily-quiz': 'quiz-du-jour', 'explain-concept': 'explication', 'group-invite': 'invitation', 'weekly-recap': 'recap', 'quiz-story': 'story'
};
const DAY_NAMES = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

const slug = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

function localParts(date: Date, timeZone: string) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
        .formatToParts(date).filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
    const day = `${parts.year}-${parts.month}-${parts.day}`;
    return { day, time: `${parts.hour === '24' ? '00' : parts.hour}h${parts.minute}`, weekday: DAY_NAMES[new Date(`${day}T00:00:00.000Z`).getUTCDay()] };
}

/** Chemin du fichier dans l'archive : un dossier par jour, puis heure, type et sujet. */
export function weekZipEntryName(root: string, video: QuizVideo, timeZone: string): string | null {
    if (!video.scheduledSlot?.scheduledAt || !video.fileKey) return null;
    const { day, time, weekday } = localParts(new Date(video.scheduledSlot.scheduledAt), timeZone);
    const subject = slug(video.title ?? '').slice(0, 50);
    const type = TYPE_FILE_LABELS[video.videoType ?? 'daily-quiz'] ?? slug(video.videoType ?? 'video');
    return `${root}/${day}-${weekday}/${[time, type, subject, video.id.slice(0, 8)].filter(Boolean).join('-')}.mp4`;
}

// Le fichier n'est demandé à l'API qu'au moment où l'archive en a besoin : une seule vidéo est lue
// à la fois, quelle que soit la taille de la semaine.
class LazyVideoStream extends Readable {
    private started = false;
    private body: Readable | null = null;
    constructor(private readonly apiClient: ApiClient, private readonly videoId: string) { super(); }
    override _read() {
        if (this.body) { this.body.resume(); return; }
        if (this.started) return;
        this.started = true;
        this.apiClient.getQuizVideoPreview(this.videoId).then(preview => {
            if (!preview || preview.status !== 200) throw new Error(`Vidéo ${this.videoId} indisponible`);
            const body = Readable.fromWeb(preview.body as Parameters<typeof Readable.fromWeb>[0]);
            this.body = body;
            body.on('data', chunk => { if (!this.push(chunk)) body.pause(); });
            body.on('end', () => this.push(null));
            body.on('error', error => this.destroy(error));
        }).catch(error => this.destroy(error));
    }
}

/** Liste toutes les vidéos rendues d'une semaine (toutes les pages de l'API). */
export async function listWeekVideos(apiClient: ApiClient, projectId: string, week: string): Promise<QuizVideo[]> {
    const videos: QuizVideo[] = [];
    for (let offset = 0; offset < 2000; offset += 100) {
        const page = await apiClient.listQuizVideos(projectId, { week, limit: 100, offset });
        videos.push(...page.quizVideos);
        if (offset + 100 >= page.total) break;
    }
    return videos.filter(video => video.fileKey);
}

/** Archive ZIP (sans compression : les MP4 sont déjà compressés), produite au fil de l'eau. */
export function buildWeekZip(apiClient: ApiClient, videos: QuizVideo[], root: string, timeZone: string): Readable {
    const zip = new yazl.ZipFile();
    const used = new Set<string>();
    for (const video of videos) {
        const name = weekZipEntryName(root, video, timeZone);
        if (!name || used.has(name)) continue;
        used.add(name);
        zip.addReadStream(new LazyVideoStream(apiClient, video.id), name, { compress: false, mtime: new Date(video.generatedAt ?? video.createdAt) });
    }
    zip.end();
    return zip.outputStream as Readable;
}
