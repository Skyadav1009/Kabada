import React from 'react';
import { ChevronRight } from 'lucide-react';
import type { AgentFileChange } from '../types';

// Show the changed span, collapsing matching leading and trailing lines.
export default React.memo(function ChangePreview({ file }: { file: AgentFileChange }) {
    const before = file.original?.split('\n') ?? [];
    const after = file.content.split('\n');
    let start = 0, tail = 0;
    const length = Math.min(before.length, after.length);
    while (start < length && before[start] === after[start]) start++;
    while (tail < length - start && before[before.length - tail - 1] === after[after.length - tail - 1]) tail++;
    const removed = before.slice(start, before.length - tail);
    const added = after.slice(start, after.length - tail);

    return (
        <details className="group text-xs min-w-0">
            <summary className="flex items-center gap-2 cursor-pointer px-3 py-2.5 text-slate-600 hover:text-slate-800 select-none list-none [&::-webkit-details-marker]:hidden">
                <ChevronRight size={13} className="shrink-0 transition-transform group-open:rotate-90 text-slate-500" />
                <span className="text-[11px] font-mono text-slate-600 shrink-0">L{start + 1}</span>
                <span className="ml-auto flex items-center gap-1.5 text-[11px] font-mono shrink-0">
                    {added.length > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700">+{added.length}</span>
                    )}
                    {removed.length > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-700">-{removed.length}</span>
                    )}
                </span>
            </summary>
            <div className="max-h-60 overflow-auto touch-scroll border-t border-slate-200/80 text-[11px] leading-relaxed font-mono bg-slate-50/80">
                {!!removed.length && (
                    <pre className="px-3 py-1.5 bg-red-500/10 text-red-700 whitespace-pre overflow-x-auto">{removed.map(s => '- ' + s).join('\n')}</pre>
                )}
                {!!added.length && (
                    <pre className="px-3 py-1.5 bg-emerald-500/10 text-emerald-700 whitespace-pre overflow-x-auto">{added.map(s => '+ ' + s).join('\n')}</pre>
                )}
            </div>
        </details>
    );
});
