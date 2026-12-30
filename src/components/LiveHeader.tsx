import React from 'react';
import { UserAccount } from '../types';
import { ArrowLeft, Headphones, LogIn, LogOut, Radio, User } from 'lucide-react';

interface LiveHeaderProps {
  activePin?: string | null;
  isLiveActive?: boolean;
  currentUser: UserAccount;
  onBackToLessons: () => void;
  onGoToLiveHub: () => void;
  onOpenStudentAuth: () => void;
  onOpenTeacherLogin: () => void;
  onSignOut: () => void;
}

export const LiveHeader: React.FC<LiveHeaderProps> = ({
  activePin,
  isLiveActive = false,
  currentUser,
  onBackToLessons,
  onGoToLiveHub,
  onOpenStudentAuth,
  onOpenTeacherLogin,
  onSignOut,
}) => {
  const isTeacher = currentUser.role === 'teacher';
  const isRegisteredStudent =
    currentUser.role === 'student' && currentUser.id !== 'student-guest';

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 px-4 sm:px-6 py-2.5">
        {/* Left: Back to Lessons + Compact Brand */}
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackToLessons}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:text-slate-950 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Back to Lessons</span>
            <span className="sm:hidden">Lessons</span>
          </button>

          <div className="h-5 w-px bg-slate-200 hidden sm:block shrink-0" />

          <button
            type="button"
            onClick={onGoToLiveHub}
            className="flex items-center gap-2 min-w-0 cursor-pointer hover:opacity-90 transition-opacity"
          >
            <div className="w-7 h-7 rounded-lg bg-amber-500 text-slate-950 flex items-center justify-center shadow-xs shrink-0">
              <Headphones className="w-3.5 h-3.5 stroke-[2.5]" />
            </div>
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-display font-extrabold text-base tracking-tight text-slate-900 whitespace-nowrap">
                All Ears
              </span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-bold uppercase tracking-wide shrink-0">
                <Radio className="w-2.5 h-2.5" />
                Live
              </span>
            </div>
          </button>
        </div>

        {/* Right: Active PIN pill + Compact Account */}
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          {activePin && (
            <div className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-50 border border-amber-200 text-xs shrink-0">
              {isLiveActive && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              )}
              <span className="text-[10px] font-bold uppercase tracking-wide text-amber-800">
                PIN
              </span>
              <span className="font-mono font-extrabold text-slate-900 tracking-wider">
                {activePin}
              </span>
            </div>
          )}

          {isTeacher || isRegisteredStudent ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <div
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs min-w-0 max-w-[150px] border ${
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
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onOpenStudentAuth}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:text-slate-950 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              >
                <User className="w-3.5 h-3.5 text-amber-600" />
                <span className="hidden sm:inline">Student</span>
              </button>
              <button
                type="button"
                onClick={onOpenTeacherLogin}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-950 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5 text-slate-500" />
                <span className="hidden sm:inline">Teacher</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
