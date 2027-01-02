import React from 'react';
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { readableOn, type BrandedStoryProps } from '../story.js';
import { FONT_BODY, FONT_DISPLAY } from '../fonts.js';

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
        <AbsoluteFill style={{ background: `linear-gradient(160deg, ${theme.secondary} 0%, ${theme.primary} 100%)`, fontFamily: FONT_BODY, color: '#ffffff', overflow: 'hidden' }}>
            {/* Dégradé bleu nuit → bleu, comme les bandeaux du site ; halo clair et bande d'accent façon route. */}
            <AbsoluteFill style={{ background: `radial-gradient(90% 55% at 50% 12%, #ffffff1f 0%, transparent 70%)` }} />
            <AbsoluteFill style={{ background: `linear-gradient(180deg, transparent 55%, #00000066 100%)` }} />
            <div style={{
                position: 'absolute', left: -200, right: -200, bottom: 260 + drift, height: 18,
                background: `linear-gradient(90deg, transparent, ${theme.accent}, transparent)`, opacity: 0.55, transform: 'rotate(-8deg)'
            }} />
            <div style={{ position: 'absolute', top: 0, left: 0, height: 12, width: `${progress * 100}%`, background: theme.accent }} />
            <AbsoluteFill style={{ padding: story.layout === 'story' ? '250px 72px 340px' : '110px 72px 120px', display: 'flex', flexDirection: 'column' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 28, marginBottom: 72 }}>
                    {brand.logoFileName ? (
                        <div style={{ width: 132, height: 132, borderRadius: 32, background: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0 }}>
                            <Img src={staticFile(brand.logoFileName)} style={{ width: '92%', height: '92%', objectFit: 'contain' }} />
                        </div>
                    ) : null}
                    <div style={{ fontFamily: FONT_DISPLAY, fontSize: 46, fontWeight: 800, letterSpacing: 0.2, flex: 1 }}>{brand.name}</div>
                    <div style={{ fontSize: 30, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 2, padding: '14px 28px', borderRadius: 999, background: `linear-gradient(135deg, ${theme.accent}, ${theme.accent}cc)`, color: readableOn(theme.accent), boxShadow: `0 10px 30px ${theme.accent}55` }}>
                        {story.label}
                    </div>
                </div>
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>{children}</div>
            </AbsoluteFill>
        </AbsoluteFill>
    );
};
