import test from 'node:test';
import assert from 'node:assert/strict';
import { runTask, safePath, compactHistory } from '../services/workspaceAgent.ts';

function fixture(replies, options = {}) {
    const source = {
        'src/a.ts': 'const a = 1;\nexport default a;',
        'package.json': '{"scripts":{"build":"vite build"}}',
        '.env': 'secret',
    };
    const files = new Map(), sent = [], checks = [], log = [];
    const task = {
        settings: { mode: 'agent', context: true, checks: true, steps: 12, ...options },
        paths: Object.keys(source), history: [], native: true, signal: new AbortController().signal,
        message: 'fix a', repo: 'sample', capacity: 100000,
        load: async path => source[path],
        staged: f => files.set(f.path, f.content),
        request: async prompt => { sent.push(prompt); return replies.shift() || { text: 'Finished.' }; },
        check: async command => {
            checks.push(command);
            return files.get('src/a.ts')?.includes('bad') ? { exitCode: 1, output: 'bad is undefined' } : { exitCode: 0, output: 'OK' };
        },
        report: entry => log.push(entry),
    };
    return { task, files, sent, checks, log };
}

test('search, read, edit, failed build, correction and successful recheck', async () => {
    const path = 'src/a.ts';
    const { task, files, sent, checks } = fixture([
        { actions: [{ op: 'search', query: 'const a' }, { op: 'read', path }] },
        { actions: [{ op: 'replace', path, before: 'a = 1', after: 'a = bad' }] },
        { text: 'Done early' },
        { actions: [{ op: 'replace', path, before: 'a = bad', after: 'a = 22' }] },
        { text: 'Updated' },
    ]);
    const result = await runTask(task);
    assert.equal(files.get(path), 'const a = 22;\nexport default a;');
    assert.deepEqual(checks, ['build','build']);
    assert.match(sent[3].message, /bad is undefined/);
    assert.match(result.reply, /Passed/);
    assert.doesNotMatch(JSON.stringify(sent), /secret|\.env/);
});

test('read-only modes reject edits and commands even from tool responses', async () => {
    for (const mode of ['ask', 'plan']) {
        const { task, files, checks } = fixture([{ actions: [
            { op: 'create', path: 'new.js', after: 'x' }, { op: 'run', command: 'test' },
        ] }], { mode });
        await runTask(task);
        assert.equal(files.size, 0);
        assert.equal(checks.length, 0);
    }
});

test('tool fallback, no five-file cap, traversal denied and step limit enforced', async () => {
    const { task, files, sent } = fixture([
        { unsupportedTools: true },
        { text: JSON.stringify({ actions: [...Array.from({length:8}, (_,i) => ({ op:'create', path:i+'.js', after:'hello' })),
            { op:'create', path:'../outside', after:'hello' }] }) },
    ], { steps: 2, checks:false });
    const result = await runTask(task);
    assert.equal(files.size,8);
    assert.equal(sent[1].native,false);
    assert.match(result.reply,/budget reached/);
    assert.ok(!safePath('.env.local'));
});

test('no context, malformed calls, partial results or cancellation can cause writes', async () => {
    const action = { op:'create', path:'x.js', after:'x' };
    const off = fixture([{actions:[action]}], {context:false});
    await runTask(off.task);
    assert.equal(off.files.size,0);
    assert.doesNotMatch(off.sent[0].message,/src\/a/);
    const truncated = fixture([{truncated:true,actions:[action]}, {actions:[null]}]);
    await runTask(truncated.task);
    assert.equal(truncated.files.size,0);
    const cancel = fixture([]);
    const controller = new AbortController();
    cancel.task.signal = controller.signal;
    cancel.task.request = async () => { controller.abort(); return {actions:[action]}; };
    await assert.rejects(runTask(cancel.task), {name:'AbortError'});
    assert.equal(cancel.files.size,0);
});

test('compaction preserves recent user requests and bounds history', () => {
    const text = compactHistory([{role:'user',content:'long'.repeat(3000)}, {role:'user', content:'latest task'}],1500);
    assert.match(text, /latest task/);
    assert.ok(text.length < 1500);
});

test('explicit failing root command blocks completion until corrected', async () => {
    const path = 'src/a.ts';
    const { task, sent, checks } = fixture([
        { actions: [{ op: 'read', path }, { op: 'replace', path, before: '1', after: 'bad' }, { op: 'run', path: '.', command: 'build' }] },
        { text: 'Done too early' },
        { actions: [{ op: 'replace', path, before: 'bad', after: '5' }] },
        { text: 'Corrected' },
    ]);
    const result = await runTask(task);
    assert.match(sent[2].message, /Verification failed/);
    assert.match(result.reply, /Corrected/);
    assert.deepEqual(checks, ['build', 'build']);
});

test('a repeated false completion stops with a failure report', async () => {
    const path = 'src/a.ts';
    const { task, checks } = fixture([
        { actions: [{ op: 'read', path }, { op: 'replace', path, before: '1', after: 'bad' }] },
    ]);
    const result = await runTask(task);
    assert.match(result.reply, /Verification failed/);
    assert.doesNotMatch(result.reply, /Finished/);
    assert.deepEqual(checks, ['build']);
});
