import ChangePreview from './ChangePreview';
import TaskControls from './TaskControls';
import { runTask, safePath, type Settings, type Draft } from '../services/workspaceAgent';
import { restoreConnection, loadChat, saveChat, removeChat } from '../services/savedConnections';
import AgentConnections from './AgentConnections';
import { newConnection, ready, type Connection } from '../services/agentCatalog';
import { modelProfile, prepareChrome, requestStep } from '../services/agent';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Container, FileMeta, GitHubImportResult, AgentMessage, AgentFileChange, CloudSandboxInfo } from '../types';
import { getContainerById, getFileDownloadUrl, commitToGitHub, saveGitHubContainer, deleteContainer, runCloud, stopCloudSandbox } from '../services/storageService';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import {
    ChevronRight, ChevronDown, FileText, Folder, FolderOpen,
    Copy, Check, ExternalLink, GitBranch, Star, X, Menu,
    Code2, FileCode, FileJson, Image, File as FileIcon, Download,
    Share2, Play, Square, Terminal, Eye, GripHorizontal,
    RefreshCw, Loader2, AlertCircle, Edit3, Save, GitCommit,
    Key, MessageSquare, Bot, Send, Sparkles, FileEdit, FilePlus,
    Zap, Trash2, Lock
} from 'lucide-react';

// ─── Types ───────────────────────────────────────────────────────────

interface TreeNode {
    name: string;
    path: string;
    isDir: boolean;
    children: TreeNode[];
    file?: FileMeta;
}

interface GitHubSandboxProps {
    importResult: GitHubImportResult;
    onClose: () => void;
}

type BottomPanelTab = 'terminal' | 'preview';
type ContainerStatus = 'idle' | 'booting' | 'stopping' | 'error' | 'ready';

// ─── Helper functions ────────────────────────────────────────────────

function getFileIcon(filename: string) {
    const ext = filename.split('.').pop()?.toLowerCase() || '';
    const iconMap: Record<string, React.ReactNode> = {
        js: <FileCode className="h-4 w-4 text-yellow-400" />,
        jsx: <FileCode className="h-4 w-4 text-yellow-400" />,
        ts: <FileCode className="h-4 w-4 text-blue-400" />,
        tsx: <FileCode className="h-4 w-4 text-blue-400" />,
        json: <FileJson className="h-4 w-4 text-yellow-300" />,
        md: <FileText className="h-4 w-4 text-gray-400" />,
        css: <Code2 className="h-4 w-4 text-purple-400" />,
        scss: <Code2 className="h-4 w-4 text-pink-400" />,
        html: <Code2 className="h-4 w-4 text-orange-400" />,
        svg: <Image className="h-4 w-4 text-green-400" />,
        png: <Image className="h-4 w-4 text-green-400" />,
        jpg: <Image className="h-4 w-4 text-green-400" />,
        jpeg: <Image className="h-4 w-4 text-green-400" />,
        gif: <Image className="h-4 w-4 text-green-400" />,
        py: <FileCode className="h-4 w-4 text-green-500" />,
        go: <FileCode className="h-4 w-4 text-cyan-400" />,
        rs: <FileCode className="h-4 w-4 text-orange-500" />,
        java: <FileCode className="h-4 w-4 text-red-400" />,
    };
    return iconMap[ext] || <FileIcon className="h-4 w-4 text-zinc-500" />;
}

function getLanguageFromFilename(filename: string): string {
    const ext = filename.split('.').pop()?.toLowerCase() || '';
    const langMap: Record<string, string> = {
        js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
        ts: 'typescript', tsx: 'typescript',
        json: 'json', html: 'html', htm: 'html',
        css: 'css', scss: 'scss', less: 'less',
        md: 'markdown', mdx: 'markdown',
        py: 'python', rb: 'ruby', go: 'go', rs: 'rust',
        java: 'java', c: 'c', cpp: 'c++', h: 'c',
        xml: 'xml', svg: 'xml', yaml: 'yaml', yml: 'yaml',
        toml: 'toml', sh: 'bash', bash: 'bash',
        sql: 'sql', graphql: 'graphql', gql: 'graphql',
        dockerfile: 'dockerfile',
    };
    const fullNameMap: Record<string, string> = {
        'dockerfile': 'dockerfile', 'makefile': 'makefile',
        '.gitignore': 'text', '.env': 'text', '.env.example': 'text',
        '.eslintrc': 'json', '.prettierrc': 'json',
    };
    return fullNameMap[filename.toLowerCase()] || langMap[ext] || 'text';
}

function isTextFile(filename: string): boolean {
    const ext = filename.split('.').pop()?.toLowerCase() || '';
    const textExts = new Set([
        'js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'mts', 'cts', 'vue', 'svelte', 'astro',
        'dart', 'kt', 'swift', 'php', 'gradle', 'cs', 'lua', 'ex', 'exs', 'r',
        'tf', 'prisma', 'proto', 'properties', 'sass', 'styl',
        'json', 'html', 'htm', 'css', 'scss', 'less',
        'md', 'mdx', 'txt', 'xml', 'svg', 'yaml', 'yml', 'toml',
        'py', 'rb', 'go', 'rs', 'java', 'c', 'cpp', 'h',
        'sh', 'bash', 'sql', 'graphql', 'gql',
        'env', 'gitignore', 'editorconfig', 'prettierrc', 'eslintrc',
        'lock', 'log', 'csv', 'ini', 'cfg', 'conf',
    ]);
    const textFullNames = new Set([
        'dockerfile', 'makefile', 'license', 'readme', 'changelog',
        '.gitignore', '.env', '.env.example', '.babelrc', '.prettierrc',
    ]);
    return textExts.has(ext) || textFullNames.has(filename.toLowerCase());
}

function buildFileTree(files: FileMeta[]): TreeNode[] {
    const root: TreeNode[] = [];
    const dirMap = new Map<string, TreeNode>();

    const sorted = [...files].sort((a, b) => {
        const pathA = a.relativePath || a.name;
        const pathB = b.relativePath || b.name;
        return pathA.localeCompare(pathB);
    });

    for (const file of sorted) {
        const fullPath = file.relativePath || file.name;
        const parts = fullPath.split('/').filter(Boolean);
        let currentLevel = root;

        for (let i = 0; i < parts.length - 1; i++) {
            const dirPath = parts.slice(0, i + 1).join('/');
            let dirNode = dirMap.get(dirPath);

            if (!dirNode) {
                dirNode = {
                    name: parts[i],
                    path: dirPath,
                    isDir: true,
                    children: [],
                };
                dirMap.set(dirPath, dirNode);
                currentLevel.push(dirNode);
            }
            currentLevel = dirNode.children;
        }

        const fileName = parts[parts.length - 1];
        currentLevel.push({
            name: fileName,
            path: fullPath,
            isDir: false,
            children: [],
            file,
        });
    }

    function sortTree(nodes: TreeNode[]): TreeNode[] {
        nodes.sort((a, b) => {
            if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
            return a.name.localeCompare(b.name);
        });
        nodes.forEach(n => { if (n.isDir) sortTree(n.children); });
        return nodes;
    }

    return sortTree(root);
}

function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// ─── Simple syntax highlighting ──────────────────────────────────────

function highlightCode(code: string, language: string): string {
    const jsKeywords = /\b(const|let|var|function|return|if|else|for|while|class|import|export|from|default|new|this|async|await|try|catch|throw|typeof|instanceof|null|undefined|true|false|switch|case|break|continue|do|yield|of|in)\b/g;
    const pyKeywords = /\b(def|class|return|if|elif|else|for|while|import|from|as|try|except|raise|with|yield|lambda|None|True|False|and|or|not|in|is|pass|break|continue|global|nonlocal)\b/g;

    let escaped = code
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    if (['javascript', 'typescript'].includes(language)) {
        escaped = escaped.replace(/(["'`])(?:(?!\1|\\).|\\.)*\1/g, '<span style="color:#a5d6a7">$&</span>');
        escaped = escaped.replace(/(\/\/.*$)/gm, '<span style="color:#6a737d">$&</span>');
        escaped = escaped.replace(jsKeywords, '<span style="color:#c792ea">$&</span>');
        escaped = escaped.replace(/\b(\d+\.?\d*)\b/g, '<span style="color:#f78c6c">$&</span>');
    } else if (language === 'python') {
        escaped = escaped.replace(/(["'])(?:(?!\1|\\).|\\.)*\1/g, '<span style="color:#a5d6a7">$&</span>');
        escaped = escaped.replace(/(#.*$)/gm, '<span style="color:#6a737d">$&</span>');
        escaped = escaped.replace(pyKeywords, '<span style="color:#c792ea">$&</span>');
        escaped = escaped.replace(/\b(\d+\.?\d*)\b/g, '<span style="color:#f78c6c">$&</span>');
    } else if (language === 'json') {
        escaped = escaped.replace(/("(?:[^"\\]|\\.)*")\s*:/g, '<span style="color:#82aaff">$1</span>:');
        escaped = escaped.replace(/:\s*("(?:[^"\\]|\\.)*")/g, ': <span style="color:#a5d6a7">$1</span>');
        escaped = escaped.replace(/\b(true|false|null)\b/g, '<span style="color:#c792ea">$&</span>');
        escaped = escaped.replace(/\b(\d+\.?\d*)\b/g, '<span style="color:#f78c6c">$&</span>');
    } else if (['html', 'xml', 'svg'].includes(language)) {
        escaped = escaped.replace(/(&lt;\/?[a-zA-Z][a-zA-Z0-9-]*)/g, '<span style="color:#f07178">$&</span>');
        escaped = escaped.replace(/([a-zA-Z-]+)=/g, '<span style="color:#ffcb6b">$1</span>=');
    } else if (language === 'css' || language === 'scss') {
        escaped = escaped.replace(/([.#][a-zA-Z_-][\w-]*)/g, '<span style="color:#ffcb6b">$&</span>');
        escaped = escaped.replace(/([\w-]+)\s*:/g, '<span style="color:#82aaff">$1</span>:');
    }

    return escaped;
}

// ─── TreeItem Component ──────────────────────────────────────────────

const TreeItem: React.FC<{
    node: TreeNode;
    depth: number;
    selectedPath: string | null;
    expandedDirs: Set<string>;
    onToggleDir: (path: string) => void;
    onSelectFile: (node: TreeNode) => void;
}> = ({ node, depth, selectedPath, expandedDirs, onToggleDir, onSelectFile }) => {
    const isExpanded = expandedDirs.has(node.path);
    const isSelected = selectedPath === node.path;

    const handleClick = () => {
        if (node.isDir) {
            onToggleDir(node.path);
        } else {
            onSelectFile(node);
        }
    };

    return (
        <>
            <div
                onClick={handleClick}
                className={`flex items-center gap-1.5 px-2 py-1 cursor-pointer text-sm transition-colors hover:bg-zinc-700/50 ${isSelected ? 'bg-amber-500/15 text-amber-300' : 'text-zinc-300'
                    }`}
                style={{ paddingLeft: `${depth * 16 + 8}px` }}
            >
                {node.isDir ? (
                    <>
                        {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5 text-zinc-500 flex-shrink-0" />
                        ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-zinc-500 flex-shrink-0" />
                        )}
                        {isExpanded ? (
                            <FolderOpen className="h-4 w-4 text-amber-500 flex-shrink-0" />
                        ) : (
                            <Folder className="h-4 w-4 text-amber-500 flex-shrink-0" />
                        )}
                    </>
                ) : (
                    <>
                        <span className="w-3.5 flex-shrink-0" />
                        {getFileIcon(node.name)}
                    </>
                )}
                <span className="truncate">{node.name}</span>
            </div>
            {node.isDir && isExpanded && (
                <div>
                    {node.children.map((child) => (
                        <TreeItem
                            key={child.path}
                            node={child}
                            depth={depth + 1}
                            selectedPath={selectedPath}
                            expandedDirs={expandedDirs}
                            onToggleDir={onToggleDir}
                            onSelectFile={onSelectFile}
                        />
                    ))}
                </div>
            )}
        </>
    );
};

// ─── Main Component ──────────────────────────────────────────────────

const GitHubSandbox: React.FC<GitHubSandboxProps> = ({ importResult, onClose }) => {
    const [container, setContainer] = useState<Container | null>(null);
    const [loading, setLoading] = useState(true);
    const [selectedFile, setSelectedFile] = useState<TreeNode | null>(null);
    const [fileContent, setFileContent] = useState<string>('');
    const [fileLoading, setFileLoading] = useState(false);
    const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set());
    const [copied, setCopied] = useState(false);
    const [showSidebar, setShowSidebar] = useState(false);
    const [error, setError] = useState<string>('');

    // Edit & Push state
    const [isEditing, setIsEditing] = useState(false);
    const [editedContent, setEditedContent] = useState<string>('');
    const [modifiedFiles, setModifiedFiles] = useState<Set<string>>(new Set());
    const [showCommitModal, setShowCommitModal] = useState(false);
    const [commitMessage, setCommitMessage] = useState('');
    const [commitPath, setCommitPath] = useState('');
    const [githubToken, setGithubToken] = useState('');
    const [isCommitting, setIsCommitting] = useState(false);
    const [commitError, setCommitError] = useState('');
    const [commitSuccess, setCommitSuccess] = useState('');
    const editorRef = useRef<HTMLTextAreaElement | null>(null);

    // AI Agent state
    const [agentMessages, setAgentMessages] = useState<AgentMessage[]>([]);
    const [agentInput, setAgentInput] = useState('');
    const [agentLoading, setAgentLoading] = useState(false);
    const [connection, setConnection] = useState<Connection>(() => ({ ...newConnection('shared'), restoring: true }));
    useEffect(() => {
        let cancelled = false;
        restoreConnection().catch(() => undefined).then(saved => {
            if (!cancelled) setConnection({ ...(saved ?? newConnection('shared')), restoring: false });
        });
        return () => { cancelled = true; };
    }, []);
    const [settings, setSettings] = useState<Settings>({
        mode: 'agent', steps: 24, output: 16384, reasoning: 'auto', checks: true, context: true,
    });
    const [activity, setActivity] = useState<string[]>([]);
    const [rememberChat, setRememberChat] = useState(false);
    const [chatLoading, setChatLoading] = useState(true);
    const [memoryError, setMemoryError] = useState('');
    const chatId = JSON.stringify([importResult.containerId, connection.id, connection.model, settings.context]);
    const saveQueue = useRef(Promise.resolve());
    useEffect(() => {
        let cancelled = false;
        setAgentMessages([]);
        setRememberChat(false);
        setMemoryError('');
        setChatLoading(true);
        saveQueue.current.then(() => loadChat(chatId)).then(saved => {
            if (saved && !cancelled) {
                setAgentMessages(saved);
                setRememberChat(true);
            }
        }).catch(() => {
            if (!cancelled) setMemoryError('Chat memory unavailable.');
        }).finally(() => { if (!cancelled) setChatLoading(false); });
        return () => { cancelled = true; };
    }, [chatId]);
    const persistChat = (messages?: AgentMessage[]) => {
        setMemoryError('');
        saveQueue.current = saveQueue.current.then(() => messages ? saveChat(chatId, messages) : removeChat(chatId))
            .catch(() => setMemoryError('Chat storage failed. Check browser storage permissions.'));
    };
    const undoPoint = useRef<{ drafts: Map<string, string>; files: FileMeta[]; modified: Set<string>; version: number } | null>(null);
    const version = useRef(0);
    const [undoAvailable, setUndoAvailable] = useState(false);
    const invalidateUndo = () => {
        version.current++;
        undoPoint.current = null;
        setUndoAvailable(false);
    };
    const [agentStatus, setAgentStatus] = useState('');
    const activeRequest = useRef<AbortController | null>(null);
    const drafts = useRef(new Map<string, string>());
    const pushed = useRef(new Map<string, string>());
    const [createdFiles, setCreatedFiles] = useState<FileMeta[]>([]);
    useEffect(() => () => activeRequest.current?.abort(), []);
    const agentChatRef = useRef<HTMLDivElement | null>(null);

    const agentFileCache = useRef<Map<string, string>>(new Map());

    // Bottom panel state
    const [bottomPanel, setBottomPanel] = useState<BottomPanelTab | null>(null);
    const [panelHeight, setPanelHeight] = useState(40); // percentage
    const [isResizing, setIsResizing] = useState(false);

    // Right Agent panel state
    const [showAgentPanel, setShowAgentPanel] = useState(false);
    const agentPanelWidth = 380;

    const [containerStatus, setContainerStatus] = useState<ContainerStatus>('idle');
    const [statusMessage, setStatusMessage] = useState('');
    const [previewUrl, setPreviewUrl] = useState<string>('');
    const [hasPackageJson, setHasPackageJson] = useState(false);

    // Cloud Sandbox state
    const cloud = useRef<CloudSandboxInfo | null>(null);

    // Save/Delete Container state
    const [showSaveModal, setShowSaveModal] = useState(false);
    const [showDeleteModal, setShowDeleteModal] = useState(false);
    const [savePassword, setSavePassword] = useState('');
    const [deletePassword, setDeletePassword] = useState('');
    const [isSaving, setIsSaving] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [isTemporary, setIsTemporary] = useState(importResult.isTemporary ?? true);
    const [saveError, setSaveError] = useState('');
    const [deleteError, setDeleteError] = useState('');

    // Refs
    const terminalRef = useRef<XTerm | null>(null);
    const fitAddonRef = useRef<FitAddon | null>(null);
    const terminalContainerRef = useRef<HTMLDivElement | null>(null);
    const iframeRef = useRef<HTMLIFrameElement | null>(null);
    const mainContentRef = useRef<HTMLDivElement | null>(null);

    // Check if repo has package.json
    useEffect(() => {
        if (!container?.files) return;
        const hasPkg = container.files.some(f => {
            const path = (f.relativePath || f.name).toLowerCase();
            return path === 'package.json' || path.endsWith('/package.json');
        });
        setHasPackageJson(hasPkg);
    }, [container?.files, createdFiles]);

    // Load container data
    useEffect(() => {
        const loadContainer = async () => {
            try {
                const data = await getContainerById(importResult.containerId);
                if (data) {
                    setContainer(data);
                    const firstLevelDirs = new Set<string>();

                    data.files.forEach(f => {
                        const path = f.relativePath || f.name;
                        const firstDir = path.split('/')[0];
                        if (path.includes('/')) {
                            firstLevelDirs.add(firstDir);
                        }
                    });
                    setExpandedDirs(firstLevelDirs);
                } else {
                    setError('Failed to load sandbox');
                }
            } catch (err) {
                setError('Failed to load sandbox');
            } finally {
                setLoading(false);
            }
        };
        loadContainer();
    }, [importResult.containerId]);

    // Build file tree
    const fileTree = useMemo(() => {
        if (!container?.files) return [];
        return buildFileTree([...container.files, ...createdFiles]);
    }, [container?.files]);

    // Auto-select README if it exists
    useEffect(() => {
        if (!container?.files || selectedFile) return;
        const readme = container.files.find(f => {
            const name = (f.relativePath || f.name).toLowerCase();
            return name === 'readme.md' || name.endsWith('/readme.md');
        });
        if (readme) {
            const readmePath = readme.relativePath || readme.name;
            setSelectedFile({
                name: readme.name.includes('/') ? readme.name.split('/').pop()! : readme.name,
                path: readmePath,
                isDir: false,
                children: [],
                file: readme,
            });
        }
    }, [container?.files, selectedFile]);

    // Fetch file content when a file is selected
    useEffect(() => {
        if (!selectedFile || !container) return;
        const { path, file } = selectedFile;
        const draft = drafts.current.get(path);
        setIsEditing(draft !== undefined);
        setEditedContent(draft ?? '');
        setFileContent('');
        setFileLoading(false);
        if (pushed.current.has(path)) {
            setFileContent(pushed.current.get(path)!);
            return;
        }
        if (!file || file.id.startsWith('draft:')) return;
        if (!isTextFile(selectedFile.name)) {
            setFileContent('__BINARY__');
            return;
        }
        let cancelled = false;
        setFileLoading(true);
        fetch(getFileDownloadUrl(container.id, file.id))
            .then(response => {
                if (!response.ok) throw new Error('Failed to fetch');
                return response.text();
            })
            .then(text => {
                if (!cancelled) setFileContent(text);
            })
            .catch(() => { if (!cancelled) setFileContent('// Error loading file content'); })
            .finally(() => { if (!cancelled) setFileLoading(false); });
        return () => { cancelled = true; };
    }, [selectedFile, container]);

    // ─── Terminal setup ──────────────────────────────────────────────

    useEffect(() => {
        if (bottomPanel !== 'terminal' || !terminalContainerRef.current) return;
        if (terminalRef.current) {
            // Terminal already exists, just fit it
            setTimeout(() => fitAddonRef.current?.fit(), 50);
            return;
        }

        const term = new XTerm({
            theme: {
                background: '#09090b',
                foreground: '#d4d4d8',
                cursor: '#f59e0b',
                cursorAccent: '#09090b',
                selectionBackground: '#f59e0b33',
                black: '#09090b',
                red: '#ef4444',
                green: '#22c55e',
                yellow: '#f59e0b',
                blue: '#3b82f6',
                magenta: '#a855f7',
                cyan: '#06b6d4',
                white: '#d4d4d8',
                brightBlack: '#52525b',
                brightRed: '#f87171',
                brightGreen: '#4ade80',
                brightYellow: '#fbbf24',
                brightBlue: '#60a5fa',
                brightMagenta: '#c084fc',
                brightCyan: '#22d3ee',
                brightWhite: '#fafafa',
            },
            fontFamily: '"Cascadia Code", "Fira Code", "JetBrains Mono", Menlo, Monaco, "Courier New", monospace',
            fontSize: 13,
            lineHeight: 1.4,
            cursorBlink: true,
            cursorStyle: 'bar',
            scrollback: 5000,
        });

        const fitAddon = new FitAddon();
        term.loadAddon(fitAddon);
        term.open(terminalContainerRef.current);

        setTimeout(() => fitAddon.fit(), 50);

        terminalRef.current = term;
        fitAddonRef.current = fitAddon;

        if (containerStatus === 'idle') {
            // Show welcome message
            term.writeln('\x1b[1;33m  ╔═══════════════════════════════════════╗\x1b[0m');
            term.writeln('\x1b[1;33m  ║\x1b[0m   \x1b[1;37mKabada Sandbox Terminal\x1b[0m              \x1b[1;33m║\x1b[0m');
            term.writeln('\x1b[1;33m  ╚═══════════════════════════════════════╝\x1b[0m');
            term.writeln('');
            term.writeln('  \x1b[90mClick \x1b[1;32m▶ Run\x1b[0m\x1b[90m to boot the development environment.\x1b[0m');
            term.writeln('  \x1b[90mThis will install dependencies and start the dev server.\x1b[0m');
            term.writeln('');
        }

        return () => {
            // Don't dispose terminal on tab switch, only on unmount
        };
    }, [bottomPanel, containerStatus]);

    // Resize terminal on panel height change
    useEffect(() => {
        if (bottomPanel === 'terminal' && fitAddonRef.current) {
            setTimeout(() => fitAddonRef.current?.fit(), 100);
        }
    }, [panelHeight, bottomPanel]);

    // Window resize handler
    useEffect(() => {
        const handleResize = () => {
            if (fitAddonRef.current && bottomPanel === 'terminal') {
                fitAddonRef.current.fit();
            }
        };
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, [bottomPanel]);

    // Cleanup on unmount
    useEffect(() => {
        return () => {
            terminalRef.current?.dispose();
        };
    }, []);

    // ─── Cloud Sandbox (E2B) flow ────────────────────────────────────

    const overlay = () => Array.from(new Map([...pushed.current, ...drafts.current]))
        .filter(([path]) => safePath(path)).map(([path, content]) => ({ path, content }));

    const resetCloud = () => {
        cloud.current = null;
        setContainerStatus('idle');
        setStatusMessage('');
        setPreviewUrl('');
    };

    const syncCloud = async (preview: boolean, signal?: AbortSignal, command?: string, directory?: string) => {
        const files = overlay();
        signal?.throwIfAborted();
        if (!cloud.current) {
            setContainerStatus('booting');
            setStatusMessage('Creating isolated cloud workspace…');
            const result = await runCloud(importResult.repoInfo, undefined, files, preview, signal);
            cloud.current = result;
            setContainerStatus('ready');
            setPreviewUrl(result.url);
            if (!command) return result;
        }
        try {
            const result = await runCloud(importResult.repoInfo, cloud.current.key, files, preview, signal, command, directory);
            cloud.current = result;
            setPreviewUrl(result.url);
            if (preview && iframeRef.current && result.url) iframeRef.current.src = result.url;
            return result;
        } catch (error) {
            if (signal?.aborted || (error instanceof Error && error.message.includes('session expired'))) resetCloud();
            throw error;
        }
    };

    const startCloudSandboxFlow = async () => {
        if (agentLoading || !['idle', 'ready'].includes(containerStatus)) return;
        setBottomPanel('terminal');
        terminalRef.current?.writeln('Starting preview with current drafts…');
        try {
            const result = await syncCloud(true);
            setStatusMessage('Cloud preview running');
            setBottomPanel('preview');
            terminalRef.current?.writeln('Preview: ' + result.url);
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Failed to start cloud sandbox';
            setContainerStatus(cloud.current ? 'ready' : 'error');
            setStatusMessage(message);
            terminalRef.current?.writeln(message);
        }
    };

    const stopCloudSandboxFlow = async () => {
        if (!cloud.current || agentLoading) return;
        setContainerStatus('stopping');
        try {
            await stopCloudSandbox(cloud.current.key);
            resetCloud();
            terminalRef.current?.writeln('Cloud workspace stopped.');
        } catch (error) {
            if (error instanceof Error && error.message.includes('session expired')) resetCloud();
            else {
                setContainerStatus('ready');
                terminalRef.current?.writeln('Unable to stop sandbox. Please retry.');
            }
        }
    };

    const handleToggleDir = useCallback((path: string) => {
        setExpandedDirs(prev => {
            const next = new Set(prev);
            if (next.has(path)) {
                next.delete(path);
            } else {
                next.add(path);
            }
            return next;
        });
    }, []);

    const handleSelectFile = useCallback((node: TreeNode) => {
        if (node.path === selectedFile?.path) {
            setShowSidebar(false);
            return;
        }
        if (isEditing && selectedFile && modifiedFiles.has(selectedFile.path)) {
            drafts.current.set(selectedFile.path, editedContent);
        }
        setIsEditing(false);
        setSelectedFile(node);
        if (window.innerWidth < 768) {
            setShowSidebar(false);
        }
    }, [isEditing, selectedFile, modifiedFiles, editedContent]);

    // ─── Edit & Push handlers ────────────────────────────────────────

    const handleToggleEdit = useCallback(() => {
        if (activeRequest.current) return;
        if (!isEditing) {
            // Enter edit mode
            setEditedContent(fileContent);
            setIsEditing(true);
            setTimeout(() => editorRef.current?.focus(), 50);
        } else {
            // Exit edit mode
            if (selectedFile && modifiedFiles.has(selectedFile.path)) {
                const confirm = window.confirm('Discard unsaved changes?');
                if (!confirm) return;
                invalidateUndo();
                drafts.current.delete(selectedFile.path);
                if (!pushed.current.has(selectedFile.path) && selectedFile.file?.id.startsWith('draft:')) {
                    setCreatedFiles(prev => prev.filter(file => file.relativePath !== selectedFile.path));
                    setSelectedFile(null);
                }
                // Revert: remove from modified set
                setModifiedFiles(prev => {
                    const next = new Set(prev);
                    next.delete(selectedFile.path);
                    return next;
                });
            }
            setIsEditing(false);
        }
    }, [isEditing, fileContent, selectedFile, modifiedFiles]);

    const handleEditorChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
        const newContent = e.target.value;
        setEditedContent(newContent);
        if (selectedFile) {
            invalidateUndo();
            if (newContent === fileContent) drafts.current.delete(selectedFile.path);
            else drafts.current.set(selectedFile.path, newContent);
            if (newContent !== fileContent) {
                setModifiedFiles(prev => {
                    const next = new Set(prev);
                    next.add(selectedFile.path);
                    return next;
                });
            } else {
                setModifiedFiles(prev => {
                    const next = new Set(prev);
                    next.delete(selectedFile.path);
                    return next;
                });
            }
        }
    }, [selectedFile, fileContent]);

    const handleOpenCommitModal = useCallback(() => {
        if (activeRequest.current || !modifiedFiles.size) return;
        const path = selectedFile && modifiedFiles.has(selectedFile.path) ? selectedFile.path : [...modifiedFiles][0];
        setCommitPath(path);
        setCommitMessage('Update ' + path);
        setCommitError('');
        setCommitSuccess('');
        setShowCommitModal(true);
    }, [selectedFile, modifiedFiles]);

    const handleCommit = async () => {
        const content = drafts.current.get(commitPath);
        if (content === undefined || !modifiedFiles.has(commitPath) || !commitMessage.trim() || !githubToken.trim() || isCommitting) return;
        setIsCommitting(true);
        setCommitError('');
        setCommitSuccess('');
        try {
            const { owner, repo, branch } = importResult.repoInfo;
            const result = await commitToGitHub(owner, repo, branch, commitPath, content, commitMessage.trim(), githubToken.trim());
            if (result.success) {
                invalidateUndo();
                drafts.current.delete(commitPath);
                pushed.current.set(commitPath, content);
                agentFileCache.current.set(commitPath, content);
                if (selectedFile?.path === commitPath) setFileContent(content);
                const remaining = new Set(modifiedFiles);
                remaining.delete(commitPath);
                setModifiedFiles(remaining);
                setCommitSuccess('Committed ' + commitPath + ' · ' + result.commitSha.substring(0, 7));
                if (remaining.size) {
                    const next = [...remaining][0];
                    setCommitPath(next);
                    setCommitMessage('Update ' + next);
                } else {
                    setCommitPath('');
                    setTimeout(() => setShowCommitModal(false), 1500);
                }
            }
        } catch (err) {
            setCommitError(err instanceof Error ? err.message : 'Failed to commit');
        } finally {
            setIsCommitting(false);
        }
    };

    const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (activeRequest.current) return;
        // Handle Tab key for indentation
        if (e.key === 'Tab') {
            e.preventDefault();
            const textarea = e.currentTarget;
            const start = textarea.selectionStart;
            const end = textarea.selectionEnd;
            const value = textarea.value;
            const newValue = value.substring(0, start) + '  ' + value.substring(end);
            invalidateUndo();
            if (selectedFile) drafts.current.set(selectedFile.path, newValue);
            setEditedContent(newValue);
            // Restore cursor position
            setTimeout(() => {
                textarea.selectionStart = textarea.selectionEnd = start + 2;
            }, 0);
            // Mark as modified
            if (selectedFile && newValue !== fileContent) {
                setModifiedFiles(prev => new Set(prev).add(selectedFile.path));
            }
        }
        // Ctrl+S to open commit modal
        if ((e.ctrlKey || e.metaKey) && e.key === 's') {
            e.preventDefault();
            if (selectedFile && modifiedFiles.has(selectedFile.path)) {
                handleOpenCommitModal();
            }
        }
    }, [selectedFile, fileContent, modifiedFiles, handleOpenCommitModal]);

    // ─── AI Agent handlers ──────────────────────────────────────────

    const handleSendAgentMessage = async () => {
        const message = agentInput.trim();
        if (!container || !message || activeRequest.current || !ready(connection) || chatLoading ||
            containerStatus === 'booting' || containerStatus === 'stopping') return;
        const request = new AbortController();
        activeRequest.current = request;
        const { signal } = request;
        const log: string[] = [];
        const report = (line: string) => {
            log.push(line);
            setActivity([...log]);
            setAgentStatus(line);
        };
        const pending = new Map<string, Draft>();
        const entries = [...container.files, ...createdFiles];
        const byPath = new Map(entries.map(file => [file.relativePath || file.name, file]));
        const existing = new Map(drafts.current);
        const prior = { drafts: existing, files: createdFiles, modified: modifiedFiles, version: version.current };
        const history: AgentMessage[] = [...agentMessages, { role: 'user', content: message }];
        setAgentInput('');
        setAgentLoading(true);
        setAgentMessages(history);
        setActivity([]);
        setAgentStatus('Preparing workspace…');
        let cloudFailure = '';
        let reply = '';
        const read = async (path: string) => {
            const cached = existing.get(path) ?? pushed.current.get(path) ?? agentFileCache.current.get(path);
            if (cached !== undefined) return cached;
            const file = byPath.get(path);
            if (!file || !isTextFile(file.name) || file.size > 1500000) throw new Error('Not a supported source file.');
            const response = await fetch(getFileDownloadUrl(container.id, file.id), { signal });
            if (!response.ok) throw new Error('Could not read ' + path);
            const text = await response.text();
            if (text.includes('\0')) throw new Error('Binary file.');
            agentFileCache.current.set(path, text);
            return text;
        };
        const staged = (draft: Draft) => {
            const { path, content } = draft;
            const name = path.split('/').pop()!;
            if (!isTextFile(name)) throw new Error('Unsupported source file type.');
            if (draft.action === 'create' && !pending.has(path)) {
                const created = { id: 'draft:' + path, name, relativePath: path, type: 'text/plain', size: content.length, createdAt: Date.now() };
                setCreatedFiles(prev => [...prev, created]);
            }
            pending.set(path, draft);
            drafts.current.set(path, content);
            setModifiedFiles(prev => new Set(prev).add(path));
            setSelectedFile(prev => prev?.path === path ? { ...prev } : prev);
        };
        try {
            if (connection.id === 'chrome') await prepareChrome(signal);
            const result = await runTask({
                ...modelProfile(connection), settings, signal, message,
                repo: importResult.repoInfo.owner + '/' + importResult.repoInfo.repo + '@' + importResult.repoInfo.branch,
                current: selectedFile?.path, paths: [...byPath.keys()], history: agentMessages,
                load: read, staged, report,
                request: step => requestStep(connection, step, signal, setAgentStatus),
                check: async (command, dir) => {
                    if (cloudFailure) throw new Error(cloudFailure);
                    terminalRef.current?.writeln('$ ' + command + ' in ' + (dir || '.'));
                    try {
                        const result = await syncCloud(false, signal, command, dir);
                        terminalRef.current?.writeln((result.output || '').replace(/\n/g, '\r\n'));
                        if (result.exitCode !== 0 && result.output) report(result.output.slice(-1800));
                        return { exitCode: result.exitCode ?? 1, output: result.output || '' };
                    } catch (error) {
                        signal.throwIfAborted();
                        cloudFailure = error instanceof Error ? error.message : 'Cloud checks unavailable.';
                        if (!cloud.current) resetCloud();
                        return { exitCode: 1, output: cloudFailure };
                    }
                },
            });
            reply = result.reply;
            if (pending.size && settings.checks && !cloudFailure) {
                const preview = entries.some(file => /(^|\/)package\.json$/.test(file.relativePath || file.name));
                report(preview ? 'Updating cloud preview…' : 'Synchronizing drafts…');
                try {
                    const result = await syncCloud(preview, signal);
                    if (result.url) {
                        setBottomPanel('preview');
                        report('Cloud preview updated');
                    }
                } catch (error) {
                    signal.throwIfAborted();
                    cloudFailure = error instanceof Error ? error.message : 'Preview unavailable.';
                    if (!cloud.current) resetCloud();
                }
            }
        } catch (error) {
            reply = signal.aborted ? 'Stopped.' : error instanceof Error ? error.message : 'Request failed.';
            if (!cloud.current) resetCloud();
        } finally {
            if (pending.size) {
                undoPoint.current = prior;
                setUndoAvailable(true);
                reply += '\n\n' + pending.size + ' file(s) edited in your IDE. Review before pushing.';
                if (!settings.checks) reply += ' Cloud sync is off.';
            }
            if (cloudFailure) reply += '\nCloud: ' + cloudFailure;
            const complete: AgentMessage[] = [...history, {
                role: 'assistant', content: reply, activity: log,
                fileChanges: [...pending.values()],
            }];
            setAgentMessages(complete);
            if (rememberChat) persistChat(complete);
            activeRequest.current = null;
            setAgentLoading(false);
        }
    };

    useEffect(() => {
        const chat = agentChatRef.current;
        if (chat) chat.scrollTop = chat.scrollHeight;
    }, [agentMessages, agentLoading, activity]);

    const openDraft = (fc: AgentFileChange) => {
        const file = [...(container?.files || []), ...createdFiles].find(f => (f.relativePath || f.name) === fc.path);
        if (!file) return;
        handleSelectFile({ name: fc.path.split('/').pop()!, path: fc.path, file, children: [], isDir: false });
        if (window.innerWidth < 768) setShowAgentPanel(false);
    };

    const undoTask = async () => {
        const prior = undoPoint.current;
        if (!prior || agentLoading || prior.version !== version.current) return;
        drafts.current = prior.drafts;
        setModifiedFiles(prior.modified);
        setCreatedFiles(prior.files);
        setSelectedFile(prev => {
            if (prev?.file?.id.startsWith('draft:') && !prior.files.includes(prev.file)) return null;
            return prev ? { ...prev } : null;
        });
        invalidateUndo();
        const reverted: AgentMessage[] = [...agentMessages, { role: 'assistant', content: 'Last task edits undone. Read current files again before editing.' }];
        setAgentMessages(reverted);
        if (rememberChat) persistChat(reverted);
        if (cloud.current) {
            try { await syncCloud(false); }
            catch { setMemoryError('Restored local drafts. Restart the preview to sync.'); }
        }
    };

    const handleCopyUrl = useCallback(() => {
        const url = `${window.location.origin}${window.location.pathname}${importResult.sandboxUrl}`;
        navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    }, [importResult.sandboxUrl]);

    // Save container handler
    const handleSaveContainer = useCallback(async () => {
        if (!savePassword || savePassword.length < 4) {
            setSaveError('Password must be at least 4 characters');
            return;
        }
        setIsSaving(true);
        setSaveError('');
        try {
            const result = await saveGitHubContainer(importResult.containerId, savePassword);
            if (result.success) {
                setIsTemporary(false);
                setShowSaveModal(false);
                setSavePassword('');
                // Store password in session for potential delete
                sessionStorage.setItem(`container-pass-${importResult.containerId}`, savePassword);
            }
        } catch (err: any) {
            setSaveError(err.message || 'Failed to save container');
        } finally {
            setIsSaving(false);
        }
    }, [savePassword, importResult.containerId]);

    // Delete container handler
    const handleDeleteContainer = useCallback(async () => {
        if (!deletePassword) {
            setDeleteError('Password is required');
            return;
        }
        setIsDeleting(true);
        setDeleteError('');
        try {
            const result = await deleteContainer(importResult.containerId, deletePassword);
            if (result.success) {
                // Clean up session storage
                sessionStorage.removeItem(`container-pass-${importResult.containerId}`);
                sessionStorage.removeItem(`sandbox-pass-${importResult.containerId}`);
                sessionStorage.removeItem(`sandbox-info-${importResult.containerId}`);
                onClose();
            }
        } catch (err: any) {
            setDeleteError(err.message || 'Failed to delete container');
        } finally {
            setIsDeleting(false);
        }
    }, [deletePassword, importResult.containerId, onClose]);

    // Panel resize with mouse
    const handleResizeStart = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        setIsResizing(true);

        const startY = e.clientY;
        const startHeight = panelHeight;
        const containerEl = mainContentRef.current;
        if (!containerEl) return;

        const containerRect = containerEl.getBoundingClientRect();

        const onMouseMove = (e: MouseEvent) => {
            const deltaY = startY - e.clientY;
            const deltaPercent = (deltaY / containerRect.height) * 100;
            const newHeight = Math.min(80, Math.max(15, startHeight + deltaPercent));
            setPanelHeight(newHeight);
        };

        const onMouseUp = () => {
            setIsResizing(false);
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
            // Refit terminal after resize
            setTimeout(() => fitAddonRef.current?.fit(), 50);
        };

        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    }, [panelHeight]);

    const togglePanel = useCallback((tab: BottomPanelTab) => {
        if (bottomPanel === tab) {
            setBottomPanel(null);
        } else {
            setBottomPanel(tab);
            setTimeout(() => fitAddonRef.current?.fit(), 100);
        }
    }, [bottomPanel]);

    const language = selectedFile ? getLanguageFromFilename(selectedFile.name) : 'text';
    const highlightedCode = useMemo(() => {
        if (!fileContent || fileContent === '__BINARY__') return '';
        return highlightCode(fileContent, language);
    }, [fileContent, language]);

    const statusBadge = useMemo(() => {
        const configs: Record<ContainerStatus, { color: string; icon: React.ReactNode; text: string }> = {
            idle: { color: 'text-zinc-500', icon: null, text: '' },
            booting: { color: 'text-amber-400', icon: <Loader2 className="h-3.5 w-3.5 animate-spin" />, text: 'Booting Cloud VM...' },
            stopping: { color: 'text-zinc-400', icon: <Loader2 className="h-3.5 w-3.5 animate-spin" />, text: 'Stopping…' },
            error: { color: 'text-red-400', icon: <AlertCircle className="h-3.5 w-3.5" />, text: 'Error' },
            ready: { color: 'text-green-400', icon: <div className="h-2 w-2 rounded-full bg-green-400 animate-pulse" />, text: 'Ready' },
        };
        return configs[containerStatus];
    }, [containerStatus]);

    // Loading state
    if (loading) {
        return (
            <div className="flex items-center justify-center h-[calc(100vh-36px)] bg-zinc-950">
                <div className="text-center">
                    <svg className="animate-spin h-10 w-10 text-amber-500 mx-auto mb-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                    <p className="text-zinc-400 text-lg">Loading sandbox...</p>
                </div>
            </div>
        );
    }

    // Error state
    if (error || !container) {
        return (
            <div className="flex items-center justify-center h-[calc(100vh-36px)] bg-zinc-950">
                <div className="text-center">
                    <p className="text-red-400 text-lg mb-4">{error || 'Something went wrong'}</p>
                    <button
                        onClick={onClose}
                        className="px-4 py-2 bg-zinc-800 text-zinc-300 rounded-lg hover:bg-zinc-700 transition-colors"
                    >
                        Go Home
                    </button>
                </div>
            </div>
        );
    }

    const { repoInfo } = importResult;

    return (
        <>
            <div className="flex flex-col h-[calc(100dvh-36px)] bg-zinc-950">
                {/* Top Bar */}
                <div className="flex items-center justify-between px-2 sm:px-3 gap-1 py-1.5 bg-zinc-900/50 border-b border-zinc-800 flex-shrink-0">
                    <div className="flex items-center gap-3 min-w-0">
                        {/* Mobile menu toggle */}
                        <button
                            aria-label="Toggle file explorer"
                            aria-expanded={showSidebar}
                            onClick={() => setShowSidebar(!showSidebar)}
                            className="md:hidden p-1 rounded-md hover:bg-zinc-800 text-zinc-400"
                        >
                            <Menu className="h-4 w-4" />
                        </button>

                        {/* Language & Stars (moved from repo info) */}
                        <div className="hidden md:flex items-center gap-2 min-w-0">
                            {repoInfo.language && (
                                <span className="text-xs text-amber-400/80 bg-amber-500/10 px-2 py-0.5 rounded-full">
                                    {repoInfo.language}
                                </span>
                            )}
                            {repoInfo.stars > 0 && (
                                <span className="flex items-center gap-1 text-xs text-zinc-500">
                                    <Star className="h-3 w-3" /> {repoInfo.stars.toLocaleString()}
                                </span>
                            )}
                        </div>
                    </div>

                    <div className="flex flex-wrap justify-end items-center gap-1 sm:gap-2 [&>button]:max-sm:px-2 [&>a]:max-sm:px-2">
                        {/* Status badge */}
                        {containerStatus !== 'idle' && statusBadge.text && (
                            <span className={`flex items-center gap-1.5 text-xs ${statusBadge.color} hidden sm:flex`}>
                                {statusBadge.icon}
                                {statusBadge.text}
                            </span>
                        )}

                        {containerStatus === 'ready' && !previewUrl && <button disabled={agentLoading} onClick={startCloudSandboxFlow}
                            className="text-xs text-emerald-300">Start preview</button>}
                        {containerStatus === 'idle' ? (
                            <button
                                disabled={agentLoading} onClick={startCloudSandboxFlow}
                                className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-green-600 text-white rounded-lg hover:bg-green-500 transition-colors font-medium"
                                title="Run project in cloud"
                            >
                                <Play className="h-3.5 w-3.5" />
                                Run (Cloud)
                            </button>
                        ) : containerStatus === 'error' ? (
                            <button
                                onClick={() => { setContainerStatus('idle'); setStatusMessage(''); }}
                                className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-red-600/80 text-white rounded-lg hover:bg-red-500 transition-colors font-medium"
                            >
                                <RefreshCw className="h-3.5 w-3.5" />
                                Clear Error
                            </button>
                        ) : (
                            <button
                                disabled={agentLoading || containerStatus === 'booting' || containerStatus === 'stopping'}
                                onClick={stopCloudSandboxFlow}
                                className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-red-600/80 text-white rounded-lg hover:bg-red-500 transition-colors font-medium"
                                title="Stop Cloud Sandbox"
                            >
                                <Square className="h-3 w-3" />
                                {containerStatus === 'booting' ? 'Starting…' : containerStatus === 'stopping' ? 'Stopping…' : 'Stop'}
                            </button>
                        )}

                        {/* Commit & Push button */}
                        {modifiedFiles.size > 0 && (
                            <button
                                disabled={agentLoading} onClick={handleOpenCommitModal}
                                className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-amber-600 text-white rounded-lg hover:bg-amber-500 transition-colors font-medium animate-pulse hover:animate-none"
                                title="Commit & push changes to GitHub"
                            >
                                <GitCommit className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">Commit &amp; Push</span>
                                <span className="bg-amber-500/50 text-white text-[10px] px-1.5 py-0.5 rounded-full font-bold">
                                    {modifiedFiles.size}
                                </span>
                            </button>
                        )}

                        <span className="text-xs text-zinc-600 hidden sm:inline">
                            {importResult.fileCount} files
                        </span>

                        {/* Agent Panel Toggle */}
                        <button
                            onClick={() => { setShowSidebar(false); setShowAgentPanel(!showAgentPanel); }}
                            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg transition-colors font-medium border ${
                                showAgentPanel 
                                    ? 'bg-purple-600/20 text-purple-300 border-purple-500/40' 
                                    : 'bg-zinc-800 text-zinc-300 border-zinc-700 hover:bg-zinc-700'
                            }`}
                            title="Toggle AI Agent panel"
                        >
                            <Bot className="h-3.5 w-3.5" />
                                <span>Agent</span>
                            {agentLoading && (
                                <span className="h-1.5 w-1.5 rounded-full bg-purple-400 animate-pulse" />
                            )}
                        </button>

                        {/* Save/Delete Container button */}
                        {isTemporary ? (
                            <button
                                onClick={() => setShowSaveModal(true)}
                                className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-emerald-600 text-white rounded-lg hover:bg-emerald-500 transition-colors font-medium"
                                title="Save this sandbox as a container with a password"
                            >
                                <Save className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">Save</span>
                            </button>
                        ) : (
                            <button
                                onClick={() => setShowDeleteModal(true)}
                                className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-red-600/80 text-white rounded-lg hover:bg-red-500 transition-colors font-medium"
                                title="Delete this container"
                            >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">Delete</span>
                            </button>
                        )}

                        <button
                            onClick={handleCopyUrl}
                            title="Share sandbox"
                            className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-zinc-800 text-zinc-300 rounded-lg hover:bg-zinc-700 transition-colors border border-zinc-700"
                        >
                            {copied ? <Check className="h-3.5 w-3.5 text-green-400" /> : <Share2 className="h-3.5 w-3.5" />}
                            <span className="hidden sm:inline">{copied ? 'Copied!' : 'Share'}</span>
                        </button>
                        <a
                            href={`https://github.com/${repoInfo.owner}/${repoInfo.repo}`}
                            target="_blank"
                            title="Open on GitHub"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-zinc-800 text-zinc-300 rounded-lg hover:bg-zinc-700 transition-colors border border-zinc-700"
                        >
                            <ExternalLink className="h-3.5 w-3.5" /> <span className="hidden sm:inline">GitHub</span>
                        </a>
                        <button
                            onClick={onClose}
                            className="p-1.5 rounded-md hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 transition-colors"
                        >
                            <X className="h-5 w-5" />
                        </button>
                    </div>
                </div>

                {/* Main Content */}
                <div className="relative flex flex-1 overflow-hidden" ref={mainContentRef}>
                    {/* Sidebar - File Tree */}
                    <div
                        className={`${showSidebar ? 'block' : 'hidden'} md:block w-64 lg:w-72 shrink-0 bg-zinc-900 md:bg-zinc-900/50 border-r border-zinc-800 overflow-hidden absolute md:relative z-20 inset-y-0 left-0`}
                    >
                        <div className="h-full overflow-y-auto scrollbar-thin">
                            <div className="px-3 py-2 text-xs font-semibold text-zinc-500 uppercase tracking-wider border-b border-zinc-800/50">
                                Explorer
                            </div>
                            <div className="py-1">
                                {fileTree.map((node) => (
                                    <TreeItem
                                        key={node.path}
                                        node={node}
                                        depth={0}
                                        selectedPath={selectedFile?.path || null}
                                        expandedDirs={expandedDirs}
                                        onToggleDir={handleToggleDir}
                                        onSelectFile={handleSelectFile}
                                    />
                                ))}
                            </div>
                        </div>
                    </div>

                    {/* Mobile sidebar overlay */}
                    {showSidebar && (
                        <div
                            className="md:hidden absolute inset-0 bg-black/50 z-10"
                            onClick={() => setShowSidebar(false)}
                        />
                    )}

                    {/* Right side: Code + Bottom Panel */}
                    <div className="flex-1 flex flex-col overflow-hidden min-w-0">
                        {/* Code Viewer */}
                        <div
                            className="flex-1 flex flex-col overflow-hidden min-w-0"
                            style={bottomPanel ? { height: `${100 - panelHeight}%`, flex: 'none' } : {}}
                        >
                            {selectedFile ? (
                                <>
                                    {/* File Tab Bar */}
                                    <div className="flex items-center px-3 py-1.5 bg-zinc-900 border-b border-zinc-800 flex-shrink-0">
                                        <div className="flex items-center gap-1.5 text-sm px-2 py-1 bg-zinc-800 rounded text-zinc-300 max-w-full">
                                            {getFileIcon(selectedFile.name)}
                                            <span className="truncate">{selectedFile.path}</span>
                                            {modifiedFiles.has(selectedFile.path) && (
                                                <span className="h-2 w-2 rounded-full bg-amber-400 flex-shrink-0" title="Modified" />
                                            )}
                                        </div>
                                        {selectedFile.file && !selectedFile.file.id.startsWith('draft:') && (
                                            <span className="text-xs text-zinc-600 ml-2 hidden sm:inline">
                                                {formatFileSize(selectedFile.file.size)}
                                            </span>
                                        )}
                                        <div className="ml-auto flex items-center gap-1">
                                            {/* Edit toggle - only for text files */}
                                            {isTextFile(selectedFile.name) && fileContent !== '__BINARY__' && (
                                                <button
                                                    onClick={handleToggleEdit}
                                                    className={`flex items-center gap-1 px-2 py-1 text-xs rounded transition-colors ${isEditing
                                                        ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                                                        : 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800'
                                                        }`}
                                                    title={isEditing ? 'Exit edit mode' : 'Edit file'}
                                                >
                                                    <Edit3 className="h-3.5 w-3.5" />
                                                    {isEditing ? 'Editing' : 'Edit'}
                                                </button>
                                            )}
                                            {/* Commit button for modified file */}
                                            {isEditing && modifiedFiles.has(selectedFile.path) && (
                                                <button
                                                    disabled={agentLoading} onClick={handleOpenCommitModal}
                                                    className="flex items-center gap-1 px-2 py-1 text-xs bg-green-600/20 text-green-400 rounded border border-green-500/30 hover:bg-green-600/30 transition-colors"
                                                    title="Commit & push this file (Ctrl+S)"
                                                >
                                                    <Save className="h-3.5 w-3.5" />
                                                    Push
                                                </button>
                                            )}
                                            {selectedFile.file && !selectedFile.file.id.startsWith('draft:') && (
                                                <a
                                                    href={getFileDownloadUrl(container.id, selectedFile.file.id, true)}
                                                    className="p-1.5 text-zinc-500 hover:text-zinc-300 transition-colors"
                                                    title="Download file"
                                                >
                                                    <Download className="h-4 w-4" />
                                                </a>
                                            )}
                                        </div>
                                    </div>

                                    {/* File Content */}
                                    <div className="flex-1 overflow-auto bg-zinc-950">
                                        {fileLoading ? (
                                            <div className="flex items-center justify-center h-full">
                                                <svg className="animate-spin h-6 w-6 text-amber-500" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                                </svg>
                                            </div>
                                        ) : fileContent === '__BINARY__' ? (
                                            <div className="flex flex-col items-center justify-center h-full text-zinc-500">
                                                <FileIcon className="h-16 w-16 mb-4 text-zinc-600" />
                                                <p className="text-lg font-medium mb-2">Binary File</p>
                                                <p className="text-sm mb-4">This file cannot be displayed as text.</p>
                                                {selectedFile.file && !selectedFile.file.id.startsWith('draft:') && (
                                                    <a
                                                        href={getFileDownloadUrl(container.id, selectedFile.file.id, true)}
                                                        className="flex items-center gap-2 px-4 py-2 bg-amber-500/20 text-amber-400 rounded-lg hover:bg-amber-500/30 transition-colors border border-amber-500/30"
                                                    >
                                                        <Download className="h-4 w-4" />
                                                        Download ({formatFileSize(selectedFile.file.size)})
                                                    </a>
                                                )}
                                            </div>
                                        ) : isEditing ? (
                                            /* ─── Editable textarea mode ──── */
                                            <div className="relative h-full flex">
                                                {/* Line numbers gutter */}
                                                <div className="flex-shrink-0 bg-zinc-950 border-r border-zinc-800/50 text-right pr-3 pl-4 pt-2 select-none text-zinc-600 text-xs font-mono leading-relaxed overflow-hidden" style={{ minWidth: '48px' }}>
                                                    {editedContent.split('\n').map((_, i) => (
                                                        <div key={i} style={{ height: '1.65em' }}>{i + 1}</div>
                                                    ))}
                                                </div>
                                                {/* Textarea editor */}
                                                <textarea
                                                    ref={editorRef}
                                                    readOnly={agentLoading}
                                                    value={editedContent}
                                                    onChange={handleEditorChange}
                                                    onKeyDown={handleKeyDown}
                                                    className="flex-1 bg-zinc-950 text-zinc-300 text-sm font-mono leading-relaxed p-2 resize-none outline-none border-none overflow-auto"
                                                    spellCheck={false}
                                                    autoCapitalize="off"
                                                    autoCorrect="off"
                                                    style={{ tabSize: 2 }}
                                                />
                                            </div>
                                        ) : (
                                            /* ─── Read-only code view ──── */
                                            <div className="relative">
                                                <pre className="text-sm font-mono leading-relaxed overflow-x-auto">
                                                    <table className="w-full border-collapse">
                                                        <tbody>
                                                            {fileContent.split('\n').map((line, i) => (
                                                                <tr key={i} className="hover:bg-zinc-900/50">
                                                                    <td className="text-right pr-4 pl-4 py-0 select-none text-zinc-600 text-xs w-12 align-top sticky left-0 bg-zinc-950">
                                                                        {i + 1}
                                                                    </td>
                                                                    <td className="pr-4 py-0 text-zinc-300 whitespace-pre">
                                                                        <span dangerouslySetInnerHTML={{
                                                                            __html: highlightCode(line, language)
                                                                        }} />
                                                                    </td>
                                                                </tr>
                                                            ))}
                                                        </tbody>
                                                    </table>
                                                </pre>
                                            </div>
                                        )}
                                    </div>
                                </>
                            ) : (
                                <div className="flex flex-col items-center justify-center h-full text-zinc-500">
                                    <Code2 className="h-16 w-16 mb-4 text-zinc-700" />
                                    <h3 className="text-xl font-medium text-zinc-400 mb-2">
                                        {repoInfo.owner}/{repoInfo.repo}
                                    </h3>
                                    {repoInfo.description && (
                                        <p className="text-sm text-zinc-600 mb-4 max-w-md text-center">
                                            {repoInfo.description}
                                        </p>
                                    )}
                                    <p className="text-sm mb-4">Select a file from the explorer to view its contents</p>
                                    {hasPackageJson && containerStatus === 'idle' && (
                                        <button
                                            disabled={agentLoading} onClick={startCloudSandboxFlow}
                                            className="flex items-center gap-2 px-5 py-2.5 bg-green-600 text-white rounded-lg hover:bg-green-500 transition-colors font-medium text-sm mt-2"
                                        >
                                            <Play className="h-4 w-4" />
                                            Run (Cloud)
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>

                        {/* Resize Handle */}
                        {bottomPanel && (
                            <div
                                className={`h-1 bg-zinc-800 cursor-row-resize flex items-center justify-center hover:bg-amber-500/50 transition-colors flex-shrink-0 group ${isResizing ? 'bg-amber-500/50' : ''}`}
                                onMouseDown={handleResizeStart}
                            >
                                <GripHorizontal className="h-3 w-3 text-zinc-600 group-hover:text-amber-400 transition-colors" />
                            </div>
                        )}

                        {/* Bottom Panel */}
                        {bottomPanel && (
                            <div
                                className="flex flex-col bg-zinc-950 border-t border-zinc-800 overflow-hidden flex-shrink-0"
                                style={{ height: `${panelHeight}%` }}
                            >
                                {/* Panel Tab Bar */}
                                <div className="flex items-center px-2 bg-zinc-900 border-b border-zinc-800 flex-shrink-0">
                                    <button
                                        onClick={() => togglePanel('terminal')}
                                        className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors border-b-2 ${bottomPanel === 'terminal'
                                            ? 'text-amber-400 border-amber-400'
                                            : 'text-zinc-500 border-transparent hover:text-zinc-300'
                                            }`}
                                    >
                                        <Terminal className="h-3.5 w-3.5" />
                                        Terminal
                                    </button>
                                    <button
                                        onClick={() => togglePanel('preview')}
                                        className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors border-b-2 ${bottomPanel === 'preview'
                                            ? 'text-amber-400 border-amber-400'
                                            : 'text-zinc-500 border-transparent hover:text-zinc-300'
                                            }`}
                                    >
                                        <Eye className="h-3.5 w-3.5" />
                                        Preview
                                        {previewUrl && (
                                            <span className="h-1.5 w-1.5 rounded-full bg-green-400 ml-1" />
                                        )}
                                    </button>

                                    <div className="ml-auto flex items-center gap-1">
                                        {bottomPanel === 'preview' && previewUrl && (
                                            <button
                                                onClick={() => {
                                                    if (iframeRef.current) {
                                                        iframeRef.current.src = previewUrl;
                                                    }
                                                }}
                                                className="p-1 text-zinc-500 hover:text-zinc-300 transition-colors"
                                                title="Refresh preview"
                                            >
                                                <RefreshCw className="h-3.5 w-3.5" />
                                            </button>
                                        )}
                                        <button
                                            onClick={() => setBottomPanel(null)}
                                            className="p-1 text-zinc-500 hover:text-zinc-300 transition-colors"
                                            title="Close panel"
                                        >
                                            <X className="h-3.5 w-3.5" />
                                        </button>
                                    </div>
                                </div>

                                {/* Panel Content */}
                                <div className="flex-1 overflow-hidden relative">
                                    {/* Terminal */}
                                    <div
                                        ref={terminalContainerRef}
                                        className="absolute inset-0 p-1"
                                        style={{ display: bottomPanel === 'terminal' ? 'block' : 'none' }}
                                    />

                                    {/* Preview */}
                                    {bottomPanel === 'preview' && (
                                        <div className="h-full flex flex-col">
                                            {previewUrl ? (
                                                <>
                                                    {/* URL bar */}
                                                    <div className="flex items-center gap-2 px-3 py-1.5 bg-zinc-900/50 border-b border-zinc-800/50 flex-shrink-0">
                                                        <div className="flex items-center gap-1.5 flex-1 bg-zinc-800 rounded-md px-3 py-1 text-xs text-zinc-400 font-mono truncate">
                                                            <div className="h-2 w-2 rounded-full bg-green-400 flex-shrink-0" />
                                                            {previewUrl}
                                                        </div>
                                                        <a
                                                            href={previewUrl}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="p-1 text-zinc-500 hover:text-zinc-300 transition-colors"
                                                            title="Open in new tab"
                                                        >
                                                            <ExternalLink className="h-3.5 w-3.5" />
                                                        </a>
                                                    </div>
                                                    <iframe
                                                        ref={iframeRef}
                                                        src={previewUrl}
                                                        className="flex-1 w-full bg-white"
                                                        // @ts-ignore — credentialless is a valid HTML attribute but not yet in React's types
                                                        credentialless="true"
                                                        title="Preview"
                                                    />
                                                </>
                                            ) : (
                                                <div className="flex flex-col items-center justify-center h-full text-zinc-500">
                                                    {containerStatus === 'idle' ? (
                                                        <>
                                                            <Eye className="h-12 w-12 mb-3 text-zinc-700" />
                                                            <p className="text-sm font-medium text-zinc-400 mb-1">No preview available</p>
                                                            <p className="text-xs text-zinc-600 mb-3">Click Run (Cloud) to start the dev server</p>

                                                            {hasPackageJson && (
                                                                <div className="flex flex-col items-center gap-3 w-full max-w-[200px]">
                                                                    <button
                                                                        disabled={agentLoading} onClick={startCloudSandboxFlow}
                                                                        className="flex justify-center items-center gap-1.5 w-full py-2 bg-green-600 text-white rounded-lg hover:bg-green-500 transition-colors text-xs font-medium"
                                                                    >
                                                                        <Play className="h-3.5 w-3.5" />
                                                                        Run (Cloud)
                                                                    </button>
                                                                </div>
                                                            )}
                                                        </>
                                                    ) : containerStatus === 'error' ? (
                                                        <>
                                                            <AlertCircle className="h-12 w-12 mb-3 text-red-500/60" />
                                                            <p className="text-sm font-medium text-red-400 mb-1">Failed to start</p>
                                                            <p className="text-xs text-zinc-600">{statusMessage}</p>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <Loader2 className="h-10 w-10 mb-3 text-amber-500 animate-spin" />
                                                            <p className="text-sm font-medium text-zinc-400 mb-1">Starting dev server...</p>
                                                            <p className="text-xs text-zinc-600">{statusMessage}</p>
                                                            <p className="text-xs text-zinc-700 mt-2">Check the Terminal tab for progress</p>
                                                        </>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}

                                </div>
                            </div>
                        )}

                        {/* Bottom Panel Toggle Bar (when panel is closed) */}
                        {!bottomPanel && (
                            <div className="flex items-center px-2 py-0.5 bg-zinc-900 border-t border-zinc-800 flex-shrink-0">
                                <button
                                    onClick={() => togglePanel('terminal')}
                                    className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
                                >
                                    <Terminal className="h-3.5 w-3.5" />
                                    Terminal
                                </button>
                                <button
                                    onClick={() => togglePanel('preview')}
                                    className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
                                >
                                    <Eye className="h-3.5 w-3.5" />
                                    Preview
                                    {previewUrl && (
                                        <span className="h-1.5 w-1.5 rounded-full bg-green-400" />
                                    )}
                                </button>
                                {containerStatus !== 'idle' && statusBadge.text && (
                                    <span className={`ml-auto flex items-center gap-1.5 text-xs ${statusBadge.color}`}>
                                        {statusBadge.icon}
                                        {statusBadge.text}
                                    </span>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Right Side Agent Panel */}
                    {showAgentPanel && (
                        <div 
                            className="flex flex-col bg-zinc-900 border-l border-zinc-800 flex-shrink-0 overflow-hidden max-md:fixed max-md:inset-y-0 max-md:right-0 max-md:z-[60]"
                            style={{ width: `${agentPanelWidth}px`, maxWidth: "100vw" }}
                        >
                            {/* Agent Panel Header */}
                            <div className="flex items-center justify-between px-3 py-2 border-b border-zinc-800 bg-zinc-900/80">
                                <div className="flex items-center gap-2">
                                    <Bot className="h-4 w-4 text-purple-400" />
                                    <span className="text-sm font-medium text-zinc-200">Kabada Agent</span>
                                    {agentLoading && (
                                        <span className="h-1.5 w-1.5 rounded-full bg-purple-400 animate-pulse" />
                                    )}
                                </div>
                                <button
                                    onClick={() => setShowAgentPanel(false)}
                                    className="p-1 text-zinc-500 hover:text-zinc-300 transition-colors"
                                    title="Close agent panel"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            </div>

                            <AgentConnections
                                value={connection} busy={agentLoading} context={settings.context}
                                setContext={enabled => { setSettings(prev => ({ ...prev, context: enabled })); setAgentMessages([]); }}
                                onChange={next => {
                                    if (next.id !== connection.id || next.model !== connection.model ||
                                        next.key !== connection.key || next.accountId !== connection.accountId ||
                                        next.puterConnected !== connection.puterConnected) setAgentMessages([]);
                                    setConnection(next);
                                }}
                            />

                            <TaskControls value={settings} update={setSettings} busy={agentLoading || chatLoading}
                                connection={connection} remember={rememberChat} onRemember={enabled => {
                                    setRememberChat(enabled);
                                    persistChat(enabled ? agentMessages : undefined);
                                }} />
                            {memoryError && <p className="text-xs px-3 text-amber-300">{memoryError}</p>}
                            {undoAvailable && !agentLoading && <button onClick={undoTask}
                                className="px-3 py-2 text-xs bg-amber-500/10 text-amber-300">Undo last task edits</button>}

                            {/* Chat Messages */}
                            <div ref={agentChatRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-3 space-y-3">
                                {agentMessages.length === 0 && (
                                    <div className="flex flex-col items-center justify-center h-full text-center px-4">
                                        <div className="p-4 rounded-2xl bg-purple-500/10 mb-4">
                                            <Sparkles className="h-10 w-10 text-purple-400" />
                                        </div>
                                        <p className="text-base font-medium text-zinc-300 mb-2">Kabada Agent</p>
                                        <p className="text-sm text-zinc-500 max-w-xs">
                                            {!settings.context ? 'Context is off. No files or tools will be shared.' : settings.mode === 'agent'
                                                ? 'Describe a change. I’ll search the repo and edit drafts. Review before pushing. Mention @src/file.ts to start there.'
                                                : settings.mode === 'plan' ? 'I’ll inspect the code and propose a plan without editing files.' : 'Ask a question about the code. Files are read-only.'}
                                        </p>
                                    </div>
                                )}
                                {agentMessages.map((msg, idx) => (
                                    <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                                        <div className={`max-w-[90%] rounded-xl px-3 py-2 text-sm ${msg.role === 'user'
                                            ? 'bg-purple-600/20 text-purple-100 border border-purple-500/20'
                                            : 'bg-zinc-800/60 text-zinc-300 border border-zinc-700/50'
                                            }`}>
                                            <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                                            {!!msg.activity?.length && <details className="text-xs text-zinc-400 mt-2">
                                                <summary className="cursor-pointer">Activity · {msg.activity.length} events</summary>
                                                <pre className="whitespace-pre-wrap break-all max-h-52 overflow-auto">{msg.activity.join('\n')}</pre>
                                            </details>}
                                            {/* File Changes Cards */}
                                            {msg.fileChanges && msg.fileChanges.length > 0 && (
                                                <div className="mt-2 space-y-2">
                                                    {msg.fileChanges.map((fc, fi) => (
                                                        <div key={fi} className="bg-zinc-900/80 border border-zinc-700/50 rounded-lg overflow-hidden">
                                                            <div className="flex items-center justify-between px-3 py-1.5 bg-zinc-800/50">
                                                                <div className="flex items-center gap-1.5 text-xs">
                                                                    {fc.action === 'create' ? (
                                                                        <FilePlus className="h-3.5 w-3.5 text-green-400" />
                                                                    ) : (
                                                                        <FileEdit className="h-3.5 w-3.5 text-amber-400" />
                                                                    )}
                                                                    <span className="font-mono text-zinc-300 truncate max-w-[120px]">{fc.path}</span>
                                                                    <span className={`text-[10px] px-1.5 py-0.5 rounded ${fc.action === 'create' ? 'bg-green-500/10 text-green-400' : 'bg-amber-500/10 text-amber-400'}`}>
                                                                        {fc.action}
                                                                    </span>
                                                                </div>
                                                                <button
                                                                    disabled={agentLoading} onClick={() => openDraft(fc)}
                                                                    className="flex items-center gap-1 px-2 py-0.5 text-[11px] bg-purple-600/20 text-purple-300 rounded border border-purple-500/30 hover:bg-purple-600/30 transition-colors"
                                                                >
                                                                    <Check className="h-3 w-3" />
                                                                    Open
                                                                </button>
                                                            </div>
                                                            <ChangePreview file={fc} />
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                ))}
                                {agentLoading && <div className="rounded-lg border border-zinc-700 bg-zinc-950/60 p-3 text-xs text-zinc-400 space-y-2" role="status">
                                    {activity.slice(-5,-1).map((line,i) => <p key={i} className="truncate">{line}</p>)}
                                    <div className="flex items-center gap-2 text-purple-300">
                                        <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                                        <span className="truncate flex-1">{agentStatus}</span>
                                    </div>
                                </div>}
                            </div>

                            {/* Chat Input with Model Switcher */}
                            <div className="flex flex-col border-t border-zinc-800 bg-zinc-900/50">
                                <div className="flex items-center gap-2 px-3 py-3">
                                    {agentLoading && <button onClick={() => activeRequest.current?.abort()}
                                        className="px-2 py-2 text-xs rounded-lg bg-red-500/20 text-red-300">Stop</button>}
                                    <button title="Clear conversation" disabled={agentLoading} className="text-zinc-400 hover:text-white" onClick={() => { setAgentMessages([]); if (rememberChat) persistChat([]); }}>
                                        <Trash2 size={15} />
                                    </button>
                                    <textarea
                                        rows={Math.min(5, Math.max(2, agentInput.split('\n').length))}
                                        aria-label="Message the agent"
                                        value={agentInput}
                                        onChange={(e) => setAgentInput(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.shiftKey && agentInput.trim() && !agentLoading) {
                                                e.preventDefault();
                                                handleSendAgentMessage();
                                            }
                                        }}
                                        className="min-w-0 flex-1 resize-none bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-base md:text-sm text-white placeholder-zinc-500 outline-none focus:border-purple-500/50 focus:ring-1 focus:ring-purple-500/20 transition-colors"
                                        maxLength={48000}
                                        placeholder={ready(connection) ? "Ask the agent anything..." : "Connect a provider above"}
                                        disabled={agentLoading || chatLoading}
                                    />
                                    <button
                                        aria-label="Send message"
                                        onClick={handleSendAgentMessage}
                                        disabled={!ready(connection) || !agentInput.trim() || agentLoading || chatLoading || ['booting','stopping'].includes(containerStatus)}
                                        className="p-2 bg-purple-600 text-white rounded-lg hover:bg-purple-500 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                        <Send className="h-4 w-4" />
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* ─── Commit Modal ──────────────────────────────────────── */}
            {
                showCommitModal && (
                    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm">
                        <div className="bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl w-full max-w-md mx-4 max-h-[92dvh] overflow-y-auto">
                            {/* Modal Header */}
                            <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
                                <div className="flex items-center gap-2">
                                    <GitCommit className="h-5 w-5 text-amber-400" />
                                    <h3 className="text-lg font-semibold text-white">Commit & Push</h3>
                                </div>
                                <button
                                    disabled={isCommitting} onClick={() => setShowCommitModal(false)}
                                    className="p-1 rounded-md hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 transition-colors"
                                >
                                    <X className="h-5 w-5" />
                                </button>
                            </div>

                            {/* Modal Body */}
                            <div className="px-5 py-4 space-y-4">
                                {/* Repo & Branch info */}
                                <div className="flex items-center gap-2 text-sm text-zinc-400 bg-zinc-800/50 rounded-lg px-3 py-2">
                                    <GitBranch className="h-4 w-4 text-amber-500" />
                                    <span className="text-zinc-500">{repoInfo.owner}/</span>
                                    <span className="text-white font-medium">{repoInfo.repo}</span>
                                    <span className="text-zinc-600 mx-1">→</span>
                                    <span className="text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded text-xs">{repoInfo.branch}</span>
                                </div>

                                {commitPath && <label className="block text-xs text-zinc-300">
                                    Push one draft · {modifiedFiles.size} remaining
                                    <select className="w-full mt-1 bg-zinc-800 border border-zinc-700 rounded p-2"
                                        value={commitPath} disabled={isCommitting} onChange={event => {
                                            setCommitPath(event.target.value);
                                            setCommitMessage('Update ' + event.target.value);
                                            setCommitError('');
                                        }}>
                                        {[...modifiedFiles].map(path => <option key={path}>{path}</option>)}
                                    </select>
                                    <details className="mt-2">
                                        <summary className="cursor-pointer">Review full file being pushed</summary>
                                        <pre className="mt-2 overflow-auto max-h-52 text-zinc-400">{drafts.current.get(commitPath)}</pre>
                                    </details>
                                </label>}

                                {/* Commit Message */}
                                <div>
                                    <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-400 mb-1.5">
                                        <MessageSquare className="h-3.5 w-3.5" />
                                        Commit Message
                                    </label>
                                    <input
                                        type="text"
                                        value={commitMessage}
                                        onChange={(e) => setCommitMessage(e.target.value)}
                                        className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-500 outline-none focus:border-amber-500/50 focus:ring-1 focus:ring-amber-500/20 transition-colors"
                                        placeholder="Describe your changes..."
                                        autoFocus
                                    />
                                </div>

                                {/* GitHub Token */}
                                <div>
                                    <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-400 mb-1.5">
                                        <Key className="h-3.5 w-3.5" />
                                        GitHub Personal Access Token
                                    </label>
                                    <input
                                        type="password"
                                        value={githubToken}
                                        onChange={(e) => setGithubToken(e.target.value)}
                                        className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-500 outline-none focus:border-amber-500/50 focus:ring-1 focus:ring-amber-500/20 transition-colors font-mono"
                                        placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
                                    />
                                    <p className="text-[11px] text-zinc-600 mt-1">
                                        Needs <span className="text-amber-500/70">repo</span> scope. Sent through the Kabada backend only for your push.
                                        <a
                                            href="https://github.com/settings/tokens/new?scopes=repo&description=Kabada%20IDE"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-amber-500/70 hover:text-amber-400 ml-1 underline"
                                        >
                                            Create token →
                                        </a>
                                    </p>
                                </div>

                                {/* Error */}
                                {commitError && (
                                    <div className="flex items-start gap-2 text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                                        <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                                        <span>{commitError}</span>
                                    </div>
                                )}

                                {/* Success */}
                                {commitSuccess && (
                                    <div className="flex items-center gap-2 text-sm text-green-400 bg-green-500/10 border border-green-500/20 rounded-lg px-3 py-2">
                                        <Check className="h-4 w-4" />
                                        <span>{commitSuccess}</span>
                                    </div>
                                )}
                            </div>

                            {/* Modal Footer */}
                            <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-zinc-800 bg-zinc-900/50">
                                <button
                                    onClick={() => setShowCommitModal(false)}
                                    className="px-4 py-2 text-sm text-zinc-400 hover:text-zinc-200 rounded-lg hover:bg-zinc-800 transition-colors"
                                    disabled={isCommitting}
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handleCommit}
                                    disabled={!commitPath || isCommitting || !commitMessage.trim() || !githubToken.trim()}
                                    className="flex items-center gap-2 px-4 py-2 text-sm bg-amber-600 text-white rounded-lg hover:bg-amber-500 transition-colors font-medium disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                    {isCommitting ? (
                                        <>
                                            <Loader2 className="h-4 w-4 animate-spin" />
                                            Pushing...
                                        </>
                                    ) : (
                                        <>
                                            <GitCommit className="h-4 w-4" />
                                            Commit & Push
                                        </>
                                    )}
                                </button>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* Save Container Modal */}
            {showSaveModal && (
                <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
                    <div className="bg-zinc-900 border border-zinc-800 rounded-xl shadow-2xl max-w-md w-full overflow-hidden">
                        {/* Modal Header */}
                        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-emerald-500/20 rounded-lg">
                                    <Save className="h-5 w-5 text-emerald-400" />
                                </div>
                                <div>
                                    <h3 className="text-lg font-semibold text-white">Save Container</h3>
                                    <p className="text-xs text-zinc-500">Set a password to save and manage this sandbox</p>
                                </div>
                            </div>
                            <button
                                onClick={() => { setShowSaveModal(false); setSaveError(''); setSavePassword(''); }}
                                className="text-zinc-500 hover:text-zinc-300 transition-colors"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        {/* Modal Body */}
                        <div className="p-5 space-y-4">
                            <p className="text-sm text-zinc-400">
                                This sandbox is currently temporary. Save it with a password to keep it permanently and enable deletion.
                            </p>
                            <div>
                                <label className="block text-sm font-medium text-zinc-300 mb-2">
                                    <Lock className="h-4 w-4 inline mr-1" />
                                    Password (min 4 characters)
                                </label>
                                <input
                                    type="password"
                                    value={savePassword}
                                    onChange={(e) => setSavePassword(e.target.value)}
                                    placeholder="Enter password..."
                                    className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                                    autoFocus
                                />
                            </div>
                            {saveError && (
                                <div className="flex items-center gap-2 text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                                    <AlertCircle className="h-4 w-4" />
                                    <span>{saveError}</span>
                                </div>
                            )}
                        </div>

                        {/* Modal Footer */}
                        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-zinc-800 bg-zinc-900/50">
                            <button
                                onClick={() => { setShowSaveModal(false); setSaveError(''); setSavePassword(''); }}
                                className="px-4 py-2 text-sm text-zinc-400 hover:text-zinc-200 rounded-lg hover:bg-zinc-800 transition-colors"
                                disabled={isSaving}
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleSaveContainer}
                                disabled={isSaving || savePassword.length < 4}
                                className="flex items-center gap-2 px-4 py-2 text-sm bg-emerald-600 text-white rounded-lg hover:bg-emerald-500 transition-colors font-medium disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                                {isSaving ? (
                                    <>
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                        Saving...
                                    </>
                                ) : (
                                    <>
                                        <Save className="h-4 w-4" />
                                        Save Container
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Delete Container Modal */}
            {showDeleteModal && (
                <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
                    <div className="bg-zinc-900 border border-zinc-800 rounded-xl shadow-2xl max-w-md w-full overflow-hidden">
                        {/* Modal Header */}
                        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-red-500/20 rounded-lg">
                                    <Trash2 className="h-5 w-5 text-red-400" />
                                </div>
                                <div>
                                    <h3 className="text-lg font-semibold text-white">Delete Container</h3>
                                    <p className="text-xs text-zinc-500">This action cannot be undone</p>
                                </div>
                            </div>
                            <button
                                onClick={() => { setShowDeleteModal(false); setDeleteError(''); setDeletePassword(''); }}
                                className="text-zinc-500 hover:text-zinc-300 transition-colors"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        {/* Modal Body */}
                        <div className="p-5 space-y-4">
                            <p className="text-sm text-zinc-400">
                                Enter the password you used when saving this container to delete it permanently.
                            </p>
                            <div>
                                <label className="block text-sm font-medium text-zinc-300 mb-2">
                                    <Lock className="h-4 w-4 inline mr-1" />
                                    Container Password
                                </label>
                                <input
                                    type="password"
                                    value={deletePassword}
                                    onChange={(e) => setDeletePassword(e.target.value)}
                                    placeholder="Enter password..."
                                    className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500"
                                    autoFocus
                                />
                            </div>
                            {deleteError && (
                                <div className="flex items-center gap-2 text-sm text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                                    <AlertCircle className="h-4 w-4" />
                                    <span>{deleteError}</span>
                                </div>
                            )}
                        </div>

                        {/* Modal Footer */}
                        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-zinc-800 bg-zinc-900/50">
                            <button
                                onClick={() => { setShowDeleteModal(false); setDeleteError(''); setDeletePassword(''); }}
                                className="px-4 py-2 text-sm text-zinc-400 hover:text-zinc-200 rounded-lg hover:bg-zinc-800 transition-colors"
                                disabled={isDeleting}
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleDeleteContainer}
                                disabled={isDeleting || !deletePassword}
                                className="flex items-center gap-2 px-4 py-2 text-sm bg-red-600 text-white rounded-lg hover:bg-red-500 transition-colors font-medium disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                                {isDeleting ? (
                                    <>
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                        Deleting...
                                    </>
                                ) : (
                                    <>
                                        <Trash2 className="h-4 w-4" />
                                        Delete Container
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
};

export default GitHubSandbox;
