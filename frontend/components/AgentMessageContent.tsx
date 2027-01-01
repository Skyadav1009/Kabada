import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

function CodeBlock({ language, code }: { language: string; code: string }) {
    const [copied, setCopied] = useState(false);

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1800);
        } catch { /* ignore clipboard errors */ }
    };

    return (
        <div className="my-2 rounded-xl overflow-hidden border border-slate-300/70 bg-slate-50 min-w-0">
            <div className="flex items-center justify-between px-3 py-1.5 bg-white border-b border-slate-200">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-600">
                    {language || 'code'}
                </span>
                <button
                    type="button"
                    onClick={copy}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-200 active:bg-slate-300 transition-colors"
                >
                    {copied ? <Check size={12} className="text-emerald-700" /> : <Copy size={12} />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
            </div>
            <pre className="p-3 overflow-x-auto touch-scroll text-[12px] font-mono leading-relaxed text-slate-800 whitespace-pre">
                {code}
            </pre>
        </div>
    );
}

function renderInline(text: string): React.ReactNode[] {
    const parts: React.ReactNode[] = [];
    const regex = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
    let last = 0;
    for (const match of text.matchAll(regex)) {
        const idx = match.index ?? 0;
        if (idx > last) parts.push(text.slice(last, idx));
        const token = match[0];
        if (token.startsWith('`')) {
            parts.push(
                <code key={idx} className="px-1.5 py-0.5 rounded bg-slate-50/90 border border-slate-300/60 text-blue-600 font-mono text-[12px] break-all">
                    {token.slice(1, -1)}
                </code>
            );
        } else {
            parts.push(<strong key={idx} className="font-semibold text-slate-900">{token.slice(2, -2)}</strong>);
        }
        last = idx + token.length;
    }
    if (last < text.length) parts.push(text.slice(last));
    return parts;
}

export default React.memo(function AgentMessageContent({ content }: { content: string }) {
    const segments: React.ReactNode[] = [];
    const fence = /```([\w+-]*)\n?([\s\S]*?)```/g;
    let last = 0;
    let blockIdx = 0;

    for (const match of content.matchAll(fence)) {
        const idx = match.index ?? 0;
        if (idx > last) {
            const textChunk = content.slice(last, idx);
            segments.push(
                <div key={`t-${blockIdx}`} className="whitespace-pre-wrap break-words leading-relaxed">
                    {renderInline(textChunk)}
                </div>
            );
        }
        segments.push(
            <CodeBlock key={`c-${blockIdx}`} language={match[1]} code={match[2].replace(/\n$/, '')} />
        );
        last = idx + match[0].length;
        blockIdx++;
    }

    if (last < content.length) {
        segments.push(
            <div key={`t-end`} className="whitespace-pre-wrap break-words leading-relaxed">
                {renderInline(content.slice(last))}
            </div>
        );
    }

    return <div className="space-y-1.5 min-w-0 text-[13.5px] sm:text-sm">{segments}</div>;
});
