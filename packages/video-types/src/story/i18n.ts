// Libellés fixes des vidéos, par langue. Le français sert de repli pour une langue non traduite.
export type StoryStrings = {
    conceptLabel: string; conceptKicker: string; remember: string; tip: string; inviteLabel: string; inviteHow: string;
    recapLabel: string; recapKicker: string; recapTitle: (concepts: number, questions: number) => string; recapQuizIntro: string;
    answerIs: (letter: string, text: string) => string; option: (letter: string, text: string) => string;
    defaultCta: (brand: string) => string; defaultCtaText: string; recapOutro: (brand: string) => string;
    quizLabel: string; quizKicker: string; quizTitle: string; quizIntro: string; quizOutro: (brand: string) => string;
    quizTitleMany: (count: number) => string; quizIntroMany: (count: number) => string; questionNumber: (n: number) => string;
};

const strings: Record<'fr' | 'nl', StoryStrings> = {
    fr: {
        conceptLabel: 'Explication', conceptKicker: 'Le concept du jour', remember: 'À retenir', tip: 'Astuce',
        inviteLabel: 'Groupes', inviteHow: 'Comment ça marche', recapLabel: 'Récap', recapKicker: 'Récap de la semaine',
        recapTitle: (concepts: number, questions: number) => `${concepts} notions et ${questions} questions pour réviser`,
        recapQuizIntro: 'À toi de jouer', answerIs: (letter: string, text: string) => `La bonne réponse est ${letter} : ${text}.`,
        option: (letter: string, text: string) => `${letter} : ${text}.`,
        defaultCta: (brand: string) => `Entraîne-toi sur ${brand}`, defaultCtaText: 'Des centaines de questions pour réussir ton examen.',
        recapOutro: (brand: string) => `C'est tout pour cette semaine. Continue à t'entraîner sur ${brand}, et rendez-vous la semaine prochaine !`,
        quizLabel: 'Quiz', quizKicker: 'Quiz du jour', quizTitle: 'Sauras-tu trouver la bonne réponse ?',
        quizIntro: 'Quiz du jour ! Sauras-tu trouver la bonne réponse ?',
        quizOutro: (brand: string) => `Tu veux d'autres questions comme celles-ci ? Entraîne-toi sur ${brand} !`,
        quizTitleMany: (count: number) => `${count} questions : sauras-tu trouver les bonnes réponses ?`,
        quizIntroMany: (count: number) => `Quiz du jour ! ${count} questions, sauras-tu trouver les bonnes réponses ?`,
        questionNumber: (n: number) => (n === 1 ? 'Première question.' : n === 2 ? 'Deuxième question.' : `Question ${n}.`)
    },
    nl: {
        conceptLabel: 'Uitleg', conceptKicker: 'Het begrip van de dag', remember: 'Onthoud', tip: 'Tip',
        inviteLabel: 'Groepen', inviteHow: 'Zo werkt het', recapLabel: 'Overzicht', recapKicker: 'Overzicht van de week',
        recapTitle: (concepts: number, questions: number) => `${concepts} begrippen en ${questions} vragen om te herhalen`,
        recapQuizIntro: 'Jouw beurt', answerIs: (letter: string, text: string) => `Het juiste antwoord is ${letter}: ${text}.`,
        option: (letter: string, text: string) => `${letter}: ${text}.`,
        defaultCta: (brand: string) => `Oefen op ${brand}`, defaultCtaText: 'Honderden vragen om te slagen voor je examen.',
        recapOutro: (brand: string) => `Dat was het voor deze week. Blijf oefenen op ${brand} en tot volgende week!`,
        quizLabel: 'Quiz', quizKicker: 'Quiz van de dag', quizTitle: 'Weet jij het juiste antwoord?',
        quizIntro: 'Quiz van de dag! Weet jij het juiste antwoord?',
        quizOutro: (brand: string) => `Wil je meer vragen zoals deze? Oefen op ${brand}!`,
        quizTitleMany: (count: number) => `${count} vragen: weet jij de juiste antwoorden?`,
        quizIntroMany: (count: number) => `Quiz van de dag! ${count} vragen, weet jij de juiste antwoorden?`,
        questionNumber: (n: number) => (n === 1 ? 'Eerste vraag.' : n === 2 ? 'Tweede vraag.' : `Vraag ${n}.`)
    }
};
export function storyStrings(language: string): StoryStrings {
    return (strings as Record<string, StoryStrings | undefined>)[language] ?? strings.fr;
}

/** Nom de domaine affichable à partir d'une URL (https://rijpermis.be/ → rijpermis.be). */
export function displayUrl(url: string) {
    try { return new URL(url).host.replace(/^www\./, ''); } catch { return url; }
}
