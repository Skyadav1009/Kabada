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
    <nav className="bg-zinc-900 border-b border-zinc-800 sticky top-0 z-50">
      <div className="w-full px-3">
        <div className="flex items-center justify-between h-10 gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              className="flex items-center shrink-0 cursor-pointer py-1 pr-1 -ml-1 rounded hover:bg-zinc-800/70 transition-colors"
              onClick={onHome}
              aria-label="Go home"
            >
              <svg className="h-5 w-5 text-amber-500 shrink-0" viewBox="0 0 512 512" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
                <g fill="currentColor">
                  <path d="M256 64 192 96l64 48 64-48L256 64zM128 160 64 192l64 48 64-48-64-32zM384 160l-64 32 64 48 64-48-64-32zM256 256l-64 48 64 48 64-48-64-48zM128 320 64 352l64 48 64-48-64-48zM384 320l-64 48 64 48 64-48-64-48z" />
                </g>
              </svg>
              <span className="ml-1.5 text-sm font-bold text-white">Code Dock</span>
            </button>
            {repoInfo && (
              <>
                <span className="text-zinc-700 shrink-0">/</span>
                <div className="flex items-center gap-1.5 min-w-0">
                  <GitBranch className="h-3.5 w-3.5 text-zinc-500 shrink-0 hidden sm:block" />
                  <span className="text-xs sm:text-sm text-zinc-300 font-medium truncate">
                    <span className="text-zinc-500 hidden sm:inline">{repoInfo.owner}</span>
                    <span className="text-zinc-600 mx-0.5 hidden sm:inline">/</span>
                    <span className="text-white">{repoInfo.repo}</span>
                  </span>
                  {repoInfo.branch && (
                    <span className="text-[11px] text-zinc-400 bg-zinc-800 px-1.5 py-0.5 rounded shrink-0 max-w-[96px] sm:max-w-[160px] truncate">
                      {repoInfo.branch}
                    </span>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </nav>
  );
};

export default Navbar;