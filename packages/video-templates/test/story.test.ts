import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertBrandedStoryProps, readableOn, sampleStory, sceneSeconds, storyDurationSeconds, StoryTemplateError } from '../src/index.js';

test('l\'exemple BrandedStory est valide', () => {
    assert.doesNotThrow(() => assertBrandedStoryProps(sampleStory));
});

test('une scène ne coupe jamais sa voix off : sa durée s\'allonge pour la contenir', () => {
    const [title] = sampleStory.scenes;
    assert.equal(sceneSeconds(title), title.minSeconds);
    assert.equal(sceneSeconds({ ...title, narration: { fileName: 'a.mp3', durationSeconds: 9 } }), 9.4);
});

test('une scène quiz enchaîne question, compte à rebours et révélation', () => {
    const quiz = sampleStory.scenes.find(s => s.kind === 'quiz')!;
    assert.equal(sceneSeconds(quiz), 4 + 3 + 3);
    assert.ok(storyDurationSeconds(sampleStory) > 20);
});

test('une bonne réponse absente des options est refusée', () => {
    const scenes = sampleStory.scenes.map(s => (s.kind === 'quiz' ? { ...s, correctOptionId: 'Z' } : s));
    assert.throws(() => assertBrandedStoryProps({ ...sampleStory, scenes }), StoryTemplateError);
    assert.throws(() => assertBrandedStoryProps({ ...sampleStory, theme: { ...sampleStory.theme, primary: 'bleu' } }), StoryTemplateError);
});

test('le texte posé sur une couleur reste lisible', () => {
    assert.equal(readableOn('#0a1540'), '#ffffff');
    assert.equal(readableOn('#3cc47c'), '#0b1020');
    assert.equal(readableOn('#ffffff'), '#0b1020');
});
