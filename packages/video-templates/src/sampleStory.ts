import type { BrandedStoryProps } from './story.js';

// Exemple fictif pour l'aperçu Remotion et les tests (aucune vraie donnée de marque).
export const sampleStory: BrandedStoryProps = {
    schemaVersion: 1, language: 'fr', label: 'Explication',
    brand: { name: 'Marque démo', website: 'exemple.be', logoFileName: null },
    theme: { primary: '#1e6fe8', secondary: '#0a1540', accent: '#ff5a1f', background: '#ffffff', text: '#0a1540' },
    fps: 30, width: 1080, height: 1920, interSceneSilenceSeconds: 0.3,
    scenes: [
        { kind: 'title', kicker: 'Le concept du jour', title: 'La priorité de droite', subtitle: 'La règle par défaut aux carrefours sans signalisation', narrationText: null, narration: null, minSeconds: 4 },
        { kind: 'points', heading: 'À retenir', points: ['Cédez le passage au véhicule venant de droite.', 'Sauf panneau ou feu qui en décide autrement.', 'Approchez lentement pour pouvoir céder.'], narrationText: null, narration: null, minSeconds: 7 },
        { kind: 'quiz', question: 'Au carrefour sans panneau, qui passe en premier ?', options: [{ id: 'A', text: 'Le véhicule venant de gauche' }, { id: 'B', text: 'Le véhicule venant de droite' }],
            correctOptionId: 'B', explanation: 'La priorité de droite s\'applique par défaut.', imageFileName: null,
            revealNarrationText: null, revealNarration: null, countdownSeconds: 3, narrationText: null, narration: null, minSeconds: 4 },
        { kind: 'cta', heading: 'Entraîne-toi gratuitement', text: 'Des centaines de questions pour réussir ton examen.', url: 'exemple.be', qrFileName: null, narrationText: null, narration: null, minSeconds: 4 }
    ]
};
