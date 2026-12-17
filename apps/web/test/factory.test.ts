import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '../src/api-client.js';
import { buildTestApp, loginAndGetCookie, sampleQuizVideo } from './helpers.js';

test('le sélecteur de projet est présent sur chaque page et change le projet courant', async () => {
    const { app, apiClient } = await buildTestApp();
    try {
        const cookies = await loginAndGetCookie(app);
        const before = await app.inject({ url: '/admin/quiz-videos', cookies });
        assert.match(before.body, /<select id="project-switcher"[^>]*>.*RijPermis FR.*RijPermis NL/s);
        assert.equal(apiClient.lastListProjectId, 'proj-1', 'projet du slug configuré par défaut');

        const select = await app.inject({ method: 'POST', url: '/admin/project/select', cookies, payload: { projectId: 'proj-2' }, headers: { referer: 'http://127.0.0.1:3100/admin/quiz-videos/vid-1' } });
        assert.equal(select.statusCode, 302);
        assert.equal(select.headers.location, '/admin/quiz-videos', 'une page de détail renvoie vers la liste du nouveau projet');
        const newCookies = { ...cookies, ...Object.fromEntries(select.cookies.map(c => [c.name, c.value])) };
        await app.inject({ url: '/admin/quiz-videos', cookies: newCookies });
        assert.equal(apiClient.lastListProjectId, 'proj-2');

        assert.equal((await app.inject({ method: 'POST', url: '/admin/project/select', cookies, payload: { projectId: 'inconnu' } })).statusCode, 400);
    } finally { await app.close(); }
});

test('création d\'un programme : créneaux, jours, réseaux et paramètres du type sont lus correctement', async () => {
    const { app, apiClient } = await buildTestApp();
    try {
        const cookies = await loginAndGetCookie(app);
        const list = await app.inject({ url: '/admin/programs', cookies });
        assert.match(list.body, /Quiz du jour/);
        const form = await app.inject({ url: '/admin/programs/new?videoType=group-invite', cookies });
        assert.match(form.body, /name="param_ctaUrl"/);
        assert.match(form.body, /name="param_useAi"/);

        const created = await app.inject({ method: 'POST', url: '/admin/programs', cookies, payload: {
            videoType: 'group-invite', name: 'Invitation', enabled: 'true', slots: '21:00, 08:30', day_1: 'true', day_7: 'true',
            minDurationSeconds: '20', maxDurationSeconds: '40', platform_TIKTOK: 'true', platform_YOUTUBE: 'true',
            param_ctaUrl: 'https://rijpermis.be/groupes', param_hashtags: 'permis\nrijbewijs', param_captionIntro: ''
        } });
        assert.equal(created.statusCode, 302);
        const call = apiClient.programCalls.find(c => c.method === 'create')!;
        assert.equal(call.projectId, 'proj-1');
        assert.deepEqual(call.input, {
            name: 'Invitation', enabled: true, slots: ['21:00', '08:30'], daysOfWeek: [1, 7], minDurationSeconds: 20, maxDurationSeconds: 40,
            platforms: ['TIKTOK', 'YOUTUBE'], videoType: 'group-invite',
            params: { ctaUrl: 'https://rijpermis.be/groupes', useAi: false, hashtags: ['permis', 'rijbewijs'], captionIntro: '' }
        });
    } finally { await app.close(); }
});

test('activer ou désactiver un programme en un clic', async () => {
    const { app, apiClient } = await buildTestApp();
    try {
        const cookies = await loginAndGetCookie(app);
        const toggle = await app.inject({ method: 'POST', url: '/admin/programs/prog-1/toggle', cookies });
        assert.equal(toggle.statusCode, 302);
        assert.deepEqual(apiClient.programCalls.at(-1), { method: 'update', id: 'prog-1', input: { enabled: true } });
    } finally { await app.close(); }
});

test('marques et projets se créent depuis l\'admin, voix comprise', async () => {
    const { app, apiClient } = await buildTestApp();
    try {
        const cookies = await loginAndGetCookie(app);
        const brand = await app.inject({ method: 'POST', url: '/admin/brands', cookies, payload: {
            name: 'MonPermisEnPoche', slug: 'monpermisenpoche', websiteUrl: 'https://monpermisenpoche.fr', logoKey: 'monpermisenpoche/logo.png', color_primary: '#2970f3', color_accent: '#3cc47c'
        } });
        assert.equal(brand.statusCode, 302);
        assert.deepEqual(apiClient.brandCalls[0].input, {
            name: 'MonPermisEnPoche', slug: 'monpermisenpoche', websiteUrl: 'https://monpermisenpoche.fr', logoKey: 'monpermisenpoche/logo.png', colors: { primary: '#2970f3', accent: '#3cc47c' }
        });

        const project = await app.inject({ method: 'POST', url: '/admin/projects', cookies, payload: {
            name: 'MonPermisEnPoche FR', slug: 'monpermisenpoche-fr', brandId: 'brand-2', language: 'fr', timezone: 'Europe/Paris', contentSource: 'monpermisenpoche', voiceId: 'voixFR1', voiceModel: 'eleven_multilingual_v2'
        } });
        assert.equal(project.statusCode, 302);
        assert.deepEqual(apiClient.projectCalls[0].input, {
            name: 'MonPermisEnPoche FR', slug: 'monpermisenpoche-fr', brandId: 'brand-2', language: 'fr', timezone: 'Europe/Paris', contentSource: 'monpermisenpoche', website: null
        });
        assert.deepEqual(apiClient.voiceCalls[0], { id: 'proj-3', voice: { voiceId: 'voixFR1', model: 'eleven_multilingual_v2' } });
    } finally { await app.close(); }
});

test('valider et programmer : heure du créneau proposée dans le fuseau du projet, comptes non éligibles grisés', async () => {
    const { app, apiClient } = await buildTestApp();
    apiClient.videos.set('vid-1', sampleQuizVideo({ status: 'WAITING_APPROVAL', validationStatus: 'PENDING_APPROVAL' }));
    try {
        const cookies = await loginAndGetCookie(app);
        const page = await app.inject({ url: '/admin/quiz-videos/vid-1', cookies });
        assert.match(page.body, /value="2026-07-16T16:00"/, '14:00 UTC = 16:00 à Bruxelles en été');
        assert.match(page.body, /name="account_social-1" value="true" checked/);
        assert.match(page.body, /name="account_social-2" value="true" disabled/);
        assert.match(page.body, /Réseaux prévus par le programme sans compte connecté : YouTube/);

        const post = await app.inject({ method: 'POST', url: '/admin/quiz-videos/vid-1/approve-and-schedule', cookies, payload: {
            caption: 'Quiz du jour !', hashtags: 'permis #quiz', account_social1: 'false', 'account_social-1': 'true', scheduledAtLocal: '2026-07-16T16:00'
        } });
        assert.equal(post.statusCode, 302);
        assert.match(decodeURIComponent(post.headers.location as string), /1 publication\(s\) programmée\(s\)/);
        assert.deepEqual(apiClient.approveCalls[0], { videoId: 'vid-1', input: {
            reviewedBy: 'admin', comment: undefined, caption: 'Quiz du jour !', hashtags: ['#permis', '#quiz'],
            scheduledAt: '2026-07-16T14:00:00.000Z', socialAccountIds: ['social-1']
        } });
    } finally { await app.close(); }
});

test('valider et programmer : une erreur de l\'API est affichée sans rien casser', async () => {
    const { app, apiClient } = await buildTestApp();
    apiClient.approveResult = new ApiError(409, 'TIKTOK : Compte non connecté (EXPIRED)');
    try {
        const cookies = await loginAndGetCookie(app);
        const post = await app.inject({ method: 'POST', url: '/admin/quiz-videos/vid-1/approve-and-schedule', cookies, payload: {
            caption: 'x', hashtags: '', 'account_social-1': 'true', scheduledAtLocal: '2026-07-16T16:00'
        } });
        assert.match(decodeURIComponent(post.headers.location as string), /Compte non connecté.*flashType=error/);
        const missingDate = await app.inject({ method: 'POST', url: '/admin/quiz-videos/vid-1/approve-and-schedule', cookies, payload: { caption: 'x', 'account_social-1': 'true' } });
        assert.match(decodeURIComponent(missingDate.headers.location as string), /Choisissez la date/);
    } finally { await app.close(); }
});

test('page Programmes : bouton « Générer la semaine », réglage automatique et derniers lots', async () => {
    const { app, apiClient } = await buildTestApp();
    apiClient.weeklyBatches = [{
        id: 'batch-0', projectId: 'proj-1', weekStart: '2026-12-21T00:00:00.000Z', trigger: 'AUTO', status: 'DONE', requestedBy: null, error: null,
        requestedAt: '2026-12-19T09:00:00.000Z', startedAt: null, finishedAt: null,
        summary: { dispatched: 20, existing: 0, failed: 1, tooLate: 0, failures: [{ scheduledDate: '2026-12-21', slotTime: '09:00', videoType: 'daily-quiz', reason: 'AI text generation is not configured' }] }
    }];
    try {
        const cookies = await loginAndGetCookie(app);
        const page = await app.inject({ url: '/admin/programs', cookies });
        assert.equal(page.statusCode, 200);
        assert.match(page.body, /Générer la semaine/);
        assert.match(page.body, /name="weeklyBatchDay"[\s\S]*<option value="6" selected>samedi/);
        assert.match(page.body, /value="10:00"/);
        assert.match(page.body, /20 vidéo\(s\) lancée\(s\)/);
        assert.match(page.body, /1 échec\(s\)/);
        assert.match(page.body, /Quiz du jour : AI text generation is not configured/);
        assert.match(page.body, /href="\/admin\/quiz-videos\?week=2026-12-21"/);
        assert.doesNotMatch(page.body, /leadDays/);

        const requested = await app.inject({ method: 'POST', url: '/admin/weekly-batches', cookies, payload: { week: 'current' } });
        assert.equal(requested.statusCode, 302);
        assert.match(decodeURIComponent(requested.headers.location as string), /Génération demandée/);
        assert.deepEqual(apiClient.weeklyBatchCalls, [{ projectId: 'proj-1', week: 'current', requestedBy: 'admin' }]);
        await app.inject({ method: 'POST', url: '/admin/weekly-batches', cookies, payload: { week: 'anything' } });
        assert.equal(apiClient.weeklyBatchCalls[1].week, 'next', 'valeur inconnue : semaine prochaine');

        const saved = await app.inject({ method: 'POST', url: '/admin/weekly-batch-settings', cookies, payload: { weeklyBatchDay: '7', weeklyBatchTime: '20:30' } });
        assert.equal(saved.statusCode, 302);
        assert.deepEqual(apiClient.weeklySettingsCalls, [{ id: 'proj-1', input: { weeklyBatchEnabled: false, weeklyBatchDay: 7, weeklyBatchTime: '20:30' } }]);
        const invalid = await app.inject({ method: 'POST', url: '/admin/weekly-batch-settings', cookies, payload: { weeklyBatchEnabled: 'true', weeklyBatchDay: '9', weeklyBatchTime: '10:00' } });
        assert.match(decodeURIComponent(invalid.headers.location as string), /invalide/);
        assert.equal(apiClient.weeklySettingsCalls.length, 1);
    } finally { await app.close(); }
});
