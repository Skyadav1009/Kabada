import React, { useEffect, useRef } from 'react';
import { EditorState, Compartment } from '@codemirror/state';
import {
    EditorView,
    keymap,
    lineNumbers,
    highlightActiveLine,
    highlightActiveLineGutter,
    drawSelection,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { indentOnInput, bracketMatching, foldGutter, foldKeymap } from '@codemirror/language';
import { oneDark } from '@codemirror/theme-one-dark';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { python } from '@codemirror/lang-python';
import { markdown } from '@codemirror/lang-markdown';

type CodeEditorProps = {
    value: string;
    filename: string;
    readOnly: boolean;
    wordWrap: boolean;
    onChange?: (value: string) => void;
    onSave?: () => void;
};

function getLanguageExtension(filename: string) {
    const ext = filename.split('.').pop()?.toLowerCase() || '';
    switch (ext) {
        case 'js':
        case 'mjs':
        case 'cjs':
            return javascript();
        case 'jsx':
            return javascript({ jsx: true });
        case 'ts':
        case 'mts':
        case 'cts':
            return javascript({ typescript: true });
        case 'tsx':
            return javascript({ jsx: true, typescript: true });
        case 'json':
        case 'eslintrc':
        case 'prettierrc':
            return json();
        case 'html':
        case 'htm':
        case 'svg':
        case 'xml':
            return html();
        case 'css':
        case 'scss':
        case 'less':
            return css();
        case 'py':
            return python();
        case 'md':
        case 'mdx':
            return markdown();
        default:
            return [];
    }
}

const codeDockTheme = EditorView.theme({
    '&': {
        height: '100%',
        backgroundColor: '#09090b',
        color: '#e4e4e7',
        fontSize: '14px',
        fontFamily: '"Cascadia Code", "Fira Code", "JetBrains Mono", Menlo, Monaco, monospace',
    },
    '@media (max-width: 767px)': {
        '&': {
            fontSize: '15px',
        },
        '.cm-content': {
            fontSize: '16px', // Prevents iOS Safari auto-zoom on tap
        },
    },
    '.cm-scroller': {
        overflow: 'auto',
        WebkitOverflowScrolling: 'touch',
        fontFamily: 'inherit',
        lineHeight: '1.6',
    },
    '.cm-gutters': {
        backgroundColor: '#09090b',
        color: '#52525b',
        borderRight: '1px solid rgba(39, 39, 42, 0.7)',
        minWidth: '40px',
    },
    '.cm-activeLine': {
        backgroundColor: 'rgba(39, 39, 42, 0.35)',
    },
    '.cm-activeLineGutter': {
        backgroundColor: 'rgba(39, 39, 42, 0.45)',
        color: '#f59e0b',
    },
    '.cm-cursor, .cm-dropCursor': {
        borderLeftColor: '#f59e0b',
        borderLeftWidth: '2px',
    },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
        backgroundColor: 'rgba(245, 158, 11, 0.25) !important',
    },
    '.cm-matchingBracket': {
        backgroundColor: 'rgba(245, 158, 11, 0.2)',
        outline: '1px solid rgba(245, 158, 11, 0.5)',
    },
    '.cm-foldGutter': {
        color: '#52525b',
    },
    '.cm-content': {
        padding: '8px 0 48px 0',
        caretColor: '#f59e0b',
    },
    '.cm-line': {
        padding: '0 12px 0 8px',
    },
    '.cm-panels': {
        backgroundColor: '#18181b',
        color: '#e4e4e7',
        borderColor: '#27272a',
    },
    '.cm-searchMatch': {
        backgroundColor: 'rgba(245, 158, 11, 0.3)',
    },
    '.cm-searchMatch.cm-searchMatch-selected': {
        backgroundColor: 'rgba(245, 158, 11, 0.55)',
    },
}, { dark: true });

export default function CodeEditor({ value, filename, readOnly, wordWrap, onChange, onSave }: CodeEditorProps) {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const viewRef = useRef<EditorView | null>(null);
    const onChangeRef = useRef(onChange);
    const onSaveRef = useRef(onSave);
    onChangeRef.current = onChange;
    onSaveRef.current = onSave;

    const readOnlyComp = useRef(new Compartment());
    const wrapComp = useRef(new Compartment());
    const langComp = useRef(new Compartment());
    const syncingRef = useRef(false);

    useEffect(() => {
        if (!hostRef.current) return;
        const saveBinding = keymap.of([
            {
                key: 'Mod-s',
                run: () => {
                    onSaveRef.current?.();
                    return true;
                },
            },
        ]);

        const state = EditorState.create({
            doc: value,
            extensions: [
                lineNumbers(),
                highlightActiveLineGutter(),
                highlightActiveLine(),
                drawSelection(),
                history(),
                foldGutter(),
                indentOnInput(),
                bracketMatching(),
                highlightSelectionMatches(),
                saveBinding,
                keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, ...foldKeymap, indentWithTab]),
                oneDark,
                codeDockTheme,
                EditorState.tabSize.of(2),
                readOnlyComp.current.of([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
                wrapComp.current.of(wordWrap ? EditorView.lineWrapping : []),
                langComp.current.of(getLanguageExtension(filename)),
                EditorView.updateListener.of((update) => {
                    if (update.docChanged && !syncingRef.current) {
                        onChangeRef.current?.(update.state.doc.toString());
                    }
                }),
            ],
        });

        const view = new EditorView({ state, parent: hostRef.current });
        viewRef.current = view;
        return () => {
            view.destroy();
            viewRef.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        const view = viewRef.current;
        if (!view) return;
        const current = view.state.doc.toString();
        if (current === value) return;
        syncingRef.current = true;
        view.dispatch({
            changes: { from: 0, to: current.length, insert: value },
        });
        syncingRef.current = false;
    }, [value]);

    useEffect(() => {
        viewRef.current?.dispatch({
            effects: readOnlyComp.current.reconfigure([
                EditorState.readOnly.of(readOnly),
                EditorView.editable.of(!readOnly),
            ]),
        });
    }, [readOnly]);

    useEffect(() => {
        viewRef.current?.dispatch({
            effects: wrapComp.current.reconfigure(wordWrap ? EditorView.lineWrapping : []),
        });
    }, [wordWrap]);

    useEffect(() => {
        viewRef.current?.dispatch({
            effects: langComp.current.reconfigure(getLanguageExtension(filename)),
        });
    }, [filename]);

    return <div ref={hostRef} className="h-full w-full overflow-hidden bg-zinc-950" />;
}
