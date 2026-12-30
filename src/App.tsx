import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  UserAccount,
  Lesson,
  LessonSubmission,
  CEFRLevel,
  LiveSessionState,
  ActiveAssignmentContext,
  ClassAssignment,
} from './types';
import { INITIAL_LESSONS, INITIAL_SUBMISSIONS } from './data/mockLessons';
import { Navbar } from './components/Navbar';
import { LmsHeader } from './components/LmsHeader';
import { LmsHome } from './components/LmsHome';
import { ComingSoonPage } from './components/ComingSoonPage';
import { ClassroomView } from './components/ClassroomView';
import { AdminPage } from './components/AdminPage';
import { LiveHeader } from './components/LiveHeader';
import { HomeworkPlayer } from './components/HomeworkPlayer';
import { LiveClassroomTeacher } from './components/LiveClassroomTeacher';
import { LiveClassroomStudent } from './components/LiveClassroomStudent';
import { LessonEditor } from './components/LessonEditor';
import { ReportsView } from './components/ReportsView';
import { JoinModal } from './components/JoinModal';
import { TeacherLoginModal } from './components/TeacherLoginModal';
import { StudentAccountModal } from './components/StudentAccountModal';
import { LiveClassroomProjector } from './components/LiveClassroomProjector';
import { ImportLessonModal } from './components/ImportLessonModal';
import { ExportLessonModal } from './components/ExportLessonModal';
import { PersonalVocabModal } from './components/PersonalVocabModal';
import { AutoDictationModal } from './components/AutoDictationModal';
import {
  getSavedVocabList,
  fetchSavedVocabFromServer,
  PERSONAL_VOCAB_EVENT,
} from './utils/personalVocab';
import {
  generateAutoDictationLesson,
  buildAutoDictationReport,
  saveAutoDictationReport,
  getAutoDictationReports,
  AUTO_DICTATION_REPORTS_EVENT,
} from './utils/autoDictation';
import {
  AppRoute,
  ROUTE_CHANGE_EVENT,
  parseAppRoute,
  navigateToRoute,
  readStudentLiveResume,
  writeStudentLiveResume,
} from './utils/liveRouting';
import heroImage from './assets/images/allears_hero_listening_1793672977345.jpg';
import {
  Play,
  Radio,
  BookOpen,
  Plus,
  BarChart3,
  Search,
  Clock,
  HelpCircle,
  ShieldAlert,
  Headphones,
  Sparkles,
  ArrowRight,
  ExternalLink,
  Lock,
  Globe,
  EyeOff,
  Trash2,
  Download,
  FileUp,
  CheckCircle2,
  Shield,
  Bookmark,
  MoreVertical,
  FileText,
  Users,
  Loader2,
  AlertCircle,
} from 'lucide-react';

const TEACHER_LIVE_RESUME_KEY = 'allears_teacher_live_resume';

interface TeacherLiveResumeState {
  teacherId: string;
  pin: string;
  lessonId: string;
  inSessionView: boolean;
}

const readTeacherLiveResume = (): TeacherLiveResumeState | null => {
  try {
    const raw = localStorage.getItem(TEACHER_LIVE_RESUME_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.teacherId === 'string' &&
      typeof parsed.pin === 'string' &&
      typeof parsed.lessonId === 'string'
    ) {
      return {
        teacherId: parsed.teacherId,
        pin: parsed.pin,
        lessonId: parsed.lessonId,
        inSessionView: Boolean(parsed.inSessionView),
      };
    }
    return null;
  } catch {
    return null;
  }
};

const writeTeacherLiveResume = (state: TeacherLiveResumeState | null) => {
  try {
    if (!state) {
      localStorage.removeItem(TEACHER_LIVE_RESUME_KEY);
    } else {
      localStorage.setItem(TEACHER_LIVE_RESUME_KEY, JSON.stringify(state));
    }
  } catch {
    // ignore storage errors
  }
};

const extractYouTubeId = (url?: string): string | null => {
  if (!url) return null;
  const match = url.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))([\w-]{11})/);
  return match && match[1] ? match[1] : null;
};

const sanitizeLessons = (list: Lesson[]): Lesson[] => {
  return list.map((l) => {
    const isObsoleteThumb = !l.thumbnailUrl || l.thumbnailUrl.startsWith('/src/assets/images/');
    if (isObsoleteThumb) {
      const ytId = extractYouTubeId(l.mediaUrl);
      if (ytId) {
        return { ...l, thumbnailUrl: `https://img.youtube.com/vi/${ytId}/hqdefault.jpg` };
      }
    }
    return l;
  });
};

export default function App() {
  // Default user is always Student per user request
  const defaultStudentUser: UserAccount = {
    id: 'student-guest',
    name: 'Guest Student',
    role: 'student',
    email: 'student@allears.edu',
  };

  const [currentUser, setCurrentUser] = useState<UserAccount>(() => {
    try {
      const saved = localStorage.getItem('allears_user');
      if (saved) {
        const u = JSON.parse(saved);
        if (u.email && u.email.toLowerCase() === 'chuckacr1501@gmail.com') {
          return { ...u, role: 'teacher' as const, isAdmin: true };
        }
        return u;
      }
      return defaultStudentUser;
    } catch {
      return defaultStudentUser;
    }
  });

  // Central lessons from server / PostgreSQL database
  const [serverLessons, setServerLessons] = useState<Lesson[]>(() => {
    try {
      const saved = localStorage.getItem('allears_lessons_v3');
      const parsed = saved ? JSON.parse(saved) : null;
      if (Array.isArray(parsed) && parsed.length > 0) {
        return sanitizeLessons(parsed);
      }
      return sanitizeLessons(INITIAL_LESSONS);
    } catch {
      return sanitizeLessons(INITIAL_LESSONS);
    }
  });

  // Private lessons imported by a student on this device only (never uploaded or shared)
  const [studentLocalLessons, setStudentLocalLessons] = useState<Lesson[]>(() => {
    try {
      const saved = localStorage.getItem('allears_student_local_lessons');
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed) ? sanitizeLessons(parsed) : [];
    } catch {
      return [];
    }
  });

  // Active lessons:
  // - Teachers see ONLY central server lessons from database (teachers do not see students' private device imports)
  // - Students see central published lessons + their private self-study imports on this device
  const lessons = useMemo(() => {
    if (currentUser.role === 'teacher') {
      return serverLessons;
    }
    const localIds = new Set(studentLocalLessons.map((l) => l.id));
    const nonDuplicatedServer = serverLessons.filter((l) => !localIds.has(l.id));
    return [...studentLocalLessons, ...nonDuplicatedServer];
  }, [currentUser.role, serverLessons, studentLocalLessons]);

  const [submissions, setSubmissions] = useState<LessonSubmission[]>(() => {
    try {
      const saved = localStorage.getItem('allears_submissions_v3');
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed) ? parsed : INITIAL_SUBMISSIONS;
    } catch {
      return INITIAL_SUBMISSIONS;
    }
  });

  // URL Route state (/, /live, /live/:pin)
  const [appRoute, setAppRoute] = useState<AppRoute>(() => parseAppRoute());
  const isLiveRoute = appRoute.kind === 'live-hub' || appRoute.kind === 'live-room';

  // Navigation tab (for main '/' workspace)
  const [currentTab, setCurrentTab] = useState<'lessons' | 'live' | 'create' | 'reports'>('lessons');

  // Direct /live/:pin room lookup state
  const [roomLookup, setRoomLookup] = useState<{
    pin: string;
    status: 'idle' | 'loading' | 'active' | 'ended' | 'not-found' | 'offline';
    session: LiveSessionState | null;
  }>({ pin: '', status: 'idle', session: null });
  const [roomJoinName, setRoomJoinName] = useState<string>(() =>
    currentUser.id !== 'student-guest' ? currentUser.name : ''
  );
  const [isJoiningRoom, setIsJoiningRoom] = useState(false);
  const [roomJoinError, setRoomJoinError] = useState<string | null>(null);

  // Active Modes
  const [activeHomeworkLesson, setActiveHomeworkLesson] = useState<Lesson | null>(null);
  const [activeAssignmentContext, setActiveAssignmentContext] =
    useState<ActiveAssignmentContext | null>(null);
  const [classroomRefreshToken, setClassroomRefreshToken] = useState(0);
  const [activeLiveTeacher, setActiveLiveTeacher] = useState<{ lesson: Lesson; pin: string } | null>(null);
  const [teacherActiveLiveSession, setTeacherActiveLiveSession] = useState<LiveSessionState | null>(null);
  const [isEndingActiveLive, setIsEndingActiveLive] = useState(false);
  const hasAutoRestoredLiveRef = useRef<string | null>(null);
  const [activeLiveStudent, setActiveLiveStudent] = useState<{
    lesson: Lesson;
    pin: string;
    studentId: string;
    studentName: string;
  } | null>(null);
  const [editingLesson, setEditingLesson] = useState<Lesson | null>(null);
  const [reportsLessonId, setReportsLessonId] = useState<string>(lessons[0]?.id || '');

  // Modals & Classroom Overview Tab
  const [isJoinModalOpen, setIsJoinModalOpen] = useState(false);
  const [isTeacherLoginOpen, setIsTeacherLoginOpen] = useState(false);
  const [classroomOverviewTab, setClassroomOverviewTab] = useState<'classes' | 'students'>('classes');
  const [isStudentAccountOpen, setIsStudentAccountOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [exportingLesson, setExportingLesson] = useState<Lesson | null>(null);
  const [importNotification, setImportNotification] = useState<string | null>(null);

  // Personal Vocabulary & Auto-Dictation (Strictly device-local)
  const [isPersonalVocabOpen, setIsPersonalVocabOpen] = useState(false);
  const [savedVocabCount, setSavedVocabCount] = useState<number>(0);
  const [dictationReportCount, setDictationReportCount] = useState<number>(0);
  const [openMenuLessonId, setOpenMenuLessonId] = useState<string | null>(null);
  const [autoDictationModalLesson, setAutoDictationModalLesson] = useState<Lesson | null>(null);
  const [isAutoDictationModalOpen, setIsAutoDictationModalOpen] = useState(false);
  const [autoDictationModalTab, setAutoDictationModalTab] = useState<'setup' | 'reports'>('setup');
  const [highlightedDictationReportId, setHighlightedDictationReportId] = useState<string | null>(null);
  const [autoDictationState, setAutoDictationState] = useState<{
    sourceLessonId: string;
    sourceLessonTitle: string;
    minWords: number;
    maxWords: number;
  } | null>(null);

  useEffect(() => {
    const syncCounts = () => {
      setSavedVocabCount(getSavedVocabList(currentUser.id).length);
      setDictationReportCount(getAutoDictationReports(currentUser.id).length);
    };
    syncCounts();
    fetchSavedVocabFromServer(currentUser.id);
    window.addEventListener(PERSONAL_VOCAB_EVENT, syncCounts);
    window.addEventListener(AUTO_DICTATION_REPORTS_EVENT, syncCounts);
    return () => {
      window.removeEventListener(PERSONAL_VOCAB_EVENT, syncCounts);
      window.removeEventListener(AUTO_DICTATION_REPORTS_EVENT, syncCounts);
    };
  }, [currentUser.id]);

  useEffect(() => {
    if (!openMenuLessonId) return;
    const handleOutsideClick = () => setOpenMenuLessonId(null);
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, [openMenuLessonId]);

  const handlePracticeRandomLesson = () => {
    const pool = lessons.filter((l) => currentUser.role === 'teacher' || l.isPublished !== false);
    if (pool.length === 0) return;
    const randomIndex = Math.floor(Math.random() * pool.length);
    setActiveHomeworkLesson(pool[randomIndex]);
  };

  // Sync appRoute with browser history and upgrade legacy /?join=PIN links to /live/PIN
  useEffect(() => {
    const syncRoute = () => setAppRoute(parseAppRoute());
    try {
      const params = new URLSearchParams(window.location.search);
      const legacyJoin = params.get('join');
      if (legacyJoin && legacyJoin.trim()) {
        navigateToRoute(
          { kind: 'live-room', pin: legacyJoin.trim(), view: 'default' },
          { replace: true }
        );
      }
    } catch {
      // ignore invalid URL
    }
    window.addEventListener('popstate', syncRoute);
    window.addEventListener(ROUTE_CHANGE_EVENT, syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener(ROUTE_CHANGE_EVENT, syncRoute);
    };
  }, []);

  // Pre-fill student name on direct /live/PIN join screen when signed in
  useEffect(() => {
    if (currentUser.id !== 'student-guest' && currentUser.name) {
      setRoomJoinName((prev) => prev || currentUser.name);
    }
  }, [currentUser.id, currentUser.name]);

  // Clear stale live room views when navigating away from /live/:pin
  useEffect(() => {
    if (appRoute.kind !== 'live-room') {
      setActiveLiveTeacher(null);
      setActiveLiveStudent(null);
      setRoomLookup({ pin: '', status: 'idle', session: null });
      setRoomJoinError(null);
      return;
    }
    if (activeLiveTeacher && activeLiveTeacher.pin !== appRoute.pin) {
      setActiveLiveTeacher(null);
    }
    if (activeLiveStudent && activeLiveStudent.pin !== appRoute.pin) {
      setActiveLiveStudent(null);
    }
  }, [appRoute]);

  // Resolve direct /live/:pin route against server API
  useEffect(() => {
    if (appRoute.kind !== 'live-room' || appRoute.view === 'projector') return;
    const targetPin = appRoute.pin;
    let isMounted = true;
    setRoomLookup({ pin: targetPin, status: 'loading', session: null });
    setRoomJoinError(null);

    const resolveRoom = async () => {
      try {
        const res = await fetch(`/api/live/session/${encodeURIComponent(targetPin)}`);
        const contentType = res.headers.get('content-type') || '';
        if (res.status === 410) {
          if (isMounted) setRoomLookup({ pin: targetPin, status: 'ended', session: null });
          return;
        }
        if (res.status === 404) {
          if (isMounted) setRoomLookup({ pin: targetPin, status: 'not-found', session: null });
          return;
        }
        if (!res.ok || !contentType.includes('application/json')) {
          if (isMounted) setRoomLookup({ pin: targetPin, status: 'offline', session: null });
          return;
        }
        const data = await res.json();
        if (!isMounted) return;
        if (data?.session && !data.session.isCompleted) {
          setRoomLookup({ pin: targetPin, status: 'active', session: data.session });
        } else {
          setRoomLookup({ pin: targetPin, status: 'ended', session: null });
        }
      } catch {
        if (isMounted) setRoomLookup({ pin: targetPin, status: 'offline', session: null });
      }
    };

    resolveRoom();
    return () => {
      isMounted = false;
    };
  }, [appRoute]);

  // Handle lesson dataset import
  const handleImportLesson = async (imported: Lesson, practiceImmediately: boolean) => {
    if (currentUser.role === 'teacher') {
      // Teacher import: Persist to PostgreSQL database for all students
      const teacherLesson: Lesson = {
        ...imported,
        isPublished: true,
        isLocalStudentOnly: false,
        teacherId: currentUser.id,
        teacherName: currentUser.name,
      };

      try {
        const res = await fetch('/api/lessons', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-user-role': 'teacher',
            'x-teacher-id': currentUser.id,
          },
          body: JSON.stringify(teacherLesson),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          console.warn('Server lesson save notice:', errData.error || res.statusText);
        }
      } catch (e) {
        console.warn('Failed to save imported lesson to server:', e);
      }

      setServerLessons((prev) => {
        const idx = prev.findIndex((l) => l.id === teacherLesson.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = teacherLesson;
          return copy;
        }
        return [teacherLesson, ...prev];
      });

      setImportNotification(`Successfully added "${teacherLesson.title}" to the central curriculum!`);
    } else {
      // Student import: Persist to their private student account in the database (or local storage for guest)
      const isRegistered = currentUser.role === 'student' && currentUser.id !== 'student-guest';
      const studentOnlyLesson: Lesson = {
        ...imported,
        isPublished: true,
        isLocalStudentOnly: true,
        teacherName: imported.teacherName || `${currentUser.name}'s Custom Study`,
      };

      if (isRegistered) {
        try {
          await fetch('/api/student-lessons', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-student-id': currentUser.id,
            },
            body: JSON.stringify({
              studentId: currentUser.id,
              lesson: studentOnlyLesson,
            }),
          });
        } catch (e) {
          console.warn('Could not save to student account database:', e);
        }
      }

      setStudentLocalLessons((prev) => {
        const filtered = prev.filter((l) => l.id !== studentOnlyLesson.id);
        const updated = [studentOnlyLesson, ...filtered];
        localStorage.setItem('allears_student_local_lessons', JSON.stringify(updated));
        return updated;
      });

      setImportNotification(
        isRegistered
          ? `Imported "${studentOnlyLesson.title}" to your private student account!`
          : `Imported "${studentOnlyLesson.title}" for self-study on this device!`
      );
    }

    setTimeout(() => setImportNotification(null), 4500);

    if (practiceImmediately) {
      setActiveHomeworkLesson(imported);
    }
  };

  // Filters
  const [levelFilter, setLevelFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Persist user
  useEffect(() => {
    localStorage.setItem('allears_user', JSON.stringify(currentUser));
  }, [currentUser]);

  // Persist server lessons locally
  useEffect(() => {
    localStorage.setItem('allears_lessons_v3', JSON.stringify(serverLessons));
  }, [serverLessons]);

  // Persist student private lessons locally
  useEffect(() => {
    localStorage.setItem('allears_student_local_lessons', JSON.stringify(studentLocalLessons));
  }, [studentLocalLessons]);

  // Sync lessons with backend server so all visitors can see published lessons
  useEffect(() => {
    let isMounted = true;
    const fetchServerLessons = async () => {
      try {
        const res = await fetch(`/api/lessons?role=${currentUser.role}`);
        if (res.ok) {
          const data = await res.json();
          if (isMounted && data.lessons && Array.isArray(data.lessons)) {
            setServerLessons(sanitizeLessons(data.lessons));
          }
        }
      } catch (e) {
        console.warn('Could not sync with server lessons:', e);
      }
    };
    fetchServerLessons();
    const interval = setInterval(fetchServerLessons, 6000);
    window.addEventListener('focus', fetchServerLessons);
    return () => {
      isMounted = false;
      clearInterval(interval);
      window.removeEventListener('focus', fetchServerLessons);
    };
  }, [currentUser.role]);

  // Persist submissions
  useEffect(() => {
    localStorage.setItem('allears_submissions_v3', JSON.stringify(submissions));
  }, [submissions]);

  // Sync student private lessons from database whenever a registered student is active
  useEffect(() => {
    if (currentUser.role === 'student' && currentUser.id !== 'student-guest') {
      const fetchStudentLessons = async () => {
        try {
          const res = await fetch(`/api/student-lessons?studentId=${currentUser.id}`);
          if (res.ok) {
            const data = await res.json();
            if (data.lessons && Array.isArray(data.lessons)) {
              setStudentLocalLessons(sanitizeLessons(data.lessons));
            }
          }
        } catch (e) {
          console.warn('Could not sync student private lessons:', e);
        }
      };
      fetchStudentLessons();
    }
  }, [currentUser.id, currentUser.role]);

  // Poll active live session hosted by the signed-in teacher
  useEffect(() => {
    if (currentUser.role !== 'teacher') {
      setTeacherActiveLiveSession(null);
      hasAutoRestoredLiveRef.current = null;
      return;
    }

    let isMounted = true;
    const fetchActiveTeacherSession = async () => {
      try {
        const res = await fetch(
          `/api/live/active-teacher?teacherId=${encodeURIComponent(currentUser.id)}`,
          {
            headers: {
              'x-teacher-id': currentUser.id,
            },
          }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (!isMounted) return;
        if (data.session && !data.session.isCompleted) {
          setTeacherActiveLiveSession(data.session);
        } else {
          setTeacherActiveLiveSession(null);
          const saved = readTeacherLiveResume();
          if (saved && saved.teacherId === currentUser.id) {
            writeTeacherLiveResume(null);
          }
        }
      } catch (e) {
        console.warn('Could not check active live session:', e);
      }
    };

    fetchActiveTeacherSession();
    const interval = setInterval(fetchActiveTeacherSession, 4000);
    window.addEventListener('focus', fetchActiveTeacherSession);
    return () => {
      isMounted = false;
      clearInterval(interval);
      window.removeEventListener('focus', fetchActiveTeacherSession);
    };
  }, [currentUser.id, currentUser.role]);

  // Auto-restore teacher or previously joined student when visiting /live/:pin directly
  useEffect(() => {
    if (appRoute.kind !== 'live-room' || appRoute.view === 'projector') return;
    if (roomLookup.status !== 'active' || !roomLookup.session) return;
    if (roomLookup.pin !== appRoute.pin) return;

    const liveSession = roomLookup.session;
    const foundLesson =
      lessons.find((l) => l.id === liveSession.lessonId) || lessons[0];
    if (!foundLesson) return;

    // 1. Restore session owner (teacher)
    if (
      currentUser.role === 'teacher' &&
      liveSession.teacherId === currentUser.id
    ) {
      if (activeLiveTeacher?.pin !== liveSession.pin) {
        hasAutoRestoredLiveRef.current = liveSession.pin;
        setTeacherActiveLiveSession(liveSession);
        setActiveLiveTeacher({ lesson: foundLesson, pin: liveSession.pin });
        writeTeacherLiveResume({
          teacherId: currentUser.id,
          pin: liveSession.pin,
          lessonId: liveSession.lessonId,
          inSessionView: true,
        });
      }
      return;
    }

    // 2. Restore previously joined student on this device
    if (activeLiveStudent?.pin !== liveSession.pin) {
      const savedStudent = readStudentLiveResume();
      if (
        savedStudent &&
        savedStudent.pin === liveSession.pin &&
        liveSession.students &&
        liveSession.students[savedStudent.studentId]
      ) {
        setActiveLiveStudent({
          lesson: foundLesson,
          pin: liveSession.pin,
          studentId: savedStudent.studentId,
          studentName: savedStudent.studentName,
        });
      }
    }
  }, [
    appRoute,
    roomLookup,
    currentUser.id,
    currentUser.role,
    lessons,
    activeLiveTeacher,
    activeLiveStudent,
  ]);

  // Handle successful teacher login
  const handleTeacherLoginSuccess = (teacherUser: UserAccount) => {
    const isChuck = teacherUser.email.toLowerCase() === 'chuckacr1501@gmail.com';
    const user = {
      ...teacherUser,
      role: 'teacher' as const,
      isAdmin: isChuck ? true : Boolean(teacherUser.isAdmin),
    };
    setCurrentUser(user);
    localStorage.setItem('allears_user', JSON.stringify(user));
  };

  // Handle successful student login / registration
  const handleStudentLoginSuccess = async (studentUser: UserAccount) => {
    setCurrentUser(studentUser);
    try {
      const res = await fetch(`/api/student-lessons?studentId=${studentUser.id}`);
      if (res.ok) {
        const data = await res.json();
        if (data.lessons && Array.isArray(data.lessons)) {
          setStudentLocalLessons(sanitizeLessons(data.lessons));
        }
      }
    } catch (e) {
      console.warn('Could not sync student private lessons on login:', e);
    }
  };

  // Sign out back to Student Guest (does NOT end an active live session on the server)
  const handleSignOut = () => {
    const saved = readTeacherLiveResume();
    if (saved && saved.teacherId === currentUser.id) {
      writeTeacherLiveResume({ ...saved, inSessionView: false });
    }
    setCurrentUser(defaultStudentUser);
    if (currentTab === 'create') {
      setCurrentTab('lessons');
    }
    setActiveLiveTeacher(null);
    setTeacherActiveLiveSession(null);
    hasAutoRestoredLiveRef.current = null;
  };

  // Launch live session as teacher
  const handleStartLiveAsTeacher = async (lesson: Lesson) => {
    if (currentUser.role !== 'teacher') {
      setIsTeacherLoginOpen(true);
      return;
    }

    try {
      const res = await fetch('/api/live/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lessonId: lesson.id,
          teacherId: currentUser.id,
          teacherName: currentUser.name,
        }),
      });
      const data = await res.json();
      if (data.success && data.session) {
        setTeacherActiveLiveSession(data.session);
        setActiveLiveTeacher({ lesson, pin: data.session.pin });
        hasAutoRestoredLiveRef.current = data.session.pin;
        writeTeacherLiveResume({
          teacherId: currentUser.id,
          pin: data.session.pin,
          lessonId: lesson.id,
          inSessionView: true,
        });
        navigateToRoute({ kind: 'live-room', pin: data.session.pin, view: 'default' });
      }
    } catch (e) {
      console.error(e);
      alert('Failed to launch live classroom. Please try again.');
    }
  };

  // Resume currently running live session as teacher
  const handleResumeActiveLiveTeacher = () => {
    if (!teacherActiveLiveSession) return;
    const foundLesson =
      lessons.find((l) => l.id === teacherActiveLiveSession.lessonId) || lessons[0];
    if (!foundLesson) return;
    hasAutoRestoredLiveRef.current = teacherActiveLiveSession.pin;
    setActiveHomeworkLesson(null);
    setActiveLiveStudent(null);
    setEditingLesson(null);
    setActiveLiveTeacher({ lesson: foundLesson, pin: teacherActiveLiveSession.pin });
    writeTeacherLiveResume({
      teacherId: currentUser.id,
      pin: teacherActiveLiveSession.pin,
      lessonId: teacherActiveLiveSession.lessonId,
      inSessionView: true,
    });
    navigateToRoute({ kind: 'live-room', pin: teacherActiveLiveSession.pin, view: 'default' });
  };

  // End currently running live session from the Live Classroom hub
  const handleEndTeacherActiveLiveSession = async (pin: string, lessonId: string) => {
    setIsEndingActiveLive(true);
    try {
      await fetch('/api/live/end', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
    } catch (e) {
      console.warn('Could not cleanly end session on server:', e);
    } finally {
      setIsEndingActiveLive(false);
    }
    setTeacherActiveLiveSession(null);
    setActiveLiveTeacher(null);
    hasAutoRestoredLiveRef.current = null;
    writeTeacherLiveResume(null);
    setReportsLessonId(lessonId);
    setCurrentTab('reports');
    navigateToRoute({ kind: 'listening' }, { replace: true });
  };

  // Student joins live classroom
  const handleJoinLiveAsStudent = async (pin: string, studentName: string) => {
    const cleanPin = pin.trim();
    const displayName = (studentName || currentUser.name || 'Student').trim();
    setIsJoiningRoom(true);
    setRoomJoinError(null);
    try {
      const res = await fetch('/api/live/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pin: cleanPin,
          studentId: currentUser.id,
          studentName: displayName,
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        const msg = 'Live classroom server is unavailable right now.';
        setRoomJoinError(msg);
        if (appRoute.kind !== 'live-room') alert(msg);
        return;
      }
      const data = await res.json();
      if (data.success && data.session) {
        const foundLesson =
          lessons.find((l) => l.id === data.session.lessonId) || lessons[0];
        setActiveLiveStudent({
          lesson: foundLesson,
          pin: cleanPin,
          studentId: data.studentId,
          studentName: displayName,
        });
        writeStudentLiveResume({
          pin: cleanPin,
          studentId: data.studentId,
          studentName: displayName,
          userId: currentUser.id,
        });
        setIsJoinModalOpen(false);
        navigateToRoute({ kind: 'live-room', pin: cleanPin, view: 'default' });
      } else {
        const msg = data.error || 'Could not join room. Please check the PIN.';
        setRoomJoinError(msg);
        if (appRoute.kind !== 'live-room') alert(msg);
      }
    } catch (e) {
      console.error(e);
      const msg = 'Network error connecting to live session.';
      setRoomJoinError(msg);
      if (appRoute.kind !== 'live-room') alert(msg);
    } finally {
      setIsJoiningRoom(false);
    }
  };

  // Start Auto-Dictation Practice (strictly client-side on student's device)
  const handleStartAutoDictation = (
    sourceLesson: Lesson,
    minWordsPerBlank: number,
    maxWordsPerBlank: number,
    questionCount: number
  ) => {
    const { lesson: dictationLesson, actualMin, actualMax } = generateAutoDictationLesson(
      sourceLesson,
      minWordsPerBlank,
      maxWordsPerBlank,
      questionCount
    );
    setAutoDictationState({
      sourceLessonId: sourceLesson.id,
      sourceLessonTitle: sourceLesson.title,
      minWords: actualMin,
      maxWords: actualMax,
    });
    setActiveHomeworkLesson(dictationLesson);
  };

  // Launch a Classroom Listening assignment directly in HomeworkPlayer
  const handleStartClassAssignment = (
    assignment: ClassAssignment,
    className: string
  ) => {
    const targetLesson = lessons.find((l) => l.id === assignment.resourceId);
    if (!targetLesson) {
      setImportNotification(
        `Could not find the assigned lesson "${assignment.resourceTitle}".`
      );
      setTimeout(() => setImportNotification(null), 4000);
      return;
    }
    setActiveAssignmentContext({
      assignmentId: assignment.id,
      classId: assignment.classId,
      className,
      title: assignment.title,
      dueAt: assignment.dueAt,
      maxScore: assignment.maxScore,
      allowEditAnswers: assignment.allowEditAnswers !== false,
      allowRetry: assignment.allowRetry !== false,
    });
    setActiveHomeworkLesson(targetLesson);
    setCurrentTab('lessons');
    navigateToRoute({ kind: 'listening' });
  };

  // Student finishes homework (or device-local Auto-Dictation or Classroom Assignment)
  const handleFinishHomework = async (submission: LessonSubmission) => {
    if (autoDictationState || submission.lessonId.startsWith('autodict-')) {
      if (activeHomeworkLesson && autoDictationState) {
        const report = buildAutoDictationReport(
          autoDictationState.sourceLessonId,
          autoDictationState.sourceLessonTitle,
          activeHomeworkLesson,
          submission,
          autoDictationState.minWords,
          autoDictationState.maxWords
        );
        saveAutoDictationReport(currentUser.id, report);
        setHighlightedDictationReportId(report.id);
      }
      const sourceLesson =
        lessons.find((l) => l.id === autoDictationState?.sourceLessonId) || null;
      setActiveHomeworkLesson(null);
      setAutoDictationState(null);
      setAutoDictationModalLesson(sourceLesson);
      setAutoDictationModalTab('reports');
      setIsAutoDictationModalOpen(true);
      return;
    }

    // If launched from a Classroom Assignment, submit directly to teacher's Classroom report
    if (activeAssignmentContext) {
      const ctx = activeAssignmentContext;
      setSubmissions((prev) => [submission, ...prev]);
      try {
        const res = await fetch(
          `/api/assignments/${encodeURIComponent(ctx.assignmentId)}/submit`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-user-role': currentUser.role,
              'x-user-id': currentUser.id,
              'x-student-id': currentUser.id,
            },
            body: JSON.stringify({
              studentId: currentUser.id,
              answers: submission.answers,
              autoScore: submission.totalScore,
              maxScore: submission.maxScore,
            }),
          }
        );
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          setImportNotification(
            errData?.error || `Could not submit "${ctx.title}".`
          );
          setTimeout(() => setImportNotification(null), 4500);
        } else {
          setImportNotification(
            `Submitted "${ctx.title}" (${submission.totalScore}/${submission.maxScore} pts) to ${ctx.className}!`
          );
          setTimeout(() => setImportNotification(null), 4500);
        }
      } catch (e) {
        console.warn('Could not submit assignment to server:', e);
      }
      setActiveAssignmentContext(null);
      setActiveHomeworkLesson(null);
      navigateToRoute({ kind: 'classroom-detail', classId: ctx.classId });
      return;
    }

    setSubmissions((prev) => [submission, ...prev]);
    try {
      await fetch('/api/reports/homework', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ submission }),
      });
    } catch (e) {
      console.warn('Could not post homework report to server:', e);
    }
    setActiveHomeworkLesson(null);
    setReportsLessonId(submission.lessonId);
    setCurrentTab('reports');
  };

  // Save lesson from editor:
  // - Teachers save to central library / PostgreSQL database for all students
  // - Students save privately to their student account in the database (or device storage for guest)
  const handleSaveLesson = async (savedLesson: Lesson) => {
    if (currentUser.role === 'teacher') {
      try {
        const res = await fetch('/api/lessons', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-user-role': 'teacher',
            'x-teacher-id': currentUser.id,
          },
          body: JSON.stringify(savedLesson),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          console.warn('Save notice:', errData.error || res.statusText);
        } else {
          setImportNotification(`Successfully published "${savedLesson.title}" to the curriculum!`);
          setTimeout(() => setImportNotification(null), 3500);
        }
      } catch (e) {
        console.warn('Failed to save lesson to server:', e);
      }

      setServerLessons((prev) => {
        const idx = prev.findIndex((l) => l.id === savedLesson.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = savedLesson;
          return copy;
        }
        return [savedLesson, ...prev];
      });
    } else {
      // Student creating or editing their private lesson
      const isRegistered = currentUser.role === 'student' && currentUser.id !== 'student-guest';
      const studentLesson: Lesson = {
        ...savedLesson,
        isLocalStudentOnly: true,
        teacherId: currentUser.id,
        teacherName: currentUser.name,
      };

      if (isRegistered) {
        try {
          await fetch('/api/student-lessons', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-student-id': currentUser.id,
            },
            body: JSON.stringify({
              studentId: currentUser.id,
              lesson: studentLesson,
            }),
          });
        } catch (e) {
          console.warn('Failed to save student lesson to server database:', e);
        }
      }

      setStudentLocalLessons((prev) => {
        const idx = prev.findIndex((l) => l.id === studentLesson.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = studentLesson;
          return copy;
        }
        return [studentLesson, ...prev];
      });

      setImportNotification(
        isRegistered
          ? `Saved "${studentLesson.title}" to your private student account!`
          : `Saved "${studentLesson.title}" for self-study on this device!`
      );
      setTimeout(() => setImportNotification(null), 4000);
    }

    setEditingLesson(null);
    setCurrentTab('lessons');
  };

  // Delete a lesson (Teachers delete central lessons; Students remove their account/device lessons)
  const handleDeleteLesson = async (lessonId: string) => {
    // If student removing their personal lesson
    if (currentUser.role === 'student') {
      const isRegistered = currentUser.id !== 'student-guest';
      if (isRegistered) {
        try {
          await fetch(`/api/student-lessons/${lessonId}?studentId=${currentUser.id}`, {
            method: 'DELETE',
            headers: {
              'x-student-id': currentUser.id,
            },
          });
        } catch (e) {
          console.warn('Failed to delete student lesson from database:', e);
        }
      }

      setStudentLocalLessons((prev) => {
        const updated = prev.filter((l) => l.id !== lessonId);
        localStorage.setItem('allears_student_local_lessons', JSON.stringify(updated));
        return updated;
      });
      setImportNotification('Removed self-study lesson.');
      setTimeout(() => setImportNotification(null), 3000);
      return;
    }

    // Teacher deleting central lesson from database
    try {
      await fetch(`/api/lessons/${lessonId}`, {
        method: 'DELETE',
        headers: {
          'x-user-role': 'teacher',
          'x-teacher-id': currentUser.id,
        },
      });
    } catch (e) {
      console.warn(e);
    }
    setServerLessons((prev) => prev.filter((l) => l.id !== lessonId));
    setEditingLesson(null);
    setCurrentTab('lessons');
  };

  // Toggle publish / unpublish status (Teachers Only)
  const handleTogglePublish = async (lessonId: string, currentStatus: boolean) => {
    if (currentUser.role !== 'teacher') return;
    const nextStatus = !currentStatus;
    try {
      await fetch(`/api/lessons/${lessonId}/publish`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'teacher',
          'x-teacher-id': currentUser.id,
        },
        body: JSON.stringify({ isPublished: nextStatus }),
      });
    } catch (e) {
      console.warn(e);
    }

    setServerLessons((prev) =>
      prev.map((l) => (l.id === lessonId ? { ...l, isPublished: nextStatus } : l))
    );
  };

  const isTeacher = currentUser.role === 'teacher';
  const isRegisteredStudent = currentUser.role === 'student' && currentUser.id !== 'student-guest';

  // Standalone Screen Share / Projector View for Google Meet or Zoom (/live/PIN?view=projector or /?projector=PIN)
  if (appRoute.kind === 'live-room' && appRoute.view === 'projector') {
    const projectorLesson =
      lessons.find((l) => l.id) || INITIAL_LESSONS[0];
    return (
      <LiveClassroomProjector
        lesson={projectorLesson}
        allLessons={lessons}
        pin={appRoute.pin}
        onExit={() => {
          navigateToRoute({ kind: 'live-hub' }, { replace: true });
        }}
      />
    );
  }

  // Filter lessons (Students see published lessons + their own account/device lessons; teachers see all)
  const filteredLessons = lessons.filter((l) => {
    if (!isTeacher && !l.isLocalStudentOnly && l.isPublished === false) return false;
    const matchesLevel = levelFilter === 'all' || l.level === levelFilter;
    const matchesSearch =
      l.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      l.description.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesLevel && matchesSearch;
  });

  const currentReportLesson =
    lessons.find((l) => l.id === reportsLessonId) || lessons[0] || INITIAL_LESSONS[0];

  const renderLiveHub = () => (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="text-center space-y-2">
        <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
          Live Synchronized Classroom
        </h2>
        <p className="text-sm text-slate-600 max-w-lg mx-auto">
          Control video and audio simultaneously across all student devices. Automatic question pauses, live response distribution, and instant feedback.
        </p>
      </div>

      {isTeacher && teacherActiveLiveSession && (() => {
        const activeLesson = lessons.find((l) => l.id === teacherActiveLiveSession.lessonId);
        const connectedCount = Object.keys(teacherActiveLiveSession.students || {}).length;
        return (
          <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="space-y-2 min-w-0">
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-amber-200/80 text-amber-950 text-[11px] font-bold uppercase tracking-wide">
                <span className="w-2 h-2 rounded-full bg-amber-600 animate-pulse" />
                <span>Active Live Lesson</span>
              </div>
              <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 truncate">
                {activeLesson?.title || 'Live Lesson in Progress'}
              </h3>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-semibold text-slate-700">
                <span className="inline-flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5 text-amber-700" />
                  <span>PIN:</span>
                  <span className="font-mono font-extrabold text-slate-950 bg-white px-2 py-0.5 rounded border border-amber-200 tracking-wider">
                    {teacherActiveLiveSession.pin}
                  </span>
                </span>
                {activeLesson?.level && (
                  <span className="font-mono text-[11px] font-bold text-amber-900 bg-white px-2 py-0.5 rounded border border-amber-200">
                    {activeLesson.level}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-amber-700" />
                  <span>
                    {connectedCount} {connectedCount === 1 ? 'student' : 'students'} joined
                  </span>
                </span>
              </div>
            </div>
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 shrink-0">
              <button
                onClick={handleResumeActiveLiveTeacher}
                className="flex-1 sm:flex-initial px-5 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-xs tracking-wide transition-colors cursor-pointer shadow-xs flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Resume Live Lesson</span>
              </button>
              <button
                disabled={isEndingActiveLive}
                onClick={() =>
                  handleEndTeacherActiveLiveSession(
                    teacherActiveLiveSession.pin,
                    teacherActiveLiveSession.lessonId
                  )
                }
                className="px-4 py-3 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 font-bold rounded-xl text-xs tracking-wide transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {isEndingActiveLive ? 'Ending...' : 'End Session'}
              </button>
            </div>
          </div>
        );
      })()}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Student Join Card */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center">
              <Radio className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">Student: Join Live Class</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Have a 6-digit room PIN from your teacher? Join now to follow playback and answer listening questions in real time.
            </p>
          </div>
          <button
            onClick={() => setIsJoinModalOpen(true)}
            className="w-full py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-xs tracking-wide transition-colors cursor-pointer shadow-xs"
          >
            Enter Room PIN
          </button>
        </div>

        {/* Teacher Host Card */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-4 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center">
              <Headphones className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">Teacher: Host a Live Lesson</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {isTeacher
                ? teacherActiveLiveSession
                  ? 'Starting a new live lesson will automatically end your current active session.'
                  : 'Select any lesson from your curriculum to launch an interactive live session with synchronized playback and simulated student testing.'
                : 'Teacher sign in required to host live broadcast sessions.'}
            </p>
          </div>
          {isTeacher ? (() => {
            const hostLesson = teacherActiveLiveSession
              ? lessons.find((l) => l.id !== teacherActiveLiveSession.lessonId) || lessons[0]
              : lessons[0];
            return (
              <button
                onClick={() => hostLesson && handleStartLiveAsTeacher(hostLesson)}
                className="w-full py-3 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs tracking-wide transition-colors cursor-pointer shadow-xs flex items-center justify-center gap-2"
              >
                <span>
                  {teacherActiveLiveSession
                    ? `Start New Session: "${hostLesson?.title}"`
                    : `Launch Live Lesson with "${hostLesson?.title}"`}
                </span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            );
          })() : (
            <button
              onClick={() => setIsTeacherLoginOpen(true)}
              className="w-full py-3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-xl text-xs tracking-wide transition-colors cursor-pointer flex items-center justify-center gap-2"
            >
              <Lock className="w-3.5 h-3.5 text-slate-500" />
              <span>Teacher Sign In to Host</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );

  const renderLiveRoom = (pin: string) => {
    if (activeLiveTeacher && activeLiveTeacher.pin === pin) {
      return (
        <LiveClassroomTeacher
          lesson={activeLiveTeacher.lesson}
          pin={activeLiveTeacher.pin}
          onExit={() => {
            const endedLessonId = activeLiveTeacher.lesson.id;
            setTeacherActiveLiveSession(null);
            hasAutoRestoredLiveRef.current = null;
            writeTeacherLiveResume(null);
            setReportsLessonId(endedLessonId);
            setActiveLiveTeacher(null);
            setCurrentTab('reports');
            navigateToRoute({ kind: 'listening' }, { replace: true });
          }}
        />
      );
    }

    if (activeLiveStudent && activeLiveStudent.pin === pin) {
      return (
        <LiveClassroomStudent
          lesson={activeLiveStudent.lesson}
          pin={activeLiveStudent.pin}
          studentId={activeLiveStudent.studentId}
          studentName={activeLiveStudent.studentName}
          userId={currentUser.id}
          onExit={() => {
            const lessonId = activeLiveStudent.lesson.id;
            writeStudentLiveResume(null);
            setReportsLessonId(lessonId);
            setActiveLiveStudent(null);
            setCurrentTab('reports');
            navigateToRoute({ kind: 'listening' }, { replace: true });
          }}
        />
      );
    }

    if (roomLookup.pin !== pin || roomLookup.status === 'loading' || roomLookup.status === 'idle') {
      return (
        <div className="max-w-md mx-auto my-16 p-8 bg-white border border-slate-200 rounded-2xl text-center space-y-3 shadow-xs">
          <Loader2 className="w-7 h-7 text-amber-500 animate-spin mx-auto" />
          <h2 className="text-base font-bold text-slate-900">Connecting to Live Room</h2>
          <p className="text-xs text-slate-500">
            Checking session <span className="font-mono font-bold text-slate-800">{pin}</span>...
          </p>
        </div>
      );
    }

    if (roomLookup.status === 'ended' || roomLookup.status === 'not-found' || roomLookup.status === 'offline') {
      const heading =
        roomLookup.status === 'ended'
          ? 'This Live Session Has Ended'
          : roomLookup.status === 'offline'
          ? 'Live Server Unavailable'
          : 'Live Room Not Found';
      const description =
        roomLookup.status === 'ended'
          ? 'Your teacher has closed this session. Ask for a new room PIN or head back to practice lessons.'
          : roomLookup.status === 'offline'
          ? 'Live Classroom requires the connected backend server to sync rooms in real time. Open the hosted Render app URL to join or host a live session.'
          : `We couldn't find an active classroom with PIN ${pin}. Please double-check the link with your teacher.`;

      return (
        <div className="max-w-md mx-auto my-16 p-8 bg-white border border-slate-200 rounded-2xl text-center space-y-4 shadow-xs">
          <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-extrabold text-slate-900">{heading}</h2>
          <p className="text-xs text-slate-600 leading-relaxed">{description}</p>
          <div className="flex flex-col sm:flex-row gap-2 pt-2">
            <button
              type="button"
              onClick={() => navigateToRoute({ kind: 'live-hub' })}
              className="flex-1 py-2.5 px-4 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-xs cursor-pointer transition-colors"
            >
              Go to Live Hub
            </button>
            <button
              type="button"
              onClick={() => {
                setCurrentTab('lessons');
                navigateToRoute({ kind: 'listening' });
              }}
              className="flex-1 py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs cursor-pointer transition-colors"
            >
              Back to Lessons
            </button>
          </div>
        </div>
      );
    }

    // Active room waiting for new student visitor to enter their name
    const roomLesson = roomLookup.session
      ? lessons.find((l) => l.id === roomLookup.session?.lessonId)
      : undefined;

    return (
      <div className="max-w-md mx-auto my-12 px-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!roomJoinName.trim()) {
              setRoomJoinError('Please enter your name to join.');
              return;
            }
            handleJoinLiveAsStudent(pin, roomJoinName.trim());
          }}
          className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-5"
        >
          <div className="text-center space-y-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-100 text-amber-900 text-xs font-mono font-bold tracking-widest">
              <Radio className="w-3.5 h-3.5" />
              <span>ROOM {pin}</span>
            </div>
            <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">
              {roomLesson?.title || 'Join Live Listening Class'}
            </h2>
            {roomLesson?.level && (
              <p className="text-xs font-semibold text-slate-500">
                CEFR {roomLesson.level} · Hosted by {roomLookup.session?.teacherName || 'Teacher'}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-700 block">
              Your Display Name
            </label>
            <input
              type="text"
              autoFocus
              value={roomJoinName}
              onChange={(e) => {
                setRoomJoinName(e.target.value);
                if (roomJoinError) setRoomJoinError(null);
              }}
              placeholder="e.g. Alex"
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-amber-500 focus:bg-white"
            />
          </div>

          {roomJoinError && (
            <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              {roomJoinError}
            </p>
          )}

          <button
            type="submit"
            disabled={isJoiningRoom}
            className="w-full py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-xs tracking-wide transition-colors cursor-pointer shadow-xs disabled:opacity-60"
          >
            {isJoiningRoom ? 'Joining Room...' : 'Join Live Class'}
          </button>

          {!isTeacher && (
            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => setIsTeacherLoginOpen(true)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Are you the teacher hosting this room? Sign in
              </button>
            </div>
          )}
        </form>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#FBFBFA] text-[#0F172A] flex flex-col font-sans">
      {isLiveRoute ? (
        <LiveHeader
          activePin={appRoute.kind === 'live-room' ? appRoute.pin : teacherActiveLiveSession?.pin}
          isLiveActive={Boolean(
            (appRoute.kind === 'live-room' &&
              (activeLiveTeacher?.pin === appRoute.pin ||
                activeLiveStudent?.pin === appRoute.pin ||
                roomLookup.status === 'active')) ||
              teacherActiveLiveSession
          )}
          currentUser={currentUser}
          onBackToLessons={() => {
            const saved = readTeacherLiveResume();
            if (saved && saved.teacherId === currentUser.id && saved.inSessionView) {
              writeTeacherLiveResume({ ...saved, inSessionView: false });
            }
            setActiveLiveTeacher(null);
            setActiveLiveStudent(null);
            setCurrentTab('lessons');
            navigateToRoute({ kind: 'listening' });
          }}
          onGoToLiveHub={() => {
            const saved = readTeacherLiveResume();
            if (saved && saved.teacherId === currentUser.id && saved.inSessionView) {
              writeTeacherLiveResume({ ...saved, inSessionView: false });
            }
            setActiveLiveTeacher(null);
            setActiveLiveStudent(null);
            navigateToRoute({ kind: 'live-hub' });
          }}
          onOpenStudentAuth={() => setIsStudentAccountOpen(true)}
          onOpenTeacherLogin={() => setIsTeacherLoginOpen(true)}
          onSignOut={handleSignOut}
        />
      ) : appRoute.kind === 'listening' ? (
        <Navbar
          currentTab={currentTab}
          onGoHome={() => {
            setActiveHomeworkLesson(null);
            setActiveAssignmentContext(null);
            setEditingLesson(null);
            navigateToRoute({ kind: 'home' });
          }}
          onGoToClassroom={() => {
            setActiveHomeworkLesson(null);
            setActiveAssignmentContext(null);
            setEditingLesson(null);
            navigateToRoute({ kind: 'classroom' });
          }}
          onSelectTab={(tab) => {
            const saved = readTeacherLiveResume();
            if (saved && saved.teacherId === currentUser.id && saved.inSessionView) {
              writeTeacherLiveResume({ ...saved, inSessionView: false });
            }
            setActiveHomeworkLesson(null);
            setActiveAssignmentContext(null);
            setActiveLiveTeacher(null);
            setActiveLiveStudent(null);
            setEditingLesson(null);
            if (tab === 'live') {
              setCurrentTab('live');
              navigateToRoute({ kind: 'live-hub' });
            } else {
              setCurrentTab(tab);
              navigateToRoute({ kind: 'listening' });
            }
          }}
          currentUser={currentUser}
          onOpenTeacherLogin={() => setIsTeacherLoginOpen(true)}
          onOpenStudentAuth={() => setIsStudentAccountOpen(true)}
          onSignOut={handleSignOut}
          onOpenJoinModal={() => setIsJoinModalOpen(true)}
          onOpenImportModal={() => setIsImportModalOpen(true)}
          hasActiveTeacherLiveSession={Boolean(isTeacher && teacherActiveLiveSession)}
        />
      ) : (
        <LmsHeader
          activeSection={
            appRoute.kind === 'classroom' || appRoute.kind === 'classroom-detail'
              ? 'classroom'
              : appRoute.kind === 'admin'
              ? 'admin'
              : appRoute.kind === 'coming-soon'
              ? 'coming-soon'
              : 'home'
          }
          currentUser={currentUser}
          onNavigate={(route) => {
            setActiveHomeworkLesson(null);
            setActiveAssignmentContext(null);
            setEditingLesson(null);
            if (route.kind === 'listening') {
              setCurrentTab('lessons');
            }
            if (route.kind === 'classroom') {
              setClassroomOverviewTab('classes');
            }
            navigateToRoute(route);
          }}
          onOpenStudentAuth={() => setIsStudentAccountOpen(true)}
          onOpenTeacherLogin={() => setIsTeacherLoginOpen(true)}
          onSignOut={handleSignOut}
          hasActiveTeacherLiveSession={Boolean(isTeacher && teacherActiveLiveSession)}
        />
      )}

      {/* Global Toast Notification (assignment submissions, saves, imports) */}
      {importNotification && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm bg-slate-900 text-white px-4 py-3 rounded-xl shadow-lg text-xs font-semibold flex items-center gap-2 border border-slate-700">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{importNotification}</span>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 pb-16">
        {/* LMS Homepage (/) */}
        {appRoute.kind === 'home' && (
          <LmsHome
            heroImage={heroImage}
            currentUser={currentUser}
            onNavigate={(route) => {
              if (route.kind === 'listening') setCurrentTab('lessons');
              navigateToRoute(route);
            }}
            onOpenStudentAuth={() => setIsStudentAccountOpen(true)}
            onOpenTeacherLogin={() => setIsTeacherLoginOpen(true)}
          />
        )}

        {/* Coming Soon Skill Sub-Pages */}
        {appRoute.kind === 'coming-soon' && (
          <ComingSoonPage
            moduleId={appRoute.moduleId}
            onNavigate={(route) => {
              if (route.kind === 'listening') setCurrentTab('lessons');
              navigateToRoute(route);
            }}
          />
        )}

        {/* Admin Console (/admin — Admin Only) */}
        {appRoute.kind === 'admin' && (
          <AdminPage
            currentUser={currentUser}
            onNavigate={(route) => {
              if (route.kind === 'listening') setCurrentTab('lessons');
              navigateToRoute(route);
            }}
            onOpenTeacherLogin={() => setIsTeacherLoginOpen(true)}
            onOpenClassroomStudents={() => {
              setClassroomOverviewTab('students');
              navigateToRoute({ kind: 'classroom' });
            }}
            onUserUpdated={(updated) => setCurrentUser(updated)}
          />
        )}

        {/* Classroom Hub & Detail (/classroom & /classroom/:classId) */}
        {(appRoute.kind === 'classroom' || appRoute.kind === 'classroom-detail') && (
          <ClassroomView
            currentUser={currentUser}
            selectedClassId={
              appRoute.kind === 'classroom-detail' ? appRoute.classId : null
            }
            lessons={lessons}
            refreshToken={classroomRefreshToken}
            initialOverviewTab={classroomOverviewTab}
            onOverviewTabChange={setClassroomOverviewTab}
            onNavigate={(route) => {
              if (route.kind === 'listening') setCurrentTab('lessons');
              navigateToRoute(route);
            }}
            onOpenStudentAuth={() => setIsStudentAccountOpen(true)}
            onOpenTeacherLogin={() => setIsTeacherLoginOpen(true)}
            onOpenStudentManagement={() => {
              setClassroomOverviewTab('students');
              navigateToRoute({ kind: 'classroom' });
            }}
            onStartAssignment={handleStartClassAssignment}
          />
        )}

        {/* Dedicated Live Mode Sub-Pages (/live and /live/:pin) */}
        {appRoute.kind === 'live-hub' && renderLiveHub()}
        {appRoute.kind === 'live-room' && renderLiveRoom(appRoute.pin)}

        {/* Listening Workspace (/listening) */}
        {appRoute.kind === 'listening' && (
          <>
        {/* 1. Live Classroom (Teacher Mode fallback) */}
        {activeLiveTeacher && (
          <LiveClassroomTeacher
            lesson={activeLiveTeacher.lesson}
            pin={activeLiveTeacher.pin}
            onExit={() => {
              const endedLessonId = activeLiveTeacher.lesson.id;
              setTeacherActiveLiveSession(null);
              hasAutoRestoredLiveRef.current = null;
              writeTeacherLiveResume(null);
              setReportsLessonId(endedLessonId);
              setActiveLiveTeacher(null);
              setCurrentTab('reports');
            }}
          />
        )}

        {/* 2. Live Classroom (Student Mode fallback) */}
        {activeLiveStudent && (
          <LiveClassroomStudent
            lesson={activeLiveStudent.lesson}
            pin={activeLiveStudent.pin}
            studentId={activeLiveStudent.studentId}
            studentName={activeLiveStudent.studentName}
            userId={currentUser.id}
            onExit={() => {
              writeStudentLiveResume(null);
              setReportsLessonId(activeLiveStudent.lesson.id);
              setActiveLiveStudent(null);
              setCurrentTab('reports');
            }}
          />
        )}

        {/* 3. Self-Paced Homework Player (or Auto-Dictation or Class Assignment) */}
        {activeHomeworkLesson && (
          <HomeworkPlayer
            lesson={activeHomeworkLesson}
            studentId={currentUser.id}
            studentName={currentUser.name}
            userId={currentUser.id}
            isAutoDictation={Boolean(autoDictationState)}
            assignmentContext={activeAssignmentContext}
            onFinish={handleFinishHomework}
            onBack={() => {
              const returnClassId = activeAssignmentContext?.classId;
              setActiveHomeworkLesson(null);
              setAutoDictationState(null);
              setActiveAssignmentContext(null);
              if (returnClassId) {
                navigateToRoute({
                  kind: 'classroom-detail',
                  classId: returnClassId,
                });
              }
            }}
          />
        )}

        {/* 4. Lesson Editor (Teachers & Registered Students) */}
        {(currentTab === 'create' || editingLesson) && !activeLiveTeacher && !activeLiveStudent && !activeHomeworkLesson && (
          (isTeacher || isRegisteredStudent) ? (
            <LessonEditor
              initialLesson={editingLesson}
              onSave={handleSaveLesson}
              onCancel={() => {
                setEditingLesson(null);
                setCurrentTab('lessons');
              }}
              onDelete={handleDeleteLesson}
              currentUser={currentUser}
              isTeacherOrAdmin={isTeacher}
            />
          ) : (
            <div className="max-w-md mx-auto my-12 p-8 bg-white border border-slate-200 rounded-2xl text-center space-y-4 shadow-xs">
              <div className="w-12 h-12 bg-amber-100 text-amber-800 rounded-2xl flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-slate-900">Sign In to Build Lessons</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Create custom listening comprehension lessons and save them privately to your personal student account or teacher curriculum.
              </p>
              <div className="flex flex-col gap-2 pt-2">
                <button
                  onClick={() => setIsStudentAccountOpen(true)}
                  className="w-full py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-xs cursor-pointer transition-colors shadow-xs"
                >
                  Student Sign In / Create Account
                </button>
                <button
                  onClick={() => setIsTeacherLoginOpen(true)}
                  className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs cursor-pointer transition-colors"
                >
                  Teacher Portal Sign In
                </button>
              </div>
            </div>
          )
        )}

        {/* 5. Reports & Analytics View */}
        {currentTab === 'reports' && !activeLiveTeacher && !activeLiveStudent && !activeHomeworkLesson && !editingLesson && (
          <ReportsView
            lesson={currentReportLesson}
            submissions={submissions}
            currentRole={currentUser.role}
            currentStudentId={currentUser.id}
            onSelectLesson={(id) => setReportsLessonId(id)}
            allLessons={lessons}
          />
        )}

        {/* 6. Live Classroom Hub View */}
        {currentTab === 'live' && !activeLiveTeacher && !activeLiveStudent && !activeHomeworkLesson && (
          renderLiveHub()
        )}

        {/* 7. Lessons Catalog View (/listening) */}
        {currentTab === 'lessons' && !activeHomeworkLesson && !activeLiveTeacher && !activeLiveStudent && !editingLesson && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-8">

            {/* Hero Banner Section */}
            <div className="relative rounded-3xl overflow-hidden bg-slate-950 text-white border border-slate-800 shadow-xl">
              <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
                <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-center space-y-4">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-amber-400 tracking-wide uppercase">
                    <Headphones className="w-4 h-4" />
                    <span>English Listening & Formative Assessment</span>
                  </div>

                  <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white leading-tight">
                    Active listening, authentic speech, and instant comprehension checks.
                  </h1>

                  <p className="text-sm text-slate-300 leading-relaxed max-w-xl">
                    All Ears bridges YouTube ESL videos, podcast audio, and custom recordings with auto-pausing formative assessments, synchronized live classroom broadcasts, and clickable Cambridge-linked CEFR vocabulary glossaries.
                  </p>

                  <div className="flex items-center gap-3 pt-2 flex-wrap">
                    <button
                      onClick={handlePracticeRandomLesson}
                      className="flex items-center gap-2 px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-xs tracking-wide transition-all shadow-md cursor-pointer"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>Practice Random Lesson</span>
                    </button>

                    {isTeacher ? (
                      <button
                        onClick={() => setCurrentTab('create')}
                        className="flex items-center gap-2 px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-white font-semibold rounded-xl text-xs tracking-wide transition-colors cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Create New Lesson</span>
                      </button>
                    ) : (
                      <button
                        onClick={() => setIsTeacherLoginOpen(true)}
                        className="flex items-center gap-2 px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-white font-semibold rounded-xl text-xs tracking-wide transition-colors cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5 text-amber-400" />
                        <span>Teacher Portal Sign In</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="lg:col-span-5 relative min-h-[240px] lg:min-h-full">
                  <img
                    src={heroImage}
                    alt="Student with headphones listening to English lesson"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.src = 'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=1200&q=80';
                    }}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t lg:bg-gradient-to-r from-slate-950 via-slate-950/40 to-transparent" />
                </div>
              </div>
            </div>

            {/* Controls Bar: Search, Level Filter Tabs & Import Button */}
            <div className="flex items-center justify-between flex-wrap gap-4 pt-2">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto max-w-full">
                {['all', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((lvl) => (
                  <button
                    key={lvl}
                    onClick={() => setLevelFilter(lvl)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                      levelFilter === lvl
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {lvl === 'all' ? 'All Levels' : lvl}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2.5 w-full sm:w-auto flex-wrap">
                <button
                  type="button"
                  onClick={() => setIsPersonalVocabOpen(true)}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-xl shadow-2xs transition-colors cursor-pointer shrink-0"
                  title="Review your saved glossed words"
                >
                  <Bookmark className="w-3.5 h-3.5 fill-amber-500 text-amber-600" />
                  <span>My Vocabulary ({savedVocabCount})</span>
                </button>

                {dictationReportCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAutoDictationModalLesson(null);
                      setAutoDictationModalTab('reports');
                      setHighlightedDictationReportId(null);
                      setIsAutoDictationModalOpen(true);
                    }}
                    className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-700 hover:text-slate-950 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl shadow-2xs transition-colors cursor-pointer shrink-0"
                    title="View your device-local Auto-Dictation results"
                  >
                    <FileText className="w-3.5 h-3.5 text-amber-600" />
                    <span>Dictation Reports ({dictationReportCount})</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsImportModalOpen(true)}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-700 hover:text-slate-950 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl shadow-2xs transition-colors cursor-pointer shrink-0"
                  title="Import a lesson dataset package for self-study"
                >
                  <FileUp className="w-3.5 h-3.5 text-amber-600" />
                  <span>Import Lesson</span>
                </button>

                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search listening lessons..."
                    className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-hidden focus:ring-1 focus:ring-amber-500 shadow-2xs"
                  />
                </div>
              </div>
            </div>

            {/* Lesson Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredLessons.map((lesson) => {
                const isLessonPublished = lesson.isPublished !== false;

                return (
                  <div
                    key={lesson.id}
                    className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs hover:shadow-md transition-shadow flex flex-col justify-between"
                  >
                    <div>
                      {/* Media Thumbnail */}
                      <div className="relative aspect-video bg-slate-900 overflow-hidden">
                        {lesson.thumbnailUrl || extractYouTubeId(lesson.mediaUrl) ? (
                          <img
                            src={
                              lesson.thumbnailUrl && !lesson.thumbnailUrl.startsWith('/src/assets/images/')
                                ? lesson.thumbnailUrl
                                : (extractYouTubeId(lesson.mediaUrl)
                                  ? `https://img.youtube.com/vi/${extractYouTubeId(lesson.mediaUrl)}/hqdefault.jpg`
                                  : '')
                            }
                            alt={lesson.title}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              const ytId = extractYouTubeId(lesson.mediaUrl);
                              if (ytId) {
                                const fallback = `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;
                                if (e.currentTarget.src !== fallback) {
                                  e.currentTarget.src = fallback;
                                  return;
                                }
                              }
                            }}
                            className="w-full h-full object-cover transition-transform duration-300 hover:scale-105"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-slate-600">
                            <Headphones className="w-10 h-10" />
                          </div>
                        )}

                        <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-md bg-slate-950/80 backdrop-blur-xs text-[11px] font-mono font-bold text-amber-400 border border-slate-800">
                          {lesson.level}
                        </div>

                        {/* Published / Draft indicator for teachers */}
                        {isTeacher && (
                          <div className={`absolute top-2.5 right-2.5 px-2 py-0.5 rounded text-[10px] font-bold ${
                            isLessonPublished ? 'bg-emerald-500/90 text-white' : 'bg-amber-500/90 text-slate-950'
                          }`}>
                            {isLessonPublished ? 'Published' : 'Draft'}
                          </div>
                        )}

                        {/* Private Device Only indicator for student personal imports */}
                        {!isTeacher && lesson.isLocalStudentOnly && (
                          <div className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/95 text-slate-950 flex items-center gap-1 shadow-xs">
                            <Shield className="w-3 h-3" />
                            <span>My Device Only</span>
                          </div>
                        )}

                        {(() => {
                          const displayDur =
                            lesson.trimEnd && lesson.trimEnd > (lesson.trimStart || 0)
                              ? lesson.trimEnd - (lesson.trimStart || 0)
                              : lesson.duration || 0;
                          if (displayDur <= 0) return null;
                          return (
                            <div className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-md bg-slate-950/80 text-[11px] font-mono text-white">
                              {Math.floor(displayDur / 60)}:{Math.floor(displayDur % 60).toString().padStart(2, '0')}
                            </div>
                          );
                        })()}
                      </div>

                      {/* Content Area */}
                      <div className="p-5 space-y-2.5">
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <span>{lesson.mediaType === 'youtube' ? 'YouTube' : lesson.mediaType}</span>
                          <span aria-hidden="true">·</span>
                          <span>{lesson.questions.length} Checkpoints</span>
                          <span aria-hidden="true">·</span>
                          <span>{lesson.difficultWords.length} Vocab Words</span>
                        </div>

                        <h3 className="text-base font-bold text-slate-900 leading-snug">
                          {lesson.title}
                        </h3>

                        <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                          {lesson.description}
                        </p>
                      </div>
                    </div>

                    {/* Card Actions */}
                    <div className="p-5 pt-0 border-t border-slate-100 space-y-2 mt-2">
                      {isTeacher ? (
                        <div className="space-y-2">
                          <div className="flex items-center gap-1.5 w-full">
                            {teacherActiveLiveSession?.lessonId === lesson.id ? (
                              <button
                                onClick={handleResumeActiveLiveTeacher}
                                className="flex-1 py-2 px-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                                title={`Resume active live session (PIN ${teacherActiveLiveSession.pin})`}
                              >
                                <span className="w-2 h-2 rounded-full bg-white animate-pulse shrink-0" />
                                <span>Resume Live</span>
                              </button>
                            ) : (
                              <button
                                onClick={() => handleStartLiveAsTeacher(lesson)}
                                className="flex-1 py-2 px-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                              >
                                <Radio className="w-3.5 h-3.5" />
                                <span>Live Class</span>
                              </button>
                            )}

                            <button
                              onClick={() => setActiveHomeworkLesson(lesson)}
                              className="py-2 px-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-colors"
                              title="Preview as Student"
                            >
                              Preview
                            </button>

                            <button
                              onClick={() => {
                                setEditingLesson(lesson);
                                setCurrentTab('create');
                              }}
                              className="py-2 px-2 text-slate-600 hover:text-slate-900 text-xs font-semibold"
                              title="Edit Lesson"
                            >
                              Edit
                            </button>

                            <button
                              onClick={() => setExportingLesson(lesson)}
                              className="py-2 px-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs flex items-center gap-1 transition-colors cursor-pointer"
                              title="Export dataset to send to students"
                            >
                              <Download className="w-3.5 h-3.5 text-slate-600" />
                              <span>Export</span>
                            </button>

                            {/* Three-dot menu on every lesson card */}
                            <div className="relative">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenMenuLessonId((prev) => (prev === lesson.id ? null : lesson.id));
                                }}
                                className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 rounded-xl transition-colors cursor-pointer"
                                title="More practice options"
                                aria-label="More lesson options"
                              >
                                <MoreVertical className="w-4 h-4" />
                              </button>

                              {openMenuLessonId === lesson.id && (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className="absolute right-0 bottom-full mb-1.5 w-52 bg-white border border-slate-200 rounded-xl shadow-xl py-1.5 z-30 animate-in fade-in duration-100"
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuLessonId(null);
                                      setAutoDictationModalLesson(lesson);
                                      setAutoDictationModalTab('setup');
                                      setIsAutoDictationModalOpen(true);
                                    }}
                                    className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-amber-50 hover:text-amber-950 flex items-center gap-2 cursor-pointer"
                                  >
                                    <FileText className="w-3.5 h-3.5 text-amber-600" />
                                    <span>Auto-Dictation Practice</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuLessonId(null);
                                      setAutoDictationModalLesson(lesson);
                                      setAutoDictationModalTab('reports');
                                      setHighlightedDictationReportId(null);
                                      setIsAutoDictationModalOpen(true);
                                    }}
                                    className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                                  >
                                    <BarChart3 className="w-3.5 h-3.5 text-slate-500" />
                                    <span>My Dictation Reports</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Teacher controls: Publish / Unpublish and Delete */}
                          <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-100">
                            <button
                              type="button"
                              onClick={() => handleTogglePublish(lesson.id, isLessonPublished)}
                              className={`flex items-center gap-1 text-[11px] font-semibold ${
                                isLessonPublished ? 'text-amber-700 hover:text-amber-800' : 'text-emerald-700 hover:text-emerald-800'
                              }`}
                            >
                              {isLessonPublished ? <EyeOff className="w-3 h-3" /> : <Globe className="w-3 h-3" />}
                              <span>{isLessonPublished ? 'Unpublish to Draft' : 'Publish to Students'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                if (confirm(`Delete "${lesson.title}"?`)) {
                                  handleDeleteLesson(lesson.id);
                                }
                              }}
                              className="text-slate-400 hover:text-rose-600 text-[11px]"
                              title="Delete lesson"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2 w-full flex-wrap">
                            <button
                              onClick={() => setActiveHomeworkLesson(lesson)}
                              className="flex-1 min-w-[130px] py-2.5 px-4 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                              <span>Practice Homework</span>
                            </button>

                            <button
                              onClick={() => {
                                setReportsLessonId(lesson.id);
                                setCurrentTab('reports');
                              }}
                              className="py-2.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-colors"
                              title="View My Report"
                            >
                              Report
                            </button>

                            {lesson.isLocalStudentOnly && (
                              <button
                                onClick={() => {
                                  setEditingLesson(lesson);
                                  setCurrentTab('create');
                                }}
                                className="py-2.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-colors cursor-pointer"
                                title="Edit My Custom Lesson"
                              >
                                Edit
                              </button>
                            )}

                            <button
                              onClick={() => setExportingLesson(lesson)}
                              className="py-2.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-colors flex items-center gap-1 cursor-pointer"
                              title="Export this lesson dataset"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Export</span>
                            </button>

                            {lesson.isLocalStudentOnly && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (confirm(`Remove personal lesson "${lesson.title}"?`)) {
                                    handleDeleteLesson(lesson.id);
                                  }
                                }}
                                className="py-2.5 px-2.5 bg-slate-100 hover:bg-rose-50 text-slate-400 hover:text-rose-600 rounded-xl transition-colors cursor-pointer"
                                title="Remove personal self-study lesson"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {/* Three-dot menu on every lesson card */}
                            <div className="relative">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenMenuLessonId((prev) => (prev === lesson.id ? null : lesson.id));
                                }}
                                className="py-2.5 px-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 rounded-xl transition-colors cursor-pointer"
                                title="More practice options"
                                aria-label="More lesson options"
                              >
                                <MoreVertical className="w-4 h-4" />
                              </button>

                              {openMenuLessonId === lesson.id && (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className="absolute right-0 bottom-full mb-1.5 w-52 bg-white border border-slate-200 rounded-xl shadow-xl py-1.5 z-30 animate-in fade-in duration-100"
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuLessonId(null);
                                      setAutoDictationModalLesson(lesson);
                                      setAutoDictationModalTab('setup');
                                      setIsAutoDictationModalOpen(true);
                                    }}
                                    className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-amber-50 hover:text-amber-950 flex items-center gap-2 cursor-pointer"
                                  >
                                    <FileText className="w-3.5 h-3.5 text-amber-600" />
                                    <span>Auto-Dictation Practice</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuLessonId(null);
                                      setAutoDictationModalLesson(lesson);
                                      setAutoDictationModalTab('reports');
                                      setHighlightedDictationReportId(null);
                                      setIsAutoDictationModalOpen(true);
                                    }}
                                    className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                                  >
                                    <BarChart3 className="w-3.5 h-3.5 text-slate-500" />
                                    <span>My Dictation Reports</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuLessonId(null);
                                      setIsPersonalVocabOpen(true);
                                    }}
                                    className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer border-t border-slate-100 mt-1 pt-2"
                                  >
                                    <Bookmark className="w-3.5 h-3.5 text-amber-600" />
                                    <span>My Saved Vocabulary ({savedVocabCount})</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>

                          {lesson.isLocalStudentOnly && (
                            <p className="text-[10px] text-amber-700/90 font-medium text-center">
                              {isRegisteredStudent ? 'Private to your student account (not shared with others)' : 'Private to this device (not shared with others)'}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
          </>
        )}
      </main>

      {/* Join Live Room Modal */}
      {isJoinModalOpen && (
        <JoinModal
          onClose={() => setIsJoinModalOpen(false)}
          onJoin={handleJoinLiveAsStudent}
          defaultStudentName={currentUser.name}
        />
      )}

      {/* Student Account Modal (Register & Login) */}
      <StudentAccountModal
        isOpen={isStudentAccountOpen}
        onClose={() => setIsStudentAccountOpen(false)}
        onSuccess={handleStudentLoginSuccess}
      />

      {/* Teacher Login Modal */}
      {isTeacherLoginOpen && (
        <TeacherLoginModal
          onClose={() => setIsTeacherLoginOpen(false)}
          onSuccess={handleTeacherLoginSuccess}
        />
      )}

      {/* Import Lesson Modal */}
      <ImportLessonModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onImport={handleImportLesson}
        existingLessonIds={lessons.map((l) => l.id)}
        isTeacher={isTeacher}
      />

      {/* Export Lesson Modal */}
      {exportingLesson && (
        <ExportLessonModal
          lesson={exportingLesson}
          onClose={() => setExportingLesson(null)}
        />
      )}

      {/* Personal Saved Vocabulary Review Modal */}
      <PersonalVocabModal
        isOpen={isPersonalVocabOpen}
        onClose={() => setIsPersonalVocabOpen(false)}
        userId={currentUser.id}
      />

      {/* Auto-Dictation Mode & Local Reports Modal */}
      <AutoDictationModal
        isOpen={isAutoDictationModalOpen}
        onClose={() => setIsAutoDictationModalOpen(false)}
        lesson={autoDictationModalLesson}
        userId={currentUser.id}
        initialTab={autoDictationModalTab}
        highlightedReportId={highlightedDictationReportId}
        onStartDictation={handleStartAutoDictation}
      />
    </div>
  );
}
