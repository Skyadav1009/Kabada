// Run locally with Node 22+. No npm dependencies. Never expose this listener on a network.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, delimiter } from 'node:path';

const origin = new URL(process.argv[2] || 'http://localhost:3000');
if (origin.protocol !== 'https:' && !['http://localhost', 'http://127.0.0.1'].includes(origin.protocol + '//' + origin.hostname)) {
    throw Error('Provide the exact trusted HTTPS IDE origin or localhost.');
}
const code = randomBytes(24).toString('base64url');
const windows = process.platform === 'win32';
const python = String.raw`
import os, sys, json
from openhands.sdk import Agent, Conversation, LLM
llm = LLM(model=os.environ["LLM_MODEL"], api_key=os.environ["LLM_API_KEY"], base_url=os.getenv("LLM_BASE_URL"))
agent = Agent(llm=llm, tools=[])
conversation = Conversation(agent=agent, workspace=os.getcwd(), max_iteration_per_run=4)
conversation.send_message(sys.stdin.buffer.read().decode("utf-8"))
conversation.run()
for event in reversed(list(conversation.state.events)):
    if getattr(event, "source", None) != "agent":
        continue
    text = getattr(getattr(event, "action", None), "message", "")
    msg = getattr(event, "llm_message", None)
    if msg:
        text = "".join(getattr(part, "text", "") for part in msg.content)
    if text:
        print("CODE_DOCK_RESULT=" + json.dumps(text))
        break
`;

// Resolve npm installations on Windows without invoking a shell or a .cmd wrapper.
function executable(name, args) {
    if (windows) {
        const packages = { codex: '@openai/codex/bin/codex.js', opencode: 'opencode-ai/bin/opencode.exe', pi: '@earendil-works/pi-coding-agent/dist/bundle/cli.js' };
        for (const dir of process.env.PATH.split(delimiter).filter(Boolean)) {
            const bin = join(dir, name + '.exe');
            if (existsSync(bin)) return [bin, args];
            const file = join(dir, 'node_modules', packages[name]);
            if (name === 'pi' && !existsSync(file)) {
                const legacy = join(dir, 'node_modules/@earendil-works/pi-coding-agent/dist/cli.js');
                if (existsSync(legacy)) return [process.execPath, [legacy, ...args]];
            }
            if (existsSync(file)) return file.endsWith('.js') ? [process.execPath, [file, ...args]] : [file, args];
        }
    }
    return [name, args];
}

function command(agent, model) {
    switch (agent) {
        case 'codex':
            return executable('codex', ['exec', '--ephemeral', '--ignore-user-config', '--skip-git-repo-check',
                '--sandbox', 'read-only', '--disable', 'shell_tool', '--disable', 'unified_exec', '-']);
        case 'opencode':
            return executable('opencode', ['run', '--pure', '--format', 'json',
                ...(model === 'Configured default' ? [] : ['--model', 'opencode/big-pickle'])]);
        case 'pi':
            return executable('pi', ['--print', '--no-tools', '--no-extensions', '--no-skills', '--no-context-files', '--no-session']);
        case 'openhands':
            return [windows ? 'python' : 'python3', ['-c', python]];
        default:
            throw Error('Invalid agent');
    }
}

function extract(agent, stdout) {
    const lines = stdout.split(/\r?\n/);
    if (agent === 'openhands') {
        const result = lines.findLast(line => line.startsWith('CODE_DOCK_RESULT='));
        return result && JSON.parse(result.slice('CODE_DOCK_RESULT='.length));
    }
    if (agent === 'opencode') {
        const events = [];
        for (const line of lines) {
            if (!line.trim()) continue;
            try { events.push(JSON.parse(line)); } catch { /* ignore non-JSON banners/warnings */ }
        }
        if (events.some(e => e.type === 'error')) throw Error('OpenCode failed');
        return events.filter(e => e.type === 'text' && e.part?.text).map(e => e.part.text).join('\n');
    }
    return stdout.trim();
}

async function run({ agent, model, messages }, signal) {
    const [file, args] = command(agent, model);
    const cwd = await mkdtemp(join(tmpdir(), 'kabada-'));
    try {
        const env = { ...process.env, NO_COLOR: '1' };
        if (agent === 'opencode') env.OPENCODE_CONFIG_CONTENT = JSON.stringify({ permission: { '*': 'deny' } });
        const output = await new Promise((resolve, reject) => {
            const child = spawn(file, args, { cwd, env, signal, windowsHide: true, timeout: 150000 });
            let stdout = '';
            child.stdout.setEncoding('utf8');
            child.stdout.on('data', chunk => {
                stdout += chunk;
                if (stdout.length > 1024 * 1024) child.kill();
            });
            child.stderr.resume();
            child.on('error', reject);
            child.stdin.on('error', reject);
            child.once('close', status => status === 0 ? resolve(stdout) : reject(Error('Agent failed')));
            // Prompt is data on stdin. Never interpolate it in a command or write repo scripts to disk.
            child.stdin.end(JSON.stringify(messages));
        });
        const reply = extract(agent, output);
        if (!reply) throw Error('Empty reply');
        return reply;
    } finally {
        await rm(cwd, { recursive: true, force: true });
    }
}

let busy = false;
createServer(async (req, res) => {
    const send = (status, data = {}) => {
        res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(data));
    };
    if (req.headers.host !== '127.0.0.1:47831' || req.headers.origin !== origin.origin || req.url !== '/chat') return send(403);
    res.setHeader('Access-Control-Allow-Origin', origin.origin);
    res.setHeader('Access-Control-Allow-Methods', 'POST');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    if (req.method === 'OPTIONS') return send(204);
    if (req.method !== 'POST' || req.headers.authorization !== 'Bearer ' + code) return send(401);
    if (busy) return send(429);
    busy = true;
    const controller = new AbortController();
    res.on('close', () => controller.abort());
    try {
        let body = '';
        req.setEncoding('utf8');
        for await (const chunk of req) {
            body += chunk;
            if (body.length > 500000) return send(413);
        }
        const data = JSON.parse(body);
        if (!Array.isArray(data.messages)) return send(400);
        send(200, { reply: await run(data, controller.signal) });
    } catch {
        console.error('Request failed. Check the agent installation, local model access and login.');
        send(502);
    } finally {
        busy = false;
    }
}).listen(47831, '127.0.0.1', () => {
    console.log('Only pair with your trusted Code Dock site:', origin.origin);
    console.log('Pairing code:', code);
    console.log('Requests use your local agent accounts. Press Ctrl+C to disconnect.');
});
