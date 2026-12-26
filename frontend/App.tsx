import React, { useState, useEffect, useCallback } from 'react';
import { HashRouter } from 'react-router-dom';
import Navbar from './components/Navbar';
import Button from './components/Button';
import ContainerView from './components/ContainerView';
import GitHubSandbox from './components/GitHubSandbox';
import { useToast } from './components/Toast';
import { createContainer, searchContainers, getContainerById, unlockContainer, getRecentContainers, importGitHubRepo, getContainerInfo } from './services/storageService';
import AdminLogin from './components/AdminLogin';
import AdminDashboard from './components/AdminDashboard';
import { Container, ContainerSummary, ViewState, GitHubImportResult } from './types';
import { Search, Plus, Lock, ArrowRight, ShieldCheck, Eye, Shield, GitBranch } from 'lucide-react';
const App: React.FC = () => {
  const toast = useToast();
  // Diagnostic message to confirm component render
  // eslint-disable-next-line no-console
  useEffect(() => { console.log('App component rendered'); }, []);
  const [viewState, setViewState] = useState<ViewState>(ViewState.HOME);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<ContainerSummary[]>([]);
  const [recentContainers, setRecentContainers] = useState<ContainerSummary[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoadingRecent, setIsLoadingRecent] = useState(true);

  // Selection State
  const [selectedContainerId, setSelectedContainerId] = useState<string | null>(null);
  const [activeContainer, setActiveContainer] = useState<Container | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(sessionStorage.getItem('super_admin_token'));

  // Form States
  const [createName, setCreateName] = useState('');
  const [createPassword, setCreatePassword] = useState('');
  const [createAdminPassword, setCreateAdminPassword] = useState('');
  const [isReadOnly, setIsReadOnly] = useState(false);
  const [createMaxViews, setCreateMaxViews] = useState('');
  const [oneTimeOpen, setOneTimeOpen] = useState(false);
  const [unlockPassword, setUnlockPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // GitHub Import States
  const [githubUrl, setGithubUrl] = useState('');
  const [githubImporting, setGithubImporting] = useState(false);
  const [githubImportResult, setGithubImportResult] = useState<GitHubImportResult | null>(null);

  // Load recent containers on mount and when returning to home
  useEffect(() => {
    if (viewState === ViewState.HOME) {
      loadRecentContainers();
    }
  }, [viewState]);

  // Path-based GitHub URL detection (CodeSandbox-style)
  // Supports: /github/owner/repo, /github/owner/repo/tree/branch, /github.com/owner/repo
  // User workflow: change "github.com/owner/repo" to "kabada.vercel.app/github/owner/repo"
  const [pathImportHandled, setPathImportHandled] = useState(false);
  useEffect(() => {
    if (pathImportHandled) return;

    const pathname = window.location.pathname;

    // Match: /github/owner/repo or /github/owner/repo/tree/branch
    const githubPathMatch = pathname.match(/^\/github\/([^/]+)\/([^/]+)(?:\/tree\/(.+))?$/);
    // Match: /github.com/owner/repo or /github.com/owner/repo/tree/branch
    const githubComMatch = pathname.match(/^\/github\.com\/([^/]+)\/([^/]+)(?:\/tree\/(.+))?$/);

    const match = githubPathMatch || githubComMatch;
    if (match) {
      const [, owner, repo, branch] = match;
      setPathImportHandled(true);
      // Clean up the URL to the hash-based format
      window.history.replaceState(null, '', `/#/github/${owner}/${repo}`);
      // Auto-trigger import
      const repoUrl = `https://github.com/${owner}/${repo}`;
      handleGitHubImport(repoUrl, branch);
    }
  }, [pathImportHandled]);

  const loadRecentContainers = async () => {
    setIsLoadingRecent(true);
    try {
      const containers = await getRecentContainers();
      setRecentContainers(containers);
    } catch (error) {
      console.error('Failed to load recent containers:', error);
    } finally {
      setIsLoadingRecent(false);
    }
  };

  // Deep linking: parse container ID from hash URL on mount
  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash;

      // Handle Admin route
      if (hash === '#/admin' || hash === '#admin') {
        if (adminToken) {
          setViewState(ViewState.ADMIN_DASHBOARD);
        } else {
          setViewState(ViewState.ADMIN_LOGIN);
        }
        return;
      }

      // Handle Sandbox Deep Link
      const sandboxMatch = hash.match(/^#\/sandbox\/([a-fA-F0-9]+)$/);
      if (sandboxMatch) {
        const containerId = sandboxMatch[1];
        // If we already have a sandbox result with this ID, stay in SANDBOX
        if (viewState === ViewState.SANDBOX && githubImportResult?.containerId === containerId) {
          return;
        }
        // Try to auto-recover sandbox from sessionStorage
        const savedPassword = sessionStorage.getItem(`sandbox-pass-${containerId}`);
        const savedInfo = sessionStorage.getItem(`sandbox-info-${containerId}`);
        if (savedPassword && savedInfo) {
          try {
            const info = JSON.parse(savedInfo);
            setGithubImportResult({
              containerId,
              containerName: info.containerName || '',
              password: savedPassword,
              isTemporary: info.isTemporary ?? true,
              sandboxUrl: `#/sandbox/${containerId}`,
              fileCount: info.fileCount || 0,
              skippedCount: info.skippedCount || 0,
              totalSize: info.totalSize || 0,
              repoInfo: info.repoInfo || { owner: '', repo: '', branch: 'main', description: '', stars: 0, language: '' },
            });
            setViewState(ViewState.SANDBOX);
            return;
          } catch (e) {
            // Fall through to check container info
          }
        }
        // No saved password — check if container is temporary (no password required)
        (async () => {
          try {
            const info = await getContainerInfo(containerId);
            if (info && info.isTemporary) {
              // Temporary container - can be accessed without password
              // Use unlockContainer with empty password (backend allows this for isTemporary)
              const container = await unlockContainer(containerId, '');
              if (container) {
                const ghInfo = info.githubInfo || { owner: '', repo: '', branch: 'main', description: '', stars: 0, language: '' };
                setGithubImportResult({
                  containerId,
                  containerName: info.name || '',
                  password: '', // No password needed
                  isTemporary: true,
                  sandboxUrl: `#/sandbox/${containerId}`,
                  fileCount: container.files?.length || 0,
                  skippedCount: 0,
                  totalSize: container.files?.reduce((sum, f) => sum + (f.size || 0), 0) || 0,
                  repoInfo: ghInfo,
                });
                setViewState(ViewState.SANDBOX);
                return;
              }
            }
            // Not temporary or failed to load — go to unlock screen
            setSelectedContainerId(containerId);
            setViewState(ViewState.UNLOCK);
          } catch (e) {
            // Error checking container info — go to unlock screen
            setSelectedContainerId(containerId);
            setViewState(ViewState.UNLOCK);
          }
        })();
        return;
      }

      // Handle GitHub auto-import deep link: #/github/owner/repo
      const githubMatch = hash.match(/^#\/github\/([^/]+)\/([^/]+)$/);
      if (githubMatch) {
        const autoUrl = `https://github.com/${githubMatch[1]}/${githubMatch[2]}`;
        handleGitHubImport(autoUrl);
        return;
      }

      // Handle Container Deep Link
      const match = hash.match(/^#\/container\/([a-fA-F0-9]+)$/);
      if (match) {
        const containerId = match[1];
        if (viewState !== ViewState.CONTAINER || activeContainer?.id !== containerId) {
          setSelectedContainerId(containerId);
          setViewState(ViewState.UNLOCK);
        }
      } else if (viewState !== ViewState.HOME && viewState !== ViewState.CREATE && !hash.includes('admin') && viewState !== ViewState.SANDBOX && viewState !== ViewState.GITHUB_IMPORT) {
        setViewState(ViewState.HOME);
      }
    };

    // Run on mount
    handleHashChange();

    // Listen to changes
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [adminToken, viewState, activeContainer, githubImportResult]);

  // Update URL hash when navigating
  const updateHash = useCallback((state: ViewState, containerId?: string) => {
    if (state === ViewState.SANDBOX && containerId) {
      // Use replaceState to avoid triggering hashchange (prevents race condition)
      window.history.replaceState(null, '', `#/sandbox/${containerId}`);
    } else if (state === ViewState.CONTAINER && containerId) {
      window.location.hash = `/container/${containerId}`;
    } else if (state === ViewState.UNLOCK && containerId) {
      window.location.hash = `/container/${containerId}`;
    } else if (state === ViewState.ADMIN_LOGIN || state === ViewState.ADMIN_DASHBOARD) {
      window.location.hash = `/admin`;
    } else {
      window.location.hash = '/';
    }
  }, []);

  // GitHub import handler
  const handleGitHubImport = async (url?: string, branchOverride?: string) => {
    const repoUrl = url || githubUrl.trim();
    if (!repoUrl) return;

    setGithubImporting(true);
    setViewState(ViewState.GITHUB_IMPORT);
    setErrorMsg('');

    try {
      const result = await importGitHubRepo(repoUrl, branchOverride || undefined);
      // Persist sandbox credentials in sessionStorage for deep link recovery
      sessionStorage.setItem(`sandbox-pass-${result.containerId}`, result.password);
      sessionStorage.setItem(`sandbox-info-${result.containerId}`, JSON.stringify({
        containerName: result.containerName,
        fileCount: result.fileCount,
        skippedCount: result.skippedCount,
        totalSize: result.totalSize,
        repoInfo: result.repoInfo,
        isTemporary: result.isTemporary,
      }));
      setGithubImportResult(result);
      setViewState(ViewState.SANDBOX);
      updateHash(ViewState.SANDBOX, result.containerId);
      setGithubUrl('');
      toast.success(`Repository imported! ${result.fileCount} files loaded.`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to import repository');
      setErrorMsg(err.message || 'Failed to import repository');
      setViewState(ViewState.HOME);
      updateHash(ViewState.HOME);
    } finally {
      setGithubImporting(false);
    }
  };

  // Handle Search
  useEffect(() => {
    const timer = setTimeout(async () => {
      if (searchQuery.trim()) {
        setIsSearching(true);
        const results = await searchContainers(searchQuery);
        setSearchResults(results);
        setIsSearching(false);
      } else {
        setSearchResults([]);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createName || !createPassword || (isReadOnly && !createAdminPassword)) {
      setErrorMsg(isReadOnly ? "Name, Visitor Password, and Admin Password are required." : "Name and password are required.");
      return;
    }
    try {
      const maxViews = createMaxViews ? parseInt(createMaxViews, 10) : 0;
      const newContainer = await createContainer(createName, createPassword, maxViews, isReadOnly, createAdminPassword);

      // Store the admin password locally so the creator can immediately write to it
      if (isReadOnly && createAdminPassword) {
        sessionStorage.setItem(`admin-pass-${newContainer.id}`, createAdminPassword);
      }

      setActiveContainer(newContainer);
      setViewState(ViewState.CONTAINER);
      updateHash(ViewState.CONTAINER, newContainer.id);
      toast.success('Container created!');
      setCreateName('');
      setCreatePassword('');
      setCreateAdminPassword('');
      setIsReadOnly(false);
      setCreateMaxViews('');
      setOneTimeOpen(false);
    } catch (err: any) {
      toast.error(err.message || 'Failed to create container');
      setErrorMsg(err.message);
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContainerId || !unlockPassword) return;

    try {
      const container = await unlockContainer(selectedContainerId, unlockPassword);
      if (container) {
        // If we successfully unlocked as admin, store the password in session storage for write requests
        if (container.isAdmin) {
          sessionStorage.setItem(`admin-pass-${container.id}`, unlockPassword);
        }

        setActiveContainer(container);
        setViewState(ViewState.CONTAINER);
        updateHash(ViewState.CONTAINER, container.id);
        setUnlockPassword('');
        setErrorMsg('');
      } else {
        setErrorMsg('Incorrect password.');
      }
    } catch (err) {
      setErrorMsg('Error unlocking container.');
    }
  };

  const openUnlockScreen = (id: string) => {
    setSelectedContainerId(id);
    setViewState(ViewState.UNLOCK);
    updateHash(ViewState.UNLOCK, id);
    setErrorMsg('');
  };

  // Open a container: GitHub imports go straight to sandbox, others go to unlock
  const openContainerOrSandbox = (container: ContainerSummary) => {
    if (container.name.startsWith('gh-')) {
      // GitHub import — open directly as sandbox (no password needed)
      // Use githubInfo from the API (stored in MongoDB) if available
      const ghInfo = (container as any).githubInfo;

      // Try sessionStorage as secondary source
      const savedInfo = sessionStorage.getItem(`sandbox-info-${container.id}`);
      let repoInfo = { owner: '', repo: '', branch: 'main', description: '', stars: 0, language: '' };
      let isTemporary = container.isTemporary ?? true;

      if (ghInfo && ghInfo.owner && ghInfo.repo) {
        // Best source: directly from MongoDB via API
        repoInfo = {
          owner: ghInfo.owner,
          repo: ghInfo.repo,
          branch: ghInfo.branch || 'main',
          description: ghInfo.description || '',
          stars: ghInfo.stars || 0,
          language: ghInfo.language || '',
        };
      } else if (savedInfo) {
        // Secondary source: sessionStorage from previous import
        try {
          const info = JSON.parse(savedInfo);
          if (info.repoInfo) repoInfo = info.repoInfo;
          if (info.isTemporary !== undefined) isTemporary = info.isTemporary;
        } catch (e) { /* fall through */ }
      } else {
        // Last resort: parse from container name (may be truncated but better than nothing)
        const parts = container.name.replace(/^gh-/, '').split('-');
        const owner = parts[0] || '';
        let repo = parts.slice(1).join('-');
        repo = repo.replace(/-[a-f0-9]{6}$/, '');
        repoInfo = { ...repoInfo, owner, repo: repo || container.name };
      }

      setGithubImportResult({
        containerId: container.id,
        containerName: container.name,
        password: '',
        isTemporary: isTemporary,
        sandboxUrl: `#/sandbox/${container.id}`,
        fileCount: container.fileCount,
        skippedCount: 0,
        totalSize: 0,
        repoInfo: repoInfo as any,
      });
      setViewState(ViewState.SANDBOX);
      updateHash(ViewState.SANDBOX, container.id);
    } else {
      openUnlockScreen(container.id);
    }
  };

  const refreshActiveContainer = async () => {
    if (activeContainer) {
      const adminPass = sessionStorage.getItem(`admin-pass-${activeContainer.id}`) || undefined;
      const updated = await getContainerById(activeContainer.id, adminPass);
      if (updated && activeContainer.isAdmin) {
        updated.isAdmin = true;
      }
      setActiveContainer(updated);
    }
  };

  return (
    <HashRouter>
      <div className="min-h-screen bg-zinc-950 flex flex-col">
        <Navbar 
          onHome={() => { setViewState(ViewState.HOME); updateHash(ViewState.HOME); }} 
          repoInfo={viewState === ViewState.SANDBOX && githubImportResult?.repoInfo ? {
            owner: githubImportResult.repoInfo.owner,
            repo: githubImportResult.repoInfo.repo,
            branch: githubImportResult.repoInfo.branch
          } : undefined}
        />

        <main className="flex-grow">

          {/* HOME VIEW */}
          {viewState === ViewState.HOME && (
            <div className="max-w-4xl mx-auto px-3 sm:px-4 py-6 sm:py-12 lg:px-8">
              <div className="text-center mb-8 sm:mb-12">
                <h1 className="text-2xl sm:text-4xl lg:text-5xl font-extrabold text-white tracking-tight">
                  Share files instantly across devices
                </h1>
                <p className="mt-3 sm:mt-4 text-sm sm:text-lg text-zinc-400 px-2">
                  Secure, password-protected containers. No login required.
                </p>
                <div className="mt-6 sm:mt-8 flex justify-center px-4">
                  <Button
                    onClick={() => setViewState(ViewState.CREATE)}
                    className="flex items-center text-sm sm:text-lg px-4 sm:px-8 py-2 sm:py-3 w-full sm:w-auto justify-center"
                  >
                    <Plus className="mr-2 h-4 w-4 sm:h-5 sm:w-5" />
                    Create Container
                  </Button>
                </div>
              </div>


              {/* Search Section */}
              <div className="bg-zinc-900 rounded-xl shadow-lg shadow-black/20 border border-zinc-800 p-4 sm:p-6 mb-6 sm:mb-8">
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Search className="h-5 w-5 text-zinc-500" />
                  </div>
                  <input
                    type="text"
                    className="block w-full pl-10 pr-3 py-3 sm:py-4 border border-zinc-700 rounded-lg leading-5 bg-zinc-800 placeholder-zinc-500 text-white focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-sm"
                    placeholder="Search containers..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                  {isSearching && (
                    <div className="absolute inset-y-0 right-0 pr-3 flex items-center">
                      <svg className="animate-spin h-5 w-5 text-amber-500" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                    </div>
                  )}
                </div>
              </div>

              {/* Results Grid */}
              {searchResults.length > 0 ? (
                <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-2">
                  {searchResults.map((container) => (
                    <div
                      key={container.id}
                      onClick={() => openContainerOrSandbox(container)}
                      className="bg-zinc-900 p-4 sm:p-6 rounded-lg shadow-sm border border-zinc-800 hover:shadow-lg hover:shadow-amber-500/10 hover:border-amber-500/50 transition-all cursor-pointer group active:bg-zinc-800 relative"
                    >
                      <div className="flex justify-between items-start">
                        <div className="flex items-center min-w-0 flex-1">
                          <div className="p-2 bg-amber-500/10 rounded-lg group-hover:bg-amber-500/20 transition-colors flex-shrink-0">
                            <Lock className="h-5 w-5 sm:h-6 sm:w-6 text-amber-500" />
                          </div>
                          <div className="ml-3 sm:ml-4 min-w-0">
                            <h3 className="text-base sm:text-lg font-medium text-white group-hover:text-amber-400 transition-colors truncate">
                              {container.name}
                            </h3>
                            <p className="text-xs sm:text-sm text-zinc-500">
                              {new Date(container.createdAt).toLocaleDateString()}
                            </p>
                          </div>
                        </div>
                        <ArrowRight className="h-5 w-5 text-zinc-600 group-hover:text-amber-500 flex-shrink-0 ml-2" />
                      </div>
                      <div className="mt-3 sm:mt-4 flex flex-wrap items-center gap-2 sm:space-x-4 text-xs sm:text-sm text-zinc-500">
                        <span className="flex items-center">
                          {container.name.startsWith('gh-') ? (
                            <><GitBranch className="h-3 w-3 sm:h-4 sm:w-4 mr-1 text-amber-500" /> GitHub Import</>
                          ) : (
                            <><ShieldCheck className="h-3 w-3 sm:h-4 sm:w-4 mr-1 text-emerald-500" /> Protected</>
                          )}
                        </span>
                        <span className="hidden sm:inline">•</span>
                        <span>{container.fileCount} Files</span>
                        <span className="hidden sm:inline">•</span>
                        <span>{container.hasText ? 'Has Text' : 'No Text'}</span>
                      </div>
                      {/* Views counter in bottom-right */}
                      {container.maxViews > 0 && (
                        <div className="absolute bottom-2 right-2 flex items-center gap-1 bg-amber-500/20 px-2 py-1 rounded-full text-xs border border-amber-500/30">
                          <Eye className="h-3 w-3 text-amber-400" />
                          <span className="text-amber-400 font-medium">
                            {container.currentViews}/{container.maxViews}
                          </span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                searchQuery && !isSearching && (
                  <div className="text-center text-zinc-500 py-8">
                    No containers found matching "{searchQuery}"
                  </div>
                )
              )}

              {/* All Containers Section */}
              {!searchQuery && (
                <div className="mt-6 sm:mt-8">
                  <h2 className="text-lg sm:text-xl font-bold text-white mb-3 sm:mb-4">All Containers</h2>
                  {isLoadingRecent ? (
                    <div className="text-center py-6 sm:py-8">
                      <svg className="animate-spin h-6 w-6 sm:h-8 sm:w-8 text-amber-500 mx-auto" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                      <p className="text-zinc-500 mt-2 text-sm">Loading containers...</p>
                    </div>
                  ) : recentContainers.length > 0 ? (
                    <div className="grid grid-cols-1 gap-3 sm:gap-4 sm:grid-cols-2">
                      {recentContainers.map((container) => (
                        <div
                          key={container.id}
                          onClick={() => openContainerOrSandbox(container)}
                          className="bg-zinc-900 p-4 sm:p-6 rounded-lg shadow-sm border border-zinc-800 hover:shadow-lg hover:shadow-amber-500/10 hover:border-amber-500/50 transition-all cursor-pointer group active:bg-zinc-800 relative"
                        >
                          <div className="flex justify-between items-start">
                            <div className="flex items-center min-w-0 flex-1">
                              <div className="p-2 bg-amber-500/10 rounded-lg group-hover:bg-amber-500/20 transition-colors flex-shrink-0">
                                <Lock className="h-5 w-5 sm:h-6 sm:w-6 text-amber-500" />
                              </div>
                              <div className="ml-3 sm:ml-4 min-w-0">
                                <h3 className="text-base sm:text-lg font-medium text-white group-hover:text-amber-400 transition-colors truncate">
                                  {container.name}
                                </h3>
                                <p className="text-xs sm:text-sm text-zinc-500">
                                  {new Date(container.createdAt).toLocaleDateString()}
                                </p>
                              </div>
                            </div>
                            <ArrowRight className="h-5 w-5 text-zinc-600 group-hover:text-amber-500 flex-shrink-0 ml-2" />
                          </div>
                          <div className="mt-3 sm:mt-4 flex flex-wrap items-center gap-2 sm:space-x-4 text-xs sm:text-sm text-zinc-500">
                            <span className="flex items-center">
                              {container.name.startsWith('gh-') ? (
                                <><GitBranch className="h-3 w-3 sm:h-4 sm:w-4 mr-1 text-amber-500" /> GitHub Import</>
                              ) : (
                                <><ShieldCheck className="h-3 w-3 sm:h-4 sm:w-4 mr-1 text-emerald-500" /> Protected</>
                              )}
                            </span>
                            <span className="hidden sm:inline">•</span>
                            <span>{container.fileCount} Files</span>
                            <span className="hidden sm:inline">•</span>
                            <span>{container.hasText ? 'Has Text' : 'No Text'}</span>
                          </div>
                          {/* Views counter in bottom-right */}
                          {container.maxViews > 0 && (
                            <div className="absolute bottom-2 right-2 flex items-center gap-1 bg-amber-500/20 px-2 py-1 rounded-full text-xs border border-amber-500/30">
                              <Eye className="h-3 w-3 text-amber-400" />
                              <span className="text-amber-400 font-medium">
                                {container.currentViews}/{container.maxViews}
                              </span>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center text-zinc-500 py-6 sm:py-8 bg-zinc-900 rounded-lg border-2 border-dashed border-zinc-700">
                      <Lock className="h-10 w-10 sm:h-12 sm:w-12 text-zinc-600 mx-auto mb-2" />
                      <p className="text-sm">No containers yet. Create your first one!</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* CREATE VIEW */}
          {viewState === ViewState.CREATE && (
            <div className="max-w-md mx-auto px-3 sm:px-4 py-6 sm:py-12">
              <div className="bg-zinc-900 py-6 sm:py-8 px-4 sm:px-6 shadow-lg shadow-black/20 rounded-lg border border-zinc-800">
                <div className="mb-4 sm:mb-6 text-center">
                  <h2 className="text-xl sm:text-2xl font-bold text-white">New Container</h2>
                  <p className="text-xs sm:text-sm text-zinc-400 mt-1">Set a name and password to secure your files.</p>
                </div>
                <form className="space-y-6" onSubmit={handleCreate}>
                  <div>
                    <label className="block text-sm font-medium text-zinc-300">Container Name</label>
                    <div className="mt-1">
                      <input
                        type="text"
                        required
                        value={createName}
                        onChange={(e) => setCreateName(e.target.value)}
                        className="appearance-none block w-full px-3 py-2 border border-zinc-700 rounded-md shadow-sm bg-zinc-800 text-white placeholder-zinc-500 focus:outline-none focus:ring-amber-500 focus:border-amber-500 sm:text-sm"
                        placeholder="e.g. MyVacationPhotos"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-zinc-300">
                      {isReadOnly ? "Visitor Password" : "Password"}
                    </label>
                    <div className="mt-1">
                      <input
                        type="password"
                        required
                        value={createPassword}
                        onChange={(e) => setCreatePassword(e.target.value)}
                        className="appearance-none block w-full px-3 py-2 border border-zinc-700 rounded-md shadow-sm bg-zinc-800 text-white placeholder-zinc-500 focus:outline-none focus:ring-amber-500 focus:border-amber-500 sm:text-sm"
                        placeholder="••••••••"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-zinc-300 mb-2">Access Control</label>
                    <button
                      type="button"
                      onClick={() => setIsReadOnly(!isReadOnly)}
                      className={`w-full flex items-center justify-between px-4 py-3 rounded-lg border transition-all ${isReadOnly
                        ? 'bg-amber-500/20 border-amber-500 text-amber-400'
                        : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:border-zinc-600'
                        }`}
                    >
                      <div className="flex items-center gap-3">
                        <Lock className="h-5 w-5" />
                        <div className="text-left">
                          <p className="font-medium text-sm">Read-Only Mode</p>
                          <p className="text-xs opacity-70">Visitors can only view and download</p>
                        </div>
                      </div>
                      <div className={`w-10 h-6 rounded-full transition-all flex items-center ${isReadOnly ? 'bg-amber-500 justify-end' : 'bg-zinc-600 justify-start'
                        }`}>
                        <div className="w-4 h-4 bg-white rounded-full mx-1"></div>
                      </div>
                    </button>
                  </div>

                  {isReadOnly && (
                    <div>
                      <label className="block text-sm font-medium text-amber-500">Admin Password (For Uploading)</label>
                      <div className="mt-1">
                        <input
                          type="password"
                          required={isReadOnly}
                          value={createAdminPassword}
                          onChange={(e) => setCreateAdminPassword(e.target.value)}
                          className="appearance-none block w-full px-3 py-2 border border-amber-500/50 rounded-md shadow-sm bg-amber-500/10 text-white placeholder-zinc-500 focus:outline-none focus:ring-amber-500 focus:border-amber-500 sm:text-sm"
                          placeholder="Admin Secret Password"
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-sm font-medium text-zinc-300 mb-2">Access Options</label>
                    <button
                      type="button"
                      onClick={() => {
                        setOneTimeOpen(!oneTimeOpen);
                        if (!oneTimeOpen) setCreateMaxViews('1');
                        else setCreateMaxViews('');
                      }}
                      className={`w-full flex items-center justify-between px-4 py-3 rounded-lg border transition-all ${oneTimeOpen
                        ? 'bg-amber-500/20 border-amber-500 text-amber-400'
                        : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:border-zinc-600'
                        }`}
                    >
                      <div className="flex items-center gap-3">
                        <Eye className="h-5 w-5" />
                        <div className="text-left">
                          <p className="font-medium text-sm">One-Time Open</p>
                          <p className="text-xs opacity-70">Container deletes after first view</p>
                        </div>
                      </div>
                      <div className={`w-10 h-6 rounded-full transition-all flex items-center ${oneTimeOpen ? 'bg-amber-500 justify-end' : 'bg-zinc-600 justify-start'
                        }`}>
                        <div className="w-4 h-4 bg-white rounded-full mx-1"></div>
                      </div>
                    </button>
                  </div>

                  <div className={oneTimeOpen ? 'opacity-50 pointer-events-none' : ''}>
                    <label className="block text-sm font-medium text-zinc-300">View Limit (Optional)</label>
                    <div className="mt-1">
                      <input
                        type="number"
                        min="0"
                        value={createMaxViews}
                        onChange={(e) => setCreateMaxViews(e.target.value)}
                        disabled={oneTimeOpen}
                        className="appearance-none block w-full px-3 py-2 border border-zinc-700 rounded-md shadow-sm bg-zinc-800 text-white placeholder-zinc-500 focus:outline-none focus:ring-amber-500 focus:border-amber-500 sm:text-sm disabled:opacity-50"
                        placeholder="0 = Unlimited views"
                      />
                    </div>
                    <p className="text-xs text-zinc-500 mt-1">Container will be deleted after this many views. Leave empty or 0 for unlimited.</p>
                  </div>

                  {errorMsg && (
                    <div className="text-red-600 text-sm bg-red-50 p-2 rounded">
                      {errorMsg}
                    </div>
                  )}

                  <div className="flex gap-4">
                    <Button type="button" variant="secondary" onClick={() => { setViewState(ViewState.HOME); updateHash(ViewState.HOME); }} className="w-full">
                      Cancel
                    </Button>
                    <Button type="submit" className="w-full">
                      Create
                    </Button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* ADMIN VIEWS */}
          {viewState === ViewState.ADMIN_LOGIN && (
            <AdminLogin
              onLoginSuccess={(token) => {
                sessionStorage.setItem('super_admin_token', token);
                setAdminToken(token);
                setViewState(ViewState.ADMIN_DASHBOARD);
                updateHash(ViewState.ADMIN_DASHBOARD);
              }}
              onClose={() => {
                setViewState(ViewState.HOME);
                updateHash(ViewState.HOME);
              }}
            />
          )}

          {viewState === ViewState.ADMIN_DASHBOARD && adminToken && (
            <AdminDashboard
              token={adminToken}
              onLogout={() => {
                sessionStorage.removeItem('super_admin_token');
                setAdminToken(null);
                setViewState(ViewState.HOME);
                updateHash(ViewState.HOME);
              }}
              onSelectContainer={(id) => {
                // Allow admin to bypass password
                // For now, we'll just push them to the unlock screen like normal
                // But we could auto-unlock if we wanted to build that backend logic
                openUnlockScreen(id);
              }}
            />
          )}

          {/* UNLOCK VIEW */}
          {viewState === ViewState.UNLOCK && (
            <div className="max-w-md mx-auto px-3 sm:px-4 py-6 sm:py-12">
              <div className="bg-zinc-900 py-6 sm:py-8 px-4 sm:px-6 shadow-lg shadow-black/20 rounded-lg border border-zinc-800 border-t-4 border-t-amber-500">
                <div className="mb-4 sm:mb-6 text-center">
                  <div className="mx-auto flex items-center justify-center h-10 w-10 sm:h-12 sm:w-12 rounded-full bg-amber-500/20">
                    <Lock className="h-5 w-5 sm:h-6 sm:w-6 text-amber-500" />
                  </div>
                  <h2 className="mt-2 sm:mt-3 text-xl sm:text-2xl font-bold text-white">Unlock Container</h2>
                  <p className="text-xs sm:text-sm text-zinc-400 mt-1">Enter the password to access these files.</p>
                </div>
                <form className="space-y-6" onSubmit={handleUnlock}>
                  <div>
                    <label className="block text-sm font-medium text-zinc-300">Password</label>
                    <div className="mt-1">
                      <input
                        type="password"
                        required
                        autoFocus
                        value={unlockPassword}
                        onChange={(e) => setUnlockPassword(e.target.value)}
                        className="appearance-none block w-full px-3 py-2 border border-zinc-700 rounded-md shadow-sm bg-zinc-800 text-white placeholder-zinc-500 focus:outline-none focus:ring-amber-500 focus:border-amber-500 sm:text-sm"
                        placeholder="••••••••"
                      />
                    </div>
                  </div>

                  {errorMsg && (
                    <div className="text-red-600 text-sm bg-red-50 p-2 rounded">
                      {errorMsg}
                    </div>
                  )}

                  <div className="flex gap-4">
                    <Button type="button" variant="secondary" onClick={() => { setViewState(ViewState.HOME); updateHash(ViewState.HOME); }} className="w-full">
                      Cancel
                    </Button>
                    <Button type="submit" className="w-full">
                      Unlock
                    </Button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* CONTAINER VIEW */}
          {viewState === ViewState.CONTAINER && activeContainer && (
            <ContainerView
              container={activeContainer}
              adminPassword={activeContainer.isAdmin ? sessionStorage.getItem(`admin-pass-${activeContainer.id}`) || undefined : undefined}
              refreshContainer={refreshActiveContainer}
              onClose={() => {
                sessionStorage.removeItem(`admin-pass-${activeContainer.id}`);
                setActiveContainer(null);
                setViewState(ViewState.HOME);
                updateHash(ViewState.HOME);
              }}
            />
          )}

          {/* GITHUB IMPORT LOADING VIEW */}
          {viewState === ViewState.GITHUB_IMPORT && (
            <div className="flex items-center justify-center h-[calc(100vh-36px)] bg-zinc-950">
              <div className="text-center max-w-md px-4">
                <div className="mb-6">
                  <div className="relative">
                    <svg className="animate-spin h-12 w-12 text-amber-500 mx-auto" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                  </div>
                </div>
                <h2 className="text-xl font-bold text-white mb-2">Importing Repository</h2>
                <p className="text-zinc-400 text-sm mb-2">Downloading and extracting files...</p>
                <p className="text-zinc-600 text-xs">This may take a moment for larger repositories</p>
              </div>
            </div>
          )}

          {/* SANDBOX VIEW */}
          {viewState === ViewState.SANDBOX && githubImportResult && (
            <GitHubSandbox
              key={githubImportResult.containerId}
              importResult={githubImportResult}
              onClose={() => {
                setGithubImportResult(null);
                setViewState(ViewState.HOME);
                updateHash(ViewState.HOME);
              }}
            />
          )}

        </main>
      </div>
    </HashRouter>
  );
};

export default App;