import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OpenAIJsonGenerator, TextGenerationError } from '../src/ai.js';

const request = { name: 'x', instructions: 'i', input: {}, schema: { type: 'object' } };
const ok = () => new Response(JSON.stringify({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '{"a":1}' }] }] }), { status: 200 });
const error429 = (code: string) => new Response(JSON.stringify({ error: { code, message: 'private details' } }), { status: 429 });

test('crédit OpenAI épuisé : échec immédiat, avec le code technique et sans le message libre', async () => {
    let calls = 0;
    const generator = new OpenAIJsonGenerator('k', 'm', 1000, async () => { calls++; return error429('insufficient_quota'); }, [0, 0]);
    await assert.rejects(generator.generateJson(request), (error: unknown) => error instanceof TextGenerationError
        && error.code === 'AI_HTTP_429 (insufficient_quota)' && !error.retryable && !error.message.includes('private'));
    assert.equal(calls, 1);
});

test('limite de débit OpenAI : la demande est retentée après une pause', async () => {
    let calls = 0;
    const generator = new OpenAIJsonGenerator('k', 'm', 1000, async () => (++calls < 3 ? error429('rate_limit_exceeded') : ok()), [0, 0]);
    assert.deepEqual((await generator.generateJson(request)).value, { a: 1 });
    assert.equal(calls, 3);
    let always = 0;
    const stubborn = new OpenAIJsonGenerator('k', 'm', 1000, async () => { always++; return error429('rate_limit_exceeded'); }, [0, 0]);
    await assert.rejects(stubborn.generateJson(request), /AI_HTTP_429 \(rate_limit_exceeded\)/);
    assert.equal(always, 3, 'deux nouvelles tentatives au plus');
});
