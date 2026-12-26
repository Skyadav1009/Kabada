import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ExternalLink, KeyRound, X } from 'lucide-react';
import { newConnection, providers, ready, type Connection } from '../services/agentCatalog';
import { rememberConnection, restoreConnection, forgetConnection } from '../services/savedConnections';
import { connectAccount } from '../services/agentAuth';

type Props = {
    value: Connection;
    onChange: (connection: Connection) => void;
    busy: boolean;
    context: boolean;
    setContext: (enabled: boolean) => void;
};

const groups = [
    ['Included', 'shared'],
    ['Coding agents', 'codex', 'opencode', 'opencode-cloud', 'pi', 'openhands'],
    ['On this device', 'chrome', 'webllm', 'ollama'],
    ['Personal account or API key', 'openrouter', 'zai', 'groq', 'google', 'nvidia', 'cloudflare', 'vercel', 'cohere', 'cerebras', 'puter', 'openai'],
];
const input = 'w-full rounded-lg bg-zinc-950 text-zinc-200 border border-zinc-700 px-2 py-2 outline-none focus:border-purple-400';
const button = 'rounded-md px-2 py-1.5 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-200';

export default function AgentConnections({ value, onChange, busy, context, setContext }: Props) {
    const [open, setOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [custom, setCustom] = useState(false);
    const [error, setError] = useState('');
    const [pending, setPending] = useState(false);
    const login = useRef<AbortController | null>(null);
    useEffect(() => () => login.current?.abort(), []);
    const { id, key, model } = value;
    const p = providers[id];
    const bridge = p.mode === 'bridge';
    const label = bridge ? 'Pairing code' : id === 'opencode-cloud' ? 'E2B API key' : 'API key';
    const patch = (changes: Partial<Connection>) => onChange({ ...value, ...changes });
    const choose = async (next: string) => {
        login.current?.abort();
        setPending(false);
        setCustom(false);
        setError('');
        const initial = newConnection(next);
        if (providers[next].mode !== 'key' && next !== 'puter') {
            onChange(initial);
            return;
        }
        onChange({ ...initial, restoring: true });
        try {
            onChange((await restoreConnection(next)) ?? initial);
        } catch {
            onChange(initial);
            setError('Could not restore this connection. Reconnect to replace it.');
        }
    };
    const persist = async (action: 'remember' | 'forget' | 'disconnect') => {
        setSaving(true);
        setError('');
        try {
            if (action === 'remember') {
                await rememberConnection(value);
                patch({ remembered: true });
            } else {
                if (value.remembered) await forgetConnection(id);
                if (action === 'disconnect') {
                    if (value.puterConnected) (await import('@heyputer/puter.js')).puter.auth.signOut();
                    setCustom(false);
                    onChange(newConnection(id));
                } else {
                    patch({ remembered: false });
                }
            }
        } catch {
            setError(action === 'remember'
                ? 'Saving failed. Allow site storage and use HTTPS. You can still use this session.'
                : 'Could not disconnect completely. Clear site data on this device.');
        } finally {
            setSaving(false);
        }
    };
    const connect = async () => {
        if (id !== 'puter' && id !== 'openrouter') return;
        const task = new AbortController();
        login.current = task;
        setError('');
        setPending(true);
        try {
            const token = await connectAccount(id, AbortSignal.any([task.signal, AbortSignal.timeout(180000)]));
            if (!task.signal.aborted) patch({ key: token, puterConnected: id === 'puter' });
        } catch {
            if (!task.signal.aborted) setError('Could not connect. Allow popups and retry.');
        } finally {
            if (!task.signal.aborted) setPending(false);
        }
    };

    return <div className="border-b border-zinc-800 text-xs text-zinc-400 max-h-[65%] overflow-y-auto shrink-0">
        <button className="flex items-center px-3 py-2 gap-2 w-full hover:bg-zinc-800" onClick={() => setOpen(!open)} aria-expanded={open}>
            <KeyRound size={14} className="text-purple-400 shrink-0" />
            <span className="text-zinc-200 shrink-0 font-medium">{p.name}</span>
            <span className="truncate ml-auto">{value.restoring ? 'Restoring…' : ready(value) ? model : value.remembered ? 'Review settings' : 'Connect'}</span>
            <ChevronDown size={14} className={open ? 'rotate-180' : ''} />
        </button>
        {open && <fieldset disabled={busy || saving || value.restoring} className="p-3 pt-1 space-y-2 min-w-0">
            <select aria-label="Agent or provider" value={id} className={input} onChange={e => choose(e.target.value)}>
                {groups.map(([title, ...ids]) => <optgroup key={title} label={title}>
                    {ids.map(i => <option key={i} value={i}>{providers[i].name}</option>)}
                </optgroup>)}
            </select>
            <div className="flex items-start gap-2">
                <p className="leading-relaxed flex-1">{p.access}</p>
                <a target="_blank" rel="noopener noreferrer" href={p.url} className="inline-flex items-center text-purple-300 gap-1 py-1">
                    {p.mode === 'key' ? 'Get key' : 'Docs'} <ExternalLink size={12}/>
                </a>
            </div>
            {(p.models.length > 1 || p.custom) && <select className={input} aria-label="Model" value={custom || !p.models.includes(model) ? '' : model}
                onChange={e => { setCustom(!e.target.value); patch({ model: e.target.value, allowBilling: false }); }}>
                {p.models.map(m => <option key={m}>{m}</option>)}
                {p.custom && <option value="">Enter model ID…</option>}
            </select>}
            {p.custom && (custom || !p.models.includes(model)) && <input aria-label="Model ID" className={input} value={model}
                placeholder={id === 'openrouter' ? 'provider/model:free' : 'Provider model ID'}
                onChange={e => patch({ model: e.target.value.trim(), allowBilling: false })}/>}
            {bridge && <div className="space-y-2 leading-relaxed">
                <p>On your computer, set up the agent in a terminal. Use trusted code only. Local CLI settings and access apply.</p>
                <pre className="whitespace-pre-wrap break-all bg-zinc-950 p-2 rounded">{p.setup}</pre>
                <p><a className="text-purple-300 underline" href="/kabada-bridge.mjs" download>Download the bridge</a> and run it with Node 22+ from the download folder.</p>
                <pre className="whitespace-pre-wrap break-all bg-zinc-950 p-2 rounded">node kabada-bridge.mjs {location.origin}</pre>
            </div>}
            {(id === 'openrouter' || id === 'puter') && <button className={button} onClick={connect} disabled={pending || !!key || value.puterConnected}>
                {pending ? 'Waiting for sign-in…' : (key || value.puterConnected) ? 'Account or key selected' : 'Sign in with ' + p.name}
            </button>}
            {error && <p role="alert" className="text-red-300">{error}</p>}
            {id === 'cloudflare' && <input className={input} aria-label="Account ID" placeholder="Cloudflare account ID" value={value.accountId} readOnly={value.remembered}
                onChange={e => patch({ accountId: e.target.value.trim() })}/>}
            {(bridge || p.mode === 'key') && <>
                <input type="password" autoComplete="off" aria-label={label} placeholder={value.remembered ? 'Saved key ••••••••' : label} spellCheck={false} className={input}
                    readOnly={value.remembered} value={value.remembered ? '' : key}
                    disabled={pending} onChange={e => patch({ key: e.target.value.trim(), allowBilling: false })}/>
                <p>{bridge ? 'Pairing stays local. Keep the bridge running.' : 'Keys pass through Kabada’s backend on each request. Unsaved keys clear when you switch or reload.'}</p>
            </>}
            {(p.mode === 'key' || id === 'puter') && (value.remembered || key || value.puterConnected) && (
                <div className="rounded-lg bg-zinc-950/60 px-3 py-2 space-y-2">
                    {value.remembered ? <>
                        <p className="text-emerald-300">Saved on this device</p>
                        <button className={button} onClick={() => persist('forget')}>Forget saved connection</button>
                    </> : <>
                        <p>Only on a private device. Anyone using this browser profile can use the account.</p>
                        <button className={button} disabled={!ready({ ...value, allowBilling: true }) || pending}
                            onClick={() => persist('remember')}>Remember on this device</button>
                    </>}
                </div>
            )}
            {p.confirm && <label className="flex gap-2 text-amber-200 items-start">
                <input type="checkbox" checked={value.allowBilling} onChange={e => patch({ allowBilling: e.target.checked })}/>
                I accept this account’s limits and any usage charges.
            </label>}
            <div className="flex items-center gap-2">
                <button className={button} disabled={!ready(value) || pending} onClick={() => setOpen(false)}>Use {p.name}</button>
                {(key || pending || value.puterConnected || value.remembered) && <button className={button}
                    onClick={() => pending ? choose(id) : persist('disconnect')}>{pending ? 'Cancel' : 'Disconnect'}</button>}
                <button aria-label="Close settings" className="ml-auto" onClick={() => setOpen(false)}><X size={15}/></button>
            </div>
        </fieldset>}
        <label className="flex gap-2 items-center px-3 pb-2">
            <input type="checkbox" disabled={busy} checked={context} onChange={e => setContext(e.target.checked)}/>
            Include tree, key files and current draft
        </label>
    </div>;
}
