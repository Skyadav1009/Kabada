const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const agent = require('../routes/agent');
const { infer, parseOpenCode } = require('../services/inference');

const message = { role: 'user', content: 'hello' };

test('provider requests stay on fixed hosts with the selected credential', async t => {
    const hosted = {
        openrouter: ['openrouter.ai', 'openrouter/free'],
        groq: ['api.groq.com', 'llama-3.3-70b-versatile'],
        cloudflare: ['api.cloudflare.com', '@cf/meta/llama-3.1-8b-instruct-fp8-fast'],
        google: ['generativelanguage.googleapis.com', 'gemini-3.5-flash-lite'],
        nvidia: ['integrate.api.nvidia.com', 'meta/llama-3.3-70b-instruct'],
        zai: ['api.z.ai', 'glm-4.7-flash'],
        cohere: ['api.cohere.ai', 'command-a-03-2025'],
        vercel: ['ai-gateway.vercel.sh', 'openai/gpt-oss-120b'],
        cerebras: ['api.cerebras.ai', 'gpt-oss-120b'],
        openai: ['api.openai.com', 'gpt-5-mini'],
    };
    const fake = t.mock.method(global, 'fetch', async url => Response.json(url.endsWith('responses')
        ? { output: [{ content: [{ type: 'output_text', text: 'yes' }] }] }
        : { choices: [{ message: { content: 'yes' } }] }));
    for (const [provider, [host, model]] of Object.entries(hosted)) {
        const result = await infer({ provider, model, allowBilling: true, accountId: 'a'.repeat(32) }, 'test-key', [message]);
        assert.equal(result.text, 'yes');
        const [url, opts] = fake.mock.calls.at(-1).arguments;
        assert.equal(new URL(url).origin, 'https://' + host);
        assert.equal(opts.redirect, 'error');
        assert.equal(opts.headers.Authorization, 'Bearer test-key');
        assert.equal(JSON.parse(opts.body).model, model);
        assert.ok(!opts.body.includes('test-key'));
    }
});

test('rejects accidental spend, missing keys and unsupported destinations before fetch', async t => {
    const fake = t.mock.method(global, 'fetch', () => assert.fail('unexpected outbound request'));
    for (const [provider, model, key, allowBilling] of [
        ['groq', 'x', '', true], ['openai', 'x', 'k', false], ['openrouter', 'paid', 'k', true],
        ['opencode-cloud', 'x', '', true], ['shared', 'x', 'k', true],
        ['zai', 'glm-4.7-flashx', 'k', true], ['https://example.com', 'x', 'k', true],
        ['cloudflare', 'x', 'k', true], ['constructor', 'x', 'k', true],
    ]) {
        await assert.rejects(infer({ provider, model, allowBilling, accountId: '../' }, key, [message]), { status: 400 });
    }
    assert.equal(fake.mock.callCount(), 0);
});

test('OpenCode reads assistant text only', () => {
    assert.equal(parseOpenCode('{"type":"step_start"}\n{"type":"text","part":{"text":"done"}}\n'), 'done');
    assert.throws(() => parseOpenCode('{"type":"error"}'));
});

test('chat returns review cards and redacts upstream failure bodies', async t => {
    const server = express().use(express.json()).use('/agent', agent).listen(0, '127.0.0.1');
    await require('node:events').once(server, 'listening');
    t.after(() => server.close());
    const send = global.fetch;
    const request = () => send('http://127.0.0.1:' + server.address().port + '/agent/chat', {
        method: 'POST', headers: { Authorization: 'Bearer secret', 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'openrouter', model: 'openrouter/free', message: 'edit' }),
    });
    const change = { action: 'edit', path: 'a.js', content: 'line\nnext' };
    const content = 'Review<file_changes>' + JSON.stringify([change]) + '</file_changes>';
    const fake = t.mock.method(global, 'fetch', async () => Response.json({ choices: [{ message: { content } }] }));
    assert.deepEqual(await (await request()).json(), { reply: 'Review', fileChanges: [change] });
    fake.mock.mockImplementation(async () => new Response('secret', { status: 429 }));
    const result = await request();
    assert.equal(result.status, 429);
    assert.doesNotMatch(await result.text(), /secret/);
    assert.equal(fake.mock.callCount(), 2);
});

test('OpenCode cloud uses isolated per-request credentials and always stops the sandbox', async t => {
    const { Sandbox } = require('@e2b/code-interpreter');
    let stops = 0;
    let fail = false;
    const sandbox = {
        files: { write: async (_, data) => assert.deepEqual(JSON.parse(data), [message]) },
        commands: { run: async command => {
            assert.ok(command.includes('opencode-ai@'));
            assert.ok(!command.includes('hello'));
            if (fail) throw new Error('failed');
            return { stdout: JSON.stringify({ type: 'text', part: { text: 'reply' } }) };
        } },
        kill: async () => { stops++; },
    };
    t.mock.method(Sandbox, 'create', async opts => {
        assert.equal(opts.apiKey, 'my-e2b-key');
        return sandbox;
    });
    const run = () => infer({ provider: 'opencode-cloud', allowBilling: true }, 'my-e2b-key', [message], new AbortController().signal);
    assert.equal((await run()).text, 'reply');
    fail = true;
    await assert.rejects(run());
    assert.equal(stops, 2);
});
