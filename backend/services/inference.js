const { Sandbox } = require('@e2b/code-interpreter');

// Clients choose an ID, never a host. Do not forward provider secrets over redirects.
const bases = new Map([
    ['groq', 'https://api.groq.com/openai/v1'],
    ['nvidia', 'https://integrate.api.nvidia.com/v1'],
    ['openrouter', 'https://openrouter.ai/api/v1'],
    ['google', 'https://generativelanguage.googleapis.com/v1beta/openai'],
    ['zai', 'https://api.z.ai/api/paas/v4'],
    ['vercel', 'https://ai-gateway.vercel.sh/v1'],
    ['cohere', 'https://api.cohere.ai/compatibility/v1'],
    ['cerebras', 'https://api.cerebras.ai/v1'],
    ['openai', 'https://api.openai.com/v1'],
]);

const sharedModels = new Set([
    'openai/gpt-oss-20b', 'qwen/qwen3.8-27b',
    'llama-3.3-70b-versatile', 'llama-3.1-8b-instant',
    'meta-llama/llama-4-scout-17b-16e-instruct', 'qwen/qwen3-32b', 'openai/gpt-oss-120b',
]);

class AgentError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function check(condition, message) {
    if (!condition) throw new AgentError(400, message);
}

function parseOpenCode(stdout) {
    const parts = [];
    for (const line of stdout.split('\n')) {
        if (!line.trim()) continue;
        let event;
        try { event = JSON.parse(line); } catch { continue; }
        if (event.type === 'error') throw new AgentError(502, 'OpenCode failed. Check free model availability.');
        if (event.type === 'text' && event.part?.text) parts.push(event.part.text);
    }
    return parts.join('\n');
}

// A fresh sandbox per turn. No preview sandbox, git credentials, or shared host keys.
async function openCode(apiKey, messages, signal) {
    const sandbox = await Sandbox.create({ apiKey, timeoutMs: 180000 });
    let shutdown;
    const close = () => shutdown ??= sandbox.kill().catch(() => {});
    signal.addEventListener('abort', close, { once: true });
    try {
        signal.throwIfAborted();
        await sandbox.files.write('/tmp/code-dock-input', JSON.stringify(messages));
        signal.throwIfAborted();
        const { stdout } = await sandbox.commands.run(
            'npx --yes opencode-ai@1.19.0 run --pure --format json --model opencode/big-pickle < /tmp/code-dock-input',
            { timeoutMs: 145000, envs: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission: { '*': 'deny' } }) } }
        );
        return { text: parseOpenCode(stdout) };
    } finally {
        signal.removeEventListener('abort', close);
        await close();
    }
}

function workspaceTool(mode, checks) {
    const operations = ['list', 'search', 'read'];
    if (mode === 'agent') operations.push('replace', 'create', ...(checks ? ['run'] : []));
    return {
        name: 'workspace',
        description: 'Inspect the repository or perform one operation as specified in the system instructions.',
        parameters: {
            type: 'object', required: ['op'], properties: {
                op: { type: 'string', enum: operations },
                path: { type: 'string' }, query: { type: 'string' },
                offset: { type: 'integer' }, before: { type: 'string' },
                after: { type: 'string' }, command: { type: 'string' },
            },
        },
    };
}

async function infer(options, key, messages, signal) {
    let { provider = 'shared', model, accountId, allowBilling } = options;
    if (provider === 'shared') {
        check(!key, 'Choose a personal provider to use a key.');
        key = process.env.GROQ_API_KEY;
        if (!key) throw new AgentError(503, 'Shared Groq is offline. Choose a personal key or on-device model.');
        model ??= process.env.GROQ_MODEL || 'openai/gpt-oss-20b';
        check(sharedModels.has(model), 'Unsupported shared model.');
    } else {
        check(typeof key === 'string' && /^[!-~]{1,4096}$/.test(key), 'A valid personal key is required.');
        if (provider === 'openrouter') {
            check(model === 'openrouter/free' || (typeof model === 'string' && model.endsWith(':free')), 'Select a free OpenRouter model.');
        } else if (provider === 'zai') {
            check(['glm-4.7-flash', 'glm-4.5-flash'].includes(model), 'Select a free GLM Flash model.');
        } else {
            check(allowBilling === true, 'Confirm the provider usage terms first.');
        }
    }
    if (provider === 'opencode-cloud') return openCode(key, messages, signal);
    let base = bases.get(provider === 'shared' ? 'groq' : provider);
    if (provider === 'cloudflare') {
        check(typeof accountId === 'string' && /^[a-f0-9]{32}$/i.test(accountId), 'Invalid Cloudflare account ID.');
        base = 'https://api.cloudflare.com/client/v4/accounts/' + accountId + '/ai/v1';
    }
    check(base, 'Unsupported provider.');
    check(typeof model === 'string' && /^[@\w][\w.:/@-]{0,149}$/.test(model), 'Invalid model ID.');
    const responses = provider === 'openai';
    const limit = provider === 'groq' || provider === 'shared' ? 8192
        : provider === 'google' && model === 'gemini-3.5-flash-lite' ? 65536
        : ['openai', 'zai', 'cerebras'].includes(provider) ? 32768 : 16384;
    const tokens = Math.min(limit, [2048,4096,8192,16384,32768,65536].includes(options.output) ? options.output : 4096);
    const payload = responses
        ? { model, input: messages, max_output_tokens: tokens, store: false }
        : { model, messages, max_tokens: tokens, stream: false };
    if (options.step && options.native && options.context) {
        const tool = workspaceTool(options.mode, options.checks);
        payload.tools = [responses ? { type: 'function', ...tool, strict: false } : { type: 'function', function: tool }];
    }
    if (options.step && ['low', 'medium', 'high'].includes(options.reasoning)) {
        if (responses && /^(gpt-5|o[1-9])/.test(model)) payload.reasoning = { effort: options.reasoning };
        else if (provider === 'google' || (['shared', 'groq'].includes(provider) && model.startsWith('openai/gpt-oss'))) {
            payload.reasoning_effort = options.reasoning;
        }
    }
    const res = await fetch(base + (responses ? '/responses' : '/chat/completions'), {
        method: 'POST', redirect: 'error', signal,
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    });
    // Provider errors can echo keys, source files or request headers.
    if (!res.ok) {
        if (options.step && [400, 413, 422].includes(res.status)) {
            // Retry only an explicitly rejected tool schema, never a quota or billing failure.
            const reason = (await res.json().catch(() => null))?.error?.message;
            if (res.status === 413 || (typeof reason === 'string' && /context.length|max_tokens|max_output_tokens|too many tokens/i.test(reason))) {
                return { tooLarge: true };
            }
            if (payload.tools && typeof reason === 'string' && /tool|function.call/i.test(reason)) {
                return { unsupportedTools: true };
            }
        }
        const help = {
            401: 'Check your API key.',
            402: 'No credits available. Select another provider.',
            403: 'Check account permissions and model access.',
            404: 'Model unavailable. Check its ID.',
            429: 'Quota or rate limit reached. Wait or switch providers.',
        };
        throw new AgentError(res.status, help[res.status] || 'Provider rejected the request. Check model and context size.');
    }
    const data = await res.json();
    const text = responses
        ? data.output?.flatMap(item => item.content || []).filter(p => p.type === 'output_text').map(p => p.text).join('\n')
        : data.choices?.[0]?.message?.content;
    if (options.step) {
        const calls = responses ? data.output?.filter(item => item.type === 'function_call')
            : data.choices?.[0]?.message?.tool_calls?.map(item => item.function);
        const actions = (calls || []).map(call => {
            if (call?.name !== 'workspace') return { op: 'invalid' };
            try { return typeof call.arguments === 'string' ? JSON.parse(call.arguments) : call.arguments; }
            catch { return { op: 'invalid' }; }
        });
        const truncated = data.status === 'incomplete' || data.choices?.[0]?.finish_reason === 'length';
        return { text: text || '', actions: truncated ? [] : actions, truncated, usage: data.usage };
    }
    return { text, usage: data.usage };
}

module.exports = { infer, AgentError, parseOpenCode };
