export interface FileMeta {
  id: string;
  name: string;
  type: string;
  size: number;
  dataUrl?: string; // Storing small files as base64 for demo purposes
  blobSha?: string;
  relativePath?: string; // Folder path for folder uploads
  createdAt: number;
}

export interface Message {
  id: string;
  sender: 'owner' | 'visitor';
  text: string;
  imageUrl: string;
  createdAt: number;
}

export interface Clipboard {
  id: string;
  name: string;
  content: string;
  pinned?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Container {
  id: string;
  name: string;
  clipboards: Clipboard[];
  files: FileMeta[];
  messages: Message[];
  textContent: string; // legacy global text
  maxViews: number;
  currentViews: number;
  readOnly?: boolean;
  isAdmin?: boolean;
  isTemporary?: boolean;
  githubInfo?: GitHubImportResult['repoInfo'] | null;
  deleted?: boolean;
  message?: string;
  webhookUrl?: string;
  createdAt: number;
  lastAccessed: number;
}

export interface ContainerSummary {
  id: string;
  name: string;
  fileCount: number;
  hasText: boolean;
  maxViews: number;
  currentViews: number;
  readOnly?: boolean;
  isTemporary?: boolean;
  githubInfo?: GitHubImportResult['repoInfo'] | null;
  createdAt: number;
}

export enum ViewState {
  HOME = 'HOME',
  LOGIN = 'LOGIN',
  SIGNUP = 'SIGNUP',
  WORKSPACES = 'WORKSPACES',
  CREATE = 'CREATE',
  UNLOCK = 'UNLOCK',
  CONTAINER = 'CONTAINER',
  ADMIN_LOGIN = 'ADMIN_LOGIN',
  ADMIN_DASHBOARD = 'ADMIN_DASHBOARD',
  GITHUB_IMPORT = 'GITHUB_IMPORT',
  SANDBOX = 'SANDBOX',
}

export interface GitHubImportResult {
  containerId: string;
  containerName: string;
  password: string;
  isTemporary: boolean;
  sandboxUrl: string;
  fileCount: number;
  skippedCount: number;
  totalSize: number;
  repoInfo: {
    owner: string;
    repo: string;
    branch: string;
    description: string;
    stars: number;
    language: string;
  };
}

export interface GitHubRepoInfo {
  owner: string;
  repo: string;
  branch: string;
  description: string;
  stars: number;
  forks: number;
  language: string;
  size: number;
  sizeHuman: string;
  isTooBig: boolean;
  defaultBranch: string;
}

export interface GitHubCommitResult {
  success: boolean;
  commitSha: string;
  commitUrl: string;
  content: {
    sha: string;
    path: string;
  };
}

export interface GitHubBatchCommitResult {
  success: boolean;
  commitSha: string;
  commitUrl: string;
  files: { path: string; sha: string }[];
}

// ─── AI Agent Types ──────────────────────────────────────────────────
export interface AgentFileChange {
  action: 'edit' | 'create';
  original?: string;
  path: string;
  content: string;
}

export interface AgentMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  fileChanges?: AgentFileChange[];
  activity?: string[];
  timestamp?: number;
}

// ─── Cloud Sandbox (E2B) Types ──────────────────────────────────────────
export interface CloudSandboxInfo {
  id: string;
  url: string;
  port: number;
  status: string;
  key: string;
}
