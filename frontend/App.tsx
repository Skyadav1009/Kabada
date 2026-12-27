import React, { useState, useEffect, useRef } from 'react';
import { HashRouter } from 'react-router-dom';
import Navbar from './components/Navbar';
import { HomeAds, HomeBanners } from './components/HomeAds';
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

  const navigation = useRef(0);
  const lastHash = useRef<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const updateHash = (state: ViewState, id?: string) => {
    const hash = state === ViewState.SANDBOX ? '#/sandbox/' + id
      : state === ViewState.CONTAINER || state === ViewState.UNLOCK ? '#/container/' + id
      : state === ViewState.ADMIN_LOGIN || state === ViewState.ADMIN_DASHBOARD ? '#/admin'
      : state === ViewState.CREATE ? '#/create' : '#/';
    navigation.current++;
    setGithubImporting(false);
    setSubmitting(false);
    setErrorMsg('');
    setUnlockPassword('');
    if (state === ViewState.HOME) {
      setActiveContainer(null);
      setGithubImportResult(null);
    }
    lastHash.current = hash;
    if (window.location.hash === hash) return;
    const replace = window.location.hash.startsWith('#/github/') || window.location.hash === '#/create'
      || /^#\/(sandbox|container)\//.test(window.location.hash);
    if (replace) window.history.replaceState(null, '', hash);
    else window.history.pushState(null, '', hash);
  };

  const handleGitHubImport = async (repoUrl: string) => {
    if (!repoUrl.trim()) return;
    const request = ++navigation.current;
    setGithubImporting(true);
    setViewState(ViewState.GITHUB_IMPORT);
    setErrorMsg('');
    try {
      const result = await importGitHubRepo(repoUrl.trim());
      if (navigation.current !== request) return;
      setGithubImportResult(result);
      setViewState(ViewState.SANDBOX);
      updateHash(ViewState.SANDBOX, result.containerId);
      setGithubUrl('');
      if (result.skippedCount) toast.info(`Loaded ${result.fileCount} files. Skipped ${result.skippedCount} files.`);
      else toast.success(`Repository imported! ${result.fileCount} files loaded.`);
    } catch (err: any) {
      if (navigation.current !== request) return;
      toast.error(err.message || 'Failed to import repository');
      setViewState(ViewState.HOME);
      updateHash(ViewState.HOME);
    }
  };

  const showContainer = (container: Container) => {
    const repoInfo = container.githubInfo;
    if (repoInfo?.owner && repoInfo.repo) {
      setGithubImportResult({
        containerId: container.id, containerName: container.name,
        password: '', isTemporary: !!container.isTemporary,
        sandboxUrl: '#/sandbox/' + container.id, repoInfo,
        fileCount: container.files.length, skippedCount: 0,
        totalSize: container.files.reduce((sum, f) => sum + f.size, 0),
      });
      setViewState(ViewState.SANDBOX);
      updateHash(ViewState.SANDBOX, container.id);
    } else {
      setViewState(ViewState.CONTAINER);
      updateHash(ViewState.CONTAINER, container.id);
    }
    setActiveContainer(container);
  };

  const openUnlockScreen = (id: string) => {
    setSelectedContainerId(id);
    setViewState(ViewState.UNLOCK);
    updateHash(ViewState.UNLOCK, id);
  };

  const openProject = async (id: string) => {
    const request = ++navigation.current;
    setViewState(ViewState.GITHUB_IMPORT);
    try {
      const info = await getContainerInfo(id);
      if (request !== navigation.current) return;
      if (!info?.isTemporary) return openUnlockScreen(id);
      const container = await unlockContainer(id, '');
      if (request === navigation.current) showContainer(container);
    } catch (err: any) {
      if (request !== navigation.current) return;
      setViewState(ViewState.HOME);
      updateHash(ViewState.HOME);
      toast.error(err.message || 'Cannot open this project');
    }
  };

  // Only a browser navigation can start a deep-link import. State updates and
  // StrictMode effect replays must never submit a second import.
  useEffect(() => {
    const path = window.location.pathname.match(/^\/github(?:\.com)?\/(.+)$/i);
    if (path) window.history.replaceState(null, '', '/#/github/' + path[1]);
    const route = () => {
      const hash = window.location.hash;
      if (lastHash.current === hash) return;
      lastHash.current = hash;
      navigation.current++;
      setErrorMsg('');
      setSubmitting(false);
      setGithubImporting(false);
      setUnlockPassword('');
      setActiveContainer(null);
      setGithubImportResult(null);
      const github = hash.match(/^#\/github\/(.+)$/);
      if (github) return void handleGitHubImport('https://github.com/' + github[1]);
      const match = hash.match(/^#\/(sandbox|container)\/([a-f0-9]+)$/i);
      if (match) return void openProject(match[2]);
      if (hash === '#/admin' || hash === '#admin') {
        setViewState(sessionStorage.getItem('super_admin_token') ? ViewState.ADMIN_DASHBOARD : ViewState.ADMIN_LOGIN);
      } else setViewState(hash === '#/create' ? ViewState.CREATE : ViewState.HOME);
    };
    route();
    window.addEventListener('hashchange', route);
    return () => window.removeEventListener('hashchange', route);
  }, []);

  useEffect(() => {
    let current = true;
    const query = searchQuery.trim();
    setSearchResults([]);
    setIsSearching(!!query);
    if (!query) return;
    const timer = setTimeout(async () => {
      try {
        const results = await searchContainers(query);
        if (current) setSearchResults(results);
      } catch (err: any) {
        if (current) toast.error(err.message || 'Search failed');
      } finally {
        if (current) setIsSearching(false);
      }
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [searchQuery]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createName.trim() || !createPassword || (isReadOnly && !createAdminPassword)) {
      setErrorMsg(isReadOnly ? "Name, Visitor Password, and Admin Password are required." : "Name and password are required.");
      return;
    }
    if (submitting) return;
    const request = navigation.current;
    setSubmitting(true);
    try {
      const maxViews = createMaxViews ? parseInt(createMaxViews, 10) : 0;
      const newContainer = await createContainer(createName.trim(), createPassword, maxViews, isReadOnly, createAdminPassword);

      if (navigation.current !== request) return;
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
      if (navigation.current !== request) return;
      setSubmitting(false);
      toast.error(err.message || 'Failed to create container');
      setErrorMsg(err.message);
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContainerId || !unlockPassword || submitting) return;
    const request = navigation.current;
    setSubmitting(true);
    try {
      const container = await unlockContainer(selectedContainerId, unlockPassword);
      if (request !== navigation.current) return;
      if (container.isAdmin && container.readOnly) sessionStorage.setItem('admin-pass-' + container.id, unlockPassword);
      else sessionStorage.removeItem('admin-pass-' + container.id);
      showContainer(container);
    } catch (err: any) {
      if (request !== navigation.current) return;
      setErrorMsg(err.message || 'Error unlocking container.');
      setSubmitting(false);
    }
  };

  const openContainerOrSandbox = (container: ContainerSummary) => {
    if (container.isTemporary) void openProject(container.id);
    else openUnlockScreen(container.id);
  };

  const refreshSequence = useRef(0);
  const refreshActiveContainer = async () => {
    if (!activeContainer) return;
    const sequence = ++refreshSequence.current;
    const request = navigation.current;
    const updated = await getContainerById(activeContainer.id);
    if (sequence !== refreshSequence.current || request !== navigation.current) return;
    if (updated) setActiveContainer(updated);
    else toast.error('Refresh failed. Your current view has been kept.');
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
            <div className="relative max-w-4xl mx-auto px-3 sm:px-4 py-6 sm:py-12 lg:px-8">
              <div className="text-center mb-8 sm:mb-12">
                <h1 className="text-2xl sm:text-4xl lg:text-5xl font-extrabold text-white tracking-tight">
                  Share files instantly across devices
                </h1>
                <p className="mt-3 sm:mt-4 text-sm sm:text-lg text-zinc-400 px-2">
                  Secure, password-protected containers. No login required.
                </p>
                <div className="mt-6 sm:mt-8 flex justify-center px-4">
                  <Button
                    onClick={() => { setViewState(ViewState.CREATE); updateHash(ViewState.CREATE); }}
                    className="flex items-center text-sm sm:text-lg px-4 sm:px-8 py-2 sm:py-3 w-full sm:w-auto justify-center"
                  >
                    <Plus className="mr-2 h-4 w-4 sm:h-5 sm:w-5" />
                    Create Container
                  </Button>
                </div>
              </div>


              <form className="flex items-center gap-2 mb-4" onSubmit={e => {
                e.preventDefault();
                if (!githubImporting) void handleGitHubImport(githubUrl);
              }}>
                <input required aria-label="GitHub repository URL" placeholder="github.com/owner/repo"
                  className="flex-1 min-w-0 bg-zinc-900 rounded-lg border border-zinc-700 px-3 py-2 text-sm text-white"
                  value={githubUrl} onChange={e => setGithubUrl(e.target.value)} />
                <Button type="submit" disabled={!githubUrl.trim() || githubImporting} className="flex items-center gap-1 text-sm">
                  <GitBranch size={16} /> Import
                </Button>
              </form>

              <HomeBanners />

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
                          {container.githubInfo?.owner && container.githubInfo.repo ? (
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
                              {container.githubInfo?.owner && container.githubInfo.repo ? (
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
              <HomeAds />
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
                    <Button type="submit" disabled={submitting} className="w-full">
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
                    <Button type="submit" disabled={submitting} className="w-full">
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
                <h2 className="text-xl font-bold text-white mb-2">{githubImporting ? 'Importing Repository' : 'Opening project'}</h2>
                <p className="text-zinc-400 text-sm mb-2">{githubImporting ? 'Downloading and extracting files...' : 'Checking project access...'}</p>
                <p className="text-zinc-600 text-xs">This may take a moment for larger repositories</p>
              </div>
            </div>
          )}

          {/* SANDBOX VIEW */}
          {viewState === ViewState.SANDBOX && githubImportResult && (
            <GitHubSandbox
              key={githubImportResult.containerId}
              importResult={githubImportResult}
              initialContainer={activeContainer?.id === githubImportResult.containerId ? activeContainer : null}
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
