import React, { useMemo } from 'react';
import { X, RotateCcw, FileEdit, FilePlus, GitCommit } from 'lucide-react';

export type DiffFileEntry = {
    path: string;
    original: string;
    modified: string;
    isNew: boolean;
};

type DiffLine = {
    type: 'context' | 'add' | 'remove';
    text: string;
    oldNum?: number;
    newNum?: number;
};

function computeUnifiedDiff(original: string, modified: string): { lines: DiffLine[]; added: number; removed: number } {
    const a = original ? original.split('\n') : [];
    const b = modified ? modified.split('\n') : [];
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    let tail = 0;
    while (tail < a.length - start && tail < b.length - start && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;

    const lines: DiffLine[] = [];
    const leadStart = Math.max(0, start - 3);
    for (let i = leadStart; i < start; i++) {
        lines.push({ type: 'context', text: a[i], oldNum: i + 1, newNum: i + 1 });
    }

    const oldMid = a.slice(start, a.length - tail);
    const newMid = b.slice(start, b.length - tail);

    // Lightweight LCS diff for normal edit spans; falls back gracefully for huge diffs
    if (oldMid.length * newMid.length <= 250000) {
        const m = oldMid.length;
        const n = newMid.length;
        const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
        for (let i = m - 1; i >= 0; i--) {
            for (let j = n - 1; j >= 0; j--) {
                dp[i][j] = oldMid[i] === newMid[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
            }
        }
        let i = 0, j = 0;
        while (i < m && j < n) {
            if (oldMid[i] === newMid[j]) {
                lines.push({ type: 'context', text: oldMid[i], oldNum: start + i + 1, newNum: start + j + 1 });
                i++; j++;
            } else if (dp[i + 1][j] >= dp[i][j + 1]) {
                lines.push({ type: 'remove', text: oldMid[i], oldNum: start + i + 1 });
                i++;
            } else {
                lines.push({ type: 'add', text: newMid[j], newNum: start + j + 1 });
                j++;
            }
        }
        while (i < m) { lines.push({ type: 'remove', text: oldMid[i], oldNum: start + i + 1 }); i++; }
        while (j < n) { lines.push({ type: 'add', text: newMid[j], newNum: start + j + 1 }); j++; }
    } else {
        oldMid.forEach((text, i) => lines.push({ type: 'remove', text, oldNum: start + i + 1 }));
        newMid.forEach((text, j) => lines.push({ type: 'add', text, newNum: start + j + 1 }));
    }

    const trailEnd = Math.min(tail, 3);
    for (let k = 0; k < trailEnd; k++) {
        const oi = a.length - tail + k;
        const ni = b.length - tail + k;
        lines.push({ type: 'context', text: a[oi], oldNum: oi + 1, newNum: ni + 1 });
    }

    return { lines, added: lines.filter(l => l.type === 'add').length, removed: lines.filter(l => l.type === 'remove').length };
}

type DiffViewerProps = {
    files: DiffFileEntry[];
    activePath: string;
    onSelectPath: (path: string) => void;
    onRevertFile: (path: string) => void;
    onOpenFile: (path: string) => void;
    onCommitAll: () => void;
    onClose: () => void;
};

export default function DiffViewer({
    files,
    activePath,
    onSelectPath,
    onRevertFile,
    onOpenFile,
    onCommitAll,
    onClose,
}: DiffViewerProps) {
    const active = files.find(f => f.path === activePath) ?? files[0];
    const diff = useMemo(
        () => (active ? computeUnifiedDiff(active.isNew ? '' : active.original, active.modified) : null),
        [active]
    );

    if (!active || !diff) return null;

    return (
        <div className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="bg-zinc-900 border border-zinc-700 rounded-t-2xl sm:rounded-xl shadow-2xl w-full max-w-5xl h-[92dvh] sm:h-[85dvh] flex flex-col overflow-hidden pb-safe sm:pb-0">
                {/* Header */}
                <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-zinc-800 shrink-0">
                    <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-semibold text-white truncate">
                            Review Changes ({files.length})
                        </h3>
                        <p className="text-[11px] text-zinc-400 truncate font-mono">{active.path}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={onCommitAll}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white transition-colors"
                        >
                            <GitCommit className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Commit &amp; Push</span>
                            <span className="sm:hidden">Push</span>
                        </button>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close diff viewer"
                            className="p-2 -mr-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
                        >
                            <X className="h-5 w-5" />
                        </button>
                    </div>
                </div>

                {/* File selector pills */}
                <div className="flex items-center gap-1.5 px-3 py-2 border-b border-zinc-800 bg-zinc-950/60 overflow-x-auto scrollbar-none shrink-0">
                    {files.map(file => {
                        const selected = file.path === active.path;
                        return (
                            <button
                                key={file.path}
                                type="button"
                                onClick={() => onSelectPath(file.path)}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono shrink-0 border transition-colors ${
                                    selected
                                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                                        : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                                }`}
                            >
                                {file.isNew
                                    ? <FilePlus className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                                    : <FileEdit className="h-3.5 w-3.5 text-amber-400 shrink-0" />}
                                <span className="max-w-[160px] truncate">{file.path.split('/').pop()}</span>
                            </button>
                        );
                    })}
                </div>

                {/* Active file bar */}
                <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-zinc-800 bg-zinc-900/70 shrink-0">
                    <div className="flex items-center gap-2 text-[11px] font-mono">
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">+{diff.added}</span>
                        <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-300">-{diff.removed}</span>
                        {active.isNew && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">new file</span>
                        )}
                    </div>
                    <div className="flex items-center gap-1.5">
                        <button
                            type="button"
                            onClick={() => { onOpenFile(active.path); onClose(); }}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 transition-colors"
                        >
                            Edit
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                if (window.confirm(`Revert all uncommitted changes to "${active.path}"?`)) {
                                    onRevertFile(active.path);
                                }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/25 transition-colors"
                        >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Revert</span>
                        </button>
                    </div>
                </div>

                {/* Unified diff body */}
                <div className="flex-1 overflow-auto touch-scroll bg-zinc-950 font-mono text-xs leading-relaxed">
                    {diff.lines.length === 0 ? (
                        <div className="p-8 text-center text-zinc-500 text-sm font-sans">No text differences detected.</div>
                    ) : (
                        <table className="w-full border-collapse min-w-max">
                            <tbody>
                                {diff.lines.map((line, i) => (
                                    <tr
                                        key={i}
                                        className={
                                            line.type === 'add' ? 'bg-emerald-500/10 text-emerald-100'
                                                : line.type === 'remove' ? 'bg-red-500/10 text-red-200'
                                                : 'text-zinc-400'
                                        }
                                    >
                                        <td className="w-10 px-2 py-0.5 text-right select-none text-zinc-600 border-r border-zinc-800/70">
                                            {line.oldNum ?? ''}
                                        </td>
                                        <td className="w-10 px-2 py-0.5 text-right select-none text-zinc-600 border-r border-zinc-800/70">
                                            {line.newNum ?? ''}
                                        </td>
                                        <td className="w-5 pl-2 select-none font-bold">
                                            {line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' '}
                                        </td>
                                        <td className="pr-4 py-0.5 whitespace-pre">{line.text || ' '}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>
            </div>
        </div>
    );
}
