import { Container, ContainerSummary, FileMeta, Message, Clipboard, GitHubImportResult, GitHubRepoInfo, GitHubCommitResult, AgentResponse, AgentRepoContext } from '../types';

// Use environment variable for API base URL, fallback to production
const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
//checkk
// Helper for API calls with improved error handling
async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const url = `${API_BASE}${endpoint}`;

  try {
    const response = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'Request failed' }));
      throw new Error(error.error || `Request failed with status ${response.status}`);
    }

    return response.json();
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

// Verify password and get container
export const verifyPassword = async (id: string, password: string): Promise<boolean> => {
  try {
    await apiRequest<Container>(`/containers/${id}/verify`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
    return true;
  } catch {
    return false;
  }
};

// Get container by ID (after password verification)
export const getContainerById = async (id: string, adminPassword?: string): Promise<Container | null> => {
  try {
    const headers: Record<string, string> = {};
    if (adminPassword) headers['x-admin-password'] = adminPassword;

    const data = await apiRequest<Container>(`/containers/${id}`, { headers });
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

export const getContainerInfo = async (id: string): Promise<ContainerInfo | null> => {
  try {
    const data = await apiRequest<ContainerInfo>(`/containers/${id}/info`);
    return data;
  } catch {
    return null;
  }
};

// Unlock container (verify + get)
export const unlockContainer = async (id: string, password: string): Promise<Container | null> => {
  try {
    const data = await apiRequest<Container>(`/containers/${id}/verify`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
    return data;
  } catch {
    return null;
  }
};

// Update text content (legacy)
export const updateContainerText = async (id: string, text: string): Promise<void> => {
  await apiRequest<{ success: boolean }>(`/containers/${id}/text`, {
    method: 'PUT',
    body: JSON.stringify({ text }),
  });
};

// Update Webhook URL
export const updateWebhookUrl = async (id: string, webhookUrl: string, adminPassword?: string): Promise<{ success: boolean; webhookUrl: string }> => {
  const headers: Record<string, string> = {};
  if (adminPassword) headers['x-admin-password'] = adminPassword;

  const data = await apiRequest<{ success: boolean; webhookUrl: string }>(`/containers/${id}/webhook`, {
    method: 'PUT',
    headers,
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
  adminPassword?: string
): Promise<Clipboard> => {
  const headers: Record<string, string> = {};
  if (adminPassword) headers['x-admin-password'] = adminPassword;

  const data = await apiRequest<Clipboard>(`/containers/${containerId}/clipboards`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ name }),
  });
  return data;
};

export const updateClipboard = async (
  containerId: string,
  clipboardId: string,
  updates: { name?: string; content?: string; pinned?: boolean },
  adminPassword?: string
): Promise<Clipboard> => {
  const headers: Record<string, string> = {};
  if (adminPassword) headers['x-admin-password'] = adminPassword;

  const data = await apiRequest<{ success: boolean; clipboard: Clipboard }>(
    `/containers/${containerId}/clipboards/${clipboardId}`,
    {
      method: 'PUT',
      headers,
      body: JSON.stringify(updates),
    }
  );
  return data.clipboard;
};

export const deleteClipboard = async (
  containerId: string,
  clipboardId: string,
  adminPassword?: string
): Promise<void> => {
  const headers: Record<string, string> = {};
  if (adminPassword) headers['x-admin-password'] = adminPassword;

  await apiRequest<{ success: boolean }>(`/containers/${containerId}/clipboards/${clipboardId}`, {
    method: 'DELETE',
    headers,
  });
};

// Add file to container
export const addFileToContainer = async (
  id: string,
  file: File,
  adminPassword?: string,
  relativePath?: string
): Promise<FileMeta> => {
  const formData = new FormData();
  formData.append('file', file);
  if (adminPassword) formData.append('x-admin-password', adminPassword);
  if (relativePath) formData.append('relativePath', relativePath);

  const response = await fetch(`${API_BASE}/containers/${id}/files`, {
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
  adminPassword?: string,
  relativePaths?: string[]
): Promise<FileMeta[]> => {
  const formData = new FormData();
  files.forEach(file => formData.append('files', file));
  if (adminPassword) formData.append('x-admin-password', adminPassword);
  if (relativePaths && relativePaths.length > 0) {
    formData.append('relativePaths', JSON.stringify(relativePaths));
  }

  const response = await fetch(`${API_BASE}/containers/${id}/files/multiple`, {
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
  adminPassword?: string,
  relativePath?: string
): Promise<FileMeta> => {
  const CHUNK_SIZE = 5 * 1024 * 1024; // 5MB chunks
  const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
  const uploadId = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  // For files smaller than chunk size, use regular upload
  if (totalChunks <= 1) {
    const formData = new FormData();
    formData.append('file', file);
    if (adminPassword) formData.append('x-admin-password', adminPassword);
    if (relativePath) formData.append('relativePath', relativePath);

    const response = await fetch(`${API_BASE}/containers/${id}/files`, {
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
    if (adminPassword) formData.append('x-admin-password', adminPassword);
    if (relativePath) formData.append('relativePath', relativePath);

    const response = await fetch(`${API_BASE}/containers/${id}/files/chunk`, {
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
  adminPassword?: string
): Promise<void> => {
  const headers: Record<string, string> = {};
  if (adminPassword) headers['x-admin-password'] = adminPassword;

  await apiRequest<{ success: boolean }>(`/containers/${containerId}/files/${fileId}`, {
    method: 'DELETE',
    headers,
  });
};

// Get download URL for a file
export const getFileDownloadUrl = (containerId: string, fileId: string, download: boolean = false): string => {
  return `${API_BASE}/containers/${containerId}/files/${fileId}/download${download ? '?download=1' : ''}`;
};

// Get download-all ZIP URL
export const getDownloadAllUrl = (containerId: string): string => {
  return `${API_BASE}/containers/${containerId}/files/download-all`;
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
  return `${baseUrl}${imageUrl}`;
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
  token: string
): Promise<GitHubCommitResult> => {
  return await apiRequest<GitHubCommitResult>('/github/commit', {
    method: 'POST',
    body: JSON.stringify({ owner, repo, branch, filePath, content, commitMessage, token }),
  });
};

// --- AI Agent APIs ---
export const sendAgentMessage = async (
  message: string,
  repoContext: AgentRepoContext,
  chatHistory: { role: string; content: string }[],
  repoInfo: { owner: string; repo: string; branch: string },
  connection: import('./agentCatalog').Connection,
  signal: AbortSignal
): Promise<AgentResponse> => {
  const { id: provider, model, key, accountId, allowBilling } = connection;
  const base = new URL(API_BASE, location.href);
  if (key && base.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(base.hostname)) {
    throw new Error('Personal keys require an HTTPS backend.');
  }
  return apiRequest<AgentResponse>('/agent/chat', {
    method: 'POST', signal, redirect: 'error',
    headers: key ? { Authorization: 'Bearer ' + key } : {},
    body: JSON.stringify({ message, repoContext, chatHistory, repoInfo, provider, model, accountId, allowBilling }),
  });
};

// --- Cloud Sandbox (E2B) APIs ---
export const startCloudSandbox = async (
  repoInfo: { owner: string; repo: string; branch: string }
): Promise<{ id: string; url: string; port: number; status: string; key: string }> => {
  return await apiRequest<{ id: string; url: string; port: number; status: string; key: string }>('/sandbox/start', {
    method: 'POST',
    body: JSON.stringify({ repoInfo }),
  });
};

export const stopCloudSandbox = async (sandboxId: string): Promise<{ success: boolean; message: string }> => {
  return await apiRequest<{ success: boolean; message: string }>('/sandbox/stop', {
    method: 'POST',
    body: JSON.stringify({ sandboxId }),
  });
};
