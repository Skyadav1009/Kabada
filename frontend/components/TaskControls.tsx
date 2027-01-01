import React, { useState } from 'react';
import { Cloud, SlidersHorizontal, X, Eye, ListChecks, Bot } from 'lucide-react';
import type { Settings } from '../services/workspaceAgent';
import type { Connection } from '../services/agentCatalog';

type Props = {
    value: Settings;
    update: (settings: Settings) => void;
    busy: boolean;
    connection: Connection;
    remember: boolean;
    onRemember: (save: boolean) => void;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
};

const field = 'w-full rounded-xl border border-slate-300 bg-slate-50 text-slate-800 px-3 py-2.5 text-base md:text-xs mt-1 outline-none focus:border-purple-400 focus:ring-1 focus:ring-purple-500/30';

const modeMeta = {
    ask: { label: 'Ask', icon: Eye, desc: 'Read-only answers' },
    plan: { label: 'Plan', icon: ListChecks, desc: 'Action plan, no edits' },
    agent: { label: 'Agent', icon: Bot, desc: 'Edit drafts & run checks' },
} as const;

export default function TaskControls({
    value,
    update,
    busy,
    connection,
    remember,
    onRemember,
    open: controlledOpen,
    onOpenChange,
}: Props) {
    const [internalOpen, setInternalOpen] = useState(false);
    const open = controlledOpen ?? internalOpen;
    const setOpen = (next: boolean) => {
        if (onOpenChange) onOpenChange(next);
        else setInternalOpen(next);
    };

    const patch = (changes: Partial<Settings>) => update({ ...value, ...changes });
    const reasoning = connection.id === 'google' ||
        (connection.id === 'openai' && /^(gpt-5|o[1-9])/.test(connection.model)) ||
        (['groq', 'shared'].includes(connection.id) && connection.model.startsWith('openai/gpt-oss'));

    return (
        <fieldset disabled={busy} className="shrink-0 text-xs text-slate-600 min-w-0">
            <div className="flex items-center gap-1.5 px-3 py-2">
                <div className="flex flex-1 gap-1 rounded-xl bg-slate-50 p-1 border border-slate-200/80">
                    {(['ask', 'plan', 'agent'] as const).map(mode => {
                        const Icon = modeMeta[mode].icon;
                        const active = value.mode === mode;
                        return (
                            <button
                                key={mode}
                                type="button"
                                aria-pressed={active}
                                onClick={() => patch({ mode })}
                                className={`flex-1 flex items-center justify-center gap-1 py-2 md:py-1.5 rounded-lg font-medium transition-colors ${
                                    active
                                        ? 'bg-purple-600 text-white shadow-sm'
                                        : 'text-slate-600 hover:text-slate-800 active:bg-slate-200/70'
                                }`}
                            >
                                <Icon size={13} className="shrink-0" />
                                <span>{modeMeta[mode].label}</span>
                            </button>
                        );
                    })}
                </div>

                {value.mode === 'agent' && value.context && (
                    <button
                        type="button"
                        aria-pressed={value.checks}
                        title={value.checks ? 'Cloud checks ON (uses E2B credits)' : 'Cloud checks OFF'}
                        onClick={() => patch({ checks: !value.checks })}
                        className={`flex items-center justify-center h-9 px-2.5 rounded-xl border text-[11px] font-medium shrink-0 transition-colors ${
                            value.checks
                                ? 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30'
                                : 'bg-slate-50 text-slate-500 border-slate-200 hover:text-slate-700'
                        }`}
                    >
                        <Cloud size={14} />
                        <span className="ml-1 hidden sm:inline">{value.checks ? 'Cloud' : 'Local'}</span>
                    </button>
                )}

                <button
                    type="button"
                    aria-label="Agent settings"
                    aria-expanded={open}
                    onClick={() => setOpen(!open)}
                    className={`relative flex items-center justify-center h-9 w-9 rounded-xl border shrink-0 transition-colors ${
                        open
                            ? 'bg-purple-600/20 text-purple-700 border-purple-500/40'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:text-slate-800 active:bg-slate-200'
                    }`}
                >
                    <SlidersHorizontal size={15} />
                    {(remember || !value.context) && (
                        <span className={`absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full ${!value.context ? 'bg-blue-600' : 'bg-purple-400'}`} />
                    )}
                </button>
            </div>

            {open && (
                <div className="border-t border-slate-200 bg-white/95 p-3.5 space-y-3">
                    <div className="flex items-center justify-between">
                        <div>
                            <h3 className="text-sm font-semibold text-slate-900">Task Settings</h3>
                            <p className="text-[11px] text-slate-500">
                                {modeMeta[value.mode].desc} · up to {value.steps} steps
                            </p>
                        </div>
                        <button
                            type="button"
                            aria-label="Close task settings"
                            className="p-2 -mr-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-200 transition-colors"
                            onClick={() => setOpen(false)}
                        >
                            <X size={16} />
                        </button>
                    </div>

                    {value.mode === 'agent' && value.context && (
                        <label className="flex items-start gap-2.5 text-slate-800 rounded-xl bg-slate-50/70 border border-slate-200 p-3 cursor-pointer">
                            <input
                                type="checkbox"
                                className="mt-0.5 h-4 w-4 rounded accent-emerald-500 shrink-0"
                                checked={value.checks}
                                onChange={e => patch({ checks: e.target.checked })}
                            />
                            <span className="leading-relaxed">
                                <span className="font-medium block">Cloud checks &amp; preview · uses E2B credits</span>
                                <span className="text-[11px] text-slate-500">Runs project scripts. Enable only for trusted repos.</span>
                            </span>
                        </label>
                    )}

                    <div className="grid grid-cols-2 gap-2.5">
                        <label className="text-[11px] text-slate-600 font-medium">
                            Step budget
                            <select className={field} value={value.steps} onChange={e => patch({ steps: Number(e.target.value) })}>
                                {[4, 12, 24, 48, 96].map(n => <option key={n}>{n}</option>)}
                            </select>
                        </label>
                        <label className="text-[11px] text-slate-600 font-medium">
                            Output tokens
                            <select className={field} value={value.output} onChange={e => patch({ output: Number(e.target.value) })}>
                                {[2048, 4096, 8192, 16384, 32768, 65536].map(n => <option key={n}>{n}</option>)}
                            </select>
                        </label>
                        {reasoning && (
                            <label className="col-span-2 text-[11px] text-slate-600 font-medium">
                                Reasoning effort
                                <select className={field} value={value.reasoning} onChange={e => patch({ reasoning: e.target.value as Settings['reasoning'] })}>
                                    {['auto', 'low', 'medium', 'high'].map(level => <option key={level} className="capitalize">{level}</option>)}
                                </select>
                            </label>
                        )}
                    </div>

                    <p className="text-[11px] text-slate-500 leading-relaxed">
                        API token caps depend on the model. More steps can use more credits.
                    </p>

                    <label className="flex items-start gap-2.5 rounded-xl bg-slate-50/70 border border-slate-200 p-3 cursor-pointer">
                        <input
                            type="checkbox"
                            className="mt-0.5 h-4 w-4 rounded accent-purple-500 shrink-0"
                            checked={remember}
                            onChange={e => onRemember(e.target.checked)}
                        />
                        <span className="leading-relaxed">
                            <span className="text-slate-800 font-medium block">Remember chat on this device</span>
                            <span className="text-[11px] text-slate-500">Saves text for this provider and model. Uncheck to delete.</span>
                        </span>
                    </label>

                    <button
                        type="button"
                        className="w-full rounded-xl px-4 py-2.5 text-sm font-semibold bg-slate-100 hover:bg-slate-300 text-slate-900 border border-slate-300 transition-colors"
                        onClick={() => setOpen(false)}
                    >
                        Done
                    </button>
                </div>
            )}
        </fieldset>
    );
}
