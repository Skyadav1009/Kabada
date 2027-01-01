import ChangePreview from './ChangePreview';
import TaskControls from './TaskControls';
import AgentMessageContent from './AgentMessageContent';
import CodeEditor from './CodeEditor';
import DiffViewer, { type DiffFileEntry } from './DiffViewer';
import { runTask, safePath, type Settings, type Draft } from '../services/workspaceAgent';
import { restoreConnection, loadChat, saveChat, removeChat } from '../services/savedConnections';
import AgentConnections from './AgentConnections';
import { newConnection, providers, ready, type Connection } from '../services/agentCatalog';
import { modelProfile, prepareChrome, requestStep } from '../services/agent';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Container, FileMeta, GitHubImportResult, AgentMessage, AgentFileChange, CloudSandboxInfo } from '../types';
import { workspaceFile, downloadWorkspaceFile, getContainerById, getFileDownloadUrl, commitToGitHub, commitBatchToGitHub, saveGitHubContainer, deleteContainer, runCloud, stopCloudSandbox } from '../services/storageService';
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
    Zap, Trash2, Lock, MoreVertical, Search, WrapText, Undo2, KeyRound, ChevronDown as ChevronDownIcon, ArrowUp, AtSign, RotateCcw, FileDiff, Wrench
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
    initialContainer?: Container | null;
    onClose: () => void;
}

type BottomPanelTab = 'terminal' | 'preview';
type ContainerStatus = 'idle' | 'booting' | 'stopping' | 'error' | 'ready';

// ─── Helper functions ────────────────────────────────────────────────

function getFileIcon(filename: string) {
    const ext = filename.split('.').pop()?.toLowerCase() || '';
    const iconMap: Record<string, React.ReactNode> = {
        js: <FileCode className="h-4 w-4 text-blue-600" />,
        jsx: <FileCode className="h-4 w-4 text-blue-600" />,
        ts: <FileCode className="h-4 w-4 text-blue-700" />,
        tsx: <FileCode className="h-4 w-4 text-blue-700" />,
        json: <FileJson className="h-4 w-4 text-blue-600" />,
        md: <FileText className="h-4 w-4 text-gray-400" />,
        css: <Code2 className="h-4 w-4 text-purple-700" />,
        scss: <Code2 className="h-4 w-4 text-pink-700" />,
        html: <Code2 className="h-4 w-4 text-orange-700" />,
        svg: <Image className="h-4 w-4 text-green-700" />,
        png: <Image className="h-4 w-4 text-green-700" />,
        jpg: <Image className="h-4 w-4 text-green-700" />,
        jpeg: <Image className="h-4 w-4 text-green-700" />,
        gif: <Image className="h-4 w-4 text-green-700" />,
        py: <FileCode className="h-4 w-4 text-green-700" />,
        go: <FileCode className="h-4 w-4 text-cyan-700" />,
        rs: <FileCode className="h-4 w-4 text-orange-700" />,
        java: <FileCode className="h-4 w-4 text-red-700" />,
    };
    return iconMap[ext] || <FileIcon className="h-4 w-4 text-slate-500" />;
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

function highlightCode(code: string, language: string): React.ReactNode {
    const jsKeywords = /\b(const|let|var|function|return|if|else|for|while|class|import|export|from|default|new|this|async|await|try|catch|throw|typeof|instanceof|null|undefined|true|false|switch|case|break|continue|do|yield|of|in)\b/;
    const pyKeywords = /\b(def|class|return|if|elif|else|for|while|import|from|as|try|except|raise|with|yield|lambda|None|True|False|and|or|not|in|is|pass|break|continue|global|nonlocal)\b/;

    const python = language === 'python';
    const markup = ['html','xml','svg'].includes(language);
    if (code.length > 4000 || (!python && !markup && !['javascript','typescript','json','css','scss'].includes(language))) return code;
    const parts: React.ReactNode[] = [];
    const pattern = python ? /#.*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\w+\b/g
        : markup ? /<!--[\s\S]*?-->|<\/?[\w-]+|[\w-]+(?==)|"[^"]*"|'[^']*'/g
        : /\/\*[\s\S]*?\*\/|\/\/.*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\x60[^\x60]*\x60|\b\w+\b/g;
    let pos = 0;
    for (const match of code.matchAll(pattern)) {
        const token = match[0];
        const color = /^["'\x60]/.test(token) ? '#047857'
            : markup ? (token.startsWith('<') ? '#be123c' : '#92400e')
            : /^[#\/]/.test(token) ? '#6a737d'
            : /^\d+$/.test(token) ? '#b45309'
            : (python ? pyKeywords : jsKeywords).test(token) ? '#7e22ce' : '';
        if (!color) continue;
        parts.push(code.slice(pos, match.index), <span key={match.index} style={{ color }}>{token}</span>);
        pos = match.index! + token.length;
    }
    parts.push(code.slice(pos));
    return parts;
}

const TreeItem: React.FC<{
    node: TreeNode;
    depth: number;
    selectedPath: string | null;
    expandedDirs: Set<string>;
    modifiedFiles: Set<string>;
    onToggleDir: (path: string) => void;
    onSelectFile: (node: TreeNode) => void;
}> = ({ node, depth, selectedPath, expandedDirs, modifiedFiles, onToggleDir, onSelectFile }) => {
    const isExpanded = expandedDirs.has(node.path);
    const isSelected = selectedPath === node.path;
    const isModified = !node.isDir && modifiedFiles.has(node.path);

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
                className={`flex items-center gap-2 px-2.5 py-2.5 md:py-1 min-h-[42px] md:min-h-0 cursor-pointer text-sm transition-colors hover:bg-slate-300/50 active:bg-slate-300/70 ${isSelected ? 'bg-blue-600/15 text-blue-600' : 'text-slate-700'
                    }`}
                style={{ paddingLeft: `${depth * 14 + 10}px` }}
            >
                {node.isDir ? (
                    <>
                        {isExpanded ? (
                            <ChevronDown className="h-4 w-4 md:h-3.5 md:w-3.5 text-slate-500 flex-shrink-0" />
                        ) : (
                            <ChevronRight className="h-4 w-4 md:h-3.5 md:w-3.5 text-slate-500 flex-shrink-0" />
                        )}
                        {isExpanded ? (
                            <FolderOpen className="h-4 w-4 text-blue-600 flex-shrink-0" />
                        ) : (
                            <Folder className="h-4 w-4 text-blue-600 flex-shrink-0" />
                        )}
                    </>
                ) : (
                    <>
                        <span className="w-4 md:w-3.5 flex-shrink-0" />
                        {getFileIcon(node.name)}
                    </>
                )}
                <span className="truncate flex-1 min-w-0">{node.name}</span>
                {isModified && (
                    <span className="h-2 w-2 rounded-full bg-blue-600 flex-shrink-0" title="Modified" />
                )}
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
                            modifiedFiles={modifiedFiles}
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

const GitHubSandbox: React.FC<GitHubSandboxProps> = ({ importResult, initialContainer, onClose }) => {
    const [container, setContainer] = useState<Container | null>(null);
    const [loading, setLoading] = useState(true);
    const [selectedFile, setSelectedFile] = useState<TreeNode | null>(null);
    const [fileContent, setFileContent] = useState<string>('');
    const [loadFailed, setLoadFailed] = useState(false);
    const [fileLoading, setFileLoading] = useState(false);
    const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set());
    const [copied, setCopied] = useState(false);
    const [showSidebar, setShowSidebar] = useState(false);
    const [fileSearch, setFileSearch] = useState('');
    const [wordWrap, setWordWrap] = useState(true);
    const [showMobileMenu, setShowMobileMenu] = useState(false);
    const [openAgentDrawer, setOpenAgentDrawer] = useState<'none' | 'provider' | 'settings'>('none');
    const [copiedReplyIdx, setCopiedReplyIdx] = useState<number | null>(null);
    const [error, setError] = useState<string>('');

    // Edit & Push state
    const [isEditing, setIsEditing] = useState(false);
    const [editedContent, setEditedContent] = useState<string>('');
    const recoveryKey = 'kabada-workspace:' + importResult.containerId;
    const [recovery] = useState(() => {
        const readEntries = (pairs: unknown) => new Map<string, string>(
            Array.isArray(pairs) ? pairs.filter(p => Array.isArray(p) && safePath(p[0]) && typeof p[1] === 'string') : []
        );
        try {
            const data = JSON.parse(sessionStorage.getItem(recoveryKey) || '{}');
            return { drafts: readEntries(data.drafts), pushed: readEntries(data.pushed), shas: readEntries(data.shas) };
        } catch {
            return { drafts: readEntries([]), pushed: readEntries([]), shas: readEntries([]) };
        }
    });
    const [modifiedFiles, setModifiedFiles] = useState(() => new Set(recovery.drafts.keys()));
    const [recoveryFailed, setRecoveryFailed] = useState(false);
    const [showCommitModal, setShowCommitModal] = useState(false);
    const [commitMessage, setCommitMessage] = useState('');
    const [commitSelected, setCommitSelected] = useState<Set<string>>(new Set());
    const [commitUrl, setCommitUrl] = useState('');
    const [githubToken, setGithubToken] = useState('');
    const [isCommitting, setIsCommitting] = useState(false);
    const [commitError, setCommitError] = useState('');
    const [commitSuccess, setCommitSuccess] = useState('');
    const [showDiffViewer, setShowDiffViewer] = useState(false);
    const [diffActivePath, setDiffActivePath] = useState('');
    const [diffEntries, setDiffEntries] = useState<DiffFileEntry[]>([]);
    const [lastFailedCheck, setLastFailedCheck] = useState<{ label: string; command: string; directory: string; output: string } | null>(null);
    const [runningScript, setRunningScript] = useState<string | null>(null);
    const [repoScripts, setRepoScripts] = useState<{ label: string; command: string; directory: string }[]>([]);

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
    const drafts = useRef(recovery.drafts);
    const pushed = useRef(recovery.pushed);
    const pushedShas = useRef(recovery.shas);
    useEffect(() => {
        // Scoped to this tab and the project. Never include access tokens or secret files.
        const safeEntries = (map: Map<string, string>) => [...map].filter(([path]) => safePath(path));
        const snapshot = { drafts: safeEntries(drafts.current), pushed: safeEntries(pushed.current), shas: safeEntries(pushedShas.current) };
        let failed = snapshot.drafts.length !== drafts.current.size;
        try {
            if (snapshot.drafts.length || snapshot.pushed.length) sessionStorage.setItem(recoveryKey, JSON.stringify(snapshot));
            else sessionStorage.removeItem(recoveryKey);
        } catch {
            failed = true;
            try { sessionStorage.removeItem(recoveryKey); } catch { /* Storage disabled */ }
        }
        setRecoveryFailed(failed);
        if (!failed || !modifiedFiles.size) return;
        const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [modifiedFiles, recoveryKey]);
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
    const pendingLog = useRef<string[]>([]);
    const logTerminal = (message: string) => {
        if (terminalRef.current) terminalRef.current.writeln(message);
        else pendingLog.current = [...pendingLog.current.slice(-49), message];
    };
    const terminalRef = useRef<XTerm | null>(null);
    const fitAddonRef = useRef<FitAddon | null>(null);
    const terminalContainerRef = useRef<HTMLDivElement | null>(null);
    const iframeRef = useRef<HTMLIFrameElement | null>(null);
    const mainContentRef = useRef<HTMLDivElement | null>(null);

    // Check if repo has package.json and discover safe one-tap cloud scripts
    useEffect(() => {
        if (!container?.files) return;
        const all = [...container.files, ...createdFiles];
        const pkgs = all.filter(f => {
            const p = (f.relativePath || f.name).toLowerCase();
            return p === 'package.json' || /^[^/]+\/package\.json$/.test(p);
        });
        setHasPackageJson(pkgs.length > 0);
        let cancelled = false;
        const safeNames = ['typecheck', 'test', 'build', 'lint'];
        const discovered: { label: string; command: string; directory: string }[] = [];
        Promise.all(pkgs.slice(0, 4).map(async f => {
            const fullPath = f.relativePath || f.name;
            const dir = fullPath.includes('/') ? fullPath.slice(0, fullPath.lastIndexOf('/')) : '';
            const prefix = dir ? dir + ': ' : '';
            let raw = drafts.current.get(fullPath) ?? pushed.current.get(fullPath) ?? agentFileCache.current.get(fullPath);
            if (raw === undefined && !f.id.startsWith('draft:')) {
                try {
                    const res = await workspaceFile(getFileDownloadUrl(container.id, f.id));
                    if (res.ok) { raw = await res.text(); agentFileCache.current.set(fullPath, raw); }
                } catch { /* ignore */ }
            }
            if (!raw) return;
            try {
                const { scripts = {} } = JSON.parse(raw);
                discovered.push({ label: prefix + 'install', command: 'install', directory: dir });
                for (const name of safeNames) {
                    if (typeof scripts[name] === 'string' && !scripts[name].includes('no test specified')) {
                        discovered.push({ label: prefix + name, command: name, directory: dir });
                    }
                }
            } catch { /* invalid JSON */ }
        })).then(() => {
            if (cancelled) return;
            if (all.some(f => (f.relativePath || f.name).toLowerCase().endsWith('.py'))) {
                discovered.push({ label: 'pytest', command: 'pytest', directory: '' });
            }
            setRepoScripts(discovered);
        });
        return () => { cancelled = true; };
    }, [container?.files, createdFiles, modifiedFiles]);

    // Load container data
    useEffect(() => {
        const loadContainer = async () => {
            try {
                const data = initialContainer ?? await getContainerById(importResult.containerId);
                if (data) {
                    const paths = new Set(data.files.map(f => f.relativePath || f.name));
                    const restored: FileMeta[] = [];
                    for (const [path, content] of new Map([...pushed.current, ...drafts.current])) {
                        if (!paths.has(path)) restored.push({ id: 'draft:' + path, name: path.split('/').pop()!, relativePath: path,
                            size: content.length, type: 'text/plain', createdAt: Date.now() });
                    }
                    setCreatedFiles(restored);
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
    }, [importResult.containerId, initialContainer]);

    // Build file tree (filtered when search query is entered)
    const fileTree = useMemo(() => {
        if (!container?.files) return [];
        const all = [...container.files, ...createdFiles];
        const q = fileSearch.trim().toLowerCase();
        const filtered = q ? all.filter(f => (f.relativePath || f.name).toLowerCase().includes(q)) : all;
        return buildFileTree(filtered);
    }, [container?.files, createdFiles, fileSearch]);

    const effectiveExpandedDirs = useMemo(() => {
        if (!fileSearch.trim()) return expandedDirs;
        const auto = new Set<string>(expandedDirs);
        const walk = (nodes: TreeNode[]) => {
            for (const n of nodes) {
                if (n.isDir) { auto.add(n.path); walk(n.children); }
            }
        };
        walk(fileTree);
        return auto;
    }, [fileSearch, expandedDirs, fileTree]);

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
        setLoadFailed(false);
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
        const cached = agentFileCache.current.get(path);
        if (cached !== undefined) {
            setFileContent(cached);
            return;
        }
        setFileLoading(true);
        workspaceFile(getFileDownloadUrl(container.id, file.id))
            .then(response => {
                if (!response.ok) throw new Error('Failed to fetch');
                return response.text();
            })
            .then(text => {
                if (!cancelled) { agentFileCache.current.set(path, text); setFileContent(text); }
            })
            .catch(() => { if (!cancelled) setLoadFailed(true); })
            .finally(() => { if (!cancelled) setFileLoading(false); });
        return () => { cancelled = true; };
    }, [selectedFile, container]);

    // ─── Terminal setup ──────────────────────────────────────────────

    useEffect(() => {
        if (bottomPanel !== 'terminal' || !terminalContainerRef.current) return;
        if (terminalRef.current) {
            const element = terminalRef.current.element;
            if (element && element.parentElement !== terminalContainerRef.current) terminalContainerRef.current.appendChild(element);
            setTimeout(() => fitAddonRef.current?.fit(), 50);
            return;
        }

        const term = new XTerm({
            theme: {
                background: '#ffffff',
                foreground: '#253454',
                cursor: '#2563eb',
                cursorAccent: '#ffffff',
                selectionBackground: '#2563eb33',
                black: '#0f172a',
                red: '#ef4444',
                green: '#15803d',
                yellow: '#2563eb',
                blue: '#3b82f6',
                magenta: '#a855f7',
                cyan: '#087b94',
                white: '#253454',
                brightBlack: '#52525b',
                brightRed: '#b91c1c',
                brightGreen: '#047857',
                brightYellow: '#275adc',
                brightBlue: '#1d4ed8',
                brightMagenta: '#7e22ce',
                brightCyan: '#087b94',
                brightWhite: '#162542',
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

        setTimeout(() => fitAddonRef.current?.fit(), 50);

        terminalRef.current = term;
        fitAddonRef.current = fitAddon;

        if (containerStatus === 'idle') {
            // Show welcome message
            term.writeln('\x1b[1;33m  ╔═══════════════════════════════════════╗\x1b[0m');
            term.writeln('\x1b[1;33m  ║\x1b[0m   \x1b[1;37mCode Dock Sandbox Terminal\x1b[0m           \x1b[1;33m║\x1b[0m');
            term.writeln('\x1b[1;33m  ╚═══════════════════════════════════════╝\x1b[0m');
            term.writeln('');
            term.writeln('  \x1b[90mClick \x1b[1;32m▶ Run\x1b[0m\x1b[90m to boot the development environment.\x1b[0m');
            term.writeln('  \x1b[90mThis will install dependencies and start the dev server.\x1b[0m');
            term.writeln('');
        }

        pendingLog.current.splice(0).forEach(line => term.writeln(line));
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
            terminalRef.current = null;
            fitAddonRef.current = null;
            cloudRequest.current?.abort();
            if (cloud.current) void stopCloudSandbox(cloud.current.key).catch(() => {});
            cloud.current = null;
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

    const cloudRequest = useRef<AbortController | null>(null);
    const [syncing, setSyncing] = useState(false);
    const syncCloud = async (preview: boolean, signal?: AbortSignal, command?: string, directory?: string) => {
        signal?.throwIfAborted();
        if (cloudRequest.current) throw new Error('Cloud workspace is busy.');
        const controller = new AbortController();
        const cancel = () => controller.abort();
        signal?.addEventListener('abort', cancel, { once: true });
        cloudRequest.current = controller;
        setSyncing(true);
        try {
            const files = overlay();
            if (!cloud.current) {
                setContainerStatus('booting');
                setStatusMessage('Creating isolated cloud workspace…');
                const result = await runCloud(importResult.repoInfo, undefined, files, preview, controller.signal);
                cloud.current = result;
                controller.signal.throwIfAborted();
                setContainerStatus('ready');
                setPreviewUrl(result.url);
                if (!command) return result;
            }
            const result = await runCloud(importResult.repoInfo, cloud.current.key, files, preview, controller.signal, command, directory);
            controller.signal.throwIfAborted();
            cloud.current = result;
            setPreviewUrl(result.url);
            if (preview && iframeRef.current && result.url) iframeRef.current.src = result.url;
            return result;
        } catch (error) {
            if (!cloud.current || (error instanceof Error && error.message.includes('session expired'))) resetCloud();
            throw error;
        } finally {
            signal?.removeEventListener('abort', cancel);
            cloudRequest.current = null;
            setSyncing(false);
        }
    };

    const startCloudSandboxFlow = async () => {
        if (agentLoading || syncing || !['idle', 'ready'].includes(containerStatus)) return;
        setBottomPanel('terminal');
        logTerminal('Starting preview with current drafts…');
        try {
            const result = await syncCloud(true);
            setStatusMessage('Cloud preview running');
            setBottomPanel('preview');
            logTerminal('Preview: ' + result.url);
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Failed to start cloud sandbox';
            setContainerStatus(cloud.current ? 'ready' : 'error');
            setStatusMessage(message);
            logTerminal(message);
        }
    };

    const stopCloudSandboxFlow = async () => {
        if (!cloud.current || agentLoading || syncing) return;
        setContainerStatus('stopping');
        try {
            await stopCloudSandbox(cloud.current.key);
            resetCloud();
            logTerminal('Cloud workspace stopped.');
        } catch (error) {
            if (error instanceof Error && error.message.includes('session expired')) resetCloud();
            else {
                setContainerStatus('ready');
                logTerminal('Unable to stop sandbox. Please retry.');
            }
        }
    };

    const runScriptInCloud = async (script: { label: string; command: string; directory: string }) => {
        if (agentLoading || syncing || runningScript || containerStatus === 'booting' || containerStatus === 'stopping') return;
        setBottomPanel('terminal');
        setRunningScript(script.label);
        setLastFailedCheck(null);
        logTerminal(`\r\n\x1b[1;33m$ ${script.command}\x1b[0m [90m(${script.directory || '.'})\x1b[0m`);
        try {
            const result = await syncCloud(false, undefined, script.command, script.directory);
            const out = result.output || '';
            if (out) logTerminal(out.replace(/\n/g, '\r\n'));
            if ((result.exitCode ?? 0) === 0) {
                logTerminal('\x1b[1;32m✓ Passed\x1b[0m');
            } else {
                logTerminal(`\x1b[1;31m✗ Failed (exit ${result.exitCode ?? 1})\x1b[0m`);
                setLastFailedCheck({ label: script.label, command: script.command, directory: script.directory, output: out.slice(-4000) });
            }
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Script execution failed';
            logTerminal('\x1b[1;31m' + msg + '\x1b[0m');
            setLastFailedCheck({ label: script.label, command: script.command, directory: script.directory, output: msg });
            setContainerStatus(cloud.current ? 'ready' : 'error');
            setStatusMessage(msg);
        } finally {
            setRunningScript(null);
        }
    };

    const fixErrorWithAI = () => {
        if (!lastFailedCheck) return;
        setShowSidebar(false);
        setShowMobileMenu(false);
        setShowAgentPanel(true);
        setOpenAgentDrawer('none');
        setSettings(prev => ({ ...prev, mode: 'agent', context: true }));
        setAgentInput(`Fix the failing check "${lastFailedCheck.label}" (command: ${lastFailedCheck.command} in ${lastFailedCheck.directory || '.'}):\n\n\`\`\`\n${lastFailedCheck.output}\n\`\`\``);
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
            setModifiedFiles(new Set(drafts.current.keys()));
        }
        setIsEditing(false);
        setSelectedFile(node);
        if (window.innerWidth < 768) {
            setShowSidebar(false);
            setBottomPanel(null);
        }
    }, [isEditing, selectedFile, modifiedFiles, editedContent]);

    // ─── Edit & Push handlers ────────────────────────────────────────

    const revertFile = useCallback((path: string) => {
        if (activeRequest.current) return;
        invalidateUndo();
        drafts.current.delete(path);
        const isDraftOnly = !pushed.current.has(path) && createdFiles.some(f => f.relativePath === path);
        if (isDraftOnly) {
            setCreatedFiles(prev => prev.filter(file => file.relativePath !== path));
            if (selectedFile?.path === path) setSelectedFile(null);
        } else if (selectedFile?.path === path) {
            setIsEditing(false);
            setEditedContent(fileContent);
        }
        setModifiedFiles(new Set(drafts.current.keys()));
        setCommitSelected(prev => {
            const next = new Set(prev);
            next.delete(path);
            return next;
        });
        setDiffEntries(prev => {
            const next = prev.filter(e => e.path !== path);
            if (next.length === 0) setShowDiffViewer(false);
            else if (diffActivePath === path) setDiffActivePath(next[0].path);
            return next;
        });
    }, [createdFiles, selectedFile, fileContent, diffActivePath]);

    const openDiffViewer = useCallback(async (targetPath?: string) => {
        if (!container || !modifiedFiles.size) return;
        const paths = [...modifiedFiles];
        const byPath = new Map([...container.files, ...createdFiles].map(f => [f.relativePath || f.name, f]));
        const entries: DiffFileEntry[] = [];
        for (const filePath of paths) {
            const modified = drafts.current.get(filePath) ?? '';
            const file = byPath.get(filePath);
            const isNew = Boolean(file?.id.startsWith('draft:') && !pushed.current.has(filePath));
            let original = '';
            if (!isNew) {
                original = pushed.current.get(filePath) ?? agentFileCache.current.get(filePath) ?? '';
                if (!original && file) {
                    try {
                        const res = await workspaceFile(getFileDownloadUrl(container.id, file.id));
                        if (res.ok) {
                            original = await res.text();
                            agentFileCache.current.set(filePath, original);
                        }
                    } catch { /* fallback empty */ }
                }
            }
            entries.push({ path: filePath, original, modified, isNew });
        }
        setDiffEntries(entries);
        setDiffActivePath(targetPath && paths.includes(targetPath) ? targetPath : paths[0]);
        setShowDiffViewer(true);
    }, [container, createdFiles, modifiedFiles]);

    const handleToggleEdit = useCallback(() => {
        if (activeRequest.current) return;
        if (!isEditing) {
            setEditedContent(fileContent);
            setIsEditing(true);
        } else {
            if (selectedFile && modifiedFiles.has(selectedFile.path)) {
                if (!window.confirm('Discard unsaved changes?')) return;
                revertFile(selectedFile.path);
                return;
            }
            setIsEditing(false);
        }
    }, [isEditing, fileContent, selectedFile, modifiedFiles, revertFile]);

    const updateDraft = useCallback((content: string) => {
        if (!selectedFile || activeRequest.current) return;
        invalidateUndo();
        setEditedContent(content);
        const { path } = selectedFile;
        const changed = content !== fileContent || loadFailed ||
            (selectedFile.file?.id.startsWith('draft:') && !pushed.current.has(path));
        if (changed) drafts.current.set(path, content);
        else drafts.current.delete(path);
        setModifiedFiles(new Set(drafts.current.keys()));
    }, [selectedFile, fileContent, loadFailed]);

    const handleOpenCommitModal = useCallback(() => {
        if (activeRequest.current || !modifiedFiles.size) return;
        const all = new Set(modifiedFiles);
        setCommitSelected(all);
        setCommitMessage(all.size === 1 ? 'Update ' + [...all][0] : `Update ${all.size} files`);
        setCommitError('');
        setCommitSuccess('');
        setCommitUrl('');
        setShowCommitModal(true);
    }, [modifiedFiles]);

    const handleCommit = async () => {
        const chosen = [...commitSelected].filter(path => modifiedFiles.has(path) && drafts.current.get(path) !== undefined);
        if (!chosen.length || !commitMessage.trim() || !githubToken.trim() || isCommitting) return;
        setIsCommitting(true);
        setCommitError('');
        setCommitSuccess('');
        setCommitUrl('');
        try {
            const { owner, repo, branch } = importResult.repoInfo;
            const getExpectedSha = (filePath: string) => {
                const imported = container?.files.find(f => (f.relativePath || f.name) === filePath);
                return pushedShas.current.get(filePath) ?? (imported ? imported.blobSha : null);
            };

            if (chosen.length === 1) {
                const target = chosen[0];
                const content = drafts.current.get(target)!;
                const result = await commitToGitHub(owner, repo, branch, target, content, commitMessage.trim(), githubToken.trim(), getExpectedSha(target));
                if (result.success) {
                    invalidateUndo();
                    drafts.current.delete(target);
                    pushed.current.set(target, content);
                    if (result.content?.sha) pushedShas.current.set(target, result.content.sha);
                    agentFileCache.current.set(target, content);
                    if (selectedFile?.path === target) setFileContent(content);
                    const remaining = new Set(drafts.current.keys());
                    setModifiedFiles(remaining);
                    setCommitSelected(new Set(remaining));
                    setCommitSuccess('Committed ' + target + ' · ' + result.commitSha.substring(0, 7));
                    setCommitUrl(result.commitUrl || '');
                    if (!remaining.size) setGithubToken('');
                }
            } else {
                const payload = chosen.map(filePath => ({
                    path: filePath,
                    content: drafts.current.get(filePath)!,
                    expectedSha: getExpectedSha(filePath),
                }));
                const result = await commitBatchToGitHub(owner, repo, branch, payload, commitMessage.trim(), githubToken.trim());
                if (result.success) {
                    invalidateUndo();
                    for (const item of result.files) {
                        const content = drafts.current.get(item.path)!;
                        drafts.current.delete(item.path);
                        pushed.current.set(item.path, content);
                        if (item.sha) pushedShas.current.set(item.path, item.sha);
                        agentFileCache.current.set(item.path, content);
                        if (selectedFile?.path === item.path) setFileContent(content);
                    }
                    const remaining = new Set(drafts.current.keys());
                    setModifiedFiles(remaining);
                    setCommitSelected(new Set(remaining));
                    setCommitSuccess(`Committed ${result.files.length} files atomically · ${result.commitSha.substring(0, 7)}`);
                    setCommitUrl(result.commitUrl || '');
                    if (!remaining.size) setGithubToken('');
                }
            }
        } catch (err) {
            setCommitError(err instanceof Error ? err.message : 'Failed to commit');
        } finally {
            setIsCommitting(false);
        }
    };

    // ─── AI Agent handlers ──────────────────────────────────────────

    const handleSendAgentMessage = async () => {
        const message = agentInput.trim();
        if (syncing || !container || !message || activeRequest.current || !ready(connection) || chatLoading ||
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
            const response = await workspaceFile(getFileDownloadUrl(container.id, file.id), { signal });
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
                    logTerminal('$ ' + command + ' in ' + (dir || '.'));
                    try {
                        const result = await syncCloud(false, signal, command, dir);
                        logTerminal((result.output || '').replace(/\n/g, '\r\n'));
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
                const preview = [...entries.map(file => file.relativePath || file.name), ...pending.keys()].some(p => /(^|\/)package\.json$/.test(p));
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
        if (!prior || agentLoading || syncing || prior.version !== version.current) return;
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

    const handleCopyUrl = useCallback(async () => {
        const url = `${window.location.origin}${window.location.pathname}${importResult.sandboxUrl}`;
        try { await navigator.clipboard.writeText(url); }
        catch { window.prompt('Copy this project link', url); return; }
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
                sessionStorage.removeItem('sandbox-pass-' + importResult.containerId);
                sessionStorage.removeItem('sandbox-info-' + importResult.containerId);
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
                activeRequest.current?.abort();
                cloudRequest.current?.abort();
                void removeChat(chatId).catch(() => {});
                // Clean up session storage
                sessionStorage.removeItem(recoveryKey);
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
        setShowSidebar(false);
        setShowAgentPanel(false);
        setShowMobileMenu(false);
        if (bottomPanel === tab) {
            setBottomPanel(null);
        } else {
            setBottomPanel(tab);
            setTimeout(() => fitAddonRef.current?.fit(), 100);
        }
    }, [bottomPanel]);

    const askAgentAboutFile = useCallback((filePath: string) => {
        setShowSidebar(false);
        setShowMobileMenu(false);
        setShowAgentPanel(true);
        setOpenAgentDrawer('none');
        setAgentInput(prev => {
            const mention = '@' + filePath;
            if (prev.includes(mention)) return prev;
            return prev.trim() ? prev.trim() + ' ' + mention + ' ' : mention + ' ';
        });
    }, []);

    const copyAssistantReply = useCallback(async (text: string, idx: number) => {
        try {
            await navigator.clipboard.writeText(text);
            setCopiedReplyIdx(idx);
            window.setTimeout(() => setCopiedReplyIdx(prev => prev === idx ? null : prev), 1800);
        } catch { /* ignore clipboard errors */ }
    }, []);

    const _language = selectedFile ? getLanguageFromFilename(selectedFile.name) : 'text';
    void _language;
    const statusBadge = useMemo(() => {
        const configs: Record<ContainerStatus, { color: string; icon: React.ReactNode; text: string }> = {
            idle: { color: 'text-slate-500', icon: null, text: '' },
            booting: { color: 'text-blue-600', icon: <Loader2 className="h-3.5 w-3.5 animate-spin" />, text: 'Booting Cloud VM...' },
            stopping: { color: 'text-slate-600', icon: <Loader2 className="h-3.5 w-3.5 animate-spin" />, text: 'Stopping…' },
            error: { color: 'text-red-700', icon: <AlertCircle className="h-3.5 w-3.5" />, text: 'Error' },
            ready: { color: 'text-green-700', icon: <div className="h-2 w-2 rounded-full bg-green-400 animate-pulse" />, text: 'Ready' },
        };
        return configs[containerStatus];
    }, [containerStatus]);

    // Loading state
    if (loading) {
        return (
            <div className="flex items-center justify-center h-[calc(100dvh-40px)] bg-slate-50">
                <div className="text-center">
                    <svg className="animate-spin h-10 w-10 text-blue-600 mx-auto mb-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                    <p className="text-slate-600 text-lg">Loading sandbox...</p>
                </div>
            </div>
        );
    }

    // Error state
    if (error || !container) {
        return (
            <div className="flex items-center justify-center h-[calc(100dvh-40px)] bg-slate-50">
                <div className="text-center">
                    <p className="text-red-700 text-lg mb-4">{error || 'Something went wrong'}</p>
                    <button
                        onClick={onClose}
                        className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-300 transition-colors"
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
            <div className="flex flex-col h-[calc(100dvh-40px)] bg-slate-50">
                {/* Top Bar */}
                <div className="relative flex items-center justify-between px-2.5 sm:px-3 gap-2 h-11 md:h-auto md:py-1.5 bg-white/80 border-b border-slate-200 flex-shrink-0 z-30">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                        {/* Mobile Explorer toggle */}
                        <button
                            type="button"
                            aria-label="Toggle file explorer"
                            aria-expanded={showSidebar}
                            onClick={() => { setShowMobileMenu(false); setShowAgentPanel(false); setShowSidebar(!showSidebar); }}
                            className="md:hidden relative p-2 -ml-1 rounded-lg hover:bg-slate-200 active:bg-slate-300 text-slate-700 shrink-0"
                        >
                            <Menu className="h-4 w-4" />
                            {modifiedFiles.size > 0 && (
                                <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-blue-600" />
                            )}
                        </button>

                        {/* Mobile active file / repo summary */}
                        <div className="md:hidden min-w-0 flex items-center gap-1.5 flex-1">
                            {containerStatus !== 'idle' && statusBadge.icon && (
                                <span className={`shrink-0 ${statusBadge.color}`}>{statusBadge.icon}</span>
                            )}
                            <span className="text-xs font-medium text-slate-800 truncate">
                                {selectedFile ? selectedFile.name : `${importResult.fileCount} files`}
                            </span>
                            {selectedFile && modifiedFiles.has(selectedFile.path) && (
                                <span className="h-1.5 w-1.5 rounded-full bg-blue-600 shrink-0" />
                            )}
                        </div>

                        {/* Desktop language & stars */}
                        <div className="hidden md:flex items-center gap-2 min-w-0">
                            {repoInfo.language && (
                                <span className="text-xs text-blue-600/80 bg-blue-600/10 px-2 py-0.5 rounded-full">
                                    {repoInfo.language}
                                </span>
                            )}
                            {repoInfo.stars > 0 && (
                                <span className="flex items-center gap-1 text-xs text-slate-500">
                                    <Star className="h-3 w-3" /> {repoInfo.stars.toLocaleString()}
                                </span>
                            )}
                        </div>
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        {/* Desktop status badge */}
                        {containerStatus !== 'idle' && statusBadge.text && (
                            <span className={`items-center gap-1.5 text-xs ${statusBadge.color} hidden md:flex`}>
                                {statusBadge.icon}
                                {statusBadge.text}
                            </span>
                        )}

                        {containerStatus === 'ready' && (
                            <button
                                disabled={agentLoading || syncing}
                                onClick={startCloudSandboxFlow}
                                className="hidden sm:inline-flex text-xs text-emerald-700 hover:text-emerald-700 px-2 py-1 rounded-md hover:bg-emerald-500/10 transition-colors"
                            >
                                {syncing ? 'Syncing…' : previewUrl ? 'Sync & run' : 'Start preview'}
                            </button>
                        )}
                        {containerStatus === 'idle' ? (
                            <button
                                disabled={agentLoading}
                                onClick={startCloudSandboxFlow}
                                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs bg-green-600 text-white rounded-lg hover:bg-green-500 active:bg-green-700 transition-colors font-medium"
                                title="Run project in cloud"
                            >
                                <Play className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">Run (Cloud)</span>
                                <span className="sm:hidden">Run</span>
                            </button>
                        ) : containerStatus === 'error' ? (
                            <button
                                onClick={() => { setContainerStatus('idle'); setStatusMessage(''); }}
                                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs bg-red-600/80 text-white rounded-lg hover:bg-red-500 transition-colors font-medium"
                            >
                                <RefreshCw className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">Clear Error</span>
                            </button>
                        ) : (
                            <button
                                disabled={agentLoading || syncing || containerStatus === 'booting' || containerStatus === 'stopping'}
                                onClick={stopCloudSandboxFlow}
                                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs bg-red-600/80 text-white rounded-lg hover:bg-red-500 transition-colors font-medium"
                                title="Stop Cloud Sandbox"
                            >
                                <Square className="h-3 w-3" />
                                {containerStatus === 'booting' ? 'Starting…' : containerStatus === 'stopping' ? 'Stopping…' : 'Stop'}
                            </button>
                        )}

                        {/* Commit & Push button */}
                        {recoveryFailed && modifiedFiles.size > 0 && (
                            <span className="hidden md:inline text-xs text-blue-600">Draft recovery unavailable</span>
                        )}
                        {modifiedFiles.size > 0 && (
                            <button
                                disabled={agentLoading}
                                onClick={handleOpenCommitModal}
                                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs bg-blue-700 text-white rounded-lg hover:bg-blue-600 active:bg-blue-700 transition-colors font-medium"
                                title="Commit & push changes to GitHub"
                            >
                                <GitCommit className="h-3.5 w-3.5" />
                                <span className="hidden md:inline">Commit &amp; Push</span>
                                <span className="bg-white/20 text-white text-[10px] px-1.5 py-0.5 rounded-full font-bold">
                                    {modifiedFiles.size}
                                </span>
                            </button>
                        )}

                        <span className="text-xs text-slate-500 hidden md:inline">
                            {importResult.fileCount} files
                        </span>

                        {/* Desktop Agent Panel Toggle */}
                        <button
                            onClick={() => { setShowSidebar(false); setShowAgentPanel(!showAgentPanel); }}
                            className={`hidden md:flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg transition-colors font-medium border ${
                                showAgentPanel
                                    ? 'bg-purple-600/20 text-purple-700 border-purple-500/40'
                                    : 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-300'
                            }`}
                            title="Toggle AI Agent panel"
                        >
                            <Bot className="h-3.5 w-3.5" />
                            <span>Agent</span>
                            {agentLoading && (
                                <span className="h-1.5 w-1.5 rounded-full bg-purple-400 animate-pulse" />
                            )}
                        </button>

                        {/* Desktop Secondary Actions */}
                        <div className="hidden md:flex items-center gap-2">
                            {isTemporary ? (
                                <button
                                    onClick={() => setShowSaveModal(true)}
                                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-emerald-600 text-white rounded-lg hover:bg-emerald-500 transition-colors font-medium"
                                    title="Save this sandbox as a container with a password"
                                >
                                    <Save className="h-3.5 w-3.5" />
                                    <span>Save</span>
                                </button>
                            ) : (
                                <button
                                    onClick={() => setShowDeleteModal(true)}
                                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-red-600/80 text-white rounded-lg hover:bg-red-500 transition-colors font-medium"
                                    title="Delete this container"
                                >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    <span>Delete</span>
                                </button>
                            )}

                            <button
                                onClick={handleCopyUrl}
                                title="Copy private link (only your account can open it)"
                                className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-300 transition-colors border border-slate-300"
                            >
                                {copied ? <Check className="h-3.5 w-3.5 text-green-700" /> : <Share2 className="h-3.5 w-3.5" />}
                                <span>{copied ? 'Copied!' : 'Copy link'}</span>
                            </button>
                            <a
                                href={`https://github.com/${repoInfo.owner}/${repoInfo.repo}`}
                                target="_blank"
                                title="Open on GitHub"
                                rel="noopener noreferrer"
                                className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-300 transition-colors border border-slate-300"
                            >
                                <ExternalLink className="h-3.5 w-3.5" />
                                <span>GitHub</span>
                            </a>
                            <button
                                onClick={onClose}
                                className="p-1.5 rounded-md hover:bg-slate-200 text-slate-600 hover:text-slate-800 transition-colors"
                                aria-label="Close IDE"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        {/* Mobile More Menu */}
                        <div className="relative md:hidden">
                            <button
                                type="button"
                                aria-label="More actions"
                                aria-expanded={showMobileMenu}
                                onClick={() => setShowMobileMenu(!showMobileMenu)}
                                className="p-2 -mr-1 rounded-lg text-slate-700 hover:bg-slate-200 active:bg-slate-300 transition-colors"
                            >
                                <MoreVertical className="h-4 w-4" />
                            </button>
                            {showMobileMenu && (
                                <>
                                    <div className="fixed inset-0 z-40" onClick={() => setShowMobileMenu(false)} />
                                    <div className="absolute right-0 top-full mt-1.5 w-52 rounded-xl bg-white border border-slate-300 shadow-2xl py-1.5 z-50 text-sm">
                                        {containerStatus === 'ready' && (
                                            <button
                                                disabled={agentLoading || syncing}
                                                onClick={() => { setShowMobileMenu(false); startCloudSandboxFlow(); }}
                                                className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-emerald-700 hover:bg-slate-200 active:bg-slate-300 text-left disabled:opacity-40"
                                            >
                                                <RefreshCw className="h-4 w-4" />
                                                <span>{syncing ? 'Syncing…' : previewUrl ? 'Sync & run' : 'Start preview'}</span>
                                            </button>
                                        )}
                                        {isTemporary ? (
                                            <button
                                                onClick={() => { setShowMobileMenu(false); setShowSaveModal(true); }}
                                                className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-emerald-700 hover:bg-slate-200 active:bg-slate-300 text-left"
                                            >
                                                <Save className="h-4 w-4" />
                                                <span>Save Sandbox</span>
                                            </button>
                                        ) : (
                                            <button
                                                onClick={() => { setShowMobileMenu(false); setShowDeleteModal(true); }}
                                                className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-red-700 hover:bg-slate-200 active:bg-slate-300 text-left"
                                            >
                                                <Trash2 className="h-4 w-4" />
                                                <span>Delete Container</span>
                                            </button>
                                        )}
                                        <button
                                            onClick={() => { setShowMobileMenu(false); handleCopyUrl(); }}
                                            className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-slate-800 hover:bg-slate-200 active:bg-slate-300 text-left"
                                        >
                                            {copied ? <Check className="h-4 w-4 text-green-700" /> : <Share2 className="h-4 w-4" />}
                                            <span>{copied ? 'Link Copied!' : 'Copy private link'}</span>
                                        </button>
                                        <a
                                            href={`https://github.com/${repoInfo.owner}/${repoInfo.repo}`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            onClick={() => setShowMobileMenu(false)}
                                            className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-slate-800 hover:bg-slate-200 active:bg-slate-300"
                                        >
                                            <ExternalLink className="h-4 w-4" />
                                            <span>Open on GitHub</span>
                                        </a>
                                        <div className="my-1 border-t border-slate-200" />
                                        <button
                                            onClick={() => { setShowMobileMenu(false); onClose(); }}
                                            className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-slate-700 hover:bg-slate-200 active:bg-slate-300 text-left"
                                        >
                                            <X className="h-4 w-4" />
                                            <span>Exit IDE</span>
                                        </button>
                                    </div>
                                </>
                            )}
                        </div>
                    </div>
                </div>

                {/* Main Content */}
                <div className="relative flex flex-1 overflow-hidden" ref={mainContentRef}>
                    {/* Sidebar - File Tree */}
                    <div
                        className={`${showSidebar ? 'flex' : 'hidden'} md:flex flex-col w-[82vw] max-w-[320px] md:w-64 lg:w-72 shrink-0 bg-white md:bg-white/50 border-r border-slate-200 overflow-hidden absolute md:relative z-20 inset-y-0 left-0 shadow-2xl md:shadow-none`}
                    >
                        <div className="flex items-center justify-between px-3 py-2.5 border-b border-slate-200/80 shrink-0">
                            <div className="flex items-center gap-2 min-w-0">
                                <span className="text-xs font-semibold text-slate-600 uppercase tracking-wider">Explorer</span>
                                {modifiedFiles.size > 0 && (
                                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-blue-600/20 text-blue-600">
                                        {modifiedFiles.size} edited
                                    </span>
                                )}
                            </div>
                            <button
                                type="button"
                                aria-label="Close file explorer"
                                onClick={() => setShowSidebar(false)}
                                className="md:hidden p-1.5 -mr-1 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-200"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>
                        <div className="p-2 border-b border-slate-200/60 shrink-0">
                            <div className="relative">
                                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500 pointer-events-none" />
                                <input
                                    type="search"
                                    value={fileSearch}
                                    onChange={(e) => setFileSearch(e.target.value)}
                                    placeholder="Filter files..."
                                    aria-label="Filter files"
                                    className="w-full pl-8 pr-7 py-2 md:py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-base md:text-xs text-slate-800 placeholder-slate-500 outline-none focus:border-blue-600/50"
                                />
                                {fileSearch && (
                                    <button
                                        type="button"
                                        aria-label="Clear filter"
                                        onClick={() => setFileSearch('')}
                                        className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-700"
                                    >
                                        <X className="h-3.5 w-3.5" />
                                    </button>
                                )}
                            </div>
                        </div>
                        <div className="flex-1 overflow-y-auto touch-scroll py-1">
                            {fileTree.length === 0 ? (
                                <p className="px-3 py-6 text-center text-xs text-slate-500">
                                    No files match "{fileSearch}"
                                </p>
                            ) : (
                                fileTree.map((node) => (
                                    <TreeItem
                                        key={node.path}
                                        node={node}
                                        depth={0}
                                        selectedPath={selectedFile?.path || null}
                                        expandedDirs={effectiveExpandedDirs}
                                        modifiedFiles={modifiedFiles}
                                        onToggleDir={handleToggleDir}
                                        onSelectFile={handleSelectFile}
                                    />
                                ))
                            )}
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
                            className={`flex-1 flex flex-col overflow-hidden min-w-0 ${bottomPanel ? 'max-md:hidden' : ''}`}
                            style={bottomPanel ? { height: `${100 - panelHeight}%`, flex: 'none' } : {}}
                        >
                            {selectedFile ? (
                                <>
                                    {/* File Tab Bar */}
                                    <div className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-white border-b border-slate-200 flex-shrink-0 min-w-0">
                                        <div className="flex items-center gap-1.5 text-xs sm:text-sm px-2 py-1.5 sm:py-1 bg-slate-100 rounded-lg text-slate-800 min-w-0 truncate">
                                            {getFileIcon(selectedFile.name)}
                                            <span className="truncate">{selectedFile.path}</span>
                                            {modifiedFiles.has(selectedFile.path) && (
                                                <span className="h-2 w-2 rounded-full bg-blue-600 flex-shrink-0" title="Modified" />
                                            )}
                                        </div>
                                        {selectedFile.file && !selectedFile.file.id.startsWith('draft:') && (
                                            <span className="text-xs text-slate-500 ml-1 hidden lg:inline shrink-0">
                                                {formatFileSize(selectedFile.file.size)}
                                            </span>
                                        )}
                                        <div className="ml-auto flex items-center gap-1 shrink-0">
                                            {/* Ask Agent shortcut */}
                                            <button
                                                type="button"
                                                onClick={() => askAgentAboutFile(selectedFile.path)}
                                                className="flex items-center gap-1 px-2 py-1.5 sm:py-1 text-xs rounded-lg bg-purple-600/15 text-purple-700 border border-purple-500/25 hover:bg-purple-600/25 active:bg-purple-600/35 transition-colors"
                                                title="Ask AI Agent about this file"
                                            >
                                                <Sparkles className="h-3.5 w-3.5" />
                                                <span className="hidden sm:inline">Ask AI</span>
                                            </button>
                                            {/* Word wrap toggle */}
                                            {isTextFile(selectedFile.name) && fileContent !== '__BINARY__' && (
                                                <button
                                                    type="button"
                                                    onClick={() => setWordWrap(w => !w)}
                                                    aria-pressed={wordWrap}
                                                    className={`p-1.5 rounded-lg transition-colors ${wordWrap ? 'text-blue-600 bg-blue-600/10' : 'text-slate-500 hover:text-slate-700 hover:bg-slate-200'}`}
                                                    title={wordWrap ? 'Disable word wrap' : 'Enable word wrap'}
                                                >
                                                    <WrapText className="h-3.5 w-3.5" />
                                                </button>
                                            )}
                                            {/* Edit toggle - only for text files */}
                                            {!fileLoading && !loadFailed && isTextFile(selectedFile.name) && fileContent !== '__BINARY__' && (
                                                <button
                                                    onClick={handleToggleEdit}
                                                    className={`flex items-center gap-1 px-2 py-1.5 sm:py-1 text-xs rounded-lg transition-colors ${isEditing
                                                        ? 'bg-blue-600/20 text-blue-600 border border-blue-600/30'
                                                        : 'text-slate-600 hover:text-slate-800 hover:bg-slate-200'
                                                        }`}
                                                    title={isEditing ? 'Exit edit mode' : 'Edit file'}
                                                >
                                                    <Edit3 className="h-3.5 w-3.5" />
                                                    <span className="hidden sm:inline">{isEditing ? 'Editing' : 'Edit'}</span>
                                                </button>
                                            )}
                                            {/* Diff & Revert buttons for modified file */}
                                            {modifiedFiles.has(selectedFile.path) && (
                                                <>
                                                    <button
                                                        type="button"
                                                        onClick={() => openDiffViewer(selectedFile.path)}
                                                        className="flex items-center gap-1 px-2 py-1.5 sm:py-1 text-xs bg-blue-600/15 text-blue-600 rounded-lg border border-blue-600/25 hover:bg-blue-600/25 transition-colors"
                                                        title="Review diff"
                                                    >
                                                        <FileDiff className="h-3.5 w-3.5" />
                                                        <span className="hidden sm:inline">Diff</span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={agentLoading}
                                                        onClick={() => {
                                                            if (window.confirm(`Revert uncommitted changes to "${selectedFile.path}"?`)) revertFile(selectedFile.path);
                                                        }}
                                                        className="p-1.5 text-slate-600 hover:text-red-700 hover:bg-red-500/10 rounded-lg transition-colors"
                                                        title="Revert changes"
                                                    >
                                                        <RotateCcw className="h-3.5 w-3.5" />
                                                    </button>
                                                </>
                                            )}
                                            {/* Commit button for modified file */}
                                            {isEditing && modifiedFiles.has(selectedFile.path) && (
                                                <button
                                                    disabled={agentLoading}
                                                    onClick={handleOpenCommitModal}
                                                    className="flex items-center gap-1 px-2 py-1.5 sm:py-1 text-xs bg-green-600/20 text-green-700 rounded-lg border border-green-500/30 hover:bg-green-600/30 transition-colors"
                                                    title="Commit & push changes (Ctrl+S)"
                                                >
                                                    <Save className="h-3.5 w-3.5" />
                                                    <span className="hidden sm:inline">Push</span>
                                                </button>
                                            )}
                                            {selectedFile.file && !selectedFile.file.id.startsWith('draft:') && (
                                                <button
                                                    onClick={() => downloadWorkspaceFile(container.id, selectedFile.file!.id, selectedFile.name).catch(() => alert('Download failed. Reopen your workspace and try again.'))}
                                                    className="p-1.5 text-slate-500 hover:text-slate-700 transition-colors hidden sm:inline-flex"
                                                    title="Download file"
                                                >
                                                    <Download className="h-4 w-4" />
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    {/* File Content */}
                                    <div className="flex-1 overflow-auto bg-slate-50">
                                        {fileLoading ? (
                                            <div className="flex items-center justify-center h-full">
                                                <svg className="animate-spin h-6 w-6 text-blue-600" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                                </svg>
                                            </div>
                                        ) : loadFailed && !isEditing ? (
                                            <div className="p-5 text-sm text-slate-600">Could not load this file.
                                                <button className="ml-2 text-blue-600" onClick={() => setSelectedFile({ ...selectedFile })}>Retry</button>
                                            </div>
                                        ) : fileContent === '__BINARY__' ? (
                                            <div className="flex flex-col items-center justify-center h-full text-slate-500">
                                                <FileIcon className="h-16 w-16 mb-4 text-slate-500" />
                                                <p className="text-lg font-medium mb-2">Binary File</p>
                                                <p className="text-sm mb-4">This file cannot be displayed as text.</p>
                                                {selectedFile.file && !selectedFile.file.id.startsWith('draft:') && (
                                                    <button
                                                        onClick={() => downloadWorkspaceFile(container.id, selectedFile.file!.id, selectedFile.name).catch(() => alert('Download failed. Reopen your workspace and try again.'))}
                                                        className="flex items-center gap-2 px-4 py-2 bg-blue-600/20 text-blue-600 rounded-lg hover:bg-blue-600/30 transition-colors border border-blue-600/30"
                                                    >
                                                        <Download className="h-4 w-4" />
                                                        Download ({formatFileSize(selectedFile.file.size)})
                                                    </button>
                                                )}
                                            </div>
                                        ) : (
                                            <CodeEditor
                                                value={isEditing ? editedContent : fileContent}
                                                filename={selectedFile.name}
                                                readOnly={!isEditing || agentLoading}
                                                wordWrap={wordWrap}
                                                onChange={isEditing ? updateDraft : undefined}
                                                onSave={() => { if (modifiedFiles.size) handleOpenCommitModal(); }}
                                            />
                                        )}
                                    </div>
                                </>
                            ) : (
                                <div className="flex flex-col items-center justify-center h-full text-slate-500">
                                    <Code2 className="h-16 w-16 mb-4 text-slate-500" />
                                    <h3 className="text-xl font-medium text-slate-600 mb-2">
                                        {repoInfo.owner}/{repoInfo.repo}
                                    </h3>
                                    {repoInfo.description && (
                                        <p className="text-sm text-slate-500 mb-4 max-w-md text-center">
                                            {repoInfo.description}
                                        </p>
                                    )}
                                    <p className="text-sm mb-5 text-center px-4">Select a file to inspect, or ask the AI Agent to explore and edit</p>
                                    <div className="flex flex-wrap items-center justify-center gap-2.5 px-4">
                                        <button
                                            type="button"
                                            onClick={() => setShowSidebar(true)}
                                            className="md:hidden flex items-center gap-2 px-4 py-2.5 bg-slate-100 border border-slate-300 text-slate-800 rounded-xl hover:bg-slate-300 transition-colors font-medium text-sm"
                                        >
                                            <Folder className="h-4 w-4 text-blue-600" />
                                            Browse Files
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => { setShowSidebar(false); setShowAgentPanel(true); }}
                                            className="flex items-center gap-2 px-4 py-2.5 bg-purple-600 text-white rounded-xl hover:bg-purple-500 transition-colors font-medium text-sm"
                                        >
                                            <Bot className="h-4 w-4" />
                                            Ask AI Agent
                                        </button>
                                        {hasPackageJson && containerStatus === 'idle' && (
                                            <button
                                                disabled={agentLoading}
                                                onClick={startCloudSandboxFlow}
                                                className="flex items-center gap-2 px-4 py-2.5 bg-green-600 text-white rounded-xl hover:bg-green-500 transition-colors font-medium text-sm"
                                            >
                                                <Play className="h-4 w-4" />
                                                Run (Cloud)
                                            </button>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Resize Handle (desktop only) */}
                        {bottomPanel && (
                            <div
                                className={`hidden md:flex h-1 bg-slate-100 cursor-row-resize items-center justify-center hover:bg-blue-600/50 transition-colors flex-shrink-0 group ${isResizing ? 'bg-blue-600/50' : ''}`}
                                onMouseDown={handleResizeStart}
                            >
                                <GripHorizontal className="h-3 w-3 text-slate-500 group-hover:text-blue-600 transition-colors" />
                            </div>
                        )}

                        {/* Bottom Panel (full-height on mobile, resizable split on desktop) */}
                        {bottomPanel && (
                            <div
                                className="flex flex-col bg-slate-50 border-t border-slate-200 overflow-hidden flex-1 md:flex-none md:shrink-0"
                                style={typeof window !== 'undefined' && window.innerWidth >= 768 ? { height: `${panelHeight}%` } : undefined}
                            >
                                {/* Panel Tab Bar */}
                                <div className="flex items-center px-2 bg-white border-b border-slate-200 flex-shrink-0">
                                    <button
                                        onClick={() => togglePanel('terminal')}
                                        className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors border-b-2 ${bottomPanel === 'terminal'
                                            ? 'text-blue-600 border-blue-600'
                                            : 'text-slate-500 border-transparent hover:text-slate-700'
                                            }`}
                                    >
                                        <Terminal className="h-3.5 w-3.5" />
                                        Terminal
                                    </button>
                                    <button
                                        onClick={() => togglePanel('preview')}
                                        className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors border-b-2 ${bottomPanel === 'preview'
                                            ? 'text-blue-600 border-blue-600'
                                            : 'text-slate-500 border-transparent hover:text-slate-700'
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
                                                        const frame = iframeRef.current;
                                                        frame.src = 'about:blank';
                                                        window.requestAnimationFrame(() => { frame.src = previewUrl; });
                                                    }
                                                }}
                                                className="p-1 text-slate-500 hover:text-slate-700 transition-colors"
                                                title="Refresh preview"
                                            >
                                                <RefreshCw className="h-3.5 w-3.5" />
                                            </button>
                                        )}
                                        <button
                                            onClick={() => setBottomPanel(null)}
                                            className="p-1 text-slate-500 hover:text-slate-700 transition-colors"
                                            title="Close panel"
                                        >
                                            <X className="h-3.5 w-3.5" />
                                        </button>
                                    </div>
                                </div>

                                {/* One-Tap Script Runner Bar (when Terminal is active) */}
                                {bottomPanel === 'terminal' && (repoScripts.length > 0 || lastFailedCheck) && (
                                    <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white/80 border-b border-slate-200 overflow-x-auto scrollbar-none shrink-0">
                                        {lastFailedCheck && (
                                            <button
                                                type="button"
                                                onClick={fixErrorWithAI}
                                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-purple-600 hover:bg-purple-500 text-white shrink-0 shadow-sm"
                                            >
                                                <Wrench className="h-3.5 w-3.5" />
                                                <span>Fix with AI</span>
                                            </button>
                                        )}
                                        {repoScripts.map(script => {
                                            const active = runningScript === script.label;
                                            return (
                                                <button
                                                    key={script.label}
                                                    type="button"
                                                    disabled={agentLoading || syncing || Boolean(runningScript) || containerStatus === 'booting' || containerStatus === 'stopping'}
                                                    onClick={() => runScriptInCloud(script)}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-mono bg-slate-100 hover:bg-slate-300 active:bg-slate-300 text-slate-800 border border-slate-300/80 disabled:opacity-45 shrink-0 transition-colors"
                                                >
                                                    {active ? <Loader2 className="h-3 w-3 animate-spin text-blue-600" /> : <Play className="h-3 w-3 text-emerald-700" />}
                                                    <span>{script.label}</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}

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
                                                    <div className="flex items-center gap-2 px-3 py-1.5 bg-white/50 border-b border-slate-200/50 flex-shrink-0">
                                                        <div className="flex items-center gap-1.5 flex-1 bg-slate-100 rounded-md px-3 py-1 text-xs text-slate-600 font-mono truncate">
                                                            <div className="h-2 w-2 rounded-full bg-green-400 flex-shrink-0" />
                                                            {previewUrl}
                                                        </div>
                                                        <a
                                                            href={previewUrl}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="p-1 text-slate-500 hover:text-slate-700 transition-colors"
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
                                                <div className="flex flex-col items-center justify-center h-full text-slate-500">
                                                    {containerStatus === 'idle' ? (
                                                        <>
                                                            <Eye className="h-12 w-12 mb-3 text-slate-500" />
                                                            <p className="text-sm font-medium text-slate-600 mb-1">No preview available</p>
                                                            <p className="text-xs text-slate-500 mb-3">Click Run (Cloud) to start the dev server</p>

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
                                                            <AlertCircle className="h-12 w-12 mb-3 text-red-700/60" />
                                                            <p className="text-sm font-medium text-red-700 mb-1">Failed to start</p>
                                                            <p className="text-xs text-slate-500">{statusMessage}</p>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <Loader2 className="h-10 w-10 mb-3 text-blue-600 animate-spin" />
                                                            <p className="text-sm font-medium text-slate-600 mb-1">Starting dev server...</p>
                                                            <p className="text-xs text-slate-500">{statusMessage}</p>
                                                            <p className="text-xs text-slate-500 mt-2">Check the Terminal tab for progress</p>
                                                        </>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}

                                </div>
                            </div>
                        )}

                        {/* Bottom Panel Toggle Bar (desktop only, when panel is closed) */}
                        {!bottomPanel && (
                            <div className="hidden md:flex items-center px-2 py-0.5 bg-white border-t border-slate-200 flex-shrink-0">
                                <button
                                    onClick={() => togglePanel('terminal')}
                                    className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-slate-500 hover:text-slate-700 transition-colors"
                                >
                                    <Terminal className="h-3.5 w-3.5" />
                                    Terminal
                                </button>
                                <button
                                    onClick={() => togglePanel('preview')}
                                    className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-slate-500 hover:text-slate-700 transition-colors"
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

                    {/* Right Side / Mobile Full-Screen Agent Panel */}
                    {showAgentPanel && (
                        <div
                            className="flex flex-col bg-white md:border-l border-slate-200 flex-shrink-0 overflow-hidden max-md:fixed max-md:inset-0 max-md:z-[60] max-md:w-full max-md:h-[100dvh] md:w-[400px]"
                        >
                            {/* Agent Panel Header */}
                            <div className="flex items-center justify-between gap-2 px-3 py-2.5 pt-safe border-b border-slate-200 bg-white shrink-0">
                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                    <div className="h-8 w-8 rounded-xl bg-purple-500/15 border border-purple-500/25 flex items-center justify-center shrink-0">
                                        <Bot className="h-4 w-4 text-purple-700" />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5">
                                            <span className="text-sm font-semibold text-slate-900 truncate">Code Dock Agent</span>
                                            {agentLoading && (
                                                <span className="h-2 w-2 rounded-full bg-purple-400 animate-pulse shrink-0" />
                                            )}
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setOpenAgentDrawer(openAgentDrawer === 'provider' ? 'none' : 'provider')}
                                            className="flex items-center gap-1 text-[11px] text-slate-600 hover:text-slate-800 max-w-full transition-colors"
                                        >
                                            <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${connection.restoring ? 'bg-blue-600 animate-pulse' : ready(connection) ? 'bg-emerald-400' : 'bg-blue-600'}`} />
                                            <span className="truncate">{providers[connection.id].name} · {connection.restoring ? 'Restoring…' : ready(connection) ? connection.model : 'Connect'}</span>
                                            <ChevronDownIcon className={`h-3 w-3 shrink-0 transition-transform ${openAgentDrawer === 'provider' ? 'rotate-180' : ''}`} />
                                        </button>
                                    </div>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                    {agentMessages.length > 0 && (
                                        <button
                                            type="button"
                                            title="Clear conversation"
                                            aria-label="Clear conversation"
                                            disabled={agentLoading}
                                            onClick={() => {
                                                if (window.confirm('Clear this conversation?')) {
                                                    setAgentMessages([]);
                                                    if (rememberChat) persistChat([]);
                                                }
                                            }}
                                            className="p-2 rounded-lg text-slate-600 hover:text-red-700 hover:bg-slate-200 active:bg-slate-300 disabled:opacity-40 transition-colors"
                                        >
                                            <Trash2 className="h-4 w-4" />
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => { setOpenAgentDrawer('none'); setShowAgentPanel(false); }}
                                        className="p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-200 active:bg-slate-300 transition-colors"
                                        aria-label="Close agent panel"
                                    >
                                        <X className="h-5 w-5 md:h-4 md:w-4" />
                                    </button>
                                </div>
                            </div>

                            {/* Compact Mode / Settings Strip with Overlay Drawers */}
                            <div className="relative border-b border-slate-200 bg-white/95 shrink-0 z-20">
                                <TaskControls
                                    value={settings}
                                    update={setSettings}
                                    busy={agentLoading || chatLoading}
                                    connection={connection}
                                    remember={rememberChat}
                                    open={openAgentDrawer === 'settings'}
                                    onOpenChange={open => setOpenAgentDrawer(open ? 'settings' : 'none')}
                                    onRemember={enabled => {
                                        setRememberChat(enabled);
                                        persistChat(enabled ? agentMessages : undefined);
                                    }}
                                />

                                {openAgentDrawer === 'provider' && (
                                    <>
                                        <div
                                            className="fixed inset-0 top-14 bg-black/40 z-10 md:hidden"
                                            onClick={() => setOpenAgentDrawer('none')}
                                        />
                                        <div className="relative z-20 border-t border-slate-200 bg-white max-h-[65dvh] overflow-y-auto touch-scroll shadow-2xl">
                                            <AgentConnections
                                                hideTrigger
                                                open
                                                onOpenChange={open => setOpenAgentDrawer(open ? 'provider' : 'none')}
                                                value={connection}
                                                busy={agentLoading}
                                                context={settings.context}
                                                setContext={enabled => { setSettings(prev => ({ ...prev, context: enabled })); setAgentMessages([]); }}
                                                onChange={next => {
                                                    if (next.id !== connection.id || next.model !== connection.model ||
                                                        next.key !== connection.key || next.accountId !== connection.accountId ||
                                                        next.puterConnected !== connection.puterConnected) setAgentMessages([]);
                                                    setConnection(next);
                                                }}
                                            />
                                        </div>
                                    </>
                                )}
                            </div>

                            {!settings.context && (
                                <div className="px-3 py-1.5 bg-blue-600/10 border-b border-blue-600/20 text-[11px] text-blue-600 flex items-center justify-between shrink-0">
                                    <span>Repository context is off</span>
                                    <button
                                        type="button"
                                        disabled={agentLoading}
                                        onClick={() => { setSettings(prev => ({ ...prev, context: true })); setAgentMessages([]); }}
                                        className="font-semibold underline hover:text-blue-600"
                                    >
                                        Enable
                                    </button>
                                </div>
                            )}

                            {!ready(connection) && !connection.restoring && openAgentDrawer !== 'provider' && (
                                <button
                                    type="button"
                                    onClick={() => setOpenAgentDrawer('provider')}
                                    className="flex items-center gap-2 mx-3 mt-2.5 px-3 py-2.5 rounded-xl bg-blue-600/10 border border-blue-600/25 text-xs text-blue-600 hover:bg-blue-600/15 active:bg-blue-600/20 transition-colors shrink-0 text-left"
                                >
                                    <KeyRound className="h-4 w-4 shrink-0 text-blue-600" />
                                    <span className="flex-1 min-w-0">Connect <strong>{providers[connection.id].name}</strong> to start chatting</span>
                                    <ChevronRight className="h-4 w-4 shrink-0" />
                                </button>
                            )}

                            {memoryError && (
                                <p className="text-xs px-3 py-1.5 bg-blue-600/10 text-blue-600 border-b border-blue-600/20 shrink-0">{memoryError}</p>
                            )}

                            {undoAvailable && !agentLoading && (
                                <div className="flex items-center justify-between px-3 py-2 bg-blue-600/10 border-b border-blue-600/25 shrink-0">
                                    <span className="text-xs text-blue-600">Edits applied in drafts</span>
                                    <button
                                        type="button"
                                        onClick={undoTask}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-blue-600/20 text-blue-600 hover:bg-blue-600/30 border border-blue-600/30 transition-colors"
                                    >
                                        <Undo2 className="h-3.5 w-3.5" />
                                        Undo
                                    </button>
                                </div>
                            )}

                            {/* Chat Messages */}
                            <div ref={agentChatRef} className="min-h-0 flex-1 overflow-y-auto touch-scroll px-3 py-3 space-y-3">
                                {agentMessages.length === 0 && (
                                    <div className="flex flex-col items-center justify-center min-h-full text-center px-3 py-6">
                                        <div className="p-3.5 rounded-2xl bg-purple-500/15 border border-purple-500/20 mb-3.5">
                                            <Sparkles className="h-8 w-8 text-purple-700" />
                                        </div>
                                        <p className="text-base font-semibold text-slate-900 mb-1.5">What should we build?</p>
                                        <p className="text-xs text-slate-600 max-w-[280px] leading-relaxed mb-5">
                                            {!settings.context
                                                ? 'Context is off. No files or tools will be shared.'
                                                : settings.mode === 'agent'
                                                    ? 'I can search the repo, edit drafts, and run checks before you push.'
                                                    : settings.mode === 'plan'
                                                        ? 'I’ll inspect the code and propose a clear plan without editing.'
                                                        : 'Ask anything about the codebase. Read-only mode.'}
                                        </p>
                                        <div className="w-full max-w-xs space-y-2">
                                            {[
                                                'Explain this repository structure',
                                                selectedFile ? `Review @${selectedFile.path} for bugs` : 'Find potential bugs in the code',
                                                'Improve mobile responsiveness',
                                                'Suggest tests for the core logic',
                                            ].map((prompt) => (
                                                <button
                                                    key={prompt}
                                                    type="button"
                                                    onClick={() => setAgentInput(prompt)}
                                                    className="w-full text-left px-3.5 py-2.5 rounded-xl bg-slate-100/70 hover:bg-slate-200 active:bg-slate-300 border border-slate-300/70 text-xs text-slate-800 transition-colors truncate"
                                                >
                                                    {prompt}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {agentMessages.map((msg, idx) => (
                                    <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                                        <div className={`${msg.role === 'user' ? 'max-w-[88%] rounded-2xl rounded-br-md bg-purple-600/25 text-purple-50 border border-purple-500/30' : 'w-full rounded-2xl rounded-bl-md bg-slate-100/65 text-slate-800 border border-slate-300/50'} px-3.5 py-2.5 min-w-0`}>
                                            {msg.role === 'user' ? (
                                                <div className="whitespace-pre-wrap break-words text-[13.5px] sm:text-sm leading-relaxed">{msg.content}</div>
                                            ) : (
                                                <AgentMessageContent content={msg.content} />
                                            )}

                                            {!!msg.activity?.length && (
                                                <details className="text-[11px] text-slate-600 mt-2.5 rounded-xl bg-slate-50/60 border border-slate-200/80 overflow-hidden">
                                                    <summary className="cursor-pointer px-2.5 py-1.5 select-none hover:text-slate-800">
                                                        Activity · {msg.activity.length} steps
                                                    </summary>
                                                    <pre className="px-2.5 pb-2 pt-1 whitespace-pre-wrap break-all max-h-48 overflow-auto touch-scroll text-slate-600 font-mono text-[11px]">{msg.activity.join('\n')}</pre>
                                                </details>
                                            )}

                                            {/* File Changes Cards */}
                                            {msg.fileChanges && msg.fileChanges.length > 0 && (
                                                <div className="mt-2.5 space-y-2">
                                                    {msg.fileChanges.map((fc, fi) => (
                                                        <div key={fi} className="bg-white/90 border border-slate-300/70 rounded-xl overflow-hidden min-w-0">
                                                            <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-100/60">
                                                                <div className="flex items-center gap-1.5 text-xs min-w-0 flex-1">
                                                                    {fc.action === 'create' ? (
                                                                        <FilePlus className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                                                                    ) : (
                                                                        <FileEdit className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                                                                    )}
                                                                    <span className="font-mono text-slate-800 truncate">{fc.path}</span>
                                                                </div>
                                                                <button
                                                                    type="button"
                                                                    disabled={agentLoading}
                                                                    onClick={() => openDraft(fc)}
                                                                    className="shrink-0 flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-purple-600/20 text-purple-700 rounded-lg border border-purple-500/30 hover:bg-purple-600/30 active:bg-purple-600/40 transition-colors"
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

                                            {msg.role === 'assistant' && (
                                                <div className="mt-2 flex items-center justify-end gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => copyAssistantReply(msg.content, idx)}
                                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-slate-600 hover:text-slate-800 hover:bg-slate-300/50 transition-colors"
                                                    >
                                                        {copiedReplyIdx === idx ? <Check className="h-3 w-3 text-emerald-700" /> : <Copy className="h-3 w-3" />}
                                                        <span>{copiedReplyIdx === idx ? 'Copied' : 'Copy'}</span>
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                ))}

                                {agentLoading && (
                                    <div className="rounded-2xl border border-purple-500/25 bg-slate-50/80 p-3.5 text-xs text-slate-600 space-y-2" role="status">
                                        {activity.slice(-4, -1).map((line, i) => (
                                            <p key={i} className="truncate font-mono text-[11px] text-slate-500">{line}</p>
                                        ))}
                                        <div className="flex items-center gap-2 text-purple-700 font-medium">
                                            <Loader2 className="h-4 w-4 animate-spin shrink-0 text-purple-700" />
                                            <span className="truncate flex-1">{agentStatus}</span>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Thumb-Friendly Sticky Composer */}
                            <div className="flex flex-col border-t border-slate-200 bg-white pb-safe shrink-0">
                                {(selectedFile || modifiedFiles.size > 0) && (
                                    <div className="flex items-center gap-1.5 px-3 pt-2 overflow-x-auto scrollbar-none">
                                        {selectedFile && settings.context && (
                                            <button
                                                type="button"
                                                disabled={agentLoading}
                                                onClick={() => askAgentAboutFile(selectedFile.path)}
                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 border border-slate-300 text-[11px] text-slate-700 hover:text-slate-900 active:bg-slate-300 shrink-0 max-w-[200px]"
                                            >
                                                <AtSign className="h-3 w-3 text-purple-700 shrink-0" />
                                                <span className="truncate">{selectedFile.name}</span>
                                            </button>
                                        )}
                                        {modifiedFiles.size > 0 && (
                                            <>
                                                <button
                                                    type="button"
                                                    onClick={() => openDiffViewer()}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 border border-slate-300 text-[11px] font-medium text-slate-800 hover:bg-slate-300 shrink-0"
                                                >
                                                    <FileDiff className="h-3 w-3 shrink-0 text-blue-600" />
                                                    <span>Diff {modifiedFiles.size}</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={agentLoading}
                                                    onClick={handleOpenCommitModal}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-blue-600/15 border border-blue-600/30 text-[11px] font-medium text-blue-600 hover:bg-blue-600/25 shrink-0"
                                                >
                                                    <GitCommit className="h-3 w-3 shrink-0" />
                                                    <span>Push {modifiedFiles.size}</span>
                                                </button>
                                            </>
                                        )}
                                    </div>
                                )}
                                <div className="flex items-end gap-2 px-3 py-2.5">
                                    <textarea
                                        rows={Math.min(5, Math.max(1, agentInput.split('\n').length))}
                                        aria-label="Message the agent"
                                        value={agentInput}
                                        onChange={(e) => setAgentInput(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.shiftKey && agentInput.trim() && !agentLoading) {
                                                e.preventDefault();
                                                handleSendAgentMessage();
                                            }
                                        }}
                                        className="min-w-0 flex-1 min-h-[44px] max-h-36 resize-none bg-slate-100/90 border border-slate-300 rounded-2xl px-3.5 py-2.5 text-base md:text-sm text-slate-900 placeholder-slate-500 outline-none focus:border-purple-500/60 focus:ring-1 focus:ring-purple-500/30 transition-colors leading-snug"
                                        maxLength={48000}
                                        placeholder={ready(connection) ? "Ask or describe a change…" : "Connect a provider above…"}
                                        disabled={agentLoading || chatLoading}
                                    />
                                    {agentLoading ? (
                                        <button
                                            type="button"
                                            aria-label="Stop agent"
                                            onClick={() => activeRequest.current?.abort()}
                                            className="h-11 w-11 shrink-0 flex items-center justify-center rounded-2xl bg-red-500/20 border border-red-500/30 text-red-700 hover:bg-red-500/30 active:bg-red-500/40 transition-colors"
                                        >
                                            <Square className="h-4 w-4 fill-current" />
                                        </button>
                                    ) : (
                                        <button
                                            type="button"
                                            aria-label="Send message"
                                            onClick={handleSendAgentMessage}
                                            disabled={syncing || !ready(connection) || !agentInput.trim() || chatLoading || ['booting', 'stopping'].includes(containerStatus)}
                                            className="h-11 w-11 shrink-0 flex items-center justify-center bg-purple-600 text-white rounded-2xl hover:bg-purple-500 active:bg-purple-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed shadow-lg shadow-purple-900/30"
                                        >
                                            <ArrowUp className="h-5 w-5" />
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                {/* Mobile Bottom Navigation Bar */}
                <nav
                    aria-label="IDE navigation"
                    className="md:hidden grid grid-cols-5 bg-white/95 border-t border-slate-200 shrink-0 pb-safe-sm z-30"
                >
                    <button
                        type="button"
                        onClick={() => { setShowAgentPanel(false); setShowMobileMenu(false); setShowSidebar(true); }}
                        className={`relative flex flex-col items-center justify-center gap-1 py-2 min-h-[54px] text-[10px] font-medium transition-colors ${showSidebar ? 'text-blue-600' : 'text-slate-600 active:text-slate-800'}`}
                    >
                        <Folder className="h-5 w-5" />
                        <span>Files</span>
                        {modifiedFiles.size > 0 && (
                            <span className="absolute top-1.5 right-[26%] min-w-[16px] h-4 px-1 rounded-full bg-blue-700 text-white text-[9px] font-bold flex items-center justify-center">
                                {modifiedFiles.size}
                            </span>
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={() => { setShowSidebar(false); setShowAgentPanel(false); setBottomPanel(null); setShowMobileMenu(false); }}
                        className={`relative flex flex-col items-center justify-center gap-1 py-2 min-h-[54px] text-[10px] font-medium transition-colors ${!showSidebar && !showAgentPanel && !bottomPanel ? 'text-blue-600' : 'text-slate-600 active:text-slate-800'}`}
                    >
                        <Code2 className="h-5 w-5" />
                        <span>Code</span>
                        {selectedFile && modifiedFiles.has(selectedFile.path) && (
                            <span className="absolute top-2 right-[30%] h-1.5 w-1.5 rounded-full bg-blue-600" />
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={() => { setShowSidebar(false); setShowMobileMenu(false); setShowAgentPanel(true); }}
                        className={`relative flex flex-col items-center justify-center gap-1 py-2 min-h-[54px] text-[10px] font-medium transition-colors ${showAgentPanel ? 'text-purple-700' : 'text-purple-700/80 active:text-purple-700'}`}
                    >
                        <Bot className="h-5 w-5" />
                        <span>Agent</span>
                        {agentLoading && (
                            <span className="absolute top-2 right-[28%] h-2 w-2 rounded-full bg-purple-400 animate-pulse" />
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={() => { setShowSidebar(false); setShowAgentPanel(false); setShowMobileMenu(false); setBottomPanel('terminal'); setTimeout(() => fitAddonRef.current?.fit(), 100); }}
                        className={`flex flex-col items-center justify-center gap-1 py-2 min-h-[54px] text-[10px] font-medium transition-colors ${!showSidebar && !showAgentPanel && bottomPanel === 'terminal' ? 'text-blue-600' : 'text-slate-600 active:text-slate-800'}`}
                    >
                        <Terminal className="h-5 w-5" />
                        <span>Term</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => { setShowSidebar(false); setShowAgentPanel(false); setShowMobileMenu(false); setBottomPanel('preview'); }}
                        className={`relative flex flex-col items-center justify-center gap-1 py-2 min-h-[54px] text-[10px] font-medium transition-colors ${!showSidebar && !showAgentPanel && bottomPanel === 'preview' ? 'text-emerald-700' : 'text-slate-600 active:text-slate-800'}`}
                    >
                        <Eye className="h-5 w-5" />
                        <span>Preview</span>
                        {previewUrl && (
                            <span className="absolute top-2 right-[28%] h-2 w-2 rounded-full bg-emerald-400" />
                        )}
                    </button>
                </nav>
            </div>

            {/* ─── Commit Modal ──────────────────────────────────────── */}
            {
                showCommitModal && (
                    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4">
                        <div className="bg-white border border-slate-300 rounded-t-2xl sm:rounded-xl shadow-2xl w-full max-w-md max-h-[92dvh] overflow-y-auto touch-scroll pb-safe sm:pb-0">
                            {/* Modal Header */}
                            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
                                <div className="flex items-center gap-2">
                                    <GitCommit className="h-5 w-5 text-blue-600" />
                                    <h3 className="text-lg font-semibold text-slate-900">Commit & Push</h3>
                                </div>
                                <button
                                    disabled={isCommitting} onClick={() => { setGithubToken(''); setShowCommitModal(false); }}
                                    className="p-1 rounded-md hover:bg-slate-200 text-slate-600 hover:text-slate-800 transition-colors"
                                >
                                    <X className="h-5 w-5" />
                                </button>
                            </div>

                            {/* Modal Body */}
                            <div className="px-5 py-4 space-y-4">
                                {/* Repo & Branch info */}
                                <div className="flex items-center gap-2 text-sm text-slate-600 bg-slate-100/50 rounded-lg px-3 py-2">
                                    <GitBranch className="h-4 w-4 text-blue-600" />
                                    <span className="text-slate-500">{repoInfo.owner}/</span>
                                    <span className="text-slate-900 font-medium">{repoInfo.repo}</span>
                                    <span className="text-slate-500 mx-1">→</span>
                                    <span className="text-blue-600 bg-blue-600/10 px-2 py-0.5 rounded text-xs">{repoInfo.branch}</span>
                                </div>

                                {modifiedFiles.size > 0 && (
                                    <div className="space-y-2">
                                        <div className="flex items-center justify-between text-xs text-slate-700">
                                            <span className="font-medium">
                                                Files to commit ({commitSelected.size}/{modifiedFiles.size})
                                            </span>
                                            <div className="flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    disabled={isCommitting}
                                                    onClick={() => {
                                                        const all = new Set(modifiedFiles);
                                                        setCommitSelected(all);
                                                        setCommitMessage(all.size === 1 ? 'Update ' + [...all][0] : `Update ${all.size} files`);
                                                    }}
                                                    className="text-[11px] text-blue-600 hover:underline"
                                                >
                                                    All
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={isCommitting}
                                                    onClick={() => setCommitSelected(new Set())}
                                                    className="text-[11px] text-slate-600 hover:underline"
                                                >
                                                    None
                                                </button>
                                            </div>
                                        </div>
                                        <div className="max-h-44 overflow-y-auto touch-scroll rounded-xl border border-slate-200 bg-slate-50/60 divide-y divide-slate-200/70">
                                            {[...modifiedFiles].map(filePath => {
                                                const checked = commitSelected.has(filePath);
                                                return (
                                                    <div key={filePath} className="flex items-center gap-2 px-3 py-2 text-xs">
                                                        <input
                                                            type="checkbox"
                                                            className="h-4 w-4 rounded accent-blue-600 shrink-0"
                                                            disabled={isCommitting}
                                                            checked={checked}
                                                            onChange={() => {
                                                                const next = new Set(commitSelected);
                                                                if (checked) next.delete(filePath);
                                                                else next.add(filePath);
                                                                setCommitSelected(next);
                                                            }}
                                                        />
                                                        <span className="font-mono text-slate-800 truncate flex-1 min-w-0">{filePath}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => openDiffViewer(filePath)}
                                                            className="px-2 py-1 rounded text-[11px] text-blue-600 hover:bg-blue-600/15 shrink-0"
                                                        >
                                                            Diff
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={isCommitting}
                                                            onClick={() => {
                                                                if (window.confirm(`Revert changes to "${filePath}"?`)) revertFile(filePath);
                                                            }}
                                                            className="p-1 text-slate-500 hover:text-red-700 shrink-0"
                                                            title="Revert file"
                                                        >
                                                            <RotateCcw className="h-3.5 w-3.5" />
                                                        </button>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                        {commitSelected.size > 1 && (
                                            <p className="text-[11px] text-emerald-700/90">
                                                All {commitSelected.size} selected files will be pushed in one atomic commit.
                                            </p>
                                        )}
                                    </div>
                                )}

                                {/* Commit Message */}
                                <div>
                                    <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600 mb-1.5">
                                        <MessageSquare className="h-3.5 w-3.5" />
                                        Commit Message
                                    </label>
                                    <input
                                        type="text"
                                        value={commitMessage}
                                        onChange={(e) => setCommitMessage(e.target.value)}
                                        className="w-full bg-slate-100 border border-slate-300 rounded-xl px-3 py-2.5 text-base sm:text-sm text-slate-900 placeholder-slate-500 outline-none focus:border-blue-600/50 focus:ring-1 focus:ring-blue-600/20 transition-colors"
                                        placeholder="Describe your changes..."
                                        autoFocus
                                    />
                                </div>

                                {/* GitHub Token */}
                                <div>
                                    <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600 mb-1.5">
                                        <Key className="h-3.5 w-3.5" />
                                        GitHub Personal Access Token
                                    </label>
                                    <input
                                        type="password"
                                        value={githubToken}
                                        onChange={(e) => setGithubToken(e.target.value)}
                                        className="w-full bg-slate-100 border border-slate-300 rounded-xl px-3 py-2.5 text-base sm:text-sm text-slate-900 placeholder-slate-500 outline-none focus:border-blue-600/50 focus:ring-1 focus:ring-blue-600/20 transition-colors font-mono"
                                        placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
                                    />
                                    <p className="text-[11px] text-slate-500 mt-1">
                                        Needs <span className="text-blue-600/70">repo</span> scope. Sent through the Code Dock backend only for your push.
                                        <a
                                            href="https://github.com/settings/tokens/new?scopes=repo&description=Code%20Dock%20IDE"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-blue-600/70 hover:text-blue-600 ml-1 underline"
                                        >
                                            Create token →
                                        </a>
                                    </p>
                                </div>

                                {/* Error */}
                                {commitError && (
                                    <div className="flex items-start gap-2 text-sm text-red-700 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                                        <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                                        <span>{commitError}</span>
                                    </div>
                                )}

                                {/* Success */}
                                {commitSuccess && (
                                    <div className="flex items-center justify-between gap-2 text-sm text-green-700 bg-green-500/10 border border-green-500/20 rounded-xl px-3 py-2">
                                        <span className="flex items-center gap-2 min-w-0">
                                            <Check className="h-4 w-4 shrink-0" />
                                            <span className="truncate">{commitSuccess}</span>
                                        </span>
                                        {commitUrl && (
                                            <a
                                                href={commitUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="text-xs underline text-emerald-700 shrink-0"
                                            >
                                                View →
                                            </a>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* Modal Footer */}
                            <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 bg-white/50">
                                <button
                                    onClick={() => { setGithubToken(''); setShowCommitModal(false); }}
                                    className="px-4 py-2 text-sm text-slate-600 hover:text-slate-800 rounded-lg hover:bg-slate-200 transition-colors"
                                    disabled={isCommitting}
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handleCommit}
                                    disabled={!commitSelected.size || isCommitting || !commitMessage.trim() || !githubToken.trim()}
                                    className="flex items-center gap-2 px-4 py-2 text-sm bg-blue-700 text-white rounded-lg hover:bg-blue-600 transition-colors font-medium disabled:opacity-40 disabled:cursor-not-allowed"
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

            {showDiffViewer && (
                <DiffViewer
                    files={diffEntries}
                    activePath={diffActivePath}
                    onSelectPath={setDiffActivePath}
                    onRevertFile={revertFile}
                    onOpenFile={(targetPath) => {
                        const file = [...(container?.files || []), ...createdFiles].find(f => (f.relativePath || f.name) === targetPath);
                        if (file) {
                            handleSelectFile({ name: targetPath.split('/').pop()!, path: targetPath, file, children: [], isDir: false });
                        }
                    }}
                    onCommitAll={() => {
                        setShowDiffViewer(false);
                        handleOpenCommitModal();
                    }}
                    onClose={() => setShowDiffViewer(false)}
                />
            )}

            {/* Save Container Modal */}
            {showSaveModal && (
                <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center z-[70] p-0 sm:p-4">
                    <div className="bg-white border border-slate-200 rounded-t-2xl sm:rounded-xl shadow-2xl max-w-md w-full overflow-hidden pb-safe sm:pb-0">
                        {/* Modal Header */}
                        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-emerald-500/20 rounded-lg">
                                    <Save className="h-5 w-5 text-emerald-700" />
                                </div>
                                <div>
                                    <h3 className="text-lg font-semibold text-slate-900">Save Container</h3>
                                    <p className="text-xs text-slate-500">Set a password to save and manage this sandbox</p>
                                </div>
                            </div>
                            <button
                                onClick={() => { setShowSaveModal(false); setSaveError(''); setSavePassword(''); }}
                                className="text-slate-500 hover:text-slate-700 transition-colors"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        {/* Modal Body */}
                        <div className="p-5 space-y-4">
                            <p className="text-sm text-slate-600">
                                Save the imported snapshot with a password. Drafts stay in this browser tab. Push edits to GitHub to keep them across devices.
                            </p>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-2">
                                    <Lock className="h-4 w-4 inline mr-1" />
                                    Password (min 4 characters)
                                </label>
                                <input
                                    type="password"
                                    value={savePassword}
                                    onChange={(e) => setSavePassword(e.target.value)}
                                    placeholder="Enter password..."
                                    className="w-full px-3 py-2.5 bg-slate-100 border border-slate-300 rounded-xl text-base sm:text-sm text-slate-900 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                                    autoFocus
                                />
                            </div>
                            {saveError && (
                                <div className="flex items-center gap-2 text-sm text-red-700 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                                    <AlertCircle className="h-4 w-4" />
                                    <span>{saveError}</span>
                                </div>
                            )}
                        </div>

                        {/* Modal Footer */}
                        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 bg-white/50">
                            <button
                                onClick={() => { setShowSaveModal(false); setSaveError(''); setSavePassword(''); }}
                                className="px-4 py-2 text-sm text-slate-600 hover:text-slate-800 rounded-lg hover:bg-slate-200 transition-colors"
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
                <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center z-[70] p-0 sm:p-4">
                    <div className="bg-white border border-slate-200 rounded-t-2xl sm:rounded-xl shadow-2xl max-w-md w-full overflow-hidden pb-safe sm:pb-0">
                        {/* Modal Header */}
                        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-red-500/20 rounded-lg">
                                    <Trash2 className="h-5 w-5 text-red-700" />
                                </div>
                                <div>
                                    <h3 className="text-lg font-semibold text-slate-900">Delete Container</h3>
                                    <p className="text-xs text-slate-500">This action cannot be undone</p>
                                </div>
                            </div>
                            <button
                                onClick={() => { setShowDeleteModal(false); setDeleteError(''); setDeletePassword(''); }}
                                className="text-slate-500 hover:text-slate-700 transition-colors"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>

                        {/* Modal Body */}
                        <div className="p-5 space-y-4">
                            <p className="text-sm text-slate-600">
                                Enter the password you used when saving this container to delete it permanently.
                            </p>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-2">
                                    <Lock className="h-4 w-4 inline mr-1" />
                                    Container Password
                                </label>
                                <input
                                    type="password"
                                    value={deletePassword}
                                    onChange={(e) => setDeletePassword(e.target.value)}
                                    placeholder="Enter password..."
                                    className="w-full px-3 py-2.5 bg-slate-100 border border-slate-300 rounded-xl text-base sm:text-sm text-slate-900 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500"
                                    autoFocus
                                />
                            </div>
                            {deleteError && (
                                <div className="flex items-center gap-2 text-sm text-red-700 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                                    <AlertCircle className="h-4 w-4" />
                                    <span>{deleteError}</span>
                                </div>
                            )}
                        </div>

                        {/* Modal Footer */}
                        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 bg-white/50">
                            <button
                                onClick={() => { setShowDeleteModal(false); setDeleteError(''); setDeletePassword(''); }}
                                className="px-4 py-2 text-sm text-slate-600 hover:text-slate-800 rounded-lg hover:bg-slate-200 transition-colors"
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
