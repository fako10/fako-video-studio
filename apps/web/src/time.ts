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

const addDays = (date: string, days: number) => {
    const value = new Date(`${date}T00:00:00.000Z`);
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
};

/** Lundi (AAAA-MM-JJ) de la semaine en cours dans le fuseau donné, et des semaines voisines. */
export function weekMondays(now: Date, timeZone: string) {
    const today = utcToLocalInput(now, timeZone).slice(0, 10);
    const weekday = new Date(`${today}T00:00:00.000Z`).getUTCDay() || 7;
    const current = addDays(today, 1 - weekday);
    return { previous: addDays(current, -7), current, next: addDays(current, 7), afterNext: addDays(current, 14) };
}

/** « du lun. 21/12 au dim. 27/12 » pour la semaine qui commence ce lundi. */
export function weekLabel(monday: string) {
    const fmt = (date: string) => { const [, m, d] = date.split('-'); return `${d}/${m}`; };
    return `du lun. ${fmt(monday)} au dim. ${fmt(addDays(monday, 6))}`;
}
