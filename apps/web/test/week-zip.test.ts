import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildTestApp, loginAndGetCookie, sampleQuizVideo } from './helpers.js';

test('télécharger toute la semaine : un ZIP avec un dossier par jour, stories comprises', async () => {
    const { app, apiClient } = await buildTestApp();
    apiClient.list = { total: 4, quizVideos: [
        sampleQuizVideo({ id: 'aaaaaaaa-1', videoType: 'daily-quiz', title: 'Pour freiner, je pousse', fileKey: 'a.mp4', scheduledSlot: { scheduledAt: '2027-01-04T15:00:00.000Z' } }),
        sampleQuizVideo({ id: 'bbbbbbbb-2', videoType: 'quiz-story', title: 'Cette partie est', fileKey: 'b.mp4', scheduledSlot: { scheduledAt: '2027-01-04T11:00:00.000Z' } }),
        sampleQuizVideo({ id: 'cccccccc-3', videoType: 'explain-concept', title: 'Ronds-points', fileKey: 'c.mp4', scheduledSlot: { scheduledAt: '2027-01-05T08:00:00.000Z' } }),
        sampleQuizVideo({ id: 'dddddddd-4', videoType: 'group-invite', title: 'Pas encore rendue', fileKey: null, scheduledSlot: { scheduledAt: '2027-01-05T20:00:00.000Z' } })
    ] };
    const served: string[] = [];
    apiClient.getQuizVideoPreview = async (id: string) => {
        served.push(id);
        return { body: new Blob([`contenu-${id}`]).stream() as ReadableStream<Uint8Array>, contentType: 'video/mp4', status: 200 as const };
    };
    try {
        const cookies = await loginAndGetCookie(app);
        const list = await app.inject({ url: '/admin/quiz-videos?week=2027-01-04', cookies });
        assert.match(list.body, /href="\/admin\/quiz-videos\/week-download\?week=2027-01-04"/);

        const response = await app.inject({ url: '/admin/quiz-videos/week-download?week=2027-01-04', cookies });
        assert.equal(response.statusCode, 200);
        assert.equal(response.headers['content-type'], 'application/zip');
        assert.match(String(response.headers['content-disposition']), /rijpermis-semaine-du-2027-01-04\.zip/);
        assert.equal(apiClient.lastListFilters?.week, '2027-01-04');
        const dir = mkdtempSync(join(tmpdir(), 'week-zip-'));
        writeFileSync(join(dir, 'w.zip'), response.rawPayload);
        const names = execFileSync('unzip', ['-Z1', join(dir, 'w.zip')]).toString().trim().split('\n').sort();
        assert.deepEqual(names, [
            'rijpermis-semaine-du-2027-01-04/2027-01-04-lundi/12h00-story-cette-partie-est-bbbbbbbb.mp4',
            'rijpermis-semaine-du-2027-01-04/2027-01-04-lundi/16h00-quiz-du-jour-pour-freiner-je-pousse-aaaaaaaa.mp4',
            'rijpermis-semaine-du-2027-01-05-mardi/09h00-explication-ronds-points-cccccccc.mp4'.replace('2027-01-05-mardi', '2027-01-04/2027-01-05-mardi')
        ].sort(), 'heure locale de Bruxelles ; une vidéo pas encore rendue est ignorée');
        const content = execFileSync('unzip', ['-p', join(dir, 'w.zip'), names.find(n => n.includes('aaaaaaaa'))!]).toString();
        assert.equal(content, 'contenu-aaaaaaaa-1');
        assert.deepEqual(served.sort(), ['aaaaaaaa-1', 'bbbbbbbb-2', 'cccccccc-3']);

        assert.equal((await app.inject({ url: '/admin/quiz-videos/week-download?week=bad', cookies })).statusCode, 400);
    } finally { await app.close(); }
});
