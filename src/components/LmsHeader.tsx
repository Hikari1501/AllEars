import React from 'react';
import { UserAccount } from '../types';
import { AppRoute } from '../utils/liveRouting';
import { Headphones, LogIn, LogOut, User } from 'lucide-react';

interface LmsHeaderProps {
  activeSection: 'home' | 'listening' | 'classroom' | 'coming-soon' | 'live' | 'admin';
  currentUser: UserAccount;
  onNavigate: (route: AppRoute) => void;
  onOpenStudentAuth: () => void;
  onOpenTeacherLogin: () => void;
  onSignOut: () => void;
  hasActiveTeacherLiveSession?: boolean;
}

export const LmsHeader: React.FC<LmsHeaderProps> = ({
  activeSection,
  currentUser,
  onNavigate,
  onOpenStudentAuth,
  onOpenTeacherLogin,
  onSignOut,
  hasActiveTeacherLiveSession = false,
}) => {
  const isTeacher = currentUser.role === 'teacher';
  const isAdmin = Boolean(
    currentUser.isAdmin || currentUser.email.toLowerCase() === 'chuckacr1501@gmail.com'
  );
  const isRegisteredStudent =
    currentUser.role === 'student' && currentUser.id !== 'student-guest';

  const navLinkClass = (isActive: boolean) =>
    `whitespace-nowrap shrink-0 transition-colors cursor-pointer pb-0.5 ${
      isActive
        ? 'text-amber-700 font-bold border-b-2 border-amber-600'
        : 'text-slate-600 hover:text-slate-950 font-medium'
    }`;

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-4 px-4 sm:px-6 py-3">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate({ kind: 'home' })}
          className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 hover:opacity-90 transition-opacity cursor-pointer"
        >
          <div className="w-8 h-8 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shadow-xs">
            <Headphones className="w-4 h-4 stroke-[2.5]" />
          </div>
          <span className="font-display font-extrabold text-xl tracking-tight text-slate-900">
            All Ears
          </span>
        </button>

        {/* Zone 2: Concise Single-Line Navigation */}
        <nav className="hidden md:flex items-center gap-6 text-sm">
          <button
            type="button"
            onClick={() => onNavigate({ kind: 'home' })}
            className={navLinkClass(activeSection === 'home')}
          >
            Home
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ kind: 'listening' })}
            className={navLinkClass(activeSection === 'listening')}
          >
            Listening
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ kind: 'classroom' })}
            className={navLinkClass(activeSection === 'classroom')}
          >
            Classroom
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ kind: 'live-hub' })}
            className={`${navLinkClass(activeSection === 'live')} inline-flex items-center gap-1.5`}
          >
            <span>Live</span>
            {isTeacher && hasActiveTeacherLiveSession && (
              <span
                className="w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0"
                aria-label="Active live session"
              />
            )}
          </button>
          {isTeacher && isAdmin && (
            <button
              type="button"
              onClick={() => onNavigate({ kind: 'admin' })}
              className={navLinkClass(activeSection === 'admin')}
            >
              Admin
            </button>
          )}
        </nav>

        {/* Zone 3: Account Controls */}
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          {isTeacher || isRegisteredStudent ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <div
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs min-w-0 max-w-[180px] border ${
                  isTeacher
                    ? 'bg-amber-50 border-amber-200'
                    : 'bg-slate-100 border-slate-200'
                }`}
                title={currentUser.name}
              >
                {isTeacher ? (
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                ) : (
                  <User className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                )}
                <span className="font-bold text-slate-800 truncate min-w-0">
                  {currentUser.name}
                </span>
                <span
                  className={`text-[10px] font-bold uppercase tracking-tight shrink-0 hidden sm:inline ${
                    isTeacher ? 'text-amber-900' : 'text-slate-500'
                  }`}
                >
                  {isTeacher ? (isAdmin ? 'Admin' : 'Teacher') : 'Student'}
                </span>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                className="p-1.5 text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer shrink-0"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onOpenStudentAuth}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-800 hover:text-slate-950 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer border border-slate-200 whitespace-nowrap"
              >
                <User className="w-3.5 h-3.5 text-amber-600" />
                <span>Student Sign In</span>
              </button>
              <button
                type="button"
                onClick={onOpenTeacherLogin}
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-950 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5 text-slate-400" />
                <span className="hidden sm:inline">Teacher</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile compact nav row */}
      <div className="md:hidden border-t border-slate-100 px-4 py-2 flex items-center justify-center gap-6 text-xs">
        <button
          type="button"
          onClick={() => onNavigate({ kind: 'home' })}
          className={navLinkClass(activeSection === 'home')}
        >
          Home
        </button>
        <button
          type="button"
          onClick={() => onNavigate({ kind: 'listening' })}
          className={navLinkClass(activeSection === 'listening')}
        >
          Listening
        </button>
        <button
          type="button"
          onClick={() => onNavigate({ kind: 'classroom' })}
          className={navLinkClass(activeSection === 'classroom')}
        >
          Classroom
        </button>
        <button
          type="button"
          onClick={() => onNavigate({ kind: 'live-hub' })}
          className={`${navLinkClass(activeSection === 'live')} inline-flex items-center gap-1`}
        >
          <span>Live</span>
          {isTeacher && hasActiveTeacherLiveSession && (
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse shrink-0" />
          )}
        </button>
        {isTeacher && isAdmin && (
          <button
            type="button"
            onClick={() => onNavigate({ kind: 'admin' })}
            className={navLinkClass(activeSection === 'admin')}
          >
            Admin
          </button>
        )}
      </div>
    </header>
  );
};
