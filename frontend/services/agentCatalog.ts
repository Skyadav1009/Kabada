export type Provider = {
    name: string;
    mode: 'shared' | 'key' | 'browser' | 'bridge' | 'account';
    access: string;
    models: string[];
    url: string;
    confirm?: boolean;
    custom?: boolean;
    setup?: string;
};

const groq = ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b'];
const bridge = { mode: 'bridge', confirm: true } as const;

export const providers: Record<string, Provider> = {
    shared: { name: 'Code Dock · Groq', mode: 'shared', access: 'Shared server quota, if configured.', models: groq, url: 'https://console.groq.com/docs/rate-limits' },
    openrouter: { name: 'OpenRouter', mode: 'key', access: 'Free models only. Requests may go to different providers with different privacy policies.', models: ['openrouter/free'], custom: true, url: 'https://openrouter.ai/settings/keys' },
    zai: { name: 'Z.AI', mode: 'key', access: 'Free Flash models, subject to limits.', models: ['glm-4.7-flash', 'glm-4.5-flash'], url: 'https://z.ai/manage-apikey/apikey-list' },
    groq: { name: 'Groq', mode: 'key', access: 'Free tier with per-model quotas. Check your plan and token limits.', models: groq, custom: true, confirm: true, url: 'https://console.groq.com/keys' },
    google: { name: 'Google AI Studio', mode: 'key', access: 'Free on eligible models and projects. Free inputs may be used for product improvement.', models: ['gemini-3.5-flash-lite'], custom: true, confirm: true, url: 'https://aistudio.google.com/apikey' },
    nvidia: { name: 'NVIDIA NIM', mode: 'key', access: 'Developer Program prototyping. Check the model terms before use.', models: ['meta/llama-3.3-70b-instruct', 'openai/gpt-oss-120b'], custom: true, confirm: true, url: 'https://build.nvidia.com/' },
    cloudflare: { name: 'Cloudflare Workers AI', mode: 'key', access: '10,000 Neurons/day included. Paid plans can incur overages. Use a scoped Workers AI token.', models: ['@cf/meta/llama-3.1-8b-instruct-fp8-fast'], custom: true, confirm: true, url: 'https://dash.cloudflare.com/profile/api-tokens' },
    vercel: { name: 'Vercel AI Gateway', mode: 'key', access: '$5/month on eligible free-tier models. Verify eligibility in your dashboard.', models: ['openai/gpt-oss-120b'], custom: true, confirm: true, url: 'https://vercel.com/ai-gateway' },
    cohere: { name: 'Cohere', mode: 'key', access: 'Trial keys have a 1,000 calls/month cap. Evaluation only.', models: ['command-a-03-2025', 'command-a-plus-05-2026'], custom: true, confirm: true, url: 'https://dashboard.cohere.com/api-keys' },
    cerebras: { name: 'Cerebras', mode: 'key', access: '$5 trial for eligible new accounts after payment verification. Expires in 30 days.', models: ['gpt-oss-120b', 'qwen-3.8-27b'], custom: true, confirm: true, url: 'https://cloud.cerebras.ai/' },
    openai: { name: 'OpenAI API', mode: 'key', access: 'Metered API usage. ChatGPT plan allowances are separate.', models: ['gpt-5-mini', 'gpt-4.1-mini'], custom: true, confirm: true, url: 'https://platform.openai.com/api-keys' },
    puter: { name: 'Puter.js', mode: 'account', access: 'Usage is charged to your Puter account. The SDK remembers your sign-in on this device.', models: ['gpt-5.5'], custom: true, confirm: true, url: 'https://docs.puter.com/user-pays-model/' },
    chrome: { name: 'Chrome AI', mode: 'browser', access: 'On-device. Requires a supported Chrome installation and Gemini Nano download.', models: ['Gemini Nano'], url: 'https://developer.chrome.com/docs/ai/prompt-api' },
    webllm: { name: 'WebLLM', mode: 'browser', access: 'On-device via WebGPU. First run downloads hundreds of MB or more. Smaller context.', models: ['Qwen3-0.6B-q4f32_1-MLC', 'Qwen3-1.7B-q4f16_1-MLC'], url: 'https://webllm.mlc.ai/' },
    ollama: { name: 'Ollama', mode: 'browser', access: 'Local Ollama on port 11434. Pull the model and allow this site in OLLAMA_ORIGINS. Use a local model only.', models: ['qwen2.5-coder:7b', 'gemma3:4b', 'qwen2.5-coder:1.5b'], url: 'https://docs.ollama.com/faq' },
    codex: { ...bridge, name: 'Codex · ChatGPT', models: ['Codex CLI default'], access: 'Uses your CLI login and plan limits. API key login bills separately.', setup: 'npm install -g @openai/codex\ncodex login', url: 'https://developers.openai.com/codex/auth' },
    opencode: { ...bridge, name: 'OpenCode', models: ['opencode/big-pickle', 'Configured default'], access: 'Free availability can change. Big Pickle data may be used for training. The configured default may be paid.', setup: 'npm install -g opencode-ai@1.19.0\n# Optional for configured models\nopencode auth login', url: 'https://opencode.ai/docs/console/models/' },
    'opencode-cloud': { name: 'OpenCode · E2B', mode: 'key', models: ['opencode/big-pickle'], access: 'Your E2B key pays for a fresh sandbox per request. Limited-time free model. Data may be used for training. Public code only.', confirm: true, url: 'https://e2b.dev/dashboard' },
    pi: { ...bridge, name: 'Pi Coding Agent', models: ['Pi CLI default'], access: 'Uses the model and subscription or key configured in Pi.', setup: 'npm install -g @earendil-works/pi-coding-agent\npi\n/login', url: 'https://github.com/badlogic/pi-mono/tree/main/packages/coding-agent' },
    openhands: { ...bridge, name: 'OpenHands SDK', models: ['LLM_MODEL'], access: 'Set LLM_MODEL and LLM_API_KEY on the bridge computer. Your provider bills usage.', setup: 'python -m pip install openhands-sdk', url: 'https://docs.openhands.dev/sdk/guides/hello-world' },
};

export type Connection = {
    id: string;
    model: string;
    key: string;
    accountId: string;
    allowBilling: boolean;
    puterConnected: boolean;
    remembered?: boolean;
    restoring?: boolean;
};

export function newConnection(id: string): Connection {
    return { id, model: providers[id].models[0], key: '', accountId: '', allowBilling: false, puterConnected: false };
}

export function ready(c: Connection) {
    const p = providers[c.id];
    return Boolean(!c.restoring && c.model.trim() && (!p.confirm || c.allowBilling)
        && (!['key', 'bridge'].includes(p.mode) || c.key.trim())
        && (c.id !== 'puter' || c.puterConnected)
        && (c.id !== 'cloudflare' || /^[a-f0-9]{32}$/i.test(c.accountId))
        && (c.id !== 'openrouter' || c.model === 'openrouter/free' || c.model.endsWith(':free')));
}
