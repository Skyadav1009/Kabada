import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ExternalLink, KeyRound, X, CheckCircle2, Loader2, AlertCircle } from 'lucide-react';
import { newConnection, providers, ready, type Connection } from '../services/agentCatalog';
import { rememberConnection, restoreConnection, forgetConnection } from '../services/savedConnections';
import { connectAccount } from '../services/agentAuth';

type Props = {
    value: Connection;
    onChange: (connection: Connection) => void;
    busy: boolean;
    context: boolean;
    setContext: (enabled: boolean) => void;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    hideTrigger?: boolean;
};

const groups = [
    ['Included', 'shared'],
    ['Coding agents', 'codex', 'opencode', 'opencode-cloud', 'pi', 'openhands'],
    ['On this device', 'chrome', 'webllm', 'ollama'],
    ['Personal account or API key', 'openrouter', 'zai', 'groq', 'google', 'nvidia', 'cloudflare', 'vercel', 'cohere', 'cerebras', 'puter', 'openai'],
];
const input = 'w-full rounded-xl bg-slate-50 text-slate-800 border border-slate-300 px-3 py-2.5 text-base md:text-xs outline-none focus:border-purple-400 focus:ring-1 focus:ring-purple-500/30 transition-colors';
const button = 'rounded-xl px-3.5 py-2.5 md:py-2 text-xs font-medium bg-slate-100 hover:bg-slate-300 active:bg-slate-300 disabled:opacity-45 text-slate-800 transition-colors border border-slate-300/70';

export default function AgentConnections({
    value,
    onChange,
    busy,
    context,
    setContext,
    open: controlledOpen,
    onOpenChange,
    hideTrigger,
}: Props) {
    const [internalOpen, setInternalOpen] = useState(false);
    const open = controlledOpen ?? internalOpen;
    const setOpen = (next: boolean) => {
        if (onOpenChange) onOpenChange(next);
        else setInternalOpen(next);
    };

    const [saving, setSaving] = useState(false);
    const [custom, setCustom] = useState(false);
    const [error, setError] = useState('');
    const [pending, setPending] = useState(false);
    const login = useRef<AbortController | null>(null);
    useEffect(() => () => login.current?.abort(), []);
    const { id, key, model } = value;
    const p = providers[id];
    const isReady = ready(value);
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

    return (
        <div className={hideTrigger ? '' : 'border-b border-slate-200/80 text-xs text-slate-600 shrink-0'}>
            {!hideTrigger && (
                <button
                    type="button"
                    className="flex items-center px-3 py-2.5 gap-2 w-full hover:bg-slate-200/70 active:bg-slate-200 transition-colors"
                    onClick={() => setOpen(!open)}
                    aria-expanded={open}
                >
                    <span
                        className={`h-2 w-2 rounded-full shrink-0 ${
                            value.restoring ? 'bg-blue-600 animate-pulse'
                                : isReady ? 'bg-emerald-400'
                                : 'bg-blue-600/80'
                        }`}
                    />
                    <KeyRound size={14} className="text-purple-700 shrink-0" />
                    <span className="text-slate-800 shrink-0 font-medium">{p.name}</span>
                    <span className="truncate ml-auto text-slate-600">
                        {value.restoring ? 'Restoring…' : isReady ? model : value.remembered ? 'Review settings' : 'Connect'}
                    </span>
                    <ChevronDown size={15} className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
                </button>
            )}

            {open && (
                <fieldset
                    disabled={busy || saving || value.restoring}
                    className="p-3.5 space-y-3 min-w-0 text-xs text-slate-700"
                >
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 min-w-0">
                            <span className={`h-2 w-2 rounded-full shrink-0 ${isReady ? 'bg-emerald-400' : 'bg-blue-600'}`} />
                            <h3 className="text-sm font-semibold text-slate-900 truncate">Model &amp; Provider</h3>
                        </div>
                        <button
                            type="button"
                            aria-label="Close provider settings"
                            className="p-2 -mr-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-200 transition-colors"
                            onClick={() => setOpen(false)}
                        >
                            <X size={16} />
                        </button>
                    </div>

                    <div className="space-y-1.5">
                        <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-500">Provider</label>
                        <select
                            aria-label="Agent or provider"
                            value={id}
                            className={input}
                            onChange={e => choose(e.target.value)}
                        >
                            {groups.map(([title, ...ids]) => (
                                <optgroup key={title} label={title}>
                                    {ids.map(i => <option key={i} value={i}>{providers[i].name}</option>)}
                                </optgroup>
                            ))}
                        </select>
                    </div>

                    <div className="flex items-start gap-2 rounded-xl bg-slate-50/70 border border-slate-200/80 p-3">
                        <p className="leading-relaxed flex-1 text-slate-600 text-[11px]">{p.access}</p>
                        <a
                            target="_blank"
                            rel="noopener noreferrer"
                            href={p.url}
                            className="inline-flex items-center gap-1 text-purple-700 hover:text-purple-700 font-medium shrink-0 py-0.5 px-1.5 rounded-lg bg-purple-500/10 border border-purple-500/20"
                        >
                            {p.mode === 'key' ? 'Get key' : 'Docs'} <ExternalLink size={11} />
                        </a>
                    </div>

                    {(p.models.length > 1 || p.custom) && (
                        <div className="space-y-1.5">
                            <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-500">Model</label>
                            <select
                                className={input}
                                aria-label="Model"
                                value={custom || !p.models.includes(model) ? '' : model}
                                onChange={e => { setCustom(!e.target.value); patch({ model: e.target.value, allowBilling: false }); }}
                            >
                                {p.models.map(m => <option key={m}>{m}</option>)}
                                {p.custom && <option value="">Enter model ID…</option>}
                            </select>
                        </div>
                    )}

                    {p.custom && (custom || !p.models.includes(model)) && (
                        <input
                            aria-label="Model ID"
                            className={input}
                            value={model}
                            placeholder={id === 'openrouter' ? 'provider/model:free' : 'Provider model ID'}
                            onChange={e => patch({ model: e.target.value.trim(), allowBilling: false })}
                        />
                    )}

                    {bridge && (
                        <div className="space-y-2 leading-relaxed rounded-xl bg-slate-50/70 border border-slate-200 p-3 text-[11px] text-slate-600">
                            <p>On your computer, set up the agent in a terminal. Use trusted code only.</p>
                            <pre className="whitespace-pre-wrap break-all bg-white p-2 rounded-lg text-slate-800">{p.setup}</pre>
                            <p>
                                <a className="text-purple-700 underline font-medium" href="/code-dock-bridge.mjs" download>Download the bridge</a>{' '}
                                and run it with Node 22+:
                            </p>
                            <pre className="whitespace-pre-wrap break-all bg-white p-2 rounded-lg text-slate-800">node code-dock-bridge.mjs {location.origin}</pre>
                        </div>
                    )}

                    {(id === 'openrouter' || id === 'puter') && (
                        <button
                            type="button"
                            className={`${button} w-full flex items-center justify-center gap-2`}
                            onClick={connect}
                            disabled={pending || !!key || value.puterConnected}
                        >
                            {pending && <Loader2 size={14} className="animate-spin" />}
                            {pending ? 'Waiting for sign-in…' : (key || value.puterConnected) ? 'Account connected' : 'Sign in with ' + p.name}
                        </button>
                    )}

                    {error && (
                        <div role="alert" className="flex items-start gap-2 rounded-xl bg-red-500/10 border border-red-500/25 px-3 py-2 text-red-700 text-xs">
                            <AlertCircle size={14} className="shrink-0 mt-0.5" />
                            <span>{error}</span>
                        </div>
                    )}

                    {id === 'cloudflare' && (
                        <div className="space-y-1.5">
                            <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-500">Account ID</label>
                            <input
                                className={input}
                                aria-label="Account ID"
                                placeholder="Cloudflare account ID"
                                value={value.accountId}
                                readOnly={value.remembered}
                                onChange={e => patch({ accountId: e.target.value.trim() })}
                            />
                        </div>
                    )}

                    {(bridge || p.mode === 'key') && (
                        <div className="space-y-1.5">
                            <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-500">{label}</label>
                            <input
                                type="password"
                                autoComplete="off"
                                aria-label={label}
                                placeholder={value.remembered ? 'Saved key ••••••••' : label}
                                spellCheck={false}
                                className={input}
                                readOnly={value.remembered}
                                value={value.remembered ? '' : key}
                                disabled={pending}
                                onChange={e => patch({ key: e.target.value.trim(), allowBilling: false })}
                            />
                            <p className="text-[11px] text-slate-500 leading-relaxed">
                                {bridge ? 'Pairing stays local. Keep the bridge running.' : 'Keys pass through Code Dock’s backend on each request. Unsaved keys clear on reload.'}
                            </p>
                        </div>
                    )}

                    {(p.mode === 'key' || id === 'puter') && (value.remembered || key || value.puterConnected) && (
                        <div className="rounded-xl bg-slate-50/70 border border-slate-200 px-3 py-2.5 space-y-2">
                            {value.remembered ? (
                                <div className="flex items-center justify-between gap-2">
                                    <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                                        <CheckCircle2 size={14} /> Saved on this device
                                    </span>
                                    <button type="button" className={button} onClick={() => persist('forget')}>Forget</button>
                                </div>
                            ) : (
                                <>
                                    <p className="text-[11px] text-slate-600">Only save on a private device. Anyone using this browser profile can use it.</p>
                                    <button
                                        type="button"
                                        className={`${button} w-full`}
                                        disabled={!ready({ ...value, allowBilling: true }) || pending}
                                        onClick={() => persist('remember')}
                                    >
                                        Remember on this device
                                    </button>
                                </>
                            )}
                        </div>
                    )}

                    {p.confirm && (
                        <label className="flex gap-2.5 text-blue-600 items-start rounded-xl bg-blue-600/10 border border-blue-600/20 p-3 cursor-pointer">
                            <input
                                type="checkbox"
                                className="mt-0.5 h-4 w-4 rounded accent-blue-600 shrink-0"
                                checked={value.allowBilling}
                                onChange={e => patch({ allowBilling: e.target.checked })}
                            />
                            <span className="leading-relaxed">I accept this account’s limits and any usage charges.</span>
                        </label>
                    )}

                    <label className="flex gap-2.5 items-center rounded-xl bg-slate-50/70 border border-slate-200 p-3 cursor-pointer">
                        <input
                            type="checkbox"
                            className="h-4 w-4 rounded accent-purple-500 shrink-0"
                            disabled={busy}
                            checked={context}
                            onChange={e => setContext(e.target.checked)}
                        />
                        <div className="min-w-0">
                            <span className="block text-slate-800 font-medium">Share repository context</span>
                            <span className="block text-[11px] text-slate-500">Include file tree, key files, and active draft</span>
                        </div>
                    </label>

                    <div className="flex items-center gap-2 pt-1">
                        <button
                            type="button"
                            className="flex-1 rounded-xl px-4 py-2.5 text-sm font-semibold bg-purple-600 hover:bg-purple-500 active:bg-purple-700 disabled:opacity-45 text-white transition-colors"
                            disabled={!isReady || pending}
                            onClick={() => setOpen(false)}
                        >
                            Use {p.name}
                        </button>
                        {(key || pending || value.puterConnected || value.remembered) && (
                            <button
                                type="button"
                                className={button}
                                onClick={() => pending ? choose(id) : persist('disconnect')}
                            >
                                {pending ? 'Cancel' : 'Disconnect'}
                            </button>
                        )}
                    </div>
                </fieldset>
            )}
        </div>
    );
}
