const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { mkdtemp, mkdir, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, dirname } = require('node:path');

test('local bridge requires exact origin and pairing, passes prompts over stdin', { timeout: 12000 }, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'code-dock-test-'));
    const windows = process.platform === 'win32';
    const bin = windows ? join(dir, 'node_modules/@openai/codex/bin/codex.js') : join(dir, 'codex');
    await mkdir(dirname(bin), { recursive: true });
    await writeFile(bin, (windows ? '' : '#!' + process.execPath + '\n') +
        'const fs=require("node:fs"); const m=JSON.parse(fs.readFileSync(0,"utf8")); console.log(m[0].content);', { mode: 0o700 });
    const bridge = spawn(process.execPath, [join(__dirname, '../../frontend/public/code-dock-bridge.mjs')], {
        env: { PATH: dir, SystemRoot: process.env.SystemRoot, TEMP: tmpdir(), TMP: tmpdir() },
    });
    t.after(async () => {
        if (bridge.exitCode === null) {
            bridge.kill();
            await once(bridge, 'exit');
        }
        await rm(dir, { recursive: true, force: true });
    });
    let logs = '';
    for await (const data of bridge.stdout) {
        logs += data;
        if (logs.includes('Pairing code:')) break;
    }
    const key = logs.match(/Pairing code: (\S+)/)?.[1];
    assert.ok(key, 'Check whether port 47831 is occupied');
    const send = (origin, code) => fetch('http://127.0.0.1:47831/chat', {
        method: 'POST',
        headers: { origin, Authorization: 'Bearer ' + code, 'Content-Type': 'application/json' },
        body: JSON.stringify({ agent: 'codex', messages: [{ role: 'user', content: 'hello, "world"' }] }),
    });
    assert.equal((await send('https://example.org', key)).status, 403);
    assert.equal((await send('http://localhost:3000', 'invalid')).status, 401);
    assert.deepEqual(await (await send('http://localhost:3000', key)).json(), { reply: 'hello, "world"' });
});
