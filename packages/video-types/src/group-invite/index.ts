// Type « Invitation au groupe » : une publicité courte pour la fonctionnalité Groupes de l'application.
// Chacun peut créer son groupe et en envoyer le lien aux personnes avec qui il veut préparer
// l'examen. Le message tourne parmi des variantes écrites à la main ; si l'IA est configurée, il est
// en plus reformulé à chaque vidéo pour éviter la répétition.
import type { VideoTypeModule } from '../contract.js';
import { WORDS_PER_SECOND } from '../ai.js';
import { VideoRequestError } from '../errors.js';
import { renderStory } from '../story/render.js';
import { displayUrl, storyStrings } from '../story/i18n.js';

export const GROUP_INVITE = 'group-invite';

export type GroupInviteParams = {
    /** Lien d'appel à l'action (sinon : site de la marque). */
    ctaUrl: string;
    /** Reformuler chaque message avec l'IA (si elle est configurée). */
    useAi: boolean;
    hashtags: string[];
    captionIntro: string;
};

export type InviteScript = {
    kicker: string; title: string; steps: string[]; ctaHeading: string; ctaText: string;
    narration: { intro: string; steps: string; outro: string };
};

export type InviteContent = { variant: number; aiRewritten: boolean; script: InviteScript };

type Variant = (brand: string) => InviteScript;

// Variantes de base. {brand} = nom de la marque. Le fond est toujours le même : créer un groupe dans
// l'application, envoyer le lien, réviser ensemble.
export const INVITE_VARIANTS: Record<'fr' | 'nl', Variant[]> = {
    fr: [
        brand => ({ kicker: 'Nouveau', title: 'Révise ton permis avec tes amis', steps: ['Crée ton groupe dans l\'application', 'Envoie le lien à tes amis', 'Entraînez-vous ensemble et comparez vos scores'],
            ctaHeading: 'Crée ton groupe', ctaText: `Gratuit sur ${brand}`,
            narration: { intro: 'Tu prépares ton permis ? Pourquoi le faire seul ?', steps: `Sur ${brand}, crée ton groupe, envoie le lien à tes amis, et entraînez-vous ensemble.`, outro: `Crée ton groupe dès maintenant sur ${brand}.` } }),
        brand => ({ kicker: 'À plusieurs, c\'est plus facile', title: 'Motivés ensemble jusqu\'à l\'examen', steps: ['Un groupe pour toi et tes proches', 'Un lien à partager en un clic', 'Des révisions qui ne lâchent personne'],
            ctaHeading: 'Lance ton groupe', ctaText: `Rendez-vous sur ${brand}`,
            narration: { intro: 'Réviser seul, c\'est dur de rester motivé.', steps: `Avec les groupes de ${brand}, tu invites qui tu veux avec un simple lien, et vous avancez ensemble.`, outro: `Lance ton groupe aujourd'hui sur ${brand}.` } }),
        brand => ({ kicker: 'Astuce de révision', title: 'Ton groupe de révision en 30 secondes', steps: ['Ouvre l\'application', 'Crée ton groupe et copie le lien', 'Partage-le à ceux qui passent l\'examen avec toi'],
            ctaHeading: 'Essaie maintenant', ctaText: `Sur ${brand}`,
            narration: { intro: 'Voici comment créer ton groupe de révision en trente secondes.', steps: 'Ouvre l\'application, crée ton groupe, copie le lien et partage-le avec ceux qui passent l\'examen avec toi.', outro: `C'est gratuit, sur ${brand}.` } }),
        brand => ({ kicker: 'Défi entre amis', title: 'Qui aura le meilleur score ?', steps: ['Crée un groupe avec tes amis', 'Entraînez-vous sur les mêmes questions', 'Arrivez prêts le jour de l\'examen'],
            ctaHeading: 'Lance le défi', ctaText: `Crée ton groupe sur ${brand}`,
            narration: { intro: 'Et si réviser le permis devenait un défi entre amis ?', steps: 'Crée un groupe, invite tes amis avec le lien, et entraînez-vous ensemble jusqu\'au jour de l\'examen.', outro: `Lance le défi sur ${brand}.` } })
    ],
    nl: [
        brand => ({ kicker: 'Nieuw', title: 'Oefen voor je rijbewijs met vrienden', steps: ['Maak je groep in de app', 'Stuur de link naar je vrienden', 'Oefen samen en vergelijk jullie scores'],
            ctaHeading: 'Maak je groep', ctaText: `Gratis op ${brand}`,
            narration: { intro: 'Je bereidt je rijbewijs voor? Waarom alleen?', steps: `Maak op ${brand} je groep, stuur de link naar je vrienden en oefen samen.`, outro: `Maak nu je groep op ${brand}.` } }),
        brand => ({ kicker: 'Samen gaat het makkelijker', title: 'Samen gemotiveerd tot aan het examen', steps: ['Een groep voor jou en je vrienden', 'Een link om te delen met één klik', 'Samen oefenen, niemand haakt af'],
            ctaHeading: 'Start je groep', ctaText: `Ga naar ${brand}`,
            narration: { intro: 'Alleen studeren? Dan is het moeilijk om gemotiveerd te blijven.', steps: `Met de groepen van ${brand} nodig je met één link uit wie je wilt, en jullie gaan samen vooruit.`, outro: `Start vandaag je groep op ${brand}.` } }),
        brand => ({ kicker: 'Studietip', title: 'Je oefengroep in 30 seconden', steps: ['Open de app', 'Maak je groep en kopieer de link', 'Deel hem met wie samen met jou examen doet'],
            ctaHeading: 'Probeer het nu', ctaText: `Op ${brand}`,
            narration: { intro: 'Zo maak je in dertig seconden je oefengroep.', steps: 'Open de app, maak je groep, kopieer de link en deel hem met wie samen met jou examen doet.', outro: `Het is gratis, op ${brand}.` } }),
        brand => ({ kicker: 'Uitdaging', title: 'Wie haalt de beste score?', steps: ['Maak een groep met je vrienden', 'Oefen op dezelfde vragen', 'Kom goed voorbereid naar het examen'],
            ctaHeading: 'Start de uitdaging', ctaText: `Maak je groep op ${brand}`,
            narration: { intro: 'En als oefenen voor je rijbewijs een uitdaging tussen vrienden werd?', steps: 'Maak een groep, nodig je vrienden uit met de link en oefen samen tot de dag van het examen.', outro: `Start de uitdaging op ${brand}.` } })
    ]
};

const scriptSchema = {
    type: 'object', additionalProperties: false, required: ['kicker', 'title', 'steps', 'ctaHeading', 'ctaText', 'narration'],
    properties: {
        kicker: { type: 'string' }, title: { type: 'string' }, steps: { type: 'array', items: { type: 'string' } },
        ctaHeading: { type: 'string' }, ctaText: { type: 'string' },
        narration: { type: 'object', additionalProperties: false, required: ['intro', 'steps', 'outro'],
            properties: { intro: { type: 'string' }, steps: { type: 'string' }, outro: { type: 'string' } } }
    }
};

export function checkInviteScript(script: InviteScript) {
    const ok = script.title.length > 0 && script.title.length <= 80 && script.kicker.length <= 50 && script.steps.length === 3
        && script.steps.every(step => step.length > 0 && step.length <= 90) && script.ctaHeading.length <= 50 && script.ctaText.length <= 120
        && Object.values(script.narration).every(text => text.length > 0 && text.length <= 900);
    if (!ok) throw new VideoRequestError(502, 'AI script does not respect the expected format');
    return script;
}

export const groupInvite: VideoTypeModule<GroupInviteParams> = {
    id: GROUP_INVITE,
    label: 'Invitation au groupe',
    description: 'Publicité pour la fonctionnalité Groupes : créer son groupe dans l\'application, partager le lien, réviser ensemble.',
    paramsSchema: {
        type: 'object', additionalProperties: false, required: ['ctaUrl', 'useAi', 'hashtags', 'captionIntro'],
        properties: {
            ctaUrl: { anyOf: [{ const: '' }, { type: 'string', maxLength: 2048, pattern: '^https?://[^/?#\\s]+' }] },
            useAi: { type: 'boolean' },
            hashtags: { type: 'array', maxItems: 30, items: { type: 'string', pattern: '^#?[\\p{L}\\p{N}_]{1,100}$' } },
            captionIntro: { type: 'string', maxLength: 300 }
        }
    },
    defaultParams: { ctaUrl: '', useAi: true, hashtags: [], captionIntro: '' },
    defaultDuration: { minSeconds: 60, maxSeconds: 90 },
    requiresContentSource: false,

    async prepare(context, deps) {
        const language = context.language === 'nl' ? 'nl' : 'fr';
        const variants = INVITE_VARIANTS[language];
        const previous = await context.prisma.video.count({ where: { projectId: context.project.id, videoType: GROUP_INVITE } });
        const variant = previous % variants.length;
        let script = variants[variant](context.brand.name);
        let aiRewritten = false;
        // La reformulation par l'IA est un bonus : si elle échoue (crédit épuisé, limite de débit…),
        // la variante écrite à la main est utilisée telle quelle, et la vidéo est quand même produite.
        if (context.params.useAi && deps.textGenerator) try {
            const words = Math.round(((context.program?.minDurationSeconds ?? 60) + (context.program?.maxDurationSeconds ?? 90)) / 2 * WORDS_PER_SECOND);
            const { value } = await deps.textGenerator.generateJson<InviteScript>({
                name: 'invite_script', schema: scriptSchema,
                instructions: [
                    `Rewrite this short promotional video script in "${context.language}" with fresh wording, keeping exactly the same meaning.`,
                    'The feature: anyone can create a group in the app and send the link to the people they want to prepare the driving theory exam with.',
                    'Never promise anything else (no prices, no guarantees, no other features). Exactly 3 steps (max 70 characters each), title max 60 characters.',
                    `The three narration parts together must total about ${words} words, read aloud, no emojis.`
                ].join('\n'),
                input: { brand: context.brand.name, script }
            });
            script = checkInviteScript(value);
            aiRewritten = true;
        } catch {
            script = variants[variant](context.brand.name);
            aiRewritten = false;
        }
        if (!script) throw new VideoRequestError(500, 'No invite script');
        const content: InviteContent = { variant, aiRewritten, script };
        return { title: script.title, content: content as never };
    },

    async render(input, deps, outputPath) {
        const t = storyStrings(input.video.language);
        const { script } = input.video.content as unknown as InviteContent;
        const params = { ...groupInvite.defaultParams, ...(input.program?.params as Partial<GroupInviteParams> ?? {}) };
        const url = params.ctaUrl || input.brand.websiteUrl;
        return renderStory(input, deps, outputPath, {
            minTotalSeconds: input.program?.minDurationSeconds,
            label: t.inviteLabel,
            scenes: [
                { kind: 'title', kicker: script.kicker, title: script.title, subtitle: null, narrationText: script.narration.intro, minSeconds: 3 },
                { kind: 'points', heading: t.inviteHow, points: script.steps, narrationText: script.narration.steps, minSeconds: 5 },
                { kind: 'cta', heading: script.ctaHeading, text: script.ctaText, url: url ? displayUrl(url) : input.brand.name, qrUrl: url,
                    narrationText: script.narration.outro, minSeconds: 4 }
            ]
        });
    },

    caption(video, brand, params) {
        const content = video.content as unknown as Partial<InviteContent>;
        const url = params.ctaUrl || brand.websiteUrl;
        const text = [params.captionIntro?.trim(), content.script?.title, content.script?.steps?.join(' · '), url].filter(Boolean).join('\n\n');
        return { caption: text.slice(0, 2200), hashtags: params.hashtags.map(tag => (tag.startsWith('#') ? tag : `#${tag}`)) };
    }
};
