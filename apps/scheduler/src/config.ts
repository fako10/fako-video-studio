import { resolve } from 'node:path';
import { contentSourceFromEnv, LocalMediaStorage } from '@fako/content-sources';
import { contentSourcesByKey, type RequestDeps, type SchedulerConfig } from '@fako/video-pipeline';
import { textGeneratorFromEnv } from '@fako/video-types';

function positiveInteger(name: string, fallback: number): number {
    const value = Number(process.env[name] ?? fallback);
    if (!Number.isSafeInteger(value) || value < 1) throw new Error(`Invalid ${name}`);
    return value;
}

// Les créneaux, jours et fuseaux sont définis par programme et par projet, en base ; le jour et
// l'heure de la génération hebdomadaire aussi (Project.weeklyBatchDay / weeklyBatchTime).
export function loadSchedulerConfig(): SchedulerConfig {
    return {
        minLeadMinutes: positiveInteger('SCHEDULER_MIN_LEAD_MINUTES', 30)
    };
}

export function loadRequestDeps(): RequestDeps {
    const rijpermis = contentSourceFromEnv(process.env);
    return {
        contentSourceFor: contentSourcesByKey({ rijpermis }),
        mediaStorage: new LocalMediaStorage(process.env.RIJPERMIS_MEDIA_ROOT || resolve(import.meta.dirname, '../../../storage/rijpermis-images')),
        brandAssetsRoot: process.env.BRAND_ASSETS_ROOT || resolve(import.meta.dirname, '../../../assets/brands'),
        // Explication d'un concept et reformulation des invitations (AI_PROVIDER=openai + OPENAI_API_KEY).
        textGenerator: textGeneratorFromEnv(process.env)
    };
}
