import { createHash } from 'node:crypto';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Fond sonore des stories, généré par le studio (aucune musique tierce, donc aucun droit à gérer) :
// style « pop », 112 BPM, sur la grille Do maj7 – La m7 – Fa maj7 – Sol 6. Arpèges de piano
// électrique, nappe douce, basse, petit shaker sur les temps faibles, écho stéréo léger.
// Déterministe : le même fichier pour la même durée.
const SR = 44100;
const BPM = 112;
const CHORDS = [[48, 55, 59, 64, 67], [45, 52, 55, 60, 64], [41, 48, 52, 57, 60], [43, 50, 55, 59, 64]];
const ARPEGGIO = [1, 3, 2, 4, 1, 3, 2, 4];
const midi = (note: number) => 440 * 2 ** ((note - 69) / 12);

export function storyMusicWav(seconds: number): Buffer {
    const n = Math.round(seconds * SR);
    const left = new Float32Array(n), right = new Float32Array(n);
    const add = (i: number, l: number, r: number) => { if (i >= 0 && i < n) { left[i] += l; right[i] += r; } };
    // Note « piano électrique » : fondamentale et partiels qui décroissent, attaque douce.
    const note = (start: number, freq: number, dur: number, gain: number, pan: number, bright: number) => {
        const s0 = Math.round(start * SR), len = Math.round(dur * SR);
        for (let k = 0; k < len; k++) {
            const t = k / SR;
            const env = Math.min(1, t / 0.006) * Math.exp(-t * (4.4 / dur));
            const v = (Math.sin(2 * Math.PI * freq * t) + bright * 0.35 * Math.exp(-t * 6) * Math.sin(4 * Math.PI * freq * t)
                + bright * 0.12 * Math.exp(-t * 10) * Math.sin(6 * Math.PI * freq * t)) * env * gain;
            add(s0 + k, v * (1 - pan), v * (1 + pan));
        }
    };
    const chordLength = seconds / CHORDS.length;
    const step = 60 / BPM / 2;
    CHORDS.forEach((chord, index) => {
        const t0 = index * chordLength;
        for (const m of chord.slice(1)) note(t0, midi(m), chordLength + 0.6, 0.05, 0, 0);
        for (let half = 0; half < 2; half++) note(t0 + half * chordLength / 2, midi(chord[0] - 12), chordLength / 2, 0.18, 0, 0.2);
        for (let k = 0, t = t0; t < t0 + chordLength - 0.05; k++, t += step) {
            note(t, midi(chord[ARPEGGIO[k % ARPEGGIO.length]] + 12), 0.9, 0.11, k % 2 ? 0.25 : -0.25, 1);
        }
    });
    // Shaker : bruit filtré très court sur les temps faibles.
    let seed = 1;
    const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    for (let t = step; t < seconds; t += step * 2) {
        const s0 = Math.round(t * SR); let lp = 0;
        for (let k = 0; k < 0.06 * SR; k++) { const x = noise(); const hp = x - lp; lp += 0.5 * (x - lp); const v = hp * Math.exp(-k / SR * 60) * 0.05; add(s0 + k, v, v); }
    }
    // Écho stéréo croisé, puis filtre passe-bas doux pour arrondir le tout.
    const dl = Math.round(0.27 * SR), dr = Math.round(0.34 * SR);
    for (let i = 0; i < n; i++) { if (i >= dr) left[i] += 0.28 * right[i - dr]; if (i >= dl) right[i] += 0.28 * left[i - dl]; }
    let pl = 0, pr = 0;
    for (let i = 0; i < n; i++) { pl += 0.35 * (left[i] - pl); pr += 0.35 * (right[i] - pr); left[i] = pl; right[i] = pr; }
    let peak = 0;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
    const data = Buffer.alloc(n * 4);
    for (let i = 0; i < n; i++) {
        const gain = (peak > 0 ? 0.7 / peak : 0) * Math.min(1, i / SR / 0.8, (n - i) / SR / 1.5);
        data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, left[i] * gain)) * 32767), i * 4);
        data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, right[i] * gain)) * 32767), i * 4 + 2);
    }
    const header = Buffer.alloc(44);
    header.write('RIFF', 0); header.writeUInt32LE(36 + data.length, 4); header.write('WAVE', 8);
    header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(2, 22);
    header.writeUInt32LE(SR, 24); header.writeUInt32LE(SR * 4, 28); header.writeUInt16LE(4, 32); header.writeUInt16LE(16, 34);
    header.write('data', 36); header.writeUInt32LE(data.length, 40);
    return Buffer.concat([header, data]);
}

/** Dépose le fond sonore dans le dossier public de Remotion (une seule fois par durée) et renvoie son nom. */
export async function stageStoryMusic(publicDir: string, seconds: number): Promise<string> {
    const fileName = `music-${createHash('sha256').update(`pop-v1-${seconds}`).digest('hex').slice(0, 16)}.wav`;
    const path = join(publicDir, fileName);
    await mkdir(publicDir, { recursive: true });
    if (!(await access(path).then(() => true, () => false))) await writeFile(path, storyMusicWav(seconds));
    return fileName;
}
