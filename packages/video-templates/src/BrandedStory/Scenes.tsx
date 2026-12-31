import React from 'react';
import { Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { readableOn, quizSceneParts, type CtaScene, type PointsScene, type QuizScene, type StoryTheme, type TitleScene } from '../story.js';
import { useEnter } from '../QuizDuJour/motion.js';
import { FONT_DISPLAY } from '../fonts.js';

const GOOD = '#2BC48A';

export const TitleView: React.FC<{ scene: TitleScene; theme: StoryTheme }> = ({ scene, theme }) => {
    const kicker = useEnter(0);
    const title = useEnter(6);
    const subtitle = useEnter(14);
    return (
        <div>
            {scene.kicker ? <div style={{ ...kicker, fontSize: 40, fontWeight: 800, color: theme.accent, textTransform: 'uppercase', letterSpacing: 4, marginBottom: 36 }}>{scene.kicker}</div> : null}
            <div style={{ ...title, fontFamily: FONT_DISPLAY, fontSize: 104, lineHeight: 1.05, fontWeight: 800 }}>{scene.title}</div>
            {scene.subtitle ? <div style={{ ...subtitle, fontSize: 50, lineHeight: 1.3, color: '#ffffffcc', marginTop: 48 }}>{scene.subtitle}</div> : null}
        </div>
    );
};

export const PointsView: React.FC<{ scene: PointsScene; theme: StoryTheme; seconds: number }> = ({ scene, theme, seconds }) => {
    const { fps } = useVideoConfig();
    const heading = useEnter(0);
    // Les points apparaissent au fil de la narration, répartis sur les 3/4 de la scène.
    const step = Math.max(8, Math.floor((seconds * fps * 0.75) / scene.points.length));
    return (
        <div>
            <div style={{ ...heading, fontFamily: FONT_DISPLAY, fontSize: 76, fontWeight: 800, lineHeight: 1.1, marginBottom: 56 }}>{scene.heading}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 30 }}>
                {scene.points.map((point, index) => <PointRow key={index} index={index} delay={10 + index * step} text={point} theme={theme} />)}
            </div>
        </div>
    );
};

const PointRow: React.FC<{ index: number; delay: number; text: string; theme: StoryTheme }> = ({ index, delay, text, theme }) => {
    const enter = useEnter(delay);
    return (
        <div style={{ ...enter, display: 'flex', gap: 30, alignItems: 'flex-start', padding: '30px 34px', borderRadius: 32, background: '#ffffff14', border: '2px solid #ffffff1f' }}>
            <div style={{ flexShrink: 0, width: 72, height: 72, borderRadius: 36, background: theme.accent, color: readableOn(theme.accent), fontFamily: FONT_DISPLAY, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 38, fontWeight: 800 }}>
                {index + 1}
            </div>
            <div style={{ fontSize: 46, lineHeight: 1.3, paddingTop: 6 }}>{text}</div>
        </div>
    );
};

export const QuizView: React.FC<{ scene: QuizScene; theme: StoryTheme; labels: { answer: string } }> = ({ scene, theme, labels }) => {
    const frame = useCurrentFrame();
    const { fps } = useVideoConfig();
    const parts = quizSceneParts(scene);
    const revealAt = Math.round((parts.question + parts.countdown) * fps);
    const countdownStart = Math.round(parts.question * fps);
    const revealed = frame >= revealAt;
    const remaining = Math.ceil((revealAt - frame) / fps);
    const pop = spring({ frame: Math.max(0, frame - revealAt), fps, config: { damping: 14 } });
    const question = useEnter(0);
    return (
        <div>
            {scene.imageFileName ? <Img src={staticFile(scene.imageFileName)} style={{ width: '100%', maxHeight: 420, objectFit: 'contain', borderRadius: 28, marginBottom: 36, background: '#ffffff' }} /> : null}
            <div style={{ ...question, fontFamily: FONT_DISPLAY, fontSize: 60, fontWeight: 800, lineHeight: 1.2, marginBottom: 44 }}>{scene.question}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
                {scene.options.map((option, index) => {
                    const correct = option.id === scene.correctOptionId;
                    const highlight = revealed && correct;
                    const dim = revealed && !correct;
                    return (
                        <OptionRow key={option.id} delay={8 + index * 6} letter={String.fromCharCode(65 + index)} text={option.text}
                            style={{
                                background: highlight ? GOOD : '#ffffff14', color: highlight ? '#06281b' : '#ffffff',
                                opacity: dim ? 0.45 : 1, transform: highlight ? `scale(${interpolate(pop, [0, 1], [1, 1.03])})` : undefined,
                                border: `2px solid ${highlight ? GOOD : '#ffffff1f'}`
                            }} theme={theme} />
                    );
                })}
            </div>
            <div style={{ marginTop: 48, minHeight: 140 }}>
                {!revealed && frame >= countdownStart && parts.countdown > 0 ? (
                    <div style={{ display: 'flex', justifyContent: 'center' }}>
                        <div style={{ width: 130, height: 130, borderRadius: 65, border: `8px solid ${theme.accent}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FONT_DISPLAY, fontSize: 64, fontWeight: 800 }}>{remaining}</div>
                    </div>
                ) : null}
                {revealed && scene.explanation ? (
                    <div style={{ opacity: pop, fontSize: 40, lineHeight: 1.35, padding: '28px 32px', borderRadius: 28, background: '#00000040', borderLeft: `10px solid ${GOOD}` }}>
                        <span style={{ fontWeight: 800, color: GOOD }}>{labels.answer} </span>{scene.explanation}
                    </div>
                ) : null}
            </div>
        </div>
    );
};

const OptionRow: React.FC<{ delay: number; letter: string; text: string; style: React.CSSProperties; theme: StoryTheme }> = ({ delay, letter, text, style, theme }) => {
    const enter = useEnter(delay);
    return (
        <div style={{ ...enter, ...style, display: 'flex', gap: 26, alignItems: 'center', padding: '26px 30px', borderRadius: 28 }}>
            <div style={{ flexShrink: 0, width: 64, height: 64, borderRadius: 18, background: '#ffffff', color: theme.secondary, fontFamily: FONT_DISPLAY, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 34, fontWeight: 800 }}>{letter}</div>
            <div style={{ fontSize: 42, lineHeight: 1.25 }}>{text}</div>
        </div>
    );
};

export const CtaView: React.FC<{ scene: CtaScene; theme: StoryTheme }> = ({ scene, theme }) => {
    const heading = useEnter(0);
    const body = useEnter(8);
    const card = useEnter(16);
    return (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
            <div style={{ ...heading, fontFamily: FONT_DISPLAY, fontSize: 92, fontWeight: 800, lineHeight: 1.08 }}>{scene.heading}</div>
            {scene.text ? <div style={{ ...body, fontSize: 46, lineHeight: 1.35, color: '#ffffffd9', marginTop: 40 }}>{scene.text}</div> : null}
            <div style={{ ...card, marginTop: 64, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 36 }}>
                {scene.qrFileName ? (
                    <div style={{ padding: 28, borderRadius: 36, background: '#ffffff' }}>
                        <Img src={staticFile(scene.qrFileName)} style={{ width: 400, height: 400, display: 'block' }} />
                    </div>
                ) : null}
                <div style={{ fontFamily: FONT_DISPLAY, fontSize: 56, fontWeight: 800, padding: '26px 52px', borderRadius: 999, background: `linear-gradient(135deg, ${theme.accent}, ${theme.accent}cc)`, color: readableOn(theme.accent), boxShadow: `0 16px 40px ${theme.accent}66` }}>{scene.url}</div>
            </div>
        </div>
    );
};
