export type ComingSoonModuleId =
  | 'vocabulary'
  | 'grammar'
  | 'reading'
  | 'speaking'
  | 'writing';

export type AppRoute =
  | { kind: 'home' }
  | { kind: 'listening' }
  | { kind: 'classroom' }
  | { kind: 'classroom-detail'; classId: string }
  | { kind: 'admin' }
  | { kind: 'coming-soon'; moduleId: ComingSoonModuleId }
  | { kind: 'live-hub' }
  | { kind: 'live-room'; pin: string; view: 'default' | 'projector' };

export const ROUTE_CHANGE_EVENT = 'allears:routechange';
export const STUDENT_LIVE_RESUME_KEY = 'allears_student_live_resume';

const KNOWN_ROUTE_SEGMENTS = [
  'live',
  'listening',
  'classroom',
  'admin',
  'vocabulary',
  'grammar',
  'reading',
  'speaking',
  'writing',
];

const COMING_SOON_MODULES = new Set<ComingSoonModuleId>([
  'vocabulary',
  'grammar',
  'reading',
  'speaking',
  'writing',
]);

const KNOWN_ROUTE_REGEX = new RegExp(
  `^(\\/.*?)?\\/(${KNOWN_ROUTE_SEGMENTS.join('|')})(?:\\/|$)`,
  'i'
);

export interface StudentLiveResumeState {
  pin: string;
  studentId: string;
  studentName: string;
  userId?: string;
}

/**
 * Returns the app mount prefix without a trailing slash.
 * - On Render / AI Studio root hosts: ''
 * - On GitHub Pages repo subpaths (e.g. /all-ears/): '/all-ears'
 */
export function getAppBasePath(): string {
  const envBase = import.meta.env.BASE_URL || '/';
  if (envBase.startsWith('/') && envBase !== '/') {
    return envBase.replace(/\/+$/, '');
  }

  // Fallback for relative './' GitHub Pages builds
  if (typeof window !== 'undefined') {
    const pathname = window.location.pathname || '/';
    const match = pathname.match(KNOWN_ROUTE_REGEX);
    if (match && match[1]) {
      return match[1].replace(/\/+$/, '');
    }
    if (/\.github\.io$/i.test(window.location.hostname)) {
      const firstSegment = pathname.split('/').filter(Boolean)[0];
      if (
        firstSegment &&
        !firstSegment.includes('.') &&
        !KNOWN_ROUTE_SEGMENTS.includes(firstSegment.toLowerCase())
      ) {
        return `/${firstSegment}`;
      }
    }
  }

  return '';
}

function stripBasePath(pathname: string): string {
  const base = getAppBasePath();
  if (base && (pathname === base || pathname.startsWith(`${base}/`))) {
    const stripped = pathname.slice(base.length);
    return stripped.startsWith('/') ? stripped : `/${stripped}`;
  }
  return pathname || '/';
}

export function parseAppRoute(
  pathname: string = typeof window !== 'undefined' ? window.location.pathname : '/',
  search: string = typeof window !== 'undefined' ? window.location.search : ''
): AppRoute {
  const params = new URLSearchParams(search);

  // Legacy projector query param: /?projector=PIN
  const legacyProjectorPin = params.get('projector');
  if (legacyProjectorPin && legacyProjectorPin.trim()) {
    return {
      kind: 'live-room',
      pin: legacyProjectorPin.trim(),
      view: 'projector',
    };
  }

  const relativePath = stripBasePath(pathname).replace(/\/+$/, '') || '/';

  // /live and /live/:pin
  const liveMatch = relativePath.match(/^\/live(?:\/([^/]+))?$/i);
  if (liveMatch) {
    const rawPin = liveMatch[1] ? decodeURIComponent(liveMatch[1]).trim() : '';
    if (rawPin) {
      const view = params.get('view') === 'projector' ? 'projector' : 'default';
      return {
        kind: 'live-room',
        pin: rawPin,
        view,
      };
    }
    return { kind: 'live-hub' };
  }

  // /listening
  if (/^\/listening$/i.test(relativePath)) {
    return { kind: 'listening' };
  }

  // /classroom and /classroom/:classId
  const classroomMatch = relativePath.match(/^\/classroom(?:\/([^/]+))?$/i);
  if (classroomMatch) {
    const rawClassId = classroomMatch[1]
      ? decodeURIComponent(classroomMatch[1]).trim()
      : '';
    if (rawClassId) {
      return { kind: 'classroom-detail', classId: rawClassId };
    }
    return { kind: 'classroom' };
  }

  // /admin
  if (/^\/admin$/i.test(relativePath)) {
    return { kind: 'admin' };
  }

  // /vocabulary, /grammar, /reading, /speaking, /writing
  const moduleMatch = relativePath.match(/^\/([^/]+)$/i);
  if (moduleMatch) {
    const seg = moduleMatch[1].toLowerCase() as ComingSoonModuleId;
    if (COMING_SOON_MODULES.has(seg)) {
      return { kind: 'coming-soon', moduleId: seg };
    }
  }

  return { kind: 'home' };
}

export function buildAppUrl(route: AppRoute): string {
  const base = getAppBasePath();
  if (route.kind === 'home') {
    return base ? `${base}/` : '/';
  }
  if (route.kind === 'listening') {
    return `${base}/listening`;
  }
  if (route.kind === 'classroom') {
    return `${base}/classroom`;
  }
  if (route.kind === 'classroom-detail') {
    return `${base}/classroom/${encodeURIComponent(route.classId.trim())}`;
  }
  if (route.kind === 'admin') {
    return `${base}/admin`;
  }
  if (route.kind === 'coming-soon') {
    return `${base}/${route.moduleId}`;
  }
  if (route.kind === 'live-hub') {
    return `${base}/live`;
  }
  const encodedPin = encodeURIComponent(route.pin.trim());
  const suffix = route.view === 'projector' ? '?view=projector' : '';
  return `${base}/live/${encodedPin}${suffix}`;
}

export function buildLiveShareUrl(pin: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}${buildAppUrl({ kind: 'live-room', pin, view: 'default' })}`;
}

export function navigateToRoute(
  route: AppRoute,
  options: { replace?: boolean } = {}
): void {
  if (typeof window === 'undefined') return;
  const target = buildAppUrl(route);
  const current = `${window.location.pathname}${window.location.search}`;
  if (current !== target) {
    if (options.replace) {
      window.history.replaceState(null, '', target);
    } else {
      window.history.pushState(null, '', target);
    }
  }
  window.dispatchEvent(new Event(ROUTE_CHANGE_EVENT));
}

export function readStudentLiveResume(): StudentLiveResumeState | null {
  try {
    const raw = localStorage.getItem(STUDENT_LIVE_RESUME_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.pin === 'string' &&
      typeof parsed.studentId === 'string' &&
      typeof parsed.studentName === 'string'
    ) {
      return {
        pin: parsed.pin,
        studentId: parsed.studentId,
        studentName: parsed.studentName,
        userId: typeof parsed.userId === 'string' ? parsed.userId : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeStudentLiveResume(state: StudentLiveResumeState | null): void {
  try {
    if (!state) {
      localStorage.removeItem(STUDENT_LIVE_RESUME_KEY);
    } else {
      localStorage.setItem(STUDENT_LIVE_RESUME_KEY, JSON.stringify(state));
    }
  } catch {
    // ignore storage errors
  }
}
