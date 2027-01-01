import React, { useEffect, useState } from 'react';
import { ArrowRight, GitBranch, Github, LockKeyhole, LogOut, Plus } from 'lucide-react';
import { listWorkspaces, LoginRequired, signIn, signOut, type WorkspaceList } from '../services/storageService';
import './home.css';

const field = 'block w-full mt-2 rounded-xl px-4 py-3 border border-slate-300 text-base font-normal focus:outline-blue-600';
const errorStyle = 'text-sm text-red-700 bg-red-50 p-3 rounded-xl';

export function Login({ signup, done }: { signup: boolean; done: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = String(data.get('password'));
    if (signup && data.get('confirm') !== password) return setError('Passwords do not match.');
    setBusy(true);
    setError('');
    try {
      await signIn(signup, String(data.get('username')), password);
      done();
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }
  return <div className="dock px-4 py-10 sm:py-16">
    <section className="max-w-md mx-auto p-6 sm:p-9 bg-white rounded-3xl border border-blue-100 shadow-xl shadow-blue-100/60">
      <div className="dock-note mb-5"><LockKeyhole size={15}/> Private workspaces</div>
      <h2>{signup ? 'Create your account' : 'Sign in to Code Dock'}</h2>
      <p className="text-slate-600 text-sm -mt-3 mb-6">{signup ? 'Keep your GitHub projects in your own workspace library.' : 'Continue to your projects, editor and AI coding agent.'}</p>
      <form className="space-y-5 text-sm font-semibold" onSubmit={submit}>
        <label className="block">Username<input name="username" className={field} autoComplete="username" required pattern="[a-zA-Z0-9_]{3,32}" maxLength={32} autoCapitalize="none" /></label>
        {signup && <p className="text-xs text-slate-600 font-normal">Use 3–32 letters, numbers or underscores.</p>}
        <label className="block">Password<input className={field} type="password" name="password" required minLength={12} maxLength={72} autoComplete={signup ? 'new-password' : 'current-password'}/></label>
        {signup && <><p className="text-xs font-normal text-slate-600">At least 12 characters. Save it in a password manager.</p>
          <label className="block">Confirm password<input name="confirm" className={field} type="password" autoComplete="new-password" required/></label></>}
        {error && <p role="alert" className={errorStyle}>{error}</p>}
        <button disabled={busy} className="dock-btn primary w-full">{busy ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}<ArrowRight size={17}/></button>
      </form>
      <p className="mt-6 text-sm text-center text-slate-600">{signup ? 'Already have an account?' : 'New to Code Dock?'} <a className="text-blue-700 font-semibold" href={signup ? '#/login' : '#/signup'}>{signup ? 'Sign in' : 'Sign up'}</a></p>
    </section>
    <a href="#/" className="block text-center text-sm mt-6 text-slate-600">Share files without an account →</a>
  </div>;
}

export function Workspaces({ importRepo }: { importRepo: (url: string) => void }) {
  const [list, setList] = useState<WorkspaceList>();
  const [error, setError] = useState('');
  const [url, setUrl] = useState('');
  useEffect(() => {
    let active = true;
    listWorkspaces().then(data => { if (active) setList(data); }).catch(err => {
      if (!active) return;
      if (err instanceof LoginRequired) location.replace('#/login');
      else setError(err.message);
    });
    return () => { active = false; };
  }, []);
  return <div className="dock px-4 py-10 sm:py-16">
    <section className="max-w-4xl mx-auto">
      <div className="flex justify-between items-start gap-3 mb-7">
        <div><h2>My workspaces</h2><p className="text-sm text-slate-600 break-all">{list && '@' + list.username + ' · '}Visible only to you</p></div>
        <button className="dock-btn find shrink-0" onClick={async () => {
          try { await signOut(); location.replace('#/'); location.reload(); }
          catch (err) { setError((err as Error).message); }
        }}><LogOut size={16}/>Sign out</button>
      </div>
      <form className="bg-white p-5 sm:p-7 border border-blue-100 rounded-2xl mb-8" onSubmit={event => { event.preventDefault(); importRepo(url); }}>
        <label className="flex items-center gap-2 font-semibold" htmlFor="repo"><Github size={20}/>Import a public GitHub repository</label>
        <div className="mt-4 flex flex-col sm:flex-row gap-3">
          <input id="repo" required className="border border-slate-300 rounded-xl px-4 py-3 min-w-0 flex-1" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://github.com/owner/repo"/>
          <button disabled={!url.trim()} className="dock-btn primary"><Plus size={18}/>Import repo</button>
        </div>
        <p className="text-sm mt-3 text-slate-600">Imports start as temporary workspaces. Save in the editor to keep a project.</p>
      </form>
      {error && <p role="alert" className={errorStyle}>{error}</p>}
      {!list && !error && <p>Loading workspaces…</p>}
      {list?.items.length === 0 && <p className="p-10 text-center text-slate-600 border-2 border-dashed rounded-2xl">Your library is empty. Import a repository above to get started.</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        {list?.items.map(item => <a key={item._id} href={'#/sandbox/' + item._id} className="flex items-center gap-4 min-w-0 bg-white rounded-2xl p-5 border border-slate-200 hover:border-blue-400">
          <GitBranch className="text-blue-600 shrink-0"/><div className="min-w-0 flex-1"><strong className="block truncate">{item.githubInfo.owner}/{item.githubInfo.repo}</strong>
          <span className="text-slate-600 text-sm block truncate">{item.isTemporary ? 'Temporary' : 'Saved · Password required'} · {item.githubInfo.branch}</span></div><ArrowRight size={18}/>
        </a>)}
      </div>
    </section>
  </div>;
}
