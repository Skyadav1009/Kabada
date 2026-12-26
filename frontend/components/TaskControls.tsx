import React from 'react';
import type { Settings } from '../services/workspaceAgent';
import type { Connection } from '../services/agentCatalog';

type Props = {
    value: Settings;
    update: (settings: Settings) => void;
    busy: boolean;
    connection: Connection;
    remember: boolean;
    onRemember: (save: boolean) => void;
};

const field = 'w-full rounded border border-zinc-700 bg-zinc-950 text-zinc-100 px-2 py-1.5 mt-1';
export default function TaskControls({ value, update, busy, connection, remember, onRemember }: Props) {
    const patch = (changes: Partial<Settings>) => update({ ...value, ...changes });
    const reasoning = connection.id === 'google' ||
        (connection.id === 'openai' && /^(gpt-5|o[1-9])/.test(connection.model)) ||
        (['groq','shared'].includes(connection.id) && connection.model.startsWith('openai/gpt-oss'));
    return <fieldset disabled={busy} className="shrink-0 text-xs text-zinc-400 border-b border-zinc-800 px-3 py-2 space-y-2 max-h-[42%] overflow-y-auto">
        <div className="flex gap-1 rounded-lg bg-zinc-950 p-1">
            {(['ask','plan','agent'] as const).map(mode =>
                <button key={mode} aria-pressed={value.mode === mode} onClick={() => patch({ mode })}
                    className={'flex-1 py-1.5 rounded-md capitalize font-medium ' + (value.mode === mode
                        ? 'bg-purple-600 text-white' : 'hover:text-zinc-100')}>{mode}</button>)}
        </div>
        {value.mode === 'agent' && value.context && <label className="flex items-start gap-2 text-zinc-300">
            <input type="checkbox" className="mt-0.5" checked={value.checks} onChange={e => patch({ checks: e.target.checked })}/>
            <span>Cloud checks &amp; preview · uses E2B credits<br/>
                <span className="text-zinc-500">Runs project scripts. Enable only for trusted repos.</span>
            </span>
        </label>}
        <details>
            <summary className="cursor-pointer text-zinc-300">Settings · up to {value.steps} model calls{remember ? ' · saved chat' : ''}</summary>
            <div className="grid grid-cols-2 gap-2 mt-2">
                <label>Step budget
                    <select className={field} value={value.steps} onChange={e => patch({ steps: Number(e.target.value) })}>
                        {[4, 12, 24, 48, 96].map(n => <option key={n}>{n}</option>)}
                    </select>
                </label>
                <label>Output tokens
                    <select className={field} value={value.output} onChange={e => patch({ output: Number(e.target.value) })}>
                        {[2048,4096,8192,16384,32768,65536].map(n => <option key={n}>{n}</option>)}
                    </select>
                </label>
                {reasoning && <label>Reasoning
                    <select className={field} value={value.reasoning} onChange={e => patch({ reasoning: e.target.value as Settings['reasoning'] })}>
                        {['auto','low','medium','high'].map(level => <option key={level}>{level}</option>)}
                    </select>
                </label>}
            </div>
            <p className="mt-2">API token caps depend on the model. More steps can use more credits.</p>
            <label className="flex items-center gap-2 mt-2"><input type="checkbox" checked={remember}
                onChange={e => onRemember(e.target.checked)}/> Remember this project chat on this device</label>
            <p className="mt-1">Saves chat text for this provider and model, including any pasted code. Uncheck to delete.</p>
        </details>
    </fieldset>;
}
