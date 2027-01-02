import React from 'react';
import { Audio, Sequence, Series, staticFile } from 'remotion';
import { quizSceneParts, sceneSeconds, storyDurationInFrames, type BrandedStoryProps, type StoryScene } from '../story.js';
import { StoryFrame } from './Frame.js';
import { CtaView, PointsView, QuizView, TitleView } from './Scenes.js';
import { useBrandFonts } from '../fonts.js';

const ANSWER_LABEL: Record<string, string> = { fr: 'Réponse :', nl: 'Antwoord:' };

const SceneAudio: React.FC<{ scene: StoryScene; fps: number }> = ({ scene, fps }) => (
    <>
        {scene.narration ? <Audio src={staticFile(scene.narration.fileName)} /> : null}
        {scene.kind === 'quiz' && scene.revealNarration ? (
            <Sequence from={Math.round((quizSceneParts(scene).question + scene.countdownSeconds) * fps)}>
                <Audio src={staticFile(scene.revealNarration.fileName)} />
            </Sequence>
        ) : null}
    </>
);

export const BrandedStory: React.FC<BrandedStoryProps> = story => {
    useBrandFonts();
    const { fps, theme } = story;
    const total = storyDurationInFrames(story);
    let elapsed = 0;
    return (
        <>
        {story.backgroundAudio ? <Audio src={staticFile(story.backgroundAudio.fileName)} volume={story.backgroundAudio.volume} loop /> : null}
        <Series>
            {story.scenes.map((scene, index) => {
                const seconds = sceneSeconds(scene);
                const frames = Math.round((seconds + story.interSceneSilenceSeconds) * fps);
                const from = elapsed / total;
                elapsed += frames;
                const to = elapsed / total;
                return (
                    <Series.Sequence key={index} durationInFrames={frames}>
                        <StoryFrame story={story} progressFrom={from} progressTo={to}>
                            {scene.kind === 'title' ? <TitleView scene={scene} theme={theme} /> : null}
                            {scene.kind === 'points' ? <PointsView scene={scene} theme={theme} seconds={seconds} /> : null}
                            {scene.kind === 'quiz' ? <QuizView scene={scene} theme={theme} labels={{ answer: ANSWER_LABEL[story.language] ?? 'Answer:' }} /> : null}
                            {scene.kind === 'cta' ? <CtaView scene={scene} theme={theme} /> : null}
                        </StoryFrame>
                        <SceneAudio scene={scene} fps={fps} />
                    </Series.Sequence>
                );
            })}
        </Series>
        </>
    );
};
