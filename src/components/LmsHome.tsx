import React, { useState } from 'react';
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

const MODULE_ACCENTS: Record<
  LMSModuleId,
  { icon: string; hoverBorder: string; hoverArrow: string }
> = {
  vocabulary: {
    icon: 'bg-emerald-50 text-emerald-700 group-hover:bg-emerald-600 group-hover:text-white',
    hoverBorder: 'hover:border-emerald-300',
    hoverArrow: 'group-hover:text-emerald-700',
  },
  grammar: {
    icon: 'bg-violet-50 text-violet-700 group-hover:bg-violet-600 group-hover:text-white',
    hoverBorder: 'hover:border-violet-300',
    hoverArrow: 'group-hover:text-violet-700',
  },
  listening: {
    icon: 'bg-amber-100 text-amber-700 group-hover:bg-amber-500 group-hover:text-slate-950',
    hoverBorder: 'hover:border-amber-400',
    hoverArrow: 'group-hover:text-amber-700',
  },
  reading: {
    icon: 'bg-sky-50 text-sky-700 group-hover:bg-sky-600 group-hover:text-white',
    hoverBorder: 'hover:border-sky-300',
    hoverArrow: 'group-hover:text-sky-700',
  },
  speaking: {
    icon: 'bg-rose-50 text-rose-700 group-hover:bg-rose-600 group-hover:text-white',
    hoverBorder: 'hover:border-rose-300',
    hoverArrow: 'group-hover:text-rose-700',
  },
  writing: {
    icon: 'bg-indigo-50 text-indigo-700 group-hover:bg-indigo-600 group-hover:text-white',
    hoverBorder: 'hover:border-indigo-300',
    hoverArrow: 'group-hover:text-indigo-700',
  },
  classroom: {
    icon: 'bg-teal-50 text-teal-700 group-hover:bg-teal-600 group-hover:text-white',
    hoverBorder: 'hover:border-teal-400',
    hoverArrow: 'group-hover:text-teal-700',
  },
};

export const LmsHome: React.FC<LmsHomeProps> = ({
  heroImage,
  currentUser,
  onNavigate,
  onOpenStudentAuth,
  onOpenTeacherLogin,
}) => {
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const isGuest =
    currentUser.role === 'student' && currentUser.id === 'student-guest';
  const isAdmin = Boolean(
    currentUser.role === 'teacher' &&
      (currentUser.isAdmin ||
        currentUser.email.toLowerCase() === 'chuckacr1501@gmail.com')
  );

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-12">
      {/* Warm Sunlit Hero Split */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-200/80 bg-gradient-to-br from-amber-50/80 via-white to-sky-50/60 p-6 sm:p-10 lg:p-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-amber-200/25 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -left-16 w-64 h-64 rounded-full bg-sky-200/25 blur-3xl"
        />

        <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-6 space-y-6">
            <div className="space-y-4">
              <h1
                className="font-display font-extrabold text-4xl sm:text-5xl tracking-tight text-slate-900 leading-[1.06]"
                style={{ textWrap: 'balance' }}
              >
                Your English Learning Hub
              </h1>
              <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
                Practice core language skills, join live interactive lessons, and track assignments with your class in one focused workspace.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => onNavigate({ kind: 'listening' })}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-bold transition-all duration-150 hover:-translate-y-0.5 shadow-sm cursor-pointer whitespace-nowrap"
              >
                <Headphones className="w-4 h-4" />
                <span>Open Listening</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate({ kind: 'classroom' })}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white hover:bg-teal-50/70 text-slate-900 border border-slate-200 hover:border-teal-300 text-sm font-bold transition-all duration-150 hover:-translate-y-0.5 cursor-pointer whitespace-nowrap"
              >
                <GraduationCap className="w-4 h-4 text-teal-600" />
                <span>Go to Classroom</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-6 relative">
            <div
              aria-hidden="true"
              className="hidden sm:block absolute -inset-3 rounded-[1.75rem] opacity-55"
              style={{
                backgroundImage:
                  'radial-gradient(rgba(15, 23, 42, 0.14) 1px, transparent 1px)',
                backgroundSize: '14px 14px',
              }}
            />
            <div className="relative overflow-hidden rounded-2xl border border-slate-200/90 bg-gradient-to-br from-amber-100 via-sky-50 to-teal-50 aspect-[16/10] shadow-md">
              {!heroImgFailed ? (
                <img
                  src={heroImage}
                  alt="All Ears English learning workspace"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-slate-600 p-6">
                  <Headphones className="w-10 h-10 text-amber-600" />
                  <span className="font-display font-bold text-lg text-slate-800">
                    All Ears Learning Studio
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Sign-In Bar for Guests */}
      {isGuest && (
        <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-gradient-to-r from-amber-50/70 via-white to-teal-50/50 border border-slate-200 rounded-2xl px-6 py-4">
          <p className="text-sm text-slate-700">
            <span className="font-bold text-slate-900">Sign in to access Classroom.</span>{' '}
            Students can join classes and submit assignments; teachers can manage rosters and grade work.
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenStudentAuth}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
            >
              <User className="w-3.5 h-3.5" />
              <span>Student Sign In</span>
            </button>
            <button
              type="button"
              onClick={onOpenTeacherLogin}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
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

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
          {LMS_MODULES.map((mod) => {
            const Icon = MODULE_ICONS[mod.id];
            const accent = MODULE_ACCENTS[mod.id];
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => onNavigate(mod.route)}
                className={`group text-left rounded-2xl border p-5 sm:p-6 transition-all duration-150 hover:-translate-y-0.5 cursor-pointer flex flex-col justify-between min-h-[144px] ${
                  mod.isActive
                    ? `bg-white border-slate-200 ${accent.hoverBorder} hover:shadow-md`
                    : `bg-white/75 border-slate-200/80 ${accent.hoverBorder} hover:bg-white hover:shadow-sm`
                }`}
              >
                <div className="flex items-center justify-between">
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center transition-colors duration-150 ${accent.icon}`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <ArrowRight
                    className={`w-4 h-4 transition-all duration-150 group-hover:translate-x-0.5 ${
                      mod.isActive
                        ? `text-slate-400 ${accent.hoverArrow}`
                        : `text-slate-300 ${accent.hoverArrow}`
                    }`}
                  />
                </div>

                <div className="pt-6 space-y-1">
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
              className="group text-left rounded-2xl border p-5 sm:p-6 transition-all duration-150 hover:-translate-y-0.5 cursor-pointer flex flex-col justify-between min-h-[144px] bg-white border-slate-200 hover:border-amber-400 hover:shadow-md"
            >
              <div className="flex items-center justify-between">
                <div className="w-11 h-11 rounded-xl flex items-center justify-center transition-colors duration-150 bg-amber-100 text-amber-800 group-hover:bg-slate-900 group-hover:text-amber-400">
                  <Shield className="w-5 h-5" />
                </div>
                <ArrowRight className="w-4 h-4 transition-all duration-150 group-hover:translate-x-0.5 text-slate-400 group-hover:text-amber-700" />
              </div>

              <div className="pt-6">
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
