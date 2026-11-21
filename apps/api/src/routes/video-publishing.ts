import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import type { PrismaClient, SocialPlatform } from '@prisma/client';
import { reviewVideo } from '@fako/video-pipeline';
import { schedulePublication, SocialPublicationRequestError } from '@fako/social-publishing';
import { resolveBrandIdentity, VideoRequestError, type VideoTypeRegistry } from '@fako/video-types';

// « Valider et programmer » : en un clic, la vidéo est approuvée et une publication est programmée
// sur chaque compte social choisi, à l'heure prévue par son programme. Rien n'est envoyé ici : le
// worker publie à l'heure dite (et seulement si SOCIAL_PUBLISHING_ENABLED=true).

const idParams = { type: 'object', additionalProperties: false, required: ['id'], properties: { id: { type: 'string', format: 'uuid' } } };
const MIN_LEAD_MS = 2 * 60 * 1000;

/** requestId déterministe : un double clic ne crée jamais deux publications pour le même compte. */
function publicationRequestId(videoId: string, socialAccountId: string) {
    const hex = createHash('sha256').update(`${videoId}:${socialAccountId}`).digest('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

async function loadPlan(prisma: PrismaClient, registry: VideoTypeRegistry, id: string, brandAssetsRoot?: string) {
    const video = await prisma.video.findUnique({ where: { id }, include: { scheduledSlot: true, program: true, project: { include: { brand: true } } } });
    if (!video) throw new VideoRequestError(404, 'Video not found');
    const module = registry.has(video.videoType) ? registry.get(video.videoType) : null;
    const params = module ? registry.resolveParams(video.videoType, video.program?.params ?? {}) : {};
    const caption = module ? module.caption(video, resolveBrandIdentity(video.project, brandAssetsRoot), params) : { caption: video.title ?? '', hashtags: [] };
    const targets: SocialPlatform[] | null = video.program ? video.program.platforms : null;
    const accounts = await prisma.socialAccount.findMany({ where: { projectId: video.projectId }, orderBy: [{ platform: 'asc' }, { createdAt: 'asc' }] });
    const slotAt = video.scheduledSlot?.scheduledAt ?? null;
    return {
        video,
        plan: {
            videoId: video.id, status: video.status, validationStatus: video.validationStatus, language: video.language,
            caption: caption.caption, hashtags: caption.hashtags,
            // Heure du créneau du programme, si elle est encore à venir ; sinon à choisir.
            suggestedScheduledAt: slotAt && slotAt.getTime() > Date.now() + MIN_LEAD_MS ? slotAt.toISOString() : null,
            targetPlatforms: targets,
            accounts: accounts.map(account => {
                const reasons: string[] = [];
                if (account.status !== 'CONNECTED') reasons.push(`Compte non connecté (${account.status})`);
                if (!account.languages.includes(video.language)) reasons.push(`Langue « ${video.language} » non autorisée pour ce compte`);
                return {
                    socialAccountId: account.id, platform: account.platform, displayName: account.displayName, status: account.status,
                    eligible: reasons.length === 0, selectedByDefault: reasons.length === 0 && (!targets || targets.includes(account.platform)), reasons
                };
            })
        }
    };
}

export const videoPublishingRoutes: FastifyPluginAsync<{
    prisma: PrismaClient; token?: string; registry: VideoTypeRegistry; publishingEnabled: boolean; brandAssetsRoot?: string;
}> = async (app, { prisma, token, registry, publishingEnabled, brandAssetsRoot }) => {
    app.addHook('onRequest', async (request, reply) => {
        const actual = Buffer.from(request.headers.authorization ?? '');
        const expected = Buffer.from(`Bearer ${token}`);
        if (!token || token.length < 32) return reply.code(503).send({ error: 'Video publishing administration is not configured' });
        if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return reply.code(401).send({ error: 'Unauthorized' });
    });
    app.setErrorHandler((error, _request, reply) => {
        if (error instanceof VideoRequestError || error instanceof SocialPublicationRequestError) return reply.code(error.statusCode).send({ error: error.message });
        if ((error as { validation?: unknown }).validation) return reply.code(400).send({ error: (error as Error).message });
        return reply.send(error);
    });

    app.get<{ Params: { id: string } }>('/videos/:id/publication-plan', { schema: { params: idParams } }, async request => {
        const { plan } = await loadPlan(prisma, registry, request.params.id, brandAssetsRoot);
        return { ...plan, publishingEnabled };
    });

    app.post<{ Params: { id: string }; Body: {
        reviewedBy: string; comment?: string; caption: string; hashtags: string[]; scheduledAt?: string; socialAccountIds: string[];
    } }>('/videos/:id/approve-and-schedule', {
        schema: { params: idParams, body: {
            type: 'object', additionalProperties: false, required: ['reviewedBy', 'caption', 'hashtags', 'socialAccountIds'],
            properties: {
                reviewedBy: { type: 'string', minLength: 1, maxLength: 200 }, comment: { type: 'string', maxLength: 2000 },
                caption: { type: 'string', minLength: 1, maxLength: 2200 },
                hashtags: { type: 'array', maxItems: 30, items: { type: 'string', minLength: 1, maxLength: 100 } },
                scheduledAt: { type: 'string', format: 'date-time' },
                socialAccountIds: { type: 'array', maxItems: 20, uniqueItems: true, items: { type: 'string', format: 'uuid' } }
            }
        } }
    }, async request => {
        const { video, plan } = await loadPlan(prisma, registry, request.params.id, brandAssetsRoot);
        const body = request.body;
        const alreadyApproved = video.validationStatus === 'APPROVED' && video.status === 'COMPLETED';
        if (!alreadyApproved && (video.status !== 'WAITING_APPROVAL' || video.validationStatus !== 'PENDING_APPROVAL')) {
            throw new VideoRequestError(409, 'Only a generated video awaiting review can be validated');
        }
        // Tout est vérifié avant d'approuver : une erreur ne laisse jamais une vidéo approuvée à moitié programmée.
        const byId = new Map(plan.accounts.map(account => [account.socialAccountId, account]));
        for (const id of body.socialAccountIds) {
            const account = byId.get(id);
            if (!account) throw new VideoRequestError(404, 'Compte social introuvable pour ce projet');
            if (!account.eligible) throw new VideoRequestError(409, `${account.platform} : ${account.reasons.join(', ')}`);
        }
        let scheduledAt: Date | undefined;
        if (body.socialAccountIds.length) {
            if (!body.scheduledAt) throw new VideoRequestError(400, 'Choisissez la date et l\'heure de publication');
            scheduledAt = new Date(body.scheduledAt);
            if (scheduledAt.getTime() < Date.now() + MIN_LEAD_MS) throw new VideoRequestError(400, 'La date de publication doit être dans le futur (au moins 2 minutes)');
        }

        const approved = alreadyApproved ? video : await reviewVideo(prisma, video.id, body.reviewedBy, 'APPROVED', body.comment);
        const publications = [];
        for (const socialAccountId of body.socialAccountIds) {
            const { publication } = await schedulePublication(prisma, {
                projectId: video.projectId, videoId: video.id, socialAccountId, language: video.language,
                caption: body.caption, hashtags: body.hashtags, scheduledAt, requestId: publicationRequestId(video.id, socialAccountId), createdBy: body.reviewedBy
            });
            publications.push(publication);
        }
        return { video: approved, publications, publishingEnabled };
    });
};


