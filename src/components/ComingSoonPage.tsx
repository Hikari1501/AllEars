import React from 'react';
import { ComingSoonModuleId, AppRoute } from '../utils/liveRouting';
import { getModuleById } from '../data/lmsModules';
import {
  ArrowLeft,
  BookA,
  BookOpenText,
  Headphones,
  Mic,
  PenLine,
  SpellCheck2,
} from 'lucide-react';

interface ComingSoonPageProps {
  moduleId: ComingSoonModuleId;
  onNavigate: (route: AppRoute) => void;
}

const MODULE_ICONS: Record<
  ComingSoonModuleId,
  React.ComponentType<{ className?: string }>
> = {
  vocabulary: BookA,
  grammar: SpellCheck2,
  reading: BookOpenText,
  speaking: Mic,
  writing: PenLine,
};

export const ComingSoonPage: React.FC<ComingSoonPageProps> = ({
  moduleId,
  onNavigate,
}) => {
  const mod = getModuleById(moduleId);
  const Icon = MODULE_ICONS[moduleId];

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-20 sm:py-28">
      <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-12 text-center space-y-6">
        <div className="w-14 h-14 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
          <Icon className="w-7 h-7" />
        </div>

        <div className="space-y-2">
          <div className="text-xs font-bold uppercase tracking-wider text-amber-700">
            Coming soon
          </div>
          <h1 className="font-display font-extrabold text-3xl text-slate-900 tracking-tight">
            {mod.title}
          </h1>
          <p className="text-sm sm:text-base text-slate-600 max-w-md mx-auto">
            This section is currently in preparation and will be available soon. In the meantime, you can explore Listening lessons or check your Classroom.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => onNavigate({ kind: 'home' })}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Home</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate({ kind: 'listening' })}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-bold transition-colors cursor-pointer"
          >
            <Headphones className="w-4 h-4 text-amber-700" />
            <span>Open Listening</span>
          </button>
        </div>
      </div>
    </main>
  );
};
