// Conversion heure locale (fuseau du projet) <-> instant UTC, sans bibliothèque : Intl embarque déjà
// toute la base IANA, changements d'heure compris.
function parts(date: Date, timeZone: string) {
    const formatted = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(date);
    const map = Object.fromEntries(formatted.filter(p => p.type !== 'literal').map(p => [p.type, Number(p.value)]));
    return { year: map.year, month: map.month, day: map.day, hour: map.hour === 24 ? 0 : map.hour, minute: map.minute, second: map.second };
}

/** « AAAA-MM-JJTHH:mm » saisi dans le fuseau donné → instant UTC. */
export function localInputToUtc(value: string, timeZone: string): Date | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
    if (!match) return null;
    const [year, month, day, hour, minute] = match.slice(1).map(Number);
    const desired = Date.UTC(year, month - 1, day, hour, minute);
    let guess = desired;
    for (let i = 0; i < 3; i++) {
        const actual = parts(new Date(guess), timeZone);
        const diff = desired - Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, actual.second);
        if (diff === 0) break;
        guess += diff;
    }
    return new Date(guess);
}

/** Instant UTC → « AAAA-MM-JJTHH:mm » dans le fuseau donné (valeur d'un champ datetime-local). */
export function utcToLocalInput(date: Date, timeZone: string): string {
    const p = parts(date, timeZone);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}
