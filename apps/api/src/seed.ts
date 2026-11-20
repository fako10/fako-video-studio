import { Prisma, type PrismaClient, type SocialPlatform } from '@prisma/client';
import { rijPermisEditorial } from '@fako/video-jobs';

// Configuration de départ de l'usine à vidéos : 2 marques, 3 projets et 4 programmes par projet
// (concept, quiz, invitation, récap hebdomadaire). Ne modifie jamais un élément existant (même lancé plusieurs fois en parallèle) :
// une fois créée, la configuration se gère depuis l'admin.

const ALL_PLATFORMS: SocialPlatform[] = ['TIKTOK', 'INSTAGRAM', 'FACEBOOK', 'YOUTUBE', 'SNAPCHAT'];

export const factorySeed = {
    brands: [
        {
            slug: 'rijpermis', name: 'RijPermis', websiteUrl: 'https://rijpermis.be', logoKey: 'rijpermis/logo.jpg',
            colors: { primary: '#1e6fe8', secondary: '#0a1540', accent: '#ff5a1f', background: '#ffffff', text: '#0a1540' }
        },
        {
            slug: 'monpermisenpoche', name: 'MonPermisEnPoche', websiteUrl: 'https://monpermisenpoche.fr', logoKey: 'monpermisenpoche/logo.png',
            colors: { primary: '#2970f3', secondary: '#1a3e8a', accent: '#3cc47c', background: '#ffffff', text: '#1a3e8a' }
        }
    ],
    projects: [
        { slug: 'rijpermis-fr', brand: 'rijpermis', name: 'RijPermis FR', language: 'fr', contentSource: 'rijpermis', website: 'https://rijpermis.be' },
        { slug: 'rijpermis-nl', brand: 'rijpermis', name: 'RijPermis NL', language: 'nl', contentSource: 'rijpermis', website: 'https://rijpermis.be' },
        // L'API de questions MonPermisEnPoche est en cours de création (étape 7).
        { slug: 'monpermisenpoche-fr', brand: 'monpermisenpoche', name: 'MonPermisEnPoche FR', language: 'fr', contentSource: 'monpermisenpoche', website: 'https://monpermisenpoche.fr' }
    ]
} as const;

// Programme type d'un projet : concept le matin, quiz l'après-midi, invitation le soir, récap le dimanche.
// Générés la veille (leadDays = 1) pour laisser le temps de valider.
function defaultPrograms(language: string) {
    const hashtags = language === 'nl' ? ['rijbewijs', 'theorie', 'verkeersregels'] : ['permis', 'codedelaroute', 'examen'];
    return [
        { videoType: 'explain-concept', name: 'Explication d\'un concept', slots: ['09:00'], minDurationSeconds: 30, maxDurationSeconds: 60, leadDays: 1,
            params: { themes: [], allowGeneralKnowledge: false, country: 'Belgique', hashtags, captionIntro: '', ctaHeading: '', ctaText: '' } },
        { videoType: 'daily-quiz', name: 'Quiz du jour', slots: ['16:00'], minDurationSeconds: 30, maxDurationSeconds: 60, leadDays: 1,
            params: { hashtags: [...hashtags, 'quiz'], captionIntro: '' } },
        { videoType: 'group-invite', name: 'Invitation au groupe', slots: ['21:00'], minDurationSeconds: 20, maxDurationSeconds: 40, leadDays: 1,
            params: { ctaUrl: '', useAi: true, hashtags, captionIntro: '' } },
        // Vidéo longue : pas de Shorts YouTube (limités à 3 min) ; diffusée en vidéo classique et sur Facebook.
        { videoType: 'weekly-recap', name: 'Récap hebdomadaire', slots: ['18:00'], daysOfWeek: [7], minDurationSeconds: 360, maxDurationSeconds: 600, leadDays: 1,
            platforms: ['YOUTUBE', 'FACEBOOK'] as SocialPlatform[], params: { conceptCount: 5, quizCount: 14, hashtags, captionIntro: '' } }
    ];
}

async function createOnce<T>(find: () => Promise<T | null>, create: () => Promise<T>): Promise<T> {
    const existing = await find();
    if (existing) return existing;
    try {
        return await create();
    } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            const raced = await find();
            if (raced) return raced;
        }
        throw error;
    }
}

export async function seedFactory(prisma: PrismaClient) {
    const brands = new Map<string, string>();
    for (const brand of factorySeed.brands) {
        const row = await createOnce(() => prisma.brand.findUnique({ where: { slug: brand.slug } }), () => prisma.brand.create({ data: brand }));
        brands.set(brand.slug, row.id);
    }
    const projects = [];
    for (const { brand, ...project } of factorySeed.projects) {
        const row = await createOnce(
            () => prisma.project.findUnique({ where: { slug: project.slug } }),
            () => prisma.project.create({ data: {
                ...rijPermisEditorial, ...project, brandId: brands.get(brand)!, languages: [project.language], timezone: 'Europe/Brussels',
                category: 'éducation / permis de conduire',
                objective: "Vidéos courtes éducatives, quiz et promotion de l'application",
                settings: { create: { width: 1080, height: 1920, fps: 30, publicationEnabled: false, humanValidationRequired: true } }
            } })
        );
        // Désactivés par défaut : à activer depuis l'admin une fois la voix du projet configurée.
        for (const program of defaultPrograms(project.language)) {
            await createOnce(
                () => prisma.program.findUnique({ where: { projectId_name: { projectId: row.id, name: program.name } } }),
                () => prisma.program.create({ data: { ...program, projectId: row.id, enabled: false, platforms: program.platforms ?? ALL_PLATFORMS } })
            );
        }
        projects.push(row);
    }
    return projects;
}
