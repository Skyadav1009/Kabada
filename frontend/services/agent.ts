import type { Step, Result } from './workspaceAgent';
import { providers, ready, type Connection } from './agentCatalog';
import { sendAgentStep } from './storageService';

type Message = { role: 'assistant' | 'user' | 'system'; content: string };
type ChromeAI = {
    availability(): Promise<string>;
    create(options: { signal: AbortSignal }): Promise<{ prompt(input: string, options: { signal: AbortSignal }): Promise<string>; destroy(): void }>;
};

let engine: import('@mlc-ai/web-llm').MLCEngine | undefined;
let loadedModel = '';

// Chrome may need transient user activation to start the initial Nano download.
export async function prepareChrome(signal: AbortSignal) {
    const ai = (globalThis as typeof globalThis & { LanguageModel?: ChromeAI }).LanguageModel;
    const availability = await ai?.availability();
    if (!ai || availability === 'unavailable') throw new Error('Chrome Prompt API unavailable on this device.');
    if (availability !== 'available') {
        const session = await ai.create({ signal });
        session.destroy();
    }
}

async function runBrowser(c: Connection, messages: Message[], signal: AbortSignal, status: (s: string) => void) {
    if (c.id === 'chrome') {
        const ai = (globalThis as typeof globalThis & { LanguageModel?: ChromeAI }).LanguageModel;
        if (!ai) throw new Error('Chrome Prompt API unavailable on this device.');
        const session = await ai.create({ signal });
        try { return await session.prompt(JSON.stringify(messages), { signal }); }
        finally { session.destroy(); }
    }
    if (c.id === 'webllm') {
        if (!('gpu' in navigator)) throw new Error('WebGPU is unavailable. Try a compatible browser over HTTPS.');
        const { CreateMLCEngine } = await import('@mlc-ai/web-llm');
        signal.throwIfAborted();
        if (!engine || loadedModel !== c.model) {
            await engine?.unload();
            engine = undefined;
            engine = await CreateMLCEngine(c.model, {
                initProgressCallback: p => { if (!signal.aborted) status(p.text); },
            });
            loadedModel = c.model;
        }
        signal.throwIfAborted();
        status('Generating on device…');
        const instance = engine;
        const onAbort = () => instance.interruptGenerate();
        signal.addEventListener('abort', onAbort, { once: true });
        try {
            const result = await instance.chat.completions.create({ messages, max_tokens: 1024, stream: false });
            return result.choices[0]?.message.content || '';
        } finally {
            signal.removeEventListener('abort', onAbort);
        }
    }
    if (c.id === 'puter') {
        const { puter } = await import('@heyputer/puter.js');
        signal.throwIfAborted();
        if (!puter.auth.isSignedIn()) throw new Error('Reconnect your Puter account.');
        try {
            const result = await puter.ai.chat(messages, { model: c.model });
            const content = result.message?.content;
            return Array.isArray(content) ? content.map(part => typeof part === 'string' ? part : 'text' in part ? part.text : '').join('') : content || '';
        } catch {
            throw new Error('Puter request failed. Check sign-in, model and credits.');
        }
    }
    const bridge = providers[c.id].mode === 'bridge';
    const response = await fetch(bridge ? 'http://127.0.0.1:47831/chat' : 'http://127.0.0.1:11434/api/chat', {
        method: 'POST', redirect: 'error', signal,
        headers: { 'Content-Type': 'application/json', ...(bridge ? { Authorization: 'Bearer ' + c.key } : {}) },
        body: JSON.stringify(bridge ? { agent: c.id, model: c.model, messages } : { model: c.model, messages, stream: false }),
    }).catch(() => { throw new Error(bridge ? 'Start the Code Dock bridge and allow local network access.' : 'Start Ollama and allow this site in OLLAMA_ORIGINS.'); });
    if (!response.ok) throw new Error(bridge ? 'Check pairing code, CLI installation and terminal login.' : 'Check Ollama model and site permissions.');
    const data = await response.json();
    return bridge ? data.reply : data.message?.content;
}

export function modelProfile(c: Connection) {
    const mode = providers[c.id].mode;
    const native = ['shared', 'key'].includes(mode) && c.id !== 'opencode-cloud';
    // Character budgets leave space for tool schemas, outputs and non-English input.
    const capacity = c.id === 'webllm' ? 6000 : c.id === 'chrome' ? 14000
        : mode === 'bridge' ? 44000 : c.id === 'google' ? 480000
        : ['shared','groq'].includes(c.id) ? 20000
        : ['openai','zai','cohere','cerebras'].includes(c.id) ? 184000 : 76000;
    return { native, capacity };
}

export async function requestStep(c: Connection, step: Step, signal: AbortSignal, status: (s: string) => void): Promise<Result> {
    if (!ready(c)) throw new Error('Finish connecting your provider first.');
    signal.throwIfAborted();
    if (['key', 'shared'].includes(providers[c.id].mode)) {
        return sendAgentStep(step, c, signal);
    }
    const text = await runBrowser(c, [
        { role: 'system', content: step.instructions },
        { role: 'user', content: step.message },
    ], signal, status);
    return { text };
}
