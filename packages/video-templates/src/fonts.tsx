// Polices de la marque, embarquées dans le bundle Remotion (fichiers @fontsource, licence OFL) :
// aucun téléchargement au moment du rendu, et le même résultat sur le PC et sur le serveur.
// Sora pour les titres, Public Sans pour le texte, comme sur rijpermis.be.
import { useEffect, useState } from 'react';
import { cancelRender, continueRender, delayRender } from 'remotion';
import sora600 from '@fontsource/sora/files/sora-latin-600-normal.woff2';
import sora700 from '@fontsource/sora/files/sora-latin-700-normal.woff2';
import sora800 from '@fontsource/sora/files/sora-latin-800-normal.woff2';
import publicSans400 from '@fontsource/public-sans/files/public-sans-latin-400-normal.woff2';
import publicSans600 from '@fontsource/public-sans/files/public-sans-latin-600-normal.woff2';
import publicSans700 from '@fontsource/public-sans/files/public-sans-latin-700-normal.woff2';
import publicSans800 from '@fontsource/public-sans/files/public-sans-latin-800-normal.woff2';

export const FONT_DISPLAY = '"Sora", "Public Sans", "Liberation Sans", Arial, sans-serif';
export const FONT_BODY = '"Public Sans", "Liberation Sans", Arial, sans-serif';

const FACES: [string, string, string][] = [
    ['Sora', sora600, '600'], ['Sora', sora700, '700'], ['Sora', sora800, '800'],
    ['Public Sans', publicSans400, '400'], ['Public Sans', publicSans600, '600'], ['Public Sans', publicSans700, '700'], ['Public Sans', publicSans800, '800']
];

let loading: Promise<void> | null = null;
function loadBrandFonts() {
    loading ??= Promise.all(FACES.map(async ([family, url, weight]) => {
        const face = await new FontFace(family, `url(${url}) format('woff2')`, { weight, style: 'normal' }).load();
        document.fonts.add(face);
    })).then(() => undefined);
    return loading;
}

/** Bloque le rendu tant que les polices ne sont pas chargées (sinon les premières images seraient en Arial). */
export function useBrandFonts() {
    const [handle] = useState(() => delayRender('Chargement des polices de la marque'));
    useEffect(() => {
        loadBrandFonts().then(() => continueRender(handle)).catch(error => cancelRender(error));
    }, [handle]);
}
