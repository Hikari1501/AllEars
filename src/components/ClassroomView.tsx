import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  AssignmentSubmission,
  ClassAnnouncement,
  ClassAssignment,
  ClassEnrollment,
  ClassroomClass,
  Lesson,
  UserAccount,
} from '../types';
import { AppRoute } from '../utils/liveRouting';
import { calculateTotalMaxPoints } from '../utils/scoring';
import { StudentManagementModal } from './StudentManagementModal';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  GraduationCap,
  Headphones,
  KeyRound,
  LogIn,
  Megaphone,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  User,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';

interface ClassroomViewProps {
  currentUser: UserAccount;
  selectedClassId: string | null;
  lessons: Lesson[];
  refreshToken?: number;
  initialOverviewTab?: 'classes' | 'students';
  onOverviewTabChange?: (tab: 'classes' | 'students') => void;
  onNavigate: (route: AppRoute) => void;
  onOpenStudentAuth: () => void;
  onOpenTeacherLogin: () => void;
  onOpenStudentManagement: () => void;
  onStartAssignment: (assignment: ClassAssignment, className: string) => void;
}

interface DirectoryStudent {
  id: string;
  name: string;
  email: string;
}

type ClassTab = 'announcements' | 'assignments' | 'roster';

const CLASS_ACCENTS = [
  {
    well: 'bg-amber-100 text-amber-800',
    hoverBorder: 'hover:border-amber-400',
    titleHover: 'group-hover:text-amber-800',
  },
  {
    well: 'bg-teal-100 text-teal-800',
    hoverBorder: 'hover:border-teal-400',
    titleHover: 'group-hover:text-teal-800',
  },
  {
    well: 'bg-indigo-100 text-indigo-800',
    hoverBorder: 'hover:border-indigo-400',
    titleHover: 'group-hover:text-indigo-800',
  },
  {
    well: 'bg-rose-100 text-rose-800',
    hoverBorder: 'hover:border-rose-400',
    titleHover: 'group-hover:text-rose-800',
  },
  {
    well: 'bg-sky-100 text-sky-800',
    hoverBorder: 'hover:border-sky-400',
    titleHover: 'group-hover:text-sky-800',
  },
];

function getClassAccent(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return CLASS_ACCENTS[hash % CLASS_ACCENTS.length];
}

function buildAuthHeaders(currentUser: UserAccount): Record<string, string> {
  const isAdmin = Boolean(
    currentUser.isAdmin || currentUser.email.toLowerCase() === 'chuckacr1501@gmail.com'
  );
  return {
    'Content-Type': 'application/json',
    'x-user-role': currentUser.role,
    'x-user-id': currentUser.id,
    'x-user-email': currentUser.email,
    'x-user-name': currentUser.name,
    'x-is-admin': String(isAdmin),
    ...(currentUser.role === 'student' ? { 'x-student-id': currentUser.id } : {}),
  };
}

function formatDateTime(value: number | string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatTimestamp(value: number | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatAnswerValue(val: any): string {
  if (val === null || val === undefined || val === '') return '(no answer)';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  if (Array.isArray(val)) return val.join(', ');
  if (typeof val === 'object') {
    return Object.entries(val)
      .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`)
      .join(' | ');
  }
  return String(val);
}

export const ClassroomView: React.FC<ClassroomViewProps> = ({
  currentUser,
  selectedClassId,
  lessons,
  refreshToken = 0,
  initialOverviewTab = 'classes',
  onOverviewTabChange,
  onNavigate,
  onOpenStudentAuth,
  onOpenTeacherLogin,
  onOpenStudentManagement,
  onStartAssignment,
}) => {
  const isGuest =
    currentUser.role === 'student' && currentUser.id === 'student-guest';
  const isTeacher = currentUser.role === 'teacher';

  const authHeaders = useMemo(
    () => buildAuthHeaders(currentUser),
    [currentUser]
  );

  // Overview state
  const [overviewTab, setOverviewTab] = useState<'classes' | 'students'>(initialOverviewTab);
  const [classes, setClasses] = useState<ClassroomClass[]>([]);
  const [isLoadingClasses, setIsLoadingClasses] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [isJoiningClass, setIsJoiningClass] = useState(false);
  const [joinFeedback, setJoinFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setOverviewTab(initialOverviewTab);
  }, [initialOverviewTab]);

  const handleSelectOverviewTab = (tab: 'classes' | 'students') => {
    setOverviewTab(tab);
    onOverviewTabChange?.(tab);
  };

  // Create class modal state
  const [isCreateClassOpen, setIsCreateClassOpen] = useState(false);
  const [newClassName, setNewClassName] = useState('');
  const [newClassLevel, setNewClassLevel] = useState('B1');
  const [newClassDesc, setNewClassDesc] = useState('');
  const [isCreatingClass, setIsCreatingClass] = useState(false);
  const [createClassError, setCreateClassError] = useState<string | null>(null);

  // Delete class confirmation
  const [deletingClassId, setDeletingClassId] = useState<string | null>(null);

  // Detail state
  const [activeTab, setActiveTab] = useState<ClassTab>('announcements');
  const [activeClass, setActiveClass] = useState<ClassroomClass | null>(null);
  const [enrollments, setEnrollments] = useState<ClassEnrollment[]>([]);
  const [announcements, setAnnouncements] = useState<ClassAnnouncement[]>([]);
  const [assignments, setAssignments] = useState<ClassAssignment[]>([]);
  const [submissions, setSubmissions] = useState<AssignmentSubmission[]>([]);
  const [isTeacherOwner, setIsTeacherOwner] = useState(false);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [isRegeneratingCode, setIsRegeneratingCode] = useState(false);

  // Announcement composer
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [isPostingAnn, setIsPostingAnn] = useState(false);

  // Assignment composer
  const [isAssignmentFormOpen, setIsAssignmentFormOpen] = useState(false);
  const [asgLessonId, setAsgLessonId] = useState('');
  const [asgTitle, setAsgTitle] = useState('');
  const [asgInstructions, setAsgInstructions] = useState('');
  const [asgDueAt, setAsgDueAt] = useState('');
  const [asgMaxScore, setAsgMaxScore] = useState('');
  const [asgAllowEditAnswers, setAsgAllowEditAnswers] = useState(true);
  const [asgAllowRetry, setAsgAllowRetry] = useState(true);
  const [isCreatingAsg, setIsCreatingAsg] = useState(false);
  const [asgError, setAsgError] = useState<string | null>(null);

  // Assignment report & grading (teacher)
  const [reportAssignment, setReportAssignment] = useState<ClassAssignment | null>(null);
  const [gradingSubmission, setGradingSubmission] = useState<AssignmentSubmission | null>(null);
  const [overrideScoreInput, setOverrideScoreInput] = useState('');
  const [feedbackInput, setFeedbackInput] = useState('');
  const [isSavingGrade, setIsSavingGrade] = useState(false);
  const [gradeStatus, setGradeStatus] = useState<string | null>(null);

  // Student submission feedback modal
  const [viewingStudentSub, setViewingStudentSub] = useState<{
    assignment: ClassAssignment;
    submission: AssignmentSubmission;
  } | null>(null);

  // Roster picker (teacher)
  const [directoryStudents, setDirectoryStudents] = useState<DirectoryStudent[]>([]);
  const [isLoadingDirectory, setIsLoadingDirectory] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(new Set());
  const [isEnrolling, setIsEnrolling] = useState(false);
  const [enrollStatus, setEnrollStatus] = useState<string | null>(null);

  const loadClasses = useCallback(async () => {
    if (isGuest) return;
    setIsLoadingClasses(true);
    setOverviewError(null);
    try {
      const res = await fetch('/api/classes', { headers: authHeaders });
      const data = await res.json();
      if (!res.ok) {
        setOverviewError(data?.error || 'Could not load classes.');
        return;
      }
      setClasses(Array.isArray(data.classes) ? data.classes : []);
    } catch {
      setOverviewError('Network error while loading classes.');
    } finally {
      setIsLoadingClasses(false);
    }
  }, [authHeaders, isGuest]);

  const loadClassDetail = useCallback(
    async (classId: string) => {
      if (isGuest) return;
      setIsLoadingDetail(true);
      setDetailError(null);
      try {
        const res = await fetch(`/api/classes/${encodeURIComponent(classId)}`, {
          headers: authHeaders,
        });
        const data = await res.json();
        if (!res.ok) {
          setDetailError(data?.error || 'Could not load class details.');
          setActiveClass(null);
          return;
        }
        setActiveClass(data.classroom || null);
        setEnrollments(Array.isArray(data.enrollments) ? data.enrollments : []);
        setAnnouncements(Array.isArray(data.announcements) ? data.announcements : []);
        setAssignments(Array.isArray(data.assignments) ? data.assignments : []);
        setSubmissions(Array.isArray(data.submissions) ? data.submissions : []);
        setIsTeacherOwner(Boolean(data.isTeacherOwner));
      } catch {
        setDetailError('Network error while loading class details.');
      } finally {
        setIsLoadingDetail(false);
      }
    },
    [authHeaders, isGuest]
  );

  const loadDirectoryStudents = useCallback(async () => {
    if (!isTeacher) return;
    setIsLoadingDirectory(true);
    try {
      const res = await fetch('/api/teacher/students', { headers: authHeaders });
      if (res.ok) {
        const data = await res.json();
        setDirectoryStudents(Array.isArray(data.students) ? data.students : []);
      }
    } catch {
      // ignore
    } finally {
      setIsLoadingDirectory(false);
    }
  }, [authHeaders, isTeacher]);

  useEffect(() => {
    if (isGuest) return;
    if (selectedClassId) {
      loadClassDetail(selectedClassId);
      setReportAssignment(null);
      setGradingSubmission(null);
    } else {
      loadClasses();
    }
  }, [isGuest, selectedClassId, refreshToken, loadClasses, loadClassDetail]);

  useEffect(() => {
    if (selectedClassId && isTeacher && activeTab === 'roster') {
      loadDirectoryStudents();
    }
  }, [selectedClassId, isTeacher, activeTab, refreshToken, loadDirectoryStudents]);

  // Default assignment lesson picker when lessons load
  const listeningLessons = useMemo(
    () => lessons.filter((l) => !l.isLocalStudentOnly),
    [lessons]
  );

  useEffect(() => {
    if (!asgLessonId && listeningLessons.length > 0) {
      const first = listeningLessons[0];
      setAsgLessonId(first.id);
      setAsgTitle(first.title);
      setAsgMaxScore(String(calculateTotalMaxPoints(first.questions || [])));
    }
  }, [asgLessonId, listeningLessons]);

  // Guest Gate
  if (isGuest) {
    return (
      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-20 sm:py-24">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 text-center space-y-6">
          <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
            <GraduationCap className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display font-extrabold text-3xl text-slate-900 tracking-tight">
              Classroom
            </h1>
            <p className="text-sm sm:text-base text-slate-600 max-w-md mx-auto">
              Sign in to view your classes, announcements, and assignments. Guests can freely browse Listening and other learning sections.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onOpenStudentAuth}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-amber-950 text-sm font-bold transition-colors cursor-pointer"
            >
              <User className="w-4 h-4" />
              <span>Student Sign In</span>
            </button>
            <button
              type="button"
              onClick={onOpenTeacherLogin}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold transition-colors cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>Teacher Sign In</span>
            </button>
          </div>
        </div>
      </main>
    );
  }

  // Handlers
  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClassName.trim()) {
      setCreateClassError('Please enter a class name.');
      return;
    }
    setIsCreatingClass(true);
    setCreateClassError(null);
    try {
      const res = await fetch('/api/classes', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          name: newClassName.trim(),
          level: newClassLevel.trim(),
          description: newClassDesc.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCreateClassError(data?.error || 'Could not create class.');
        return;
      }
      setIsCreateClassOpen(false);
      setNewClassName('');
      setNewClassDesc('');
      if (data.classroom) {
        setClasses((prev) => [data.classroom, ...prev]);
      } else {
        await loadClasses();
      }
    } catch {
      setCreateClassError('Network error while creating class.');
    } finally {
      setIsCreatingClass(false);
    }
  };

  const handleDeleteClass = async (classId: string) => {
    try {
      const res = await fetch(`/api/classes/${encodeURIComponent(classId)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      if (res.ok) {
        setClasses((prev) => prev.filter((c) => c.id !== classId));
        setDeletingClassId(null);
        if (selectedClassId === classId) {
          onNavigate({ kind: 'classroom' });
        }
      }
    } catch {
      // ignore
    }
  };

  const handleJoinWithCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = joinCodeInput.trim().toUpperCase();
    if (!code) return;
    setIsJoiningClass(true);
    setJoinFeedback(null);
    try {
      const res = await fetch('/api/classes/join', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ joinCode: code }),
      });
      const data = await res.json();
      if (!res.ok) {
        setJoinFeedback({ type: 'err', text: data?.error || 'Could not join class.' });
        return;
      }
      setJoinCodeInput('');
      setJoinFeedback({
        type: 'ok',
        text: `Joined ${data.classroom?.name || 'class'}.`,
      });
      await loadClasses();
    } catch {
      setJoinFeedback({ type: 'err', text: 'Network error while joining class.' });
    } finally {
      setIsJoiningClass(false);
    }
  };

  const handleCopyCode = (code: string) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleRegenerateCode = async () => {
    if (!activeClass) return;
    setIsRegeneratingCode(true);
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(activeClass.id)}/regenerate-code`,
        { method: 'POST', headers: authHeaders }
      );
      const data = await res.json();
      if (res.ok && data.joinCode) {
        setActiveClass((prev) => (prev ? { ...prev, joinCode: data.joinCode } : prev));
      }
    } finally {
      setIsRegeneratingCode(false);
    }
  };

  const handlePostAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClass || (!annTitle.trim() && !annBody.trim())) return;
    setIsPostingAnn(true);
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(activeClass.id)}/announcements`,
        {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ title: annTitle.trim(), body: annBody.trim() }),
        }
      );
      const data = await res.json();
      if (res.ok && data.announcement) {
        setAnnouncements((prev) => [data.announcement, ...prev]);
        setAnnTitle('');
        setAnnBody('');
      }
    } finally {
      setIsPostingAnn(false);
    }
  };

  const handleDeleteAnnouncement = async (announcementId: string) => {
    if (!activeClass) return;
    const res = await fetch(
      `/api/classes/${encodeURIComponent(activeClass.id)}/announcements/${encodeURIComponent(announcementId)}`,
      { method: 'DELETE', headers: authHeaders }
    );
    if (res.ok) {
      setAnnouncements((prev) => prev.filter((a) => a.id !== announcementId));
    }
  };

  const handleSelectLessonForAssignment = (lessonId: string) => {
    setAsgLessonId(lessonId);
    const chosen = listeningLessons.find((l) => l.id === lessonId);
    if (chosen) {
      setAsgTitle(chosen.title);
      setAsgMaxScore(String(calculateTotalMaxPoints(chosen.questions || [])));
    }
  };

  const handleCreateAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClass || !asgLessonId) {
      setAsgError('Please select a Listening lesson.');
      return;
    }
    const chosen = listeningLessons.find((l) => l.id === asgLessonId);
    setIsCreatingAsg(true);
    setAsgError(null);
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(activeClass.id)}/assignments`,
        {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            title: asgTitle.trim() || chosen?.title || 'Listening Assignment',
            instructions: asgInstructions.trim(),
            moduleType: 'listening',
            resourceId: asgLessonId,
            resourceTitle: chosen?.title || asgTitle.trim(),
            maxScore: Number(asgMaxScore) || 0,
            dueAt: asgDueAt || null,
            allowEditAnswers: asgAllowEditAnswers,
            allowRetry: asgAllowRetry,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setAsgError(data?.error || 'Could not create assignment.');
        return;
      }
      if (data.assignment) {
        setAssignments((prev) => [data.assignment, ...prev]);
        setActiveClass((prev) =>
          prev ? { ...prev, assignmentCount: (prev.assignmentCount || 0) + 1 } : prev
        );
      }
      setAsgInstructions('');
      setAsgDueAt('');
      setAsgAllowEditAnswers(true);
      setAsgAllowRetry(true);
      setIsAssignmentFormOpen(false);
    } catch {
      setAsgError('Network error while creating assignment.');
    } finally {
      setIsCreatingAsg(false);
    }
  };

  const handleDeleteAssignment = async (assignmentId: string) => {
    if (!activeClass) return;
    const res = await fetch(
      `/api/classes/${encodeURIComponent(activeClass.id)}/assignments/${encodeURIComponent(assignmentId)}`,
      { method: 'DELETE', headers: authHeaders }
    );
    if (res.ok) {
      setAssignments((prev) => prev.filter((a) => a.id !== assignmentId));
      if (reportAssignment?.id === assignmentId) {
        setReportAssignment(null);
        setGradingSubmission(null);
      }
    }
  };

  const openGradingDrawer = (submission: AssignmentSubmission) => {
    setGradingSubmission(submission);
    setOverrideScoreInput(
      submission.teacherScore !== null && submission.teacherScore !== undefined
        ? String(submission.teacherScore)
        : String(submission.autoScore)
    );
    setFeedbackInput(submission.feedback || '');
    setGradeStatus(null);
  };

  const handleSaveGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gradingSubmission) return;
    setIsSavingGrade(true);
    setGradeStatus(null);
    try {
      const parsed =
        overrideScoreInput.trim() === '' ? null : Number(overrideScoreInput);
      const res = await fetch(
        `/api/submissions/${encodeURIComponent(gradingSubmission.id)}/grade`,
        {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            teacherScore: parsed !== null && Number.isFinite(parsed) ? parsed : null,
            feedback: feedbackInput.trim(),
          }),
        }
      );
      const data = await res.json();
      if (res.ok && data.submission) {
        setSubmissions((prev) =>
          prev.map((s) => (s.id === data.submission.id ? data.submission : s))
        );
        setGradingSubmission(data.submission);
        setGradeStatus('Grade and feedback saved.');
      } else {
        setGradeStatus(data?.error || 'Could not save grade.');
      }
    } catch {
      setGradeStatus('Network error while saving grade.');
    } finally {
      setIsSavingGrade(false);
    }
  };

  const handleEnrollSelected = async () => {
    if (!activeClass || selectedStudentIds.size === 0) return;
    setIsEnrolling(true);
    setEnrollStatus(null);
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(activeClass.id)}/enroll`,
        {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ studentIds: Array.from(selectedStudentIds) }),
        }
      );
      const data = await res.json();
      if (res.ok) {
        setEnrollments(Array.isArray(data.enrollments) ? data.enrollments : []);
        setActiveClass((prev) =>
          prev ? { ...prev, studentCount: (data.enrollments || []).length } : prev
        );
        setSelectedStudentIds(new Set());
        setEnrollStatus(`Added ${data.addedCount || 0} student(s) to the class.`);
      } else {
        setEnrollStatus(data?.error || 'Could not enroll students.');
      }
    } catch {
      setEnrollStatus('Network error while adding students.');
    } finally {
      setIsEnrolling(false);
    }
  };

  const handleRemoveStudent = async (studentId: string) => {
    if (!activeClass) return;
    const res = await fetch(
      `/api/classes/${encodeURIComponent(activeClass.id)}/enroll/${encodeURIComponent(studentId)}`,
      { method: 'DELETE', headers: authHeaders }
    );
    if (res.ok) {
      setEnrollments((prev) => prev.filter((e) => e.studentId !== studentId));
      setActiveClass((prev) =>
        prev
          ? { ...prev, studentCount: Math.max(0, (prev.studentCount || 1) - 1) }
          : prev
      );
    }
  };

  const enrolledIds = new Set(enrollments.map((e) => e.studentId));
  const availableStudents = directoryStudents.filter((s) => {
    if (enrolledIds.has(s.id)) return false;
    const q = studentSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) || s.email.toLowerCase().includes(q)
    );
  });

  // =====================================
  // CLASS DETAIL VIEW (/classroom/:classId)
  // =====================================
  if (selectedClassId) {
    if (isLoadingDetail) {
      return (
        <main className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
          <div className="text-sm text-slate-500">Loading class...</div>
        </main>
      );
    }

    if (detailError || !activeClass) {
      return (
        <main className="max-w-3xl mx-auto px-4 sm:px-6 py-16">
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
            <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
            <h1 className="font-display font-bold text-xl text-slate-900">
              {detailError || 'Class not found'}
            </h1>
            <button
              type="button"
              onClick={() => onNavigate({ kind: 'classroom' })}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-bold cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Classroom</span>
            </button>
          </div>
        </main>
      );
    }

    const reportSubmissions = reportAssignment
      ? submissions.filter((s) => s.assignmentId === reportAssignment.id)
      : [];
    const reportLesson = reportAssignment
      ? lessons.find((l) => l.id === reportAssignment.resourceId)
      : null;

    const detailAccent = getClassAccent(activeClass.id || activeClass.name);

    return (
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Top Class Header */}
        <div className="bg-gradient-to-br from-amber-50/75 via-white to-teal-50/45 border border-slate-200/90 rounded-3xl p-6 sm:p-7 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="flex items-start gap-4 min-w-0">
              <div className={`hidden sm:flex w-12 h-12 rounded-2xl items-center justify-center shrink-0 mt-1 ${detailAccent.well}`}>
                <GraduationCap className="w-6 h-6" />
              </div>
              <div className="space-y-2 min-w-0">
                <button
                  type="button"
                  onClick={() => onNavigate({ kind: 'classroom' })}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>All Classes</span>
                </button>
                <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-slate-900 tracking-tight">
                  {activeClass.name}
                </h1>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600">
                  {activeClass.level && (
                    <>
                      <span className="font-semibold text-slate-800">{activeClass.level}</span>
                      <span>·</span>
                    </>
                  )}
                  <span>{activeClass.teacherName}</span>
                  <span>·</span>
                  <span className="tabular-nums">{enrollments.length} students</span>
                  <span>·</span>
                  <span className="tabular-nums">{assignments.length} assignments</span>
                </div>
                {activeClass.description && (
                  <p className="text-sm text-slate-600 max-w-2xl">{activeClass.description}</p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {isTeacherOwner && (
                <>
                  <button
                    type="button"
                    onClick={() => handleCopyCode(activeClass.joinCode)}
                    className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs transition-colors cursor-pointer"
                    title="Copy class join code"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                    <span className="text-slate-500 font-semibold">Code</span>
                    <span className="font-mono font-bold text-slate-900 tracking-wider tabular-nums">
                      {activeClass.joinCode}
                    </span>
                    {copiedCode ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={onOpenStudentManagement}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 transition-colors cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5 text-amber-600" />
                    <span>Manage Students</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Underline Tabs */}
          <div className="flex items-center gap-6 border-t border-slate-100 pt-4 text-sm">
            {(
              [
                { id: 'announcements', label: 'Announcements', count: announcements.length },
                { id: 'assignments', label: 'Assignments', count: assignments.length },
                { id: 'roster', label: 'Roster', count: enrollments.length },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    if (tab.id !== 'assignments') {
                      setReportAssignment(null);
                      setGradingSubmission(null);
                    }
                  }}
                  className={`pb-2 border-b-2 transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                    active
                      ? 'border-amber-600 text-amber-800 font-bold'
                      : 'border-transparent text-slate-600 hover:text-slate-900 font-medium'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="text-xs text-slate-400 tabular-nums">{tab.count}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* ANNOUNCEMENTS TAB */}
        {activeTab === 'announcements' && (
          <div className="space-y-5">
            {isTeacherOwner && (
              <form
                onSubmit={handlePostAnnouncement}
                className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3"
              >
                <div className="text-sm font-bold text-slate-900">Post an Announcement</div>
                <input
                  type="text"
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  placeholder="Announcement title"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
                <textarea
                  value={annBody}
                  onChange={(e) => setAnnBody(e.target.value)}
                  placeholder="Share updates, reminders, or study notes with the class..."
                  rows={3}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 resize-y"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isPostingAnn || (!annTitle.trim() && !annBody.trim())}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Megaphone className="w-3.5 h-3.5" />
                    <span>{isPostingAnn ? 'Posting...' : 'Post Announcement'}</span>
                  </button>
                </div>
              </form>
            )}

            {announcements.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
                <Megaphone className="w-7 h-7 text-slate-300 mx-auto" />
                <div className="text-sm font-bold text-slate-700">No announcements yet</div>
                <p className="text-xs text-slate-500">
                  {isTeacherOwner
                    ? 'Use the form above to share updates with your students.'
                    : 'Your teacher has not posted any announcements yet.'}
                </p>
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
                {announcements.map((ann) => (
                  <article key={ann.id} className="p-5 sm:p-6 space-y-2.5">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 font-display font-bold text-sm flex items-center justify-center shrink-0">
                          {(ann.authorName || 'T').charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-display font-bold text-base text-slate-900">
                            {ann.title}
                          </h3>
                          <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                            {ann.authorName} · {formatTimestamp(ann.createdAt)}
                          </div>
                        </div>
                      </div>
                      {isTeacherOwner && (
                        <button
                          type="button"
                          onClick={() => handleDeleteAnnouncement(ann.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer shrink-0"
                          title="Delete announcement"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    {ann.body && (
                      <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed sm:pl-12">
                        {ann.body}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ASSIGNMENTS TAB */}
        {activeTab === 'assignments' && (
          <div className="space-y-5">
            {isTeacherOwner && reportAssignment ? (
              /* TEACHER ASSIGNMENT REPORT & GRADING VIEW */
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        setReportAssignment(null);
                        setGradingSubmission(null);
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back to Assignments</span>
                    </button>
                    <h2 className="font-display font-bold text-xl text-slate-900">
                      {reportAssignment.title}
                    </h2>
                    <div className="text-xs text-slate-500 tabular-nums">
                      Listening · {reportAssignment.resourceTitle} · Max {reportAssignment.maxScore} pts
                      {reportAssignment.dueAt ? ` · Due ${formatDateTime(reportAssignment.dueAt)}` : ''}
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-bold text-slate-500 uppercase tracking-wider">
                          <th className="px-5 py-3">Student</th>
                          <th className="px-5 py-3">Status</th>
                          <th className="px-5 py-3">Submitted</th>
                          <th className="px-5 py-3 text-right">Auto-score</th>
                          <th className="px-5 py-3 text-right">Final score</th>
                          <th className="px-5 py-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {enrollments.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-5 py-8 text-center text-sm text-slate-500">
                              No students enrolled in this class yet.
                            </td>
                          </tr>
                        ) : (
                          enrollments.map((enr) => {
                            const sub = reportSubmissions.find(
                              (s) => s.studentId === enr.studentId
                            );
                            const finalScore = sub
                              ? sub.teacherScore !== null && sub.teacherScore !== undefined
                                ? sub.teacherScore
                                : sub.autoScore
                              : null;
                            return (
                              <tr key={enr.studentId} className="hover:bg-slate-50/60">
                                <td className="px-5 py-3.5">
                                  <div className="font-semibold text-slate-900">{enr.studentName}</div>
                                  <div className="text-xs text-slate-500">{enr.studentEmail}</div>
                                </td>
                                <td className="px-5 py-3.5">
                                  <span
                                    className={`text-xs font-semibold ${
                                      !sub
                                        ? 'text-slate-400'
                                        : sub.status === 'graded'
                                        ? 'text-emerald-700'
                                        : 'text-amber-700'
                                    }`}
                                  >
                                    {!sub ? 'Not Started' : sub.status === 'graded' ? 'Graded' : 'Submitted'}
                                  </span>
                                </td>
                                <td className="px-5 py-3.5 text-xs text-slate-600 tabular-nums">
                                  {sub ? formatTimestamp(sub.submittedAt) : '—'}
                                </td>
                                <td className="px-5 py-3.5 text-right text-slate-700 tabular-nums">
                                  {sub ? `${sub.autoScore} / ${sub.maxScore}` : '—'}
                                </td>
                                <td className="px-5 py-3.5 text-right font-bold text-slate-900 tabular-nums">
                                  {sub && finalScore !== null
                                    ? `${finalScore} / ${sub.maxScore}`
                                    : '—'}
                                </td>
                                <td className="px-5 py-3.5 text-right">
                                  {sub ? (
                                    <button
                                      type="button"
                                      onClick={() => openGradingDrawer(sub)}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer"
                                    >
                                      <span>Review & Mark</span>
                                    </button>
                                  ) : (
                                    <span className="text-xs text-slate-400">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Grading Panel */}
                {gradingSubmission && (
                  <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
                    <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
                      <div>
                        <h3 className="font-display font-bold text-lg text-slate-900">
                          {gradingSubmission.studentName}
                        </h3>
                        <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                          Submitted {formatTimestamp(gradingSubmission.submittedAt)} · Auto-score{' '}
                          {gradingSubmission.autoScore} / {gradingSubmission.maxScore}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setGradingSubmission(null)}
                        className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Responses */}
                    <div className="space-y-3">
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Student Responses
                      </div>
                      {Object.keys(gradingSubmission.answers || {}).length === 0 ? (
                        <div className="text-sm text-slate-500">No recorded answers.</div>
                      ) : (
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                          {Object.values(gradingSubmission.answers).map((ans, idx) => {
                            const question = reportLesson?.questions?.find(
                              (q) => q.id === ans.questionId
                            );
                            return (
                              <div key={ans.questionId || idx} className="p-3.5 space-y-1">
                                <div className="flex items-start justify-between gap-3">
                                  <div className="text-xs font-semibold text-slate-800">
                                    {question?.prompt || `Question ${idx + 1}`}
                                  </div>
                                  <span
                                    className={`text-xs font-bold shrink-0 tabular-nums ${
                                      ans.isCorrect === true
                                        ? 'text-emerald-700'
                                        : ans.isCorrect === false
                                        ? 'text-rose-600'
                                        : 'text-slate-500'
                                    }`}
                                  >
                                    {ans.pointsEarned ?? 0} pts
                                  </span>
                                </div>
                                <div className="text-sm text-slate-700">
                                  {formatAnswerValue(ans.answer)}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Score Override & Feedback Form */}
                    <form onSubmit={handleSaveGrade} className="space-y-4 pt-2 border-t border-slate-100">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Final Score (out of {gradingSubmission.maxScore})
                          </label>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={overrideScoreInput}
                            onChange={(e) => setOverrideScoreInput(e.target.value)}
                            className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-400"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Written Feedback
                          </label>
                          <textarea
                            rows={2}
                            value={feedbackInput}
                            onChange={(e) => setFeedbackInput(e.target.value)}
                            placeholder="Share comments or encouragement for this student..."
                            className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-3">
                        <div className="text-xs font-medium text-emerald-700">
                          {gradeStatus}
                        </div>
                        <button
                          type="submit"
                          disabled={isSavingGrade}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{isSavingGrade ? 'Saving...' : 'Save Grade & Return'}</span>
                        </button>
                      </div>
                    </form>
                  </div>
                )}
              </div>
            ) : (
              /* ASSIGNMENTS LIST */
              <>
                {isTeacherOwner && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setIsAssignmentFormOpen((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer"
                    >
                      {isAssignmentFormOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                      <span>{isAssignmentFormOpen ? 'Cancel' : 'Create Assignment'}</span>
                    </button>
                  </div>
                )}

                {isTeacherOwner && isAssignmentFormOpen && (
                  <form
                    onSubmit={handleCreateAssignment}
                    className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
                  >
                    <h3 className="font-display font-bold text-base text-slate-900">
                      New Listening Assignment
                    </h3>

                    {listeningLessons.length === 0 ? (
                      <div className="text-sm text-slate-600">
                        No Listening lessons are available yet. Create one in Listening first.
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">
                              Listening Lesson
                            </label>
                            <select
                              value={asgLessonId}
                              onChange={(e) => handleSelectLessonForAssignment(e.target.value)}
                              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                            >
                              {listeningLessons.map((lesson) => (
                                <option key={lesson.id} value={lesson.id}>
                                  [{lesson.level}] {lesson.title}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">
                              Assignment Title
                            </label>
                            <input
                              type="text"
                              value={asgTitle}
                              onChange={(e) => setAsgTitle(e.target.value)}
                              placeholder="Assignment title"
                              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">
                              Due Date (optional)
                            </label>
                            <input
                              type="date"
                              value={asgDueAt}
                              onChange={(e) => setAsgDueAt(e.target.value)}
                              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">
                              Max Score
                            </label>
                            <input
                              type="number"
                              min="0"
                              value={asgMaxScore}
                              onChange={(e) => setAsgMaxScore(e.target.value)}
                              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-400"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Instructions (optional)
                          </label>
                          <textarea
                            rows={2}
                            value={asgInstructions}
                            onChange={(e) => setAsgInstructions(e.target.value)}
                            placeholder="Any notes or requirements for students..."
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-amber-50/40 hover:border-amber-300 transition-colors cursor-pointer">
                            <input
                              type="checkbox"
                              checked={asgAllowEditAnswers}
                              onChange={(e) => setAsgAllowEditAnswers(e.target.checked)}
                              className="mt-0.5 rounded border-slate-300 text-amber-500 focus:ring-amber-400"
                            />
                            <div className="space-y-0.5">
                              <div className="text-xs font-bold text-slate-900">
                                Allow students to edit answers
                              </div>
                              <div className="text-[11px] text-slate-500">
                                When off, answers lock right after submitting each question.
                              </div>
                            </div>
                          </label>

                          <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-amber-50/40 hover:border-amber-300 transition-colors cursor-pointer">
                            <input
                              type="checkbox"
                              checked={asgAllowRetry}
                              onChange={(e) => setAsgAllowRetry(e.target.checked)}
                              className="mt-0.5 rounded border-slate-300 text-amber-500 focus:ring-amber-400"
                            />
                            <div className="space-y-0.5">
                              <div className="text-xs font-bold text-slate-900">
                                Allow students to retry
                              </div>
                              <div className="text-[11px] text-slate-500">
                                When off, students get one submission attempt.
                              </div>
                            </div>
                          </label>
                        </div>

                        {asgError && (
                          <div className="text-xs font-medium text-rose-600">{asgError}</div>
                        )}

                        <div className="flex justify-end">
                          <button
                            type="submit"
                            disabled={isCreatingAsg}
                            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-xs font-bold transition-colors cursor-pointer"
                          >
                            {isCreatingAsg ? 'Creating...' : 'Assign to Class'}
                          </button>
                        </div>
                      </>
                    )}
                  </form>
                )}

                {assignments.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
                    <ClipboardList className="w-7 h-7 text-slate-300 mx-auto" />
                    <div className="text-sm font-bold text-slate-700">No assignments yet</div>
                    <p className="text-xs text-slate-500">
                      {isTeacherOwner
                        ? 'Assign a Listening lesson so students can complete and submit it here.'
                        : 'No assignments have been posted for this class yet.'}
                    </p>
                  </div>
                ) : (
                  <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
                    {assignments.map((asg) => {
                      const asgSubs = submissions.filter((s) => s.assignmentId === asg.id);
                      const studentSub = !isTeacherOwner
                        ? asgSubs.find((s) => s.studentId === currentUser.id)
                        : undefined;
                      const finalStudentScore = studentSub
                        ? studentSub.teacherScore !== null && studentSub.teacherScore !== undefined
                          ? studentSub.teacherScore
                          : studentSub.autoScore
                        : null;

                      return (
                        <div
                          key={asg.id}
                          className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-amber-50/15 transition-colors"
                        >
                          <div className="space-y-1.5 min-w-0">
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                                <Headphones className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <h3 className="font-display font-bold text-base text-slate-900 truncate">
                                  {asg.title}
                                </h3>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 tabular-nums mt-0.5">
                                  <span className="capitalize">{asg.moduleType}</span>
                                  <span>·</span>
                                  <span>{asg.resourceTitle}</span>
                                  <span>·</span>
                                  <span>{asg.maxScore} pts</span>
                                  {asg.dueAt && (
                                    <>
                                      <span>·</span>
                                      <span className="inline-flex items-center gap-1">
                                        <Calendar className="w-3 h-3" />
                                        Due {formatDateTime(asg.dueAt)}
                                      </span>
                                    </>
                                  )}
                                  <span>·</span>
                                  <span>
                                    {asg.allowEditAnswers === false
                                      ? 'Locked answers'
                                      : 'Editable answers'}
                                  </span>
                                  <span>·</span>
                                  <span>
                                    {asg.allowRetry === false
                                      ? '1 attempt'
                                      : 'Retries allowed'}
                                  </span>
                                </div>
                              </div>
                            </div>
                            {asg.instructions && (
                              <p className="text-sm text-slate-600 max-w-2xl sm:pl-12">
                                {asg.instructions}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                            {isTeacherOwner ? (
                              <>
                                <span className="text-xs font-semibold text-slate-500 tabular-nums">
                                  {asgSubs.length} / {enrollments.length} submitted
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setReportAssignment(asg)}
                                  className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer"
                                >
                                  View Report & Mark
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteAssignment(asg.id)}
                                  className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                  title="Delete assignment"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            ) : (
                              <>
                                {studentSub ? (
                                  <div className="flex items-center gap-2.5">
                                    <div className="text-right">
                                      <div className="text-xs font-bold text-slate-900 tabular-nums">
                                        {finalStudentScore} / {studentSub.maxScore} pts
                                      </div>
                                      <div
                                        className={`text-[11px] font-semibold ${
                                          studentSub.status === 'graded'
                                            ? 'text-emerald-700'
                                            : 'text-amber-700'
                                        }`}
                                      >
                                        {studentSub.status === 'graded' ? 'Graded' : 'Submitted'}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setViewingStudentSub({
                                          assignment: asg,
                                          submission: studentSub,
                                        })
                                      }
                                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors cursor-pointer"
                                    >
                                      <MessageSquare className="w-3.5 h-3.5" />
                                      <span>View Feedback</span>
                                    </button>
                                    {asg.allowRetry !== false ? (
                                      <button
                                        type="button"
                                        onClick={() => onStartAssignment(asg, activeClass.name)}
                                        className="px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                                      >
                                        Retry
                                      </button>
                                    ) : (
                                      <span className="text-xs font-medium text-slate-400">
                                        Completed
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => onStartAssignment(asg, activeClass.name)}
                                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-colors cursor-pointer"
                                  >
                                    Start Assignment
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ROSTER TAB */}
        {activeTab === 'roster' && (
          <div className="space-y-6">
            {/* Join Code Card */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Class Join Code
                </div>
                <div className="font-mono font-extrabold text-2xl text-slate-900 tracking-widest mt-1 tabular-nums">
                  {activeClass.joinCode}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyCode(activeClass.joinCode)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors cursor-pointer"
                >
                  {copiedCode ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
                </button>
                {isTeacherOwner && (
                  <button
                    type="button"
                    disabled={isRegeneratingCode}
                    onClick={handleRegenerateCode}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isRegeneratingCode ? 'animate-spin' : ''}`} />
                    <span>Regenerate</span>
                  </button>
                )}
              </div>
            </div>

            {/* Enrolled Students Table */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
                <h3 className="font-display font-bold text-base text-slate-900">
                  Enrolled Students ({enrollments.length})
                </h3>
                {isTeacherOwner && (
                  <button
                    type="button"
                    onClick={onOpenStudentManagement}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-800 transition-colors cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5 text-amber-600" />
                    <span>Manage Students</span>
                  </button>
                )}
              </div>
              {enrollments.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No students enrolled yet. Share the join code above or add students below.
                </div>
              ) : (
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-bold text-slate-500 uppercase tracking-wider">
                      <th className="px-5 py-3">Name</th>
                      <th className="px-5 py-3">Email</th>
                      <th className="px-5 py-3">Joined</th>
                      {isTeacherOwner && <th className="px-5 py-3 text-right">Remove</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {enrollments.map((enr) => (
                      <tr key={enr.studentId} className="hover:bg-slate-50/60">
                        <td className="px-5 py-3 font-semibold text-slate-900">
                          {enr.studentName}
                        </td>
                        <td className="px-5 py-3 text-slate-600">{enr.studentEmail}</td>
                        <td className="px-5 py-3 text-xs text-slate-500 tabular-nums">
                          {formatDateTime(enr.enrolledAt)}
                        </td>
                        {isTeacherOwner && (
                          <td className="px-5 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => handleRemoveStudent(enr.studentId)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            >
                              <UserMinus className="w-3.5 h-3.5" />
                              <span>Remove</span>
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {/* Teacher Manual Roster Picker */}
            {isTeacherOwner && (
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display font-bold text-base text-slate-900">
                      Add Students to This Class
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Pick from existing student accounts, or click Manage Students to create or delete accounts.
                    </p>
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      placeholder="Search students..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />
                  </div>
                </div>

                {isLoadingDirectory ? (
                  <div className="text-xs text-slate-500">Loading student directory...</div>
                ) : availableStudents.length === 0 ? (
                  <div className="text-sm text-slate-500 py-3">
                    No matching unenrolled students found.
                  </div>
                ) : (
                  <div className="max-h-60 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {availableStudents.map((s) => {
                      const checked = selectedStudentIds.has(s.id);
                      return (
                        <label
                          key={s.id}
                          className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-slate-50 cursor-pointer"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setSelectedStudentIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(s.id)) next.delete(s.id);
                                  else next.add(s.id);
                                  return next;
                                });
                              }}
                              className="rounded border-slate-300 text-amber-500 focus:ring-amber-400"
                            />
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-slate-900 truncate">
                                {s.name}
                              </div>
                              <div className="text-xs text-slate-500 truncate">{s.email}</div>
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs font-medium text-emerald-700">{enrollStatus}</div>
                  <button
                    type="button"
                    disabled={isEnrolling || selectedStudentIds.size === 0}
                    onClick={handleEnrollSelected}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>
                      {isEnrolling
                        ? 'Adding...'
                        : `Add Selected (${selectedStudentIds.size})`}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Student Feedback Modal */}
        {viewingStudentSub && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 space-y-4">
              <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="font-display font-bold text-lg text-slate-900">
                    {viewingStudentSub.assignment.title}
                  </h3>
                  <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    Submitted {formatTimestamp(viewingStudentSub.submission.submittedAt)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingStudentSub(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                  <div className="text-xs text-slate-500">Auto-score</div>
                  <div className="font-display font-bold text-xl text-slate-900 tabular-nums mt-0.5">
                    {viewingStudentSub.submission.autoScore} / {viewingStudentSub.submission.maxScore}
                  </div>
                </div>
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5">
                  <div className="text-xs text-amber-800">Final score</div>
                  <div className="font-display font-bold text-xl text-slate-900 tabular-nums mt-0.5">
                    {viewingStudentSub.submission.teacherScore !== null &&
                    viewingStudentSub.submission.teacherScore !== undefined
                      ? viewingStudentSub.submission.teacherScore
                      : viewingStudentSub.submission.autoScore}{' '}
                    / {viewingStudentSub.submission.maxScore}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Teacher Feedback
                </div>
                <div className="rounded-xl border border-slate-200 p-3.5 text-sm text-slate-700 whitespace-pre-wrap">
                  {viewingStudentSub.submission.feedback ||
                    'No written feedback has been added yet.'}
                </div>
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setViewingStudentSub(null)}
                  className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    );
  }

  // =====================================
  // CLASSES OVERVIEW (/classroom)
  // =====================================
  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
      <div className="bg-gradient-to-br from-amber-50/80 via-white to-teal-50/50 border border-slate-200/90 rounded-3xl p-6 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="hidden sm:flex w-12 h-12 rounded-2xl bg-teal-100 text-teal-800 items-center justify-center shrink-0">
              <GraduationCap className="w-6 h-6" />
            </div>
            <div>
              <h1 className="font-display font-extrabold text-3xl text-slate-900 tracking-tight">
                Classroom
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                {isTeacher
                  ? 'Create classes, manage student accounts across the platform, post announcements, and mark assignments.'
                  : 'View your classes, announcements, and assigned activities.'}
              </p>
              <div className="text-xs font-medium text-slate-500 mt-2 tabular-nums">
                {classes.length} {classes.length === 1 ? 'class' : 'classes'} ·{' '}
                {classes.reduce((sum, c) => sum + (c.assignmentCount ?? 0), 0)} assignments
                {isTeacher &&
                  ` · ${classes.reduce((sum, c) => sum + (c.studentCount ?? 0), 0)} enrollments`}
              </div>
            </div>
          </div>

          {isTeacher && overviewTab === 'classes' && (
            <button
              type="button"
              onClick={() => {
                setCreateClassError(null);
                setIsCreateClassOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-all hover:-translate-y-0.5 shadow-xs cursor-pointer shrink-0 self-start sm:self-center"
            >
              <Plus className="w-4 h-4" />
              <span>Create Class</span>
            </button>
          )}
        </div>

        {isTeacher && (
          <div className="flex items-center gap-6 text-sm border-t border-slate-200/70 pt-4 -mb-1">
            <button
              type="button"
              onClick={() => handleSelectOverviewTab('classes')}
              className={`pb-2 border-b-2 transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                overviewTab === 'classes'
                  ? 'border-amber-600 text-amber-800 font-bold'
                  : 'border-transparent text-slate-600 hover:text-slate-900 font-medium'
              }`}
            >
              <GraduationCap className="w-4 h-4" />
              <span>Classes</span>
              <span className="text-xs text-slate-400 tabular-nums">{classes.length}</span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectOverviewTab('students')}
              className={`pb-2 border-b-2 transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                overviewTab === 'students'
                  ? 'border-amber-600 text-amber-800 font-bold'
                  : 'border-transparent text-slate-600 hover:text-slate-900 font-medium'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Student Accounts</span>
            </button>
          </div>
        )}
      </div>

      {/* Embedded Student Account Manager inside Classroom */}
      {isTeacher && overviewTab === 'students' ? (
        <StudentManagementModal
          embedded
          currentUser={currentUser}
          onStudentsChanged={() => {
            loadDirectoryStudents();
          }}
        />
      ) : (
        <>

      {/* Student Join Code Bar */}
      {!isTeacher && (
        <form
          onSubmit={handleJoinWithCode}
          className="bg-gradient-to-r from-amber-50/75 via-white to-sky-50/50 border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div className="space-y-0.5">
              <div className="text-sm font-bold text-slate-900">Join a Class</div>
              <div className="text-xs text-slate-500">
                Enter the 6-character code shared by your teacher.
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
              placeholder="ABC123"
              maxLength={8}
              className="w-36 px-3.5 py-2 rounded-xl bg-white border border-slate-200 font-mono font-bold text-sm uppercase tracking-wider text-center focus:outline-none focus:ring-2 focus:ring-amber-400"
            />
            <button
              type="submit"
              disabled={isJoiningClass || !joinCodeInput.trim()}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-xs font-bold transition-colors cursor-pointer"
            >
              {isJoiningClass ? 'Joining...' : 'Join Class'}
            </button>
          </div>
        </form>
      )}

      {joinFeedback && (
        <div
          className={`flex items-center gap-2 px-4 py-3 rounded-xl border text-xs font-semibold ${
            joinFeedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {joinFeedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{joinFeedback.text}</span>
        </div>
      )}

      {overviewError && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-sm text-rose-700">
          {overviewError}
        </div>
      )}

      {isLoadingClasses ? (
        <div className="text-sm text-slate-500">Loading classes...</div>
      ) : classes.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-4">
          <GraduationCap className="w-8 h-8 text-slate-300 mx-auto" />
          <div className="space-y-1">
            <div className="font-display font-bold text-lg text-slate-900">
              {isTeacher ? 'No classes yet' : 'Not enrolled in any classes'}
            </div>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              {isTeacher
                ? 'Create your first class to add students, post announcements, and assign Listening lessons.'
                : 'Ask your teacher for a class join code and enter it above.'}
            </p>
          </div>
          {isTeacher && (
            <button
              type="button"
              onClick={() => setIsCreateClassOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Create Class</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {classes.map((cls) => {
            const accent = getClassAccent(cls.id || cls.name);
            return (
              <div
                key={cls.id}
                className={`group bg-white border border-slate-200 ${accent.hoverBorder} rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-5 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 font-display font-bold text-sm ${accent.well}`}>
                        {cls.name.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() =>
                            onNavigate({ kind: 'classroom-detail', classId: cls.id })
                          }
                          className={`text-left font-display font-bold text-lg text-slate-900 ${accent.titleHover} transition-colors cursor-pointer leading-snug`}
                        >
                          {cls.name}
                        </button>
                        <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                          {cls.level ? `${cls.level} · ` : ''}
                          {cls.studentCount ?? 0} students · {cls.assignmentCount ?? 0} assignments
                        </div>
                      </div>
                    </div>
                    {isTeacher && (
                      <button
                        type="button"
                        onClick={() =>
                          setDeletingClassId(deletingClassId === cls.id ? null : cls.id)
                        }
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer shrink-0"
                        title="Delete class"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {cls.description && (
                    <p className="text-sm text-slate-600 line-clamp-2">{cls.description}</p>
                  )}
                </div>

                {deletingClassId === cls.id ? (
                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                    <span className="text-xs font-semibold text-rose-700">Delete class?</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDeletingClassId(null)}
                        className="px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteClass(cls.id)}
                        className="px-2.5 py-1 rounded-lg text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100">
                    <span className="font-mono text-xs font-bold text-slate-500 tracking-wider tabular-nums">
                      Code {cls.joinCode}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate({ kind: 'classroom-detail', classId: cls.id })
                      }
                      className="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer"
                    >
                      Open Class
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create Class Modal */}
      {isCreateClassOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateClass}
            className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-lg text-slate-900">
                Create a Class
              </h2>
              <button
                type="button"
                onClick={() => setIsCreateClassOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Class Name
                </label>
                <input
                  type="text"
                  value={newClassName}
                  onChange={(e) => setNewClassName(e.target.value)}
                  placeholder="e.g. IELTS Listening B2 — Evening"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Level
                </label>
                <select
                  value={newClassLevel}
                  onChange={(e) => setNewClassLevel(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                >
                  {['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'Mixed'].map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Description (optional)
                </label>
                <textarea
                  rows={2}
                  value={newClassDesc}
                  onChange={(e) => setNewClassDesc(e.target.value)}
                  placeholder="Schedule, goals, or syllabus note..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
              </div>
            </div>

            {createClassError && (
              <div className="text-xs font-medium text-rose-600">{createClassError}</div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsCreateClassOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isCreatingClass}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {isCreatingClass ? 'Creating...' : 'Create Class'}
              </button>
            </div>
          </form>
        </div>
      )}
        </>
      )}
    </main>
  );
};
