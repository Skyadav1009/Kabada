import React from 'react';
import { GitBranch } from 'lucide-react';

interface RepoInfo {
  owner: string;
  repo: string;
  branch?: string;
}

interface NavbarProps {
  onHome: () => void;
  repoInfo?: RepoInfo;
}

const Navbar: React.FC<NavbarProps> = ({ onHome, repoInfo }) => {
  return (
    <nav className="bg-white border-b border-slate-200 sticky top-0 z-50">
      <div className="w-full px-3">
        <div className="flex items-center justify-between h-10 gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              className="flex items-center shrink-0 cursor-pointer py-1 pr-1 -ml-1 rounded hover:bg-slate-200/70 transition-colors"
              onClick={onHome}
              aria-label="Go home"
            >
              <img src="/dock.svg" alt="" width="24" height="24" />
              <span className="ml-1.5 text-sm font-bold text-slate-900">Code Dock</span>
            </button>
            {repoInfo && (
              <>
                <span className="text-slate-500 shrink-0">/</span>
                <div className="flex items-center gap-1.5 min-w-0">
                  <GitBranch className="h-3.5 w-3.5 text-slate-500 shrink-0 hidden sm:block" />
                  <span className="text-xs sm:text-sm text-slate-700 font-medium truncate">
                    <span className="text-slate-500 hidden sm:inline">{repoInfo.owner}</span>
                    <span className="text-slate-500 mx-0.5 hidden sm:inline">/</span>
                    <span className="text-slate-900">{repoInfo.repo}</span>
                  </span>
                  {repoInfo.branch && (
                    <span className="text-[11px] text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded shrink-0 max-w-[96px] sm:max-w-[160px] truncate">
                      {repoInfo.branch}
                    </span>
                  )}
                </div>
              </>
            )}
          </div>
          {repoInfo && <a href="#/workspaces" className="text-xs font-semibold text-blue-700 shrink-0">My workspaces</a>}
        </div>
      </div>
    </nav>
  );
};

export default Navbar;