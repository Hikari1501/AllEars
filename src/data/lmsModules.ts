import { LMSModuleId } from '../types';
import { AppRoute } from '../utils/liveRouting';

export interface LMSModuleDefinition {
  id: LMSModuleId;
  title: string;
  route: AppRoute;
  isActive: boolean;
}

export const LMS_MODULES: LMSModuleDefinition[] = [
  {
    id: 'vocabulary',
    title: 'Vocabulary',
    route: { kind: 'coming-soon', moduleId: 'vocabulary' },
    isActive: false,
  },
  {
    id: 'grammar',
    title: 'Grammar',
    route: { kind: 'coming-soon', moduleId: 'grammar' },
    isActive: false,
  },
  {
    id: 'listening',
    title: 'Listening',
    route: { kind: 'listening' },
    isActive: true,
  },
  {
    id: 'reading',
    title: 'Reading',
    route: { kind: 'coming-soon', moduleId: 'reading' },
    isActive: false,
  },
  {
    id: 'speaking',
    title: 'Speaking',
    route: { kind: 'coming-soon', moduleId: 'speaking' },
    isActive: false,
  },
  {
    id: 'writing',
    title: 'Writing',
    route: { kind: 'coming-soon', moduleId: 'writing' },
    isActive: false,
  },
  {
    id: 'classroom',
    title: 'Classroom',
    route: { kind: 'classroom' },
    isActive: true,
  },
];

export function getModuleById(id: LMSModuleId): LMSModuleDefinition {
  return LMS_MODULES.find((m) => m.id === id) || LMS_MODULES[0];
}
