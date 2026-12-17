import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { ApiError, type ApiClient, type Project, type ProjectInput } from '../api-client.js';
import { getSessionUser, setSessionProjectId } from '../auth/session.js';
import { errorPage } from '../templates/layout.js';
import {
    brandFormPage, brandsListPage, programFormPage, programsListPage, projectFormPage, projectsListPage, readParams, readProgramForm
} from '../templates/factory.js';
import { localInputToUtc } from '../time.js';

type Body = Record<string, string | undefined>;
type Query = { flash?: string; flashType?: string };
type Context = { projects: Project[]; current: Project | undefined };

function errorMessage(error: unknown) { return error instanceof ApiError ? error.message : 'Une erreur inattendue est survenue.'; }
function flash(reply: FastifyReply, path: string, message: string, isError = false) {
    return reply.redirect(`${path}${path.includes('?') ? '&' : '?'}flash=${encodeURIComponent(message)}${isError ? '&flashType=error' : ''}`);
}
const nullIfEmpty = (value: string | undefined) => (value && value.trim() ? value.trim() : null);

// Écrans de configuration de l'usine (projets, marques, programmes) et « Valider et programmer ».
// Comme le reste de l'admin, chaque écriture passe par l'API, jamais directement par la base.
export const factoryRoutes: FastifyPluginAsync<{
    apiClient: ApiClient;
    resolveProjectId: (request: FastifyRequest) => Promise<string>;
    contextOf: (request: FastifyRequest) => Promise<Context>;
}> = async (app, { apiClient, resolveProjectId, contextOf }) => {
    const user = (request: FastifyRequest) => getSessionUser(request)!;
    const fail = (request: FastifyRequest, reply: FastifyReply, error: unknown) =>
        reply.code(error instanceof ApiError ? error.statusCode : 500).type('text/html').send(errorPage(user(request), errorMessage(error)));

    // Sélecteur de projet (en-tête de chaque page).
    app.post<{ Body: Body }>('/admin/project/select', async (request, reply) => {
        const { projects } = await contextOf(request);
        const chosen = projects.find(p => p.id === request.body.projectId);
        if (!chosen) return reply.code(400).type('text/plain').send('Projet invalide');
        setSessionProjectId(request, chosen.id);
        const referer = request.headers.referer ? new URL(request.headers.referer, 'http://local').pathname : '/admin';
        // Une page de détail (vidéo, publication) appartient à l'ancien projet : on revient à la liste.
        const back = /^\/admin\/(quiz-videos|publications|programs)\/[^/]+/.test(referer) ? referer.split('/').slice(0, 3).join('/') : referer;
        return reply.redirect(back.startsWith('/admin') ? back : '/admin');
    });

    // ---------- Projets ----------
    const projectInput = (body: Body): ProjectInput => ({
        name: (body.name ?? '').trim(), slug: nullIfEmpty(body.slug), brandId: nullIfEmpty(body.brandId), language: nullIfEmpty(body.language),
        timezone: (body.timezone ?? 'Europe/Brussels').trim(), contentSource: nullIfEmpty(body.contentSource), website: nullIfEmpty(body.website)
    });
    async function saveVoice(projectId: string, body: Body) {
        const voiceId = nullIfEmpty(body.voiceId);
        if (voiceId) await apiClient.setProjectVoice(projectId, { voiceId, model: nullIfEmpty(body.voiceModel) ?? 'eleven_multilingual_v2' });
    }

    app.get<{ Querystring: Query }>('/admin/projects', async (request, reply) => {
        try {
            const { current } = await contextOf(request);
            return reply.type('text/html').send(projectsListPage({ username: user(request), projects: await apiClient.listProjects(), currentId: current?.id, query: request.query }));
        } catch (error) { return fail(request, reply, error); }
    });
    app.get('/admin/projects/new', async (request, reply) => {
        try { return reply.type('text/html').send(projectFormPage({ username: user(request), brands: await apiClient.listBrands() })); }
        catch (error) { return fail(request, reply, error); }
    });
    app.post<{ Body: Body }>('/admin/projects', async (request, reply) => {
        try {
            const project = await apiClient.createProject(projectInput(request.body));
            await saveVoice(project.id, request.body);
            setSessionProjectId(request, project.id);
            return flash(reply, '/admin/projects', `Projet « ${project.name} » créé. Ajoutez maintenant ses programmes.`);
        } catch (error) {
            return reply.code(400).type('text/html').send(projectFormPage({ username: user(request), brands: await apiClient.listBrands().catch(() => []), error: errorMessage(error) }));
        }
    });
    app.get<{ Params: { id: string }; Querystring: Query }>('/admin/projects/:id/edit', async (request, reply) => {
        try {
            const [project, brands] = await Promise.all([apiClient.getProject(request.params.id), apiClient.listBrands()]);
            return reply.type('text/html').send(projectFormPage({ username: user(request), project, brands, query: request.query }));
        } catch (error) { return fail(request, reply, error); }
    });
    app.post<{ Params: { id: string }; Body: Body }>('/admin/projects/:id', async (request, reply) => {
        try {
            await apiClient.updateProject(request.params.id, projectInput(request.body));
            await saveVoice(request.params.id, request.body);
            return flash(reply, `/admin/projects/${request.params.id}/edit`, 'Projet enregistré.');
        } catch (error) { return flash(reply, `/admin/projects/${request.params.id}/edit`, errorMessage(error), true); }
    });

    // ---------- Marques ----------
    const brandInput = (body: Body) => ({
        name: (body.name ?? '').trim(), slug: (body.slug ?? '').trim(), websiteUrl: nullIfEmpty(body.websiteUrl), logoKey: nullIfEmpty(body.logoKey),
        colors: Object.fromEntries(['primary', 'secondary', 'accent', 'background', 'text'].flatMap(key => (body[`color_${key}`] ? [[key, body[`color_${key}`]!]] : [])))
    });
    app.get<{ Querystring: Query }>('/admin/brands', async (request, reply) => {
        try { return reply.type('text/html').send(brandsListPage({ username: user(request), brands: await apiClient.listBrands(), query: request.query })); }
        catch (error) { return fail(request, reply, error); }
    });
    app.get('/admin/brands/new', async (request, reply) => reply.type('text/html').send(brandFormPage({ username: user(request) })));
    app.post<{ Body: Body }>('/admin/brands', async (request, reply) => {
        try {
            const brand = await apiClient.createBrand(brandInput(request.body));
            return flash(reply, '/admin/brands', `Marque « ${brand.name} » créée.`);
        } catch (error) { return reply.code(400).type('text/html').send(brandFormPage({ username: user(request), error: errorMessage(error) })); }
    });
    app.get<{ Params: { id: string }; Querystring: Query }>('/admin/brands/:id/edit', async (request, reply) => {
        try { return reply.type('text/html').send(brandFormPage({ username: user(request), brand: await apiClient.getBrand(request.params.id), query: request.query })); }
        catch (error) { return fail(request, reply, error); }
    });
    app.post<{ Params: { id: string }; Body: Body }>('/admin/brands/:id', async (request, reply) => {
        try {
            await apiClient.updateBrand(request.params.id, brandInput(request.body));
            return flash(reply, `/admin/brands/${request.params.id}/edit`, 'Marque enregistrée.');
        } catch (error) { return flash(reply, `/admin/brands/${request.params.id}/edit`, errorMessage(error), true); }
    });

    // ---------- Programmes (du projet courant) ----------
    app.get<{ Querystring: Query }>('/admin/programs', async (request, reply) => {
        try {
            const projectId = await resolveProjectId(request);
            const [project, programs, videoTypes, batches] = await Promise.all([
                apiClient.getProject(projectId), apiClient.listPrograms(projectId), apiClient.listVideoTypes(), apiClient.listWeeklyBatches(projectId)
            ]);
            return reply.type('text/html').send(programsListPage({ username: user(request), project, programs, videoTypes, batches, query: request.query }));
        } catch (error) { return fail(request, reply, error); }
    });
    app.get<{ Querystring: { videoType?: string } }>('/admin/programs/new', async (request, reply) => {
        try {
            const projectId = await resolveProjectId(request);
            const [project, videoTypes] = await Promise.all([apiClient.getProject(projectId), apiClient.listVideoTypes()]);
            const videoType = videoTypes.find(t => t.id === request.query.videoType);
            if (!videoType) return reply.code(400).type('text/plain').send('Type de vidéo inconnu');
            return reply.type('text/html').send(programFormPage({ username: user(request), project, videoType }));
        } catch (error) { return fail(request, reply, error); }
    });
    app.post<{ Body: Body }>('/admin/programs', async (request, reply) => {
        const projectId = await resolveProjectId(request);
        const [project, videoTypes] = await Promise.all([apiClient.getProject(projectId), apiClient.listVideoTypes()]);
        const videoType = videoTypes.find(t => t.id === request.body.videoType);
        if (!videoType) return reply.code(400).type('text/plain').send('Type de vidéo inconnu');
        try {
            await apiClient.createProgram(projectId, { ...readProgramForm(request.body), videoType: videoType.id, params: readParams(request.body, videoType) });
            return flash(reply, '/admin/programs', 'Programme créé.');
        } catch (error) {
            return reply.code(400).type('text/html').send(programFormPage({ username: user(request), project, videoType, error: errorMessage(error) }));
        }
    });
    app.get<{ Params: { id: string }; Querystring: Query }>('/admin/programs/:id/edit', async (request, reply) => {
        try {
            const program = await apiClient.getProgram(request.params.id);
            const [project, videoTypes] = await Promise.all([apiClient.getProject(program.projectId), apiClient.listVideoTypes()]);
            const videoType = videoTypes.find(t => t.id === program.videoType);
            if (!videoType) return reply.code(409).type('text/plain').send('Type de vidéo inconnu');
            return reply.type('text/html').send(programFormPage({ username: user(request), project, videoType, program, query: request.query }));
        } catch (error) { return fail(request, reply, error); }
    });
    app.post<{ Params: { id: string }; Body: Body }>('/admin/programs/:id', async (request, reply) => {
        const path = `/admin/programs/${request.params.id}/edit`;
        try {
            const program = await apiClient.getProgram(request.params.id);
            const videoType = (await apiClient.listVideoTypes()).find(t => t.id === program.videoType);
            if (!videoType) return reply.code(409).type('text/plain').send('Type de vidéo inconnu');
            await apiClient.updateProgram(program.id, { ...readProgramForm(request.body), params: readParams(request.body, videoType) });
            return flash(reply, path, 'Programme enregistré.');
        } catch (error) { return flash(reply, path, errorMessage(error), true); }
    });
    app.post<{ Params: { id: string } }>('/admin/programs/:id/toggle', async (request, reply) => {
        try {
            const program = await apiClient.getProgram(request.params.id);
            await apiClient.updateProgram(program.id, { enabled: !program.enabled });
            return flash(reply, '/admin/programs', program.enabled ? `« ${program.name} » désactivé.` : `« ${program.name} » activé.`);
        } catch (error) { return flash(reply, '/admin/programs', errorMessage(error), true); }
    });

    // ---------- Génération de la semaine ----------
    app.post<{ Body: Body }>('/admin/weekly-batches', async (request, reply) => {
        try {
            const week = request.body.week === 'current' ? 'current' : 'next';
            const batch = await apiClient.requestWeeklyBatch(await resolveProjectId(request), week, user(request));
            const message = batch.status === 'RUNNING'
                ? 'Cette semaine est déjà en cours de génération.'
                : 'Génération demandée : les vidéos seront préparées dans la minute, puis rendues une à une. Suivez l\'avancement ici ou dans « Vidéos ».';
            return flash(reply, '/admin/programs', message);
        } catch (error) { return flash(reply, '/admin/programs', errorMessage(error), true); }
    });
    app.post<{ Body: Body }>('/admin/weekly-batch-settings', async (request, reply) => {
        try {
            const day = Number(request.body.weeklyBatchDay);
            const time = (request.body.weeklyBatchTime ?? '').trim().slice(0, 5);
            if (!Number.isInteger(day) || day < 1 || day > 7 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
                return flash(reply, '/admin/programs', 'Jour ou heure de génération invalide.', true);
            }
            await apiClient.updateWeeklyBatchSettings(await resolveProjectId(request), {
                weeklyBatchEnabled: request.body.weeklyBatchEnabled === 'true', weeklyBatchDay: day, weeklyBatchTime: time
            });
            return flash(reply, '/admin/programs', request.body.weeklyBatchEnabled === 'true' ? 'Génération automatique enregistrée.' : 'Génération automatique désactivée.');
        } catch (error) { return flash(reply, '/admin/programs', errorMessage(error), true); }
    });

    // ---------- Valider et programmer ----------
    app.post<{ Params: { id: string }; Body: Body }>('/admin/quiz-videos/:id/approve-and-schedule', async (request, reply) => {
        const path = `/admin/quiz-videos/${request.params.id}`;
        try {
            const video = await apiClient.getQuizVideo(request.params.id);
            const project = await apiClient.getProject(video.projectId);
            const socialAccountIds = Object.keys(request.body).filter(key => key.startsWith('account_') && request.body[key] === 'true').map(key => key.slice('account_'.length));
            let scheduledAt: string | undefined;
            if (socialAccountIds.length) {
                const at = localInputToUtc(request.body.scheduledAtLocal ?? '', project.timezone);
                if (!at) return flash(reply, path, 'Choisissez la date et l\'heure de publication.', true);
                scheduledAt = at.toISOString();
            }
            const hashtags = (request.body.hashtags ?? '').split(/[\s,]+/).map(tag => tag.trim()).filter(Boolean).map(tag => (tag.startsWith('#') ? tag : `#${tag}`));
            const result = await apiClient.approveAndSchedule(video.id, {
                reviewedBy: user(request), comment: nullIfEmpty(request.body.comment) ?? undefined,
                caption: (request.body.caption ?? '').trim(), hashtags, scheduledAt, socialAccountIds
            });
            const message = result.publications.length
                ? `Vidéo validée, ${result.publications.length} publication(s) programmée(s).${result.publishingEnabled ? '' : ' La publication automatique est désactivée sur le serveur : rien ne partira tant qu\'elle ne sera pas activée.'}`
                : 'Vidéo validée, sans publication programmée.';
            return flash(reply, path, message);
        } catch (error) { return flash(reply, path, errorMessage(error), true); }
    });
};
