import { createHash } from 'node:crypto';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Fond sonore généré (aucune musique tierce, donc aucun droit à gérer) : une nappe douce sur un
// accord de la mineur 9, légèrement désaccordée pour l'ampleur, avec une pulsation grave discrète à
// 90 BPM pour donner du rythme aux stories. Déterministe : le même fichier pour la même durée.
const SAMPLE_RATE = 44100;
const CHORD = [110, 164.81, 220, 261.63, 329.63, 493.88];
const BPM = 90;

export function ambientPadWav(seconds: number): Buffer {
    const frames = Math.round(seconds * SAMPLE_RATE);
    const left = new Float32Array(frames);
    const right = new Float32Array(frames);
    const beat = 60 / BPM;
    for (let i = 0; i < frames; i++) {
        const t = i / SAMPLE_RATE;
        let l = 0, r = 0;
        CHORD.forEach((f, index) => {
            const weight = index < 2 ? 0.9 : 0.55;
            const swell = 0.75 + 0.25 * Math.sin(2 * Math.PI * (0.08 + index * 0.013) * t + index);
            l += weight * swell * Math.sin(2 * Math.PI * (f - 0.35) * t);
            r += weight * swell * Math.sin(2 * Math.PI * (f + 0.35) * t + 0.4);
        });
        // Pulsation grave : un « thump » de 55 Hz qui décroît vite, à chaque temps.
        const sinceBeat = t % beat;
        const thump = Math.exp(-sinceBeat * 9) * Math.sin(2 * Math.PI * 55 * sinceBeat) * 1.6;
        const envelope = Math.min(1, t / 1.5, (seconds - t) / 1.5);
        left[i] = (l / CHORD.length + thump * 0.35) * envelope;
        right[i] = (r / CHORD.length + thump * 0.35) * envelope;
    }
    let peak = 0;
    for (let i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
    const gain = peak > 0 ? 0.6 / peak : 0;
    const data = Buffer.alloc(frames * 4);
    for (let i = 0; i < frames; i++) {
        data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, left[i] * gain)) * 32767), i * 4);
        data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, right[i] * gain)) * 32767), i * 4 + 2);
    }
    const header = Buffer.alloc(44);
    header.write('RIFF', 0); header.writeUInt32LE(36 + data.length, 4); header.write('WAVE', 8);
    header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(2, 22);
    header.writeUInt32LE(SAMPLE_RATE, 24); header.writeUInt32LE(SAMPLE_RATE * 4, 28); header.writeUInt16LE(4, 32); header.writeUInt16LE(16, 34);
    header.write('data', 36); header.writeUInt32LE(data.length, 40);
    return Buffer.concat([header, data]);
}

/** Dépose le fond sonore dans le dossier public de Remotion (une seule fois par durée) et renvoie son nom. */
export async function stageAmbientPad(publicDir: string, seconds: number): Promise<string> {
    const fileName = `ambient-${createHash('sha256').update(`pad-v1-${seconds}`).digest('hex').slice(0, 16)}.wav`;
    const path = join(publicDir, fileName);
    await mkdir(publicDir, { recursive: true });
    if (!(await access(path).then(() => true, () => false))) await writeFile(path, ambientPadWav(seconds));
    return fileName;
}
