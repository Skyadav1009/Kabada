const { validRepo, validBranch } = require('../lib/githubRepo');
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
    if (files === undefined) return;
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
        const restored = await s.box.commands.run('if git --literal-pathspecs ls-files --error-unmatch -- ' + arg +
            ' >/dev/null 2>&1; then git --literal-pathspecs restore --source=HEAD -- ' + arg +
            '; else unlink -- ' + arg + ' || test ! -e ' + arg + '; fi', { cwd: root });
        if (restored && Number.isInteger(restored.exitCode) && restored.exitCode !== 0) {
            throw invalid('Failed to revert discarded draft: ' + path);
        }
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
        const manifest = ['package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock'].map(p => s.overlay.get(prefix + p) || '-').join(':');
        if (s.installed.get(cwd) !== manifest) {
            const install = await run('install');
            if (install.exitCode === 0) s.installed.set(cwd, manifest);
            if (command === 'install' || install.exitCode !== 0) return install;
        }
    }
    if (command === 'install') return { exitCode: 0, output: 'Dependencies already installed.' };
    return run(command);
}

async function findPreview(s) {
    const { stdout } = await s.box.commands.run(
        "find . -maxdepth 4 -name node_modules -prune -o -type f -name package.json -print", { cwd: root });
    const dirs = stdout.split('\n').filter(p => p.endsWith('/package.json')).map(p => p.slice(2, -13));
    const candidates = new Set(['frontend', 'client', 'web', 'app', 'ui', 'apps/web', '', ...dirs]);
    let fallback;
    for (const dir of candidates) {
        if (!dirs.includes(dir) || (dir && !validPath(dir))) continue;
        const cwd = dir ? root + '/' + dir : root;
        let scripts;
        try {
            scripts = JSON.parse(await s.box.files.read(cwd + '/package.json')).scripts || {};
        } catch { continue; }
        const script = ['dev', 'start'].find(key => typeof scripts[key] === 'string' && scripts[key].trim());
        if (!script) continue;
        const target = { dir, cwd, script, vite: /^\s*(?:(?:npx|env\s+[\w=]+)\s+)*vite(?:\s|$)/.test(scripts[script]) };
        if (script === 'dev') return target;
        fallback ??= target;
    }
    return fallback;
}

async function listening(s) {
    const { stdout } = await s.box.commands.run('ss -H -tln 2>/dev/null || true', { timeoutMs: 5000 });
    const ports = stdout.split('\n')
        .map(row => Number(row.trim().split(/\s+/)[3]?.split(':').pop()))
        .filter(port => Number.isInteger(port) && port > 0);
    const preferred = [5173, 3000, 5174, 3001, 4173, 8080, 5000, 8000, 4200, 4321];
    return preferred.find(port => ports.includes(port)) || ports.find(port => port >= 1024 && port < 65535) || 0;
}

async function preview(s) {
    const target = await findPreview(s);
    if (!target) throw invalid('No npm dev or start script found for preview.');
    const { dir, cwd, script, vite } = target;
    const signature = JSON.stringify([cwd, script, ...['package.json', 'package-lock.json'].map(file =>
        s.overlay.get((dir ? dir + '/' : '') + file))]);
    if (s.port && signature === s.previewSignature && (await listening(s)) === s.port) return;
    s.port = 0;
    if (s.server) await s.server.kill().catch(() => {});
    const install = await execute(s, 'install', dir);
    if (install.exitCode !== 0) throw invalid('Dependency install failed. ' + install.output.slice(-1200));
    const host = s.box.getHost(5173);
    s.server = await s.box.commands.run(
        'npm run ' + script + (vite ? ' -- --host 0.0.0.0 --port 5173 --strictPort' : '') + ' > /tmp/code-dock-preview.log 2>&1',
        { cwd, background: true, timeoutMs: 0, envs: { HOST: '0.0.0.0', __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS: host } }
    );
    s.previewSignature = signature;
    for (let i = 0; i < 30 && !s.closing; i++) {
        s.port = await listening(s);
        if (s.port) return;
        await new Promise(resolve => setTimeout(resolve, 1500));
    }
    const log = await s.box.commands.run('tail -25 /tmp/code-dock-preview.log || true');
    throw invalid('No dev server detected. ' + clean(log.stdout).slice(-1200));
}

router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

router.post('/start', async (req, res) => {
    if (req.body.files && (!Array.isArray(req.body.files) || req.body.files.some(f => !validPath(f?.path) || typeof f.content !== 'string'))) {
        return res.status(400).json({ error: 'Invalid workspace file.' });
    }
    const { owner, repo, branch = 'main' } = req.body?.repoInfo || {};
    if (!validRepo(owner, repo) || !validBranch(branch)) {
        return res.status(400).json({ error: 'Invalid GitHub repository or branch.' });
    }
    let s;
    try {
        const box = await Sandbox.create({ timeoutMs: ttl, secure: true });
        s = { account: String(req.login.account), key: randomBytes(32).toString('base64url'), box, port: 0, overlay: new Map(), installed: new Map() };
        if (res.destroyed) return await dispose(s);
        res.once('close', () => { if (!res.writableEnded) dispose(s); });
        await box.commands.run('git clone --depth 1 --branch ' + quote(branch) +
            ' https://github.com/' + owner + '/' + repo + '.git ' + root, { timeoutMs: 75000 });
        await sync(s, req.body.files || []);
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
    const { key, command, directory: requestedDir = '', files, preview: show } = req.body;
    const directory = requestedDir === '.' ? '' : requestedDir;
    const s = sessions.get(key);
    if (!s || s.account !== String(req.login.account)) return res.status(404).json({ error: 'Cloud session expired. Start a new sandbox.' });
    if (s.busy) return res.status(409).json({ error: 'Cloud workspace is busy.' });
    if ((command !== undefined && !checks.has(command)) || (directory !== '' && !validPath(directory))) {
        return res.status(400).json({ error: 'Unsupported check or directory.' });
    }
    s.busy = true;
    try {
        await s.box.setTimeout(ttl);
        expire(s);
        await sync(s, files);
        const result = command ? await execute(s, command, directory) : {};
        if (show) await preview(s);
        if (!res.destroyed) res.json({ ...info(s), ...result });
    } catch (error) {
        if (!res.destroyed) {
            res.status(error.status === 400 ? 400 : 502).json({ error: error.status === 400 ? error.message :
                'Workspace sync failed. Stop and restart the sandbox.' });
        }
    } finally {
        s.busy = false;
    }
});

router.post('/stop', async (req, res) => {
    const s = sessions.get(req.body.key);
    if (!s || s.account !== String(req.login.account)) return res.status(404).json({ error: 'Cloud session expired.' });
    await dispose(s);
    res.json({ success: true });
});

module.exports = router;
