import React from 'react';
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
    return <details className="text-xs">
        <summary className="cursor-pointer px-3 py-2 text-zinc-400 break-all">
            {file.path} · line {start + 1}
        </summary>
        <div className="max-h-56 overflow-auto text-[11px]">
            {!!removed.length && <pre className="px-2 py-1 bg-red-500/10 text-red-200">{removed.map(s => '- ' + s).join('\n')}</pre>}
            {!!added.length && <pre className="px-2 py-1 bg-emerald-500/10 text-emerald-200">{added.map(s => '+ ' + s).join('\n')}</pre>}
        </div>
    </details>;
});
