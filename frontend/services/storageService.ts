import { Container, ContainerSummary, FileMeta, Message, Clipboard, GitHubImportResult, GitHubRepoInfo, GitHubCommitResult, GitHubBatchCommitResult } from '../types';

// Use environment variable for API base URL, fallback to production
const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const loginKey = 'code-dock.session';
export const hasLogin = () => !!sessionStorage.getItem(loginKey) && Number(sessionStorage.getItem('code-dock.expiry')) > Date.now();
function forgetLogin() {
  sessionStorage.removeItem(loginKey);
  sessionStorage.removeItem('code-dock.account');
  sessionStorage.removeItem('code-dock.expiry');
  sessions.clear();
}
function accountHeaders(): Record<string, string> {
  const token = sessionStorage.getItem(loginKey);
  return token ? { 'X-Workspace-Session': token } : {};
}

export class LoginRequired extends Error {}
export interface WorkspaceList {
  username: string;
  expiresAt: string;
  items: { _id: string; name: string; isTemporary: boolean; githubInfo: { owner: string; repo: string; branch: string } }[];
}
export const listWorkspaces = () => apiRequest<WorkspaceList>('/account/workspaces');
export async function signIn(signup: boolean, username: string, password: string) {
  const result = await apiRequest<{ token: string; account: string; expiresAt: string }>(signup ? '/account/signup' : '/account/login', {
    method: 'POST', body: JSON.stringify({ username, password }),
  });
  sessionStorage.setItem('code-dock.account', result.account);
  sessionStorage.setItem('code-dock.expiry', String(Date.parse(result.expiresAt)));
  sessionStorage.setItem(loginKey, result.token);
}
export async function signOut() {
  const response = await fetch(API_BASE + '/account/logout', { method: 'POST', headers: accountHeaders() });
  if (!response.ok) throw new Error('Sign out failed. Please retry.');
  forgetLogin();
}

export function workspaceFile(url: string, options: RequestInit = {}) {
  return fetch(url, { ...options, redirect: 'error', headers: accountHeaders() });
}
export async function downloadWorkspaceFile(id: string, fileId: string, name: string) {
  const response = await workspaceFile(getFileDownloadUrl(id, fileId, true));
  if (!response.ok) throw new Error('Download failed');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(await response.blob());
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

// Short-lived, per-container credentials live only in this page. Download
// tickets are read-only, so links never include a write-capable session.
type Session = { access: string; download: string };
const sessions = new Map<string, Session>();
export const containerAccess = (id: string) => sessions.get(id)?.access;
const sessionHeaders = (id: string): Record<string, string> => {
  const token = containerAccess(id);
  return { ...accountHeaders(), ...(token ? { 'X-Container-Access': token } : {}) };
};
const ticket = (id: string) => {
  const key = sessions.get(id)?.download;
  return key ? '?ticket=' + encodeURIComponent(key) : '';
};
// Helper for API calls with improved error handling
async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const url = `${API_BASE}${endpoint}`;
  const id = endpoint.match(/^\/containers\/([a-f0-9]+)(?:\/|$)/i)?.[1];

  try {
    const response = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...accountHeaders(),
        ...id && sessionHeaders(id),
        ...options.headers,
      },
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'Request failed' }));
      if (error.code === 'LOGIN_REQUIRED') {
        forgetLogin();
        throw new LoginRequired(error.error);
      }
      throw new Error(error.error || `Request failed with status ${response.status}`);
    }

    const payload = await response.json();
    if (payload?.session?.access && (id || payload.id)) {
      sessions.set(id || payload.id, payload.session);
      delete payload.session;
    }
    if (options.method === 'DELETE' && endpoint === '/containers/' + id && id) sessions.delete(id);
    return payload;
  } catch (error) {
    if (error instanceof TypeError && error.message === 'Failed to fetch') {
      throw new Error('Unable to connect to server. Please check your internet connection.');
    }
    throw error;
  }
}

// Create a new container
export const createContainer = async (
  name: string,
  password: string,
  maxViews?: number,
  isReadOnly?: boolean,
  adminPassword?: string
): Promise<Container> => {
  const data = await apiRequest<Container>('/containers', {
    method: 'POST',
    body: JSON.stringify({
      name,
      password,
      maxViews: maxViews || 0,
      isReadOnly,
      adminPassword
    }),
  });

  return data;
};

// Search containers by name
export const searchContainers = async (query: string): Promise<ContainerSummary[]> => {
  if (!query.trim()) return [];

  const data = await apiRequest<ContainerSummary[]>(
    `/containers/search?q=${encodeURIComponent(query)}`
  );

  return data;
};

// Get all recent containers (for homepage listing)
export const getRecentContainers = async (): Promise<ContainerSummary[]> => {
  const data = await apiRequest<ContainerSummary[]>('/containers/recent');
  return data;
};

// Get container by ID (after password verification)
export const getContainerById = async (id: string): Promise<Container | null> => {
  try {
    const data = await apiRequest<Container>('/containers/' + id);
    return data;
  } catch {
    return null;
  }
};

// Get basic container info (for checking if password is required)
export interface ContainerInfo {
  id: string;
  name: string;
  isTemporary: boolean;
  readOnly: boolean;
  githubInfo?: {
    owner: string;
    repo: string;
    branch: string;
    description: string;
    stars: number;
    language: string;
  } | null;
}

export const getContainerInfo = (id: string) => apiRequest<ContainerInfo>('/containers/' + id + '/info');

export const unlockContainer = (id: string, password: string) =>
  apiRequest<Container>('/containers/' + id + '/verify', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });

// Update text content (legacy)
export const updateContainerText = async (id: string, text: string): Promise<void> => {
  await apiRequest<{ success: boolean }>(`/containers/${id}/text`, {
    method: 'PUT',
    body: JSON.stringify({ text }),
  });
};

// Update Webhook URL
export const updateWebhookUrl = async (id: string, webhookUrl: string): Promise<{ success: boolean; webhookUrl: string }> => {

  const data = await apiRequest<{ success: boolean; webhookUrl: string }>(`/containers/${id}/webhook`, {
    method: 'PUT',
    body: JSON.stringify({ webhookUrl }),
  });
  return data;
};

// Clipboard APIs
export const getClipboards = async (containerId: string): Promise<Clipboard[]> => {
  const data = await apiRequest<Clipboard[]>(`/containers/${containerId}/clipboards`);
  return data;
};

export const createClipboard = async (
  containerId: string,
  name: string,
): Promise<Clipboard> => {

  const data = await apiRequest<Clipboard>(`/containers/${containerId}/clipboards`, {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
  return data;
};

export const updateClipboard = async (
  containerId: string,
  clipboardId: string,
  updates: { name?: string; content?: string; pinned?: boolean },
): Promise<Clipboard> => {

  const data = await apiRequest<{ success: boolean; clipboard: Clipboard }>(
    `/containers/${containerId}/clipboards/${clipboardId}`,
    {
      method: 'PUT',
      body: JSON.stringify(updates),
    }
  );
  return data.clipboard;
};

export const deleteClipboard = async (
  containerId: string,
  clipboardId: string,
): Promise<void> => {

  await apiRequest<{ success: boolean }>(`/containers/${containerId}/clipboards/${clipboardId}`, {
    method: 'DELETE',
  });
};

// Add file to container
export const addFileToContainer = async (
  id: string,
  file: File,
  relativePath?: string
): Promise<FileMeta> => {
  const formData = new FormData();
  formData.append('file', file);
  if (relativePath) formData.append('relativePath', relativePath);

  const response = await fetch(`${API_BASE}/containers/${id}/files`, {
      headers: sessionHeaders(id),
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Upload failed' }));
    throw new Error(error.error || 'Upload failed');
  }

  return response.json();
};

// Add multiple files to container
export const addFilesToContainer = async (
  id: string,
  files: File[],
  relativePaths?: string[]
): Promise<FileMeta[]> => {
  const formData = new FormData();
  files.forEach(file => formData.append('files', file));
  if (relativePaths && relativePaths.length > 0) {
    formData.append('relativePaths', JSON.stringify(relativePaths));
  }

  const response = await fetch(`${API_BASE}/containers/${id}/files/multiple`, {
      headers: sessionHeaders(id),
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Upload failed' }));
    throw new Error(error.error || 'Upload failed');
  }

  const data = await response.json();
  return data.files;
};

// Chunked upload with progress for large files
export const addFileWithProgress = async (
  id: string,
  file: File,
  onProgress: (percent: number) => void,
  relativePath?: string
): Promise<FileMeta> => {
  const CHUNK_SIZE = 5 * 1024 * 1024; // 5MB chunks
  const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
  const uploadId = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  // For files smaller than chunk size, use regular upload
  if (totalChunks <= 1) {
    const formData = new FormData();
    formData.append('file', file);
    if (relativePath) formData.append('relativePath', relativePath);

    const response = await fetch(`${API_BASE}/containers/${id}/files`, {
      headers: sessionHeaders(id),
      method: 'POST',
      body: formData,
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'Upload failed' }));
      throw new Error(error.error || 'Upload failed');
    }
    onProgress(100);
    return response.json();
  }

  // Upload chunks
  for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
    const start = chunkIndex * CHUNK_SIZE;
    const end = Math.min(start + CHUNK_SIZE, file.size);
    const chunk = file.slice(start, end);

    const formData = new FormData();
    formData.append('chunk', chunk);
    formData.append('uploadId', uploadId);
    formData.append('chunkIndex', chunkIndex.toString());
    formData.append('totalChunks', totalChunks.toString());
    formData.append('filename', file.name);
    formData.append('fileType', file.type);
    formData.append('fileSize', file.size.toString());
    if (relativePath) formData.append('relativePath', relativePath);

    const response = await fetch(`${API_BASE}/containers/${id}/files/chunk`, {
      headers: sessionHeaders(id),
      method: 'POST',
      body: formData,
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'Chunk upload failed' }));
      throw new Error(error.error || 'Chunk upload failed');
    }

    const progress = Math.round(((chunkIndex + 1) / totalChunks) * 100);
    onProgress(progress);

    // Last chunk returns the file metadata
    if (chunkIndex === totalChunks - 1) {
      return response.json();
    }
  }

  throw new Error('Upload incomplete');
};

// Remove file from container
export const removeFileFromContainer = async (
  containerId: string,
  fileId: string,
): Promise<void> => {

  await apiRequest<{ success: boolean }>(`/containers/${containerId}/files/${fileId}`, {
    method: 'DELETE',
  });
};

// Get download URL for a file
export const getFileDownloadUrl = (containerId: string, fileId: string, download: boolean = false): string => {
  return `${API_BASE}/containers/${containerId}/files/${fileId}/download${ticket(containerId)}${download ? (ticket(containerId) ? '&' : '?') + 'download=1' : ''}`;
};

// Get download-all ZIP URL
export const getDownloadAllUrl = (containerId: string): string => {
  return `${API_BASE}/containers/${containerId}/files/download-all${ticket(containerId)}`;
};

// Get messages for a container
export const getMessages = async (containerId: string): Promise<Message[]> => {
  const data = await apiRequest<Message[]>(`/containers/${containerId}/messages`);
  return data;
};

// Send a message to a container
export const sendMessage = async (
  containerId: string,
  sender: 'owner' | 'visitor',
  text: string,
  imageUrl?: string
): Promise<Message> => {
  const data = await apiRequest<Message>(`/containers/${containerId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ sender, text, imageUrl: imageUrl || '' }),
  });
  return data;
};

// Upload image for chat and return the URL
export const uploadChatImage = async (containerId: string, file: File): Promise<string> => {
  const formData = new FormData();
  formData.append('image', file);

  const response = await fetch(`${API_BASE}/containers/${containerId}/messages/image`, {
      headers: sessionHeaders(containerId),
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Upload failed' }));
    throw new Error(error.error || 'Upload failed');
  }

  const data = await response.json();
  return data.imageUrl;
};

// Get full URL for uploaded images
export const getUploadedImageUrl = (imageUrl: string): string => {
  if (imageUrl.startsWith('http')) {
    return imageUrl;
  }
  // Convert relative API path to full URL using the same base as API
  // API_BASE is like 'https://quickshare-1-9gjk.onrender.com/api', we need the origin
  const baseUrl = API_BASE.replace('/api', '');
  const id = imageUrl.match(/^\/api\/containers\/([a-f0-9]+)\/uploads\//i)?.[1];
  return baseUrl + imageUrl + (id ? ticket(id) : '');
};

// --- SUPER ADMIN APIs ---
export const adminLogin = async (username: string, password: string): Promise<{ success: boolean; token: string }> => {
  return await apiRequest<{ success: boolean; token: string }>('/admin/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
};

export const getAdminContainers = async (token: string): Promise<ContainerSummary[]> => {
  return await apiRequest<ContainerSummary[]>('/admin/containers', {
    headers: { 'x-super-admin-token': token }
  });
};

export const deleteContainerAdmin = async (id: string, token: string): Promise<{ success: boolean }> => {
  return await apiRequest<{ success: boolean }>(`/admin/containers/${id}`, {
    method: 'DELETE',
    headers: { 'x-super-admin-token': token }
  });
};

// Delete container (user-facing, requires password)
// If container has admin password, only admin password works
// If container has no admin password, regular password works
export const deleteContainer = async (id: string, password: string): Promise<{ success: boolean; message: string }> => {
  return await apiRequest<{ success: boolean; message: string }>(`/containers/${id}`, {
    method: 'DELETE',
    body: JSON.stringify({ password }),
  });
};

// Save GitHub container (convert temporary to permanent with user password)
export const saveGitHubContainer = async (id: string, password: string): Promise<{ success: boolean; message: string; isTemporary: boolean }> => {
  return await apiRequest<{ success: boolean; message: string; isTemporary: boolean }>(`/containers/${id}/save`, {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
};

// --- GitHub Import APIs ---
export const importGitHubRepo = async (
  repoUrl: string,
  branch?: string
): Promise<GitHubImportResult> => {
  return await apiRequest<GitHubImportResult>('/github/import', {
    method: 'POST',
    body: JSON.stringify({ repoUrl, branch }),
  });
};

export const getGitHubRepoInfo = async (repoUrl: string): Promise<GitHubRepoInfo> => {
  return await apiRequest<GitHubRepoInfo>(
    `/github/info?url=${encodeURIComponent(repoUrl)}`
  );
};

// --- GitHub Commit/Push API ---
export const commitToGitHub = async (
  owner: string,
  repo: string,
  branch: string,
  filePath: string,
  content: string,
  commitMessage: string,
  token: string,
  expectedSha?: string | null
): Promise<GitHubCommitResult> => {
  return await apiRequest<GitHubCommitResult>('/github/commit', {
    method: 'POST',
    body: JSON.stringify({ owner, repo, branch, filePath, content, commitMessage, token, expectedSha }),
  });
};

export const commitBatchToGitHub = async (
  owner: string,
  repo: string,
  branch: string,
  files: { path: string; content: string; expectedSha?: string | null }[],
  commitMessage: string,
  token: string
): Promise<GitHubBatchCommitResult> => {
  return await apiRequest<GitHubBatchCommitResult>('/github/commit-batch', {
    method: 'POST',
    body: JSON.stringify({ owner, repo, branch, files, commitMessage, token }),
  });
};

// --- AI Agent APIs ---
export const sendAgentStep = async (
  step: import('./workspaceAgent').Step,
  connection: import('./agentCatalog').Connection,
  signal: AbortSignal
) => {
  const { id: provider, model, key, accountId, allowBilling } = connection;
  const base = new URL(API_BASE, location.href);
  if (key && base.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(base.hostname)) {
    throw new Error('Personal keys require an HTTPS backend.');
  }
  return apiRequest<import('./workspaceAgent').Result>('/agent/chat', {
    method: 'POST', signal, redirect: 'error',
    headers: key ? { Authorization: 'Bearer ' + key } : {},
    body: JSON.stringify({ ...step, step: true, provider, model, accountId, allowBilling }),
  });
};

export type CloudResult = import('../types').CloudSandboxInfo & { exitCode?: number; output?: string };
export const runCloud = (
  repoInfo: GitHubImportResult['repoInfo'], key: string | undefined,
  files: { path: string; content: string }[], preview: boolean, signal?: AbortSignal,
  command?: string, directory?: string
) => apiRequest<CloudResult>(key ? '/sandbox/work' : '/sandbox/start', {
  method: 'POST', signal, redirect: 'error',
  body: JSON.stringify({ repoInfo, key, files, preview, command, directory }),
});

export const stopCloudSandbox = (key: string) => apiRequest('/sandbox/stop', {
  method: 'POST', keepalive: true, redirect: 'error', body: JSON.stringify({ key }),
});
