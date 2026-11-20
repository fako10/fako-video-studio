import React from 'react';
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { readableOn, type BrandedStoryProps } from '../story.js';
import { fonts } from '../QuizDuJour/theme.js';

// Habillage commun à toutes les scènes : fond aux couleurs de la marque, logo, libellé et barre de
// progression de la vidéo entière (passée en props car chaque scène a sa propre horloge).
export const StoryFrame: React.FC<{
    story: BrandedStoryProps; progressFrom: number; progressTo: number; children: React.ReactNode;
}> = ({ story, progressFrom, progressTo, children }) => {
    const frame = useCurrentFrame();
    const { durationInFrames } = useVideoConfig();
    const { theme, brand } = story;
    const progress = interpolate(frame, [0, durationInFrames], [progressFrom, progressTo], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
    const drift = interpolate(frame, [0, durationInFrames], [0, 40]);
    return (
        <AbsoluteFill style={{ background: theme.secondary, fontFamily: fonts.body, color: '#ffffff', overflow: 'hidden' }}>
            {/* Profondeur : halo de la couleur principale et bande d'accent façon route. */}
            <AbsoluteFill style={{ background: `radial-gradient(90% 60% at 50% 18%, ${theme.primary}55 0%, transparent 70%)` }} />
            <AbsoluteFill style={{ background: `linear-gradient(180deg, transparent 55%, #00000066 100%)` }} />
            <div style={{
                position: 'absolute', left: -200, right: -200, bottom: 260 + drift, height: 18,
                background: `linear-gradient(90deg, transparent, ${theme.accent}, transparent)`, opacity: 0.55, transform: 'rotate(-8deg)'
            }} />
            <div style={{ position: 'absolute', top: 0, left: 0, height: 12, width: `${progress * 100}%`, background: theme.accent }} />
            <AbsoluteFill style={{ padding: '110px 72px 120px', display: 'flex', flexDirection: 'column' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 28, marginBottom: 72 }}>
                    {brand.logoFileName ? (
                        <div style={{ width: 132, height: 132, borderRadius: 32, background: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 }}>
                            <Img src={staticFile(brand.logoFileName)} style={{ width: '92%', height: '92%', objectFit: 'contain' }} />
                        </div>
                    ) : null}
                    <div style={{ fontSize: 44, fontWeight: 700, letterSpacing: 0.5, flex: 1 }}>{brand.name}</div>
                    <div style={{ fontSize: 30, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 2, padding: '14px 26px', borderRadius: 999, background: theme.accent, color: readableOn(theme.accent) }}>
                        {story.label}
                    </div>
                </div>
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>{children}</div>
            </AbsoluteFill>
        </AbsoluteFill>
    );
};
