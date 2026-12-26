const express = require('express');
const { randomBytes, createHash } = require('node:crypto');
const { Sandbox } = require('@e2b/code-interpreter');
const router = express.Router();

// Only the browser that created a session receives its opaque capability.
// A public repo name, preview hostname or sandbox ID is never authorization.
const sessions = new Map();
const root = '/home/user/project';
const ttl = 15 * 60 * 1000;
const checks = new Map([
    ['install', 'npm install --no-audit --no-fund --prefer-offline'],
    ['test', 'npm test'],
    ['build', 'npm run build'],
    ['lint', 'npm run lint'],
    ['typecheck', 'npm run typecheck'],
    ['tsc', './node_modules/.bin/tsc --noEmit'],
    ['node-test', 'node --test'],
    ['pytest', 'python -m pytest -q'],
    ['unittest', 'python -m unittest discover'],
]);
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
const validPath = path => typeof path === 'string' && path.length <= 512 && !/[\x00-\x1f\\:]/.test(path)
    && path.split('/').every(p => p && p !== '.' && p !== '..' &&
        !/^(?:\.git|node_modules|\.env(?:\..*)?|\.npmrc|\.netrc|\.ssh|\.aws|\.pypirc|credentials(?:\.json)?|id_rsa|id_ed25519|.*\.(?:pem|key|p12))$/i.test(p));
const clean = output => String(output || '').replace(/\x1b\[[\d;]*m/g, '').replace(/[\x00-\x08\x0b-\x1f]/g, '').slice(-24000);
const invalid = message => Object.assign(new Error(message), { status: 400 });
const info = s => ({ id: s.box.sandboxId, key: s.key, status: s.port ? 'running' : 'ready', port: s.port,
    url: s.port ? 'https://' + s.box.getHost(s.port) : '' });

async function dispose(s) {
    if (s.closing) return s.closing;
    clearTimeout(s.timer);
    sessions.delete(s.key);
    s.closing = s.box.kill().catch(() => {}); // E2B also enforces the VM lifetime.
    return s.closing;
}

function expire(s) {
    clearTimeout(s.timer);
    s.timer = setTimeout(() => dispose(s), ttl);
    s.timer.unref();
}

async function sync(s, files) {
    if (!Array.isArray(files) || files.some(f => !validPath(f?.path) || typeof f.content !== 'string')) {
        throw invalid('Invalid workspace file.');
    }
    // The client sends the complete overlay on each request. Revert discarded drafts.
    const next = new Map();
    const writes = [];
    for (const { path, content } of files) {
        const hash = createHash('sha256').update(content).digest('hex');
        next.set(path, hash);
        if (hash !== s.overlay.get(path)) writes.push({ path: root + '/' + path, data: content });
    }
    for (const path of s.overlay.keys()) {
        if (next.has(path)) continue;
        const arg = quote(path);
        await s.box.commands.run('if git --literal-pathspecs ls-files --error-unmatch -- ' + arg +
            ' >/dev/null 2>&1; then git --literal-pathspecs restore --source=HEAD -- ' + arg +
            '; else unlink -- ' + arg + ' || test ! -e ' + arg + '; fi', { cwd: root });
    }
    if (writes.length) await s.box.files.write(writes);
    s.overlay = next;
}

async function execute(s, command, directory) {
    const cwd = directory ? root + '/' + directory : root;
    const run = async name => {
        try {
            const output = await s.box.commands.run(checks.get(name), {
                cwd, envs: { CI: 'true' }, timeoutMs: 120000,
            });
            return { exitCode: output.exitCode, output: clean(output.stdout + '\n' + output.stderr) };
        } catch (e) {
            return { exitCode: Number.isInteger(e.exitCode) ? e.exitCode : 1,
                output: clean([e.stdout, e.stderr].filter(Boolean).join('\n')) || 'Command timed out or could not start.' };
        }
    };
    if (!['node-test', 'pytest', 'unittest'].includes(command)) {
        const prefix = directory ? directory + '/' : '';
        const manifest = ['package.json', 'package-lock.json'].map(p => s.overlay.get(prefix + p) || '-').join(':');
        if (s.installed.get(cwd) !== manifest) {
            const install = await run('install');
            if (install.exitCode === 0) s.installed.set(cwd, manifest);
            if (command === 'install' || install.exitCode !== 0) return install;
        }
    }
    if (command === 'install') return { exitCode: 0, output: 'Dependencies already installed.' };
    return run(command);
}

async function preview(s) {
    if (s.port) return;
    const directory = s.directory;
    const install = await execute(s, 'install', directory);
    if (install.exitCode !== 0) throw invalid('Dependency install failed. ' + install.output.slice(-1200));
    const cwd = directory ? root + '/' + directory : root;
    const host = s.box.getHost(5173);
    await s.box.commands.run(
        'if grep -q "vite" package.json; then npm run dev -- --host 0.0.0.0 --port 5173; else npm run dev; fi > /tmp/kabada-preview.log 2>&1',
        { cwd, background: true, timeoutMs: 0, envs: { HOST: '0.0.0.0', __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS: host } }
    );
    for (let i = 0; i < 30; i++) {
        const { stdout } = await s.box.commands.run('ss -tln 2>/dev/null || true', { timeoutMs: 5000 });
        s.port = [5173, 3000, 5174, 3001, 4173, 8080, 5000, 8000, 4200, 4321].find(port => stdout.includes(':' + port + ' ')) || 0;
        if (s.port) return;
        await new Promise(resolve => setTimeout(resolve, 1500));
    }
    const log = await s.box.commands.run('tail -25 /tmp/kabada-preview.log || true');
    throw invalid('No dev server detected. ' + clean(log.stdout).slice(-1200));
}

router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

router.post('/start', async (req, res) => {
    if (req.body.files && (!Array.isArray(req.body.files) || req.body.files.some(f => !validPath(f?.path) || typeof f.content !== 'string'))) {
        return res.status(400).json({ error: 'Invalid workspace file.' });
    }
    const { owner, repo, branch = 'main' } = req.body?.repoInfo || {};
    if (![owner, repo].every(v => typeof v === 'string' && /^[\w-][\w.-]{0,99}$/.test(v)) ||
        typeof branch !== 'string' || !/^[\w][\w./-]{0,199}$/.test(branch) || branch.includes('..')) {
        return res.status(400).json({ error: 'Invalid GitHub repository or branch.' });
    }
    let s;
    try {
        const box = await Sandbox.create({ timeoutMs: ttl, secure: true });
        s = { key: randomBytes(32).toString('base64url'), box, port: 0, overlay: new Map(), installed: new Map() };
        if (res.destroyed) return await dispose(s);
        res.once('close', () => { if (!res.writableEnded) dispose(s); });
        await box.commands.run('git clone --depth 1 --branch ' + quote(branch) +
            ' https://github.com/' + owner + '/' + repo + '.git ' + root, { timeoutMs: 75000 });
        await sync(s, req.body.files || []);
        const { stdout } = await box.commands.run('find . -maxdepth 2 -type f -name package.json', { cwd: root });
        const dirs = stdout.split('\n').filter(p => p.endsWith('/package.json')).map(p => p.slice(2, -13));
        s.directory = ['frontend', 'client', 'web', 'app', 'ui', ''].find(dir => dirs.includes(dir)) ?? dirs[0] ?? '';
        if (req.body.preview !== false) await preview(s);
        if (s.closing) return;
        expire(s);
        sessions.set(s.key, s);
        res.json(info(s));
    } catch (error) {
        if (s) await dispose(s);
        res.status(error.status === 400 ? 400 : 502).json({ error: error.status === 400 ? error.message :
            'Cloud unavailable. Check E2B_API_KEY, credits and public GitHub branch access.' });
    }
});

router.post('/work', async (req, res) => {
    const { key, command, directory = '', files, preview: show } = req.body;
    const s = sessions.get(key);
    if (!s) return res.status(404).json({ error: 'Cloud session expired. Start a new sandbox.' });
    if (s.busy) return res.status(409).json({ error: 'Cloud workspace is busy.' });
    if ((command !== undefined && !checks.has(command)) || (directory !== '' && !validPath(directory))) {
        return res.status(400).json({ error: 'Unsupported check or directory.' });
    }
    s.busy = true;
    res.once('close', () => { if (!res.writableEnded) dispose(s); });
    try {
        await s.box.setTimeout(ttl);
        expire(s);
        await sync(s, files);
        const result = command ? await execute(s, command, directory) : {};
        if (show) await preview(s);
        res.json({ ...info(s), ...result });
    } catch (error) {
        res.status(error.status === 400 ? 400 : 502).json({ error: error.status === 400 ? error.message :
            'Workspace sync failed. Stop and restart the sandbox.' });
    } finally {
        s.busy = false;
    }
});

router.post('/stop', async (req, res) => {
    const s = sessions.get(req.body.key);
    if (!s) return res.status(404).json({ error: 'Cloud session expired.' });
    await dispose(s);
    res.json({ success: true });
});

module.exports = router;
