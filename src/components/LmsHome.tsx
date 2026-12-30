import React from 'react';
import { LMSModuleId, UserAccount } from '../types';
import { LMS_MODULES } from '../data/lmsModules';
import { AppRoute } from '../utils/liveRouting';
import {
  ArrowRight,
  BookA,
  BookOpenText,
  GraduationCap,
  Headphones,
  LogIn,
  Mic,
  PenLine,
  Shield,
  SpellCheck2,
  User,
} from 'lucide-react';

interface LmsHomeProps {
  heroImage: string;
  currentUser: UserAccount;
  onNavigate: (route: AppRoute) => void;
  onOpenStudentAuth: () => void;
  onOpenTeacherLogin: () => void;
}

const MODULE_ICONS: Record<LMSModuleId, React.ComponentType<{ className?: string }>> = {
  vocabulary: BookA,
  grammar: SpellCheck2,
  listening: Headphones,
  reading: BookOpenText,
  speaking: Mic,
  writing: PenLine,
  classroom: GraduationCap,
};

export const LmsHome: React.FC<LmsHomeProps> = ({
  heroImage,
  currentUser,
  onNavigate,
  onOpenStudentAuth,
  onOpenTeacherLogin,
}) => {
  const isGuest =
    currentUser.role === 'student' && currentUser.id === 'student-guest';
  const isAdmin = Boolean(
    currentUser.role === 'teacher' &&
      (currentUser.isAdmin ||
        currentUser.email.toLowerCase() === 'chuckacr1501@gmail.com')
  );

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-12">
      {/* Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        <div className="lg:col-span-6 space-y-6">
          <div className="space-y-4">
            <h1 className="font-display font-extrabold text-4xl sm:text-5xl tracking-tight text-slate-900 leading-[1.08]">
              Your English Learning Hub
            </h1>
            <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
              Practice core language skills, join live interactive lessons, and track assignments with your class in one focused workspace.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate({ kind: 'listening' })}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold transition-colors shadow-xs cursor-pointer"
            >
              <Headphones className="w-4 h-4 text-amber-400" />
              <span>Open Listening</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate({ kind: 'classroom' })}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white hover:bg-slate-50 text-slate-900 border border-slate-200 text-sm font-bold transition-colors cursor-pointer"
            >
              <GraduationCap className="w-4 h-4 text-amber-600" />
              <span>Go to Classroom</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 aspect-[16/10]">
            <img
              src={heroImage}
              alt="All Ears English learning workspace"
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      </section>

      {/* Subtle Sign-In Prompt Bar (only for guests) */}
      {isGuest && (
        <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200 rounded-2xl px-5 py-4">
          <p className="text-sm text-slate-700">
            <span className="font-bold text-slate-900">Sign in to access Classroom.</span>{' '}
            Students can join classes and submit assignments; teachers can manage rosters and grade work.
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenStudentAuth}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-amber-950 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
            >
              <User className="w-3.5 h-3.5" />
              <span>Student Sign In</span>
            </button>
            <button
              type="button"
              onClick={onOpenTeacherLogin}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Teacher Sign In</span>
            </button>
          </div>
        </section>
      )}

      {/* Learning Modules Grid */}
      <section className="space-y-5">
        <div className="flex items-baseline justify-between gap-4 border-b border-slate-200 pb-3">
          <h2 className="font-display font-bold text-xl text-slate-900 tracking-tight">
            Learning Sections
          </h2>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {LMS_MODULES.map((mod) => {
            const Icon = MODULE_ICONS[mod.id];
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => onNavigate(mod.route)}
                className={`group text-left rounded-2xl border p-5 sm:p-6 transition-all cursor-pointer flex flex-col justify-between min-h-[140px] ${
                  mod.isActive
                    ? 'bg-white border-slate-200 hover:border-amber-400 hover:bg-amber-50/30'
                    : 'bg-slate-50/80 border-slate-200 hover:border-slate-300 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${
                      mod.isActive
                        ? 'bg-amber-100 text-amber-700 group-hover:bg-amber-500 group-hover:text-slate-950'
                        : 'bg-slate-200/70 text-slate-500 group-hover:bg-slate-200 group-hover:text-slate-700'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <ArrowRight
                    className={`w-4 h-4 transition-transform group-hover:translate-x-0.5 ${
                      mod.isActive ? 'text-slate-400 group-hover:text-amber-700' : 'text-slate-300'
                    }`}
                  />
                </div>

                <div className="pt-5 space-y-1">
                  <div className="font-display font-bold text-lg text-slate-900 leading-tight">
                    {mod.title}
                  </div>
                  {!mod.isActive && (
                    <div className="text-xs font-medium text-slate-500">
                      Coming soon
                    </div>
                  )}
                </div>
              </button>
            );
          })}

          {isAdmin && (
            <button
              type="button"
              onClick={() => onNavigate({ kind: 'admin' })}
              className="group text-left rounded-2xl border p-5 sm:p-6 transition-all cursor-pointer flex flex-col justify-between min-h-[140px] bg-white border-slate-200 hover:border-amber-400 hover:bg-amber-50/30"
            >
              <div className="flex items-center justify-between">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center transition-colors bg-amber-100 text-amber-700 group-hover:bg-amber-500 group-hover:text-slate-950">
                  <Shield className="w-5 h-5" />
                </div>
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5 text-slate-400 group-hover:text-amber-700" />
              </div>

              <div className="pt-5">
                <div className="font-display font-bold text-lg text-slate-900 leading-tight">
                  Admin
                </div>
              </div>
            </button>
          )}
        </div>
      </section>
    </main>
  );
};
