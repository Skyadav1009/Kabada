import React, { useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, ClipboardList, FolderUp, Github, Plus, Search, Sparkles, X, CodeXml, ShieldCheck } from 'lucide-react';
import './home.css';
import { hasLogin } from '../services/storageService';

interface HomeProps {
  create: () => void;
  githubUrl: string;
  setGithubUrl: (value: string) => void;
  importRepo: (url: string) => void;
  children: React.ReactNode;
}

const features = [
  { icon: FolderUp, title: 'File sharing', detail: 'Upload files to a password-protected container. Share a link or QR code and set a view limit.', action: 'Create a container' },
  { icon: ClipboardList, title: 'Shared clipboard', detail: 'Pin notes and snippets in the Text tab, copy them on any device or chat with others in the container.', action: 'Start a clipboard' },
  { icon: CodeXml, title: 'GitHub workspace', detail: 'Open a public repo, edit files, run commands and preview your project before pushing changes.', action: 'Import a repository' },
  { icon: Sparkles, title: 'AI coding agent', detail: 'Ask questions about your repo, get help fixing bugs and review suggested changes in the editor.', action: 'Set up an agent' },
];

export default function Home({ create, githubUrl, setGithubUrl, importRepo, children }: HomeProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [panel, setPanel] = useState<'import' | 'agent' | 'guide' | 'clipboard'>('import');
  function show(next: typeof panel) {
    if ((next === 'import' || next === 'agent') && !hasLogin()) {
      location.hash = '/login';
      return;
    }
    setPanel(next);
    if (!dialog.current?.open) dialog.current?.showModal();
    requestAnimationFrame(() => dialog.current?.querySelector('input')?.focus());
  }
  function jump(id: string) {
    const section = document.getElementById(id);
    section?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    section?.querySelector('input')?.focus({ preventScroll: true });
  }
  const openFeature = [create, () => show('clipboard'), () => show('import'), () => show('agent')];

  return <div className="dock">
    <header>
      <nav className="dock-wrap" aria-label="Main">
        <button className="dock-logo" onClick={() => window.scrollTo(0, 0)}><img src="/dock.svg" alt="" />Code Dock</button>

        <button className="dock-link" onClick={() => show('guide')}>How it works</button>
        {hasLogin() ? <a className="dock-btn primary account" href="#/workspaces">My workspaces</a> :
          <><a href="#/login" className="dock-link">Sign in</a><a href="#/signup" className="dock-btn primary account">Sign up</a></>}
        <button className="dock-btn find" onClick={() => jump('containers')}><Search size={17}/> Find container</button>
      </nav>
    </header>
    <div className="dock-wrap">
      <section className="dock-hero">
        <div>
          <div className="dock-note"><ShieldCheck size={16}/> Private coding workspaces</div>
          <h1>Share files.<br/><span>Ship code.</span></h1>
          <p>Share files and text without an account. Sign in to edit, run and build GitHub projects in your private workspace.</p>
          <div className="dock-actions">
            <button className="dock-btn primary" onClick={create}><Plus size={19}/>Create container</button>
            <button className="dock-btn" onClick={() => show('import')}><Github size={19}/>Import GitHub repo</button>
          </div>
        </div>
        <img className="dock-art" src="/workspace.svg" alt="" width="560" height="440"/>
      </section>
      <section id="features">
        <h2>What you can do</h2>
        <div className="dock-grid">
          {features.map(({ icon: Icon, title, detail, action }, i) =>
            <button key={title} onClick={openFeature[i]} className="dock-card">
              <span className="dock-icon"><Icon size={23}/></span>
              <ArrowUpRight className="dock-arrow" size={19}/>
              <strong>{title}</strong><span>{detail}</span>
              <b>{action} <ArrowRight size={15}/></b>
            </button>)}
        </div>
      </section>
      <section id="containers">
        <h2>Find a shared container</h2>
        <p>Only shared containers appear here. <a className="font-semibold text-blue-700" href="#/workspaces">{hasLogin() ? 'My workspaces ?' : 'Sign in for private workspaces ?'}</a></p>
        {children}
      </section>
      <footer>Code Dock <button onClick={() => window.scrollTo(0, 0)}>Back to top ↑</button></footer>
    </div>
    <dialog ref={dialog} aria-labelledby="dock-title" onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
      <div className="dock-panel">
        <button className="dock-close" aria-label="Close" onClick={() => dialog.current?.close()}><X size={20}/></button>
        <h2 id="dock-title">{{guide:'How it works', clipboard:'Shared clipboard', import:'Import GitHub repo', agent:'AI coding agent'}[panel]}</h2>
        {panel === 'guide' || panel === 'clipboard' ? <>
          <p>Create a container with a name and password. Its name appears in search, so keep sensitive details out of the name.</p>
          <p>Upload files or use the Text tab to create clipboards. Open Chat to send messages and images. For view-only access, enable read-only mode and keep your admin password private.</p>
          <p>Send the share link or QR code and pass the password separately. To reopen it yourself, search by name on any device.</p>
          <button className="dock-btn primary" onClick={create}>Create container <ArrowRight size={16}/></button>
          {panel === 'guide' && <><hr/><h3>Working with code?</h3><p>Import a public repository to use the editor, terminal and preview. Open Agent in the workspace to connect an AI provider.</p>
            <button className="dock-btn" onClick={() => show('import')}><Github size={18}/>Import GitHub repo</button></>}
        </> : <form onSubmit={e => {e.preventDefault(); if (githubUrl.trim()) importRepo(githubUrl);}}>
          <p>{panel === 'agent' ? 'First import a public repo. In the workspace, open Agent, pick a provider and connect it. Some providers require an API key.' : 'Paste a public GitHub repository URL to open it in the browser editor.'}</p>
          <label htmlFor="repo-url">GitHub repository URL</label>
          <input id="repo-url" required placeholder="https://github.com/owner/repo" value={githubUrl} onChange={e => setGithubUrl(e.target.value)}/>
          <button disabled={!githubUrl.trim()} className="dock-btn primary">Import repository <ArrowRight size={16}/></button>
        </form>}
      </div>
    </dialog>
  </div>
}
