import React from 'react';
import { UserAccount } from '../types';
import { AppRoute } from '../utils/liveRouting';
import { TeacherManagementModal } from './TeacherManagementModal';
import { ArrowLeft, LogIn, ShieldAlert, Users } from 'lucide-react';

interface AdminPageProps {
  currentUser: UserAccount;
  onNavigate: (route: AppRoute) => void;
  onOpenTeacherLogin: () => void;
  onOpenClassroomStudents: () => void;
  onUserUpdated: (updated: UserAccount) => void;
}

export const AdminPage: React.FC<AdminPageProps> = ({
  currentUser,
  onNavigate,
  onOpenTeacherLogin,
  onOpenClassroomStudents,
  onUserUpdated,
}) => {
  const isAdmin = Boolean(
    currentUser.role === 'teacher' &&
      (currentUser.isAdmin ||
        currentUser.email.toLowerCase() === 'chuckacr1501@gmail.com')
  );

  if (!isAdmin) {
    return (
      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-20">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display font-extrabold text-2xl text-slate-900 tracking-tight">
              Admin Access Only
            </h1>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Teacher &amp; Admin Management is restricted to administrator accounts and governs permissions across the entire learning platform.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onOpenTeacherLogin}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold transition-colors cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>Admin Sign In</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ kind: 'home' })}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-bold transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Home</span>
            </button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => onNavigate({ kind: 'home' })}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </button>
          <h1 className="font-display font-extrabold text-3xl text-slate-900 tracking-tight">
            Admin Console
          </h1>
          <p className="text-sm text-slate-600">
            Manage authorized teachers, administrators, and database tools for the entire website.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenClassroomStudents}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 text-xs font-bold transition-colors cursor-pointer shrink-0"
        >
          <Users className="w-4 h-4 text-amber-600" />
          <span>Student Accounts (Classroom)</span>
        </button>
      </div>

      <TeacherManagementModal
        embedded
        currentUser={currentUser}
        onUserUpdated={onUserUpdated}
      />
    </main>
  );
};
