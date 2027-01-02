export * from './contract.js';
export * from './errors.js';
export * from './registry.js';
export * from './brand.js';
export * from './daily-quiz/index.js';
export * from './explain-concept/index.js';
export * from './group-invite/index.js';
export * from './weekly-recap/index.js';
export * from './quiz-story/index.js';
export * from './ai.js';
export * from './story/render.js';
export * from './story/i18n.js';

import { VideoTypeRegistry } from './registry.js';
import { dailyQuiz } from './daily-quiz/index.js';
import { explainConcept } from './explain-concept/index.js';
import { groupInvite } from './group-invite/index.js';
import { weeklyRecap } from './weekly-recap/index.js';
import { quizStory } from './quiz-story/index.js';

/** Registre contenant tous les types de vidéos livrés avec l'application. */
export function createDefaultRegistry() {
    return new VideoTypeRegistry().register(dailyQuiz).register(explainConcept).register(groupInvite).register(weeklyRecap).register(quizStory);
}
