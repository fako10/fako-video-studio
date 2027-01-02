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
            // Palette de rijpermis.be : bleu #2563EB, bleu nuit #1E3A8A, orange #F97316, texte #0F172A.
            colors: { primary: '#2563eb', secondary: '#1e3a8a', accent: '#f97316', background: '#f8fafc', text: '#0f172a' }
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
// Générés par semaine entière (génération hebdomadaire du projet), puis validés un par un.
function defaultPrograms(language: string) {
    const hashtags = language === 'nl' ? ['rijbewijs', 'theorie', 'verkeersregels'] : ['permis', 'codedelaroute', 'examen'];
    return [
        { videoType: 'explain-concept', name: 'Explication d\'un concept', slots: ['09:00'], minDurationSeconds: 60, maxDurationSeconds: 90,
            params: { themes: [], allowGeneralKnowledge: false, country: 'Belgique', hashtags, captionIntro: '', ctaHeading: '', ctaText: '' } },
        { videoType: 'daily-quiz', name: 'Quiz du jour', slots: ['16:00'], minDurationSeconds: 60, maxDurationSeconds: 90,
            params: { hashtags: [...hashtags, 'quiz'], captionIntro: '' } },
        { videoType: 'group-invite', name: 'Invitation au groupe', slots: ['21:00'], minDurationSeconds: 60, maxDurationSeconds: 90,
            params: { ctaUrl: '', useAi: true, hashtags, captionIntro: '' } },
        // Stories de 15 s : une par question du quiz du même jour (publiées à la main dans les stories).
        { videoType: 'quiz-story', name: 'Stories quiz', slots: ['12:00', '19:00'], minDurationSeconds: 15, maxDurationSeconds: 15,
            platforms: [] as SocialPlatform[], params: { hashtags: [...hashtags, 'quiz'], captionIntro: '' } },
        // Vidéo longue : pas de Shorts YouTube (limités à 3 min) ; diffusée en vidéo classique et sur Facebook.
        { videoType: 'weekly-recap', name: 'Récap hebdomadaire', slots: ['18:00'], daysOfWeek: [7], minDurationSeconds: 360, maxDurationSeconds: 600,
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
