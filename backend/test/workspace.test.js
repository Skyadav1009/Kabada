const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const express = require('express');
const { Sandbox } = require('@e2b/code-interpreter');
const workspace = require('../routes/sandbox');
const agent = require('../routes/agent');

async function api(t) {
    const server = express().use(express.json()).use('/sandbox', (req, res, next) => {
        req.login = { account: req.get('test-account') || 'alice' };
        next();
    }, workspace).use('/agent', agent).listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    const send = global.fetch;
    return (route, body, headers = {}) => send('http://127.0.0.1:' + server.address().port + route, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
    });
}

test('same repo sessions have separate capabilities, isolated writes, check output and preview', async t => {
    const post = await api(t);
    const sessions = [];
    t.mock.method(Sandbox, 'create', async options => {
        assert.equal(options.secure, true);
        const id = String(sessions.length);
        const box = {
            sandboxId: id, calls: [], writes: [], stopped: false,
            files: { read: async () => JSON.stringify({scripts: box.scripts ?? {dev:'vite'}}),
                write: async entries => box.writes.push(...entries) },
            commands: { run: async (cmd, opts) => {
                box.calls.push({cmd, opts});
                if (opts.background) return { kill: async () => { box.serverKilled = true; } };
                if (cmd === 'npm run build') throw { stdout: 'type error', stderr: 'index.ts', exitCode: 2 };
                return { exitCode: 0, stderr: '', stdout: cmd.startsWith('find ') ? './frontend/package.json\n./package.json\n'
                    : cmd.startsWith('ss ') ? 'LISTEN 0 0 *:5173 ' : '' };
            } },
            getHost: port => port + '-' + id + '.example.com',
            setTimeout: async () => {},
            kill: async () => { box.stopped = true; },
        };
        sessions.push(box);
        return box;
    });
    const repoInfo = { owner:'demo', repo:'app', branch:'feature/ui' };
    const start = () => post('/sandbox/start',{ repoInfo, preview: false }).then(r => r.json());
    const a = await start(), b = await start();
    assert.notEqual(a.key, b.key);
    for (const route of ['/sandbox/work', '/sandbox/stop']) {
        assert.equal((await post(route, { key: a.key }, { 'test-account': 'bob' })).status, 404);
    }
    assert.equal((await post('/sandbox/stop',{ sandboxId:a.id })).status,404);
    const files = [{ path:'frontend/src/App.tsx', content:'updated' }];
    const work = opts => post('/sandbox/work',{ key:a.key, files, ...opts });
    assert.equal((await work({ key:b.id })).status,404);
    assert.equal((await work({ files:[{path:'../outside',content:'x'}] })).status,400);
    assert.equal((await work({ command:'arbitrary' })).status,400);
    assert.equal((await work({ command:'test',directory:'../outside' })).status,400);
    const result = await (await work({command:'build',directory:'frontend'})).json();
    assert.equal(result.exitCode,2);
    assert.match(result.output,/type error/);
    const preview = await (await work({preview:true})).json();
    assert.equal(preview.url,'https://5173-0.example.com');
    assert.equal(sessions[0].writes.length,1);
    assert.ok(sessions[0].calls.some(({opts}) => opts.background && opts.cwd === '/home/user/project/frontend'));
    assert.equal(sessions[1].writes.length,0);
    await work({ preview:true });
    assert.equal(sessions[0].calls.filter(c => c.opts.background).length, 1);
    await work({ files: [...files, { path:'frontend/package.json', content:'{}' }], preview:true });
    assert.ok(sessions[0].serverKilled);
    assert.equal(sessions[0].calls.filter(c => c.opts.background).length, 2);
    sessions[0].scripts = {test:'vitest'};
    assert.equal((await work({preview:true})).status,400);
    await work({ files:[] });
    assert.ok(sessions[0].calls.some(({cmd}) => cmd.includes('restore --source=HEAD')));
    await post('/sandbox/stop',{key:a.key});
    assert.ok(sessions[0].stopped && !sessions[1].stopped);
    await post('/sandbox/stop',{key:b.key});
});

test('Gemini and Responses API function calls use the right schema and normalize results', async t => {
    const post = await api(t);
    const fake = t.mock.method(global, 'fetch', async url => {
        const call = { name:'workspace', arguments:'{"op":"read","path":"App.js"}' };
        return Response.json(url.endsWith('/responses') ? {output:[{type:'function_call', ...call}]}
            : { choices:[{message:{tool_calls:[{function:call}]}}] });
    });
    for (const [provider, model, mode] of [['google','gemini-3.5-flash-lite','agent'],['openai','gpt-5-mini','plan']]) {
        const response = await post('/agent/chat', {
            provider, model, mode, message:'fix this', instructions:'test', allowBilling:true, native:true,
            context:true, checks:true, output:65536, reasoning:'high', step:true,
        }, {Authorization:'Bearer test-key'});
        assert.deepEqual((await response.json()).actions,[{op:'read',path:'App.js'}]);
        const payload = JSON.parse(fake.mock.calls.at(-1).arguments[1].body);
        if (provider === 'google') {
            assert.ok(payload.tools[0].function.parameters.properties.op.enum.includes('run'));
            assert.equal(payload.max_tokens,65536);
            assert.equal(payload.reasoning_effort,'high');
        } else {
            assert.deepEqual(payload.tools[0].parameters.properties.op.enum,['list','search','read']);
            assert.equal(payload.max_output_tokens,32768);
            assert.equal(payload.reasoning.effort,'high');
        }
    }
});
