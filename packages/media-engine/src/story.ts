import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseBuffer } from 'music-metadata';
import QRCode from 'qrcode';
import type { TTSProvider } from '@fako/ai-providers';
import type { StoryAudio } from '@fako/video-templates';
import { stageAudio } from './stageAudio.js';
import { NarrationError, type VoiceConfig } from './narrate.js';

/** Synthétise une phrase, mesure sa durée réelle et dépose le fichier dans le dossier public de Remotion. */
export async function synthesizeLine(provider: TTSProvider, text: string, language: string, voice: VoiceConfig, publicDir: string): Promise<StoryAudio> {
    const output = await provider.synthesize({ text, language, voiceId: voice.voiceId, model: voice.model, settings: voice.settings ?? {} });
    const metadata = await parseBuffer(output.bytes, { mimeType: output.mimeType }, { duration: true });
    const durationSeconds = metadata.format.duration;
    if (!durationSeconds || !Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new NarrationError('TTS_INVALID_DURATION');
    const fileName = await stageAudio(output.bytes, output.extension, publicDir);
    return { fileName, durationSeconds };
}

/** Génère un QR code (PNG) pointant vers une URL et le dépose dans le dossier public de Remotion. */
export async function stageQrCode(url: string, publicDir: string): Promise<string> {
    const bytes = await QRCode.toBuffer(url, { type: 'png', errorCorrectionLevel: 'M', margin: 1, width: 800, color: { dark: '#0b1020', light: '#ffffff' } });
    const fileName = `qr-${createHash('sha256').update(url).digest('hex').slice(0, 24)}.png`;
    await mkdir(publicDir, { recursive: true });
    await writeFile(join(publicDir, fileName), bytes);
    return fileName;
}
