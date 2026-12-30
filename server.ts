import express, { Request, Response } from 'express';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { INITIAL_LESSONS } from './src/data/mockLessons.ts';
import {
  calculateTotalMaxPoints,
  getQuestionMaxPoints,
  normalizeQuestionPoints,
} from './src/utils/scoring.ts';
import {
  initDatabase,
  getDatabaseStatus,
  getActivePool,
  findTeacher,
  getTeacherById,
  addTeacher,
  updateTeacher,
  deleteTeacher,
  getAllTeachers,
  getAllLessons,
  getLessonById,
  saveLesson,
  deleteLesson,
  setLessonPublishStatus,
  getAllReports,
  saveSessionReport,
  deleteSessionReport,
  TeacherRecord,
  StudentRecord,
  findStudent,
  getStudentById,
  addStudent,
  updateStudent,
  getAllStudents,
  deleteStudent,
  getStudentLessons,
  saveStudentLesson,
  deleteStudentLesson,
  getStudentSavedVocab,
  saveStudentSavedVocabWord,
  deleteStudentSavedVocabWord,
  loadPersistedLiveSessionsFromDb,
  upsertLiveSessionInDb,
  markLiveSessionEndedInDb,
  syncStudentSavedVocab,
  generateClassJoinCode,
  getClassesForTeacher,
  getClassesForStudent,
  getClassById,
  getClassByJoinCode,
  createClassRecord,
  updateClassJoinCode,
  deleteClassRecord,
  getClassEnrollments,
  enrollStudentInClass,
  unenrollStudentFromClass,
  getClassAnnouncements,
  createClassAnnouncement,
  deleteClassAnnouncement,
  getClassAssignments,
  getAssignmentById,
  createClassAssignment,
  deleteClassAssignment,
  getSubmissionsForClass,
  getSubmissionsForAssignment,
  getSubmissionById,
  upsertAssignmentSubmission,
  gradeAssignmentSubmission,
} from './server/db.ts';
import {
  exportDatabaseSnapshot,
  migratePostgresToTarget,
  validateTargetUrl,
} from './server/migrate-core.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;

app.use(express.json({ limit: '25mb' }));

// Ensure database directory exists
const DATA_DIR = path.resolve(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const LESSONS_FILE = path.join(DATA_DIR, 'db-lessons.json');
const REPORTS_FILE = path.join(DATA_DIR, 'db-session-reports.json');
const LIVE_SESSIONS_FILE = path.join(DATA_DIR, 'db-live-sessions.json');

// Lazy server-side GoogleGenAI initializer (reads key exclusively from server env)
function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const err: any = new Error(
      'GEMINI_API_KEY is not configured in server environment secrets. Add it in Settings > Secrets (or your hosting environment variables).'
    );
    err.status = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseGeminiJson<T>(rawText: string | undefined, fallback: T): T {
  if (!rawText) return fallback;
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return fallback;
  return JSON.parse(cleaned) as T;
}

function formatGeminiError(err: any, fallbackMessage: string): { status: number; message: string } {
  const rawMessage = String(err?.message || '');
  const numericStatus = Number(err?.status || err?.statusCode || 0);

  if (numericStatus === 503 && /not configured/i.test(rawMessage)) {
    return { status: 503, message: rawMessage || fallbackMessage };
  }
  if (numericStatus === 503 || /UNAVAILABLE|high demand|overloaded/i.test(rawMessage)) {
    return {
      status: 503,
      message: 'Gemini AI is temporarily experiencing high demand. Please try again in a few seconds.',
    };
  }
  if (
    numericStatus === 400 ||
    numericStatus === 403 ||
    /API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(rawMessage)
  ) {
    if (/PERMISSION_DENIED/i.test(rawMessage) && !/API_KEY|api key/i.test(rawMessage)) {
      return {
        status: 403,
        message:
          'Unable to access this YouTube video for transcription (it may be private, age-restricted, or disabled for external access), or your Gemini API key lacks permission.',
      };
    }
    return {
      status: numericStatus === 403 ? 403 : 400,
      message:
        'Gemini API key is invalid or lacks permission. Please verify GEMINI_API_KEY in Settings > Secrets (or your hosting environment variables).',
    };
  }
  if (numericStatus === 404 || /NOT_FOUND|is not found for API version/i.test(rawMessage)) {
    return {
      status: 404,
      message: 'The configured Gemini model could not be found or is unavailable.',
    };
  }
  if (numericStatus === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(rawMessage)) {
    return {
      status: 429,
      message:
        'Gemini API quota or rate limit was exceeded. Please try again shortly or check your API billing/quota in Settings > Secrets.',
    };
  }
  return {
    status: numericStatus >= 400 && numericStatus < 600 ? numericStatus : 500,
    message: rawMessage || fallbackMessage,
  };
}

// In-memory store for synchronized live classroom sessions
interface LiveStudent {
  id: string;
  name: string;
  isBot?: boolean;
  score: number;
  answers: Record<string, any>; // questionId -> answer
  joinedAt: number;
}

interface LiveSession {
  pin: string;
  lessonId: string;
  teacherId: string;
  teacherName: string;
  currentTime: number;
  isPlaying: boolean;
  playbackSpeed: number;
  currentQuestionId: string | null;
  revealedFeedbackForQuestionId: string | null;
  revealedKeyQuestionIds?: string[];
  activeVocabWord: any | null;
  activeStudentResponse: any | null;
  allowEditAnswer?: boolean;
  allowStudentCaptions?: boolean;
  allowStudentVideo?: boolean;
  autoPauseAtCheckpoints?: boolean;
  isCompleted: boolean;
  students: Record<string, LiveStudent>;
  lastUpdated: number;
  createdAt: number;
}

const liveSessions: Record<string, LiveSession> = {};
// Track ended sessions so students cannot join and active viewers are told the session ended
const endedSessionPins: Record<string, number> = {};

// Hydrate active and ended live sessions from disk so refreshes/restarts never end a teacher's live lesson
try {
  if (fs.existsSync(LIVE_SESSIONS_FILE)) {
    const raw = fs.readFileSync(LIVE_SESSIONS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (parsed?.liveSessions && typeof parsed.liveSessions === 'object') {
      Object.assign(liveSessions, parsed.liveSessions);
    }
    if (parsed?.endedSessionPins && typeof parsed.endedSessionPins === 'object') {
      Object.assign(endedSessionPins, parsed.endedSessionPins);
    }
  }
} catch (e) {
  console.warn('Could not load persisted live sessions:', e);
}

const liveSyncTimers: Record<string, ReturnType<typeof setTimeout>> = {};

function persistLiveSessions() {
  try {
    fs.writeFileSync(
      LIVE_SESSIONS_FILE,
      JSON.stringify({ liveSessions, endedSessionPins }, null, 2),
      'utf-8'
    );
  } catch (e) {
    console.warn('Could not persist live sessions to disk:', e);
  }
}

function persistLiveSession(pin: string, options: { immediate?: boolean } = {}) {
  const { immediate = true } = options;
  persistLiveSessions();

  const session = liveSessions[pin];
  if (!session) return;

  if (immediate) {
    if (liveSyncTimers[pin]) {
      clearTimeout(liveSyncTimers[pin]);
      delete liveSyncTimers[pin];
    }
    void upsertLiveSessionInDb(session);
    return;
  }

  // Throttle frequent playback time ticks so free-tier Postgres stays responsive
  if (liveSyncTimers[pin]) return;
  liveSyncTimers[pin] = setTimeout(() => {
    delete liveSyncTimers[pin];
    const latest = liveSessions[pin];
    if (latest && !latest.isCompleted) {
      void upsertLiveSessionInDb(latest);
    }
  }, 3000);
}

// Helper to extract authenticated teacher / admin identity from headers or body
function getRequester(req: Request) {
  const role = (req.headers['x-user-role'] || req.headers['role'] || req.body?.userRole || '').toString().toLowerCase();
  const userId = (req.headers['x-user-id'] || req.headers['x-teacher-id'] || req.body?.userId || req.body?.teacherId || '').toString();
  const userEmail = (req.headers['x-user-email'] || req.headers['x-teacher-email'] || req.body?.userEmail || req.body?.teacherEmail || '').toString().toLowerCase();
  const userName = (req.headers['x-user-name'] || req.headers['x-teacher-name'] || req.body?.userName || req.body?.teacherName || '').toString();
  const isAdminHeader = (req.headers['x-is-admin'] || req.headers['x-user-is-admin'] || '').toString().toLowerCase() === 'true';

  const isChuck = userEmail === 'chuckacr1501@gmail.com' || userId === 'teacher-chuck';
  const isAdmin = isChuck || isAdminHeader;

  return {
    role,
    userId,
    userEmail,
    userName,
    isAdmin,
  };
}

// Verify caller is an existing teacher or admin in database (blocks students and unauthenticated guests)
async function verifyTeacherOrAdminRequester(req: Request): Promise<TeacherRecord | null> {
  const { role, userId, userEmail } = getRequester(req);
  if (role !== 'teacher' && role !== 'admin') {
    return null;
  }

  let teacher: TeacherRecord | null = null;
  if (userId) {
    teacher = await getTeacherById(userId);
  }
  if (!teacher && userEmail) {
    teacher = await findTeacher(userEmail);
  }
  return teacher;
}

// Strict Admin verification requiring an existing Admin in DB AND valid current admin password
async function verifyAdminWithPassword(req: Request): Promise<TeacherRecord | null> {
  const teacher = await verifyTeacherOrAdminRequester(req);
  if (!teacher) return null;
  const isAdminAccount = Boolean(
    teacher.isAdmin || teacher.email.toLowerCase() === 'chuckacr1501@gmail.com' || teacher.id === 'teacher-chuck'
  );
  if (!isAdminAccount) return null;

  const suppliedPassword = typeof req.body?.adminPassword === 'string' ? req.body.adminPassword : '';
  if (!suppliedPassword || suppliedPassword !== teacher.password) {
    return null;
  }
  return teacher;
}

// Teacher Login API (Backed by PostgreSQL / DB)
app.post('/api/auth/teacher-login', async (req: Request, res: Response) => {
  const username = req.body.username || req.body.email;
  const password = req.body.password;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username/Email and password required' });
  }

  const found = await findTeacher(username);

  if (!found || found.password !== password) {
    return res.status(401).json({ error: 'Invalid teacher account name or password.' });
  }

  const isChuck = found.email.toLowerCase() === 'chuckacr1501@gmail.com';
  const isAdmin = isChuck ? true : !!found.isAdmin;

  res.json({
    success: true,
    user: {
      id: found.id,
      name: found.name,
      email: found.email,
      role: 'teacher',
      isAdmin,
    },
  });
});

// Helper to check if a verified DB teacher record holds administrator privileges
function isAdminTeacherRecord(teacher: TeacherRecord | null | undefined): boolean {
  if (!teacher) return false;
  return Boolean(
    teacher.isAdmin ||
      teacher.email.toLowerCase() === 'chuckacr1501@gmail.com' ||
      teacher.id === 'teacher-chuck'
  );
}

// Strict Admin verification requiring an existing Admin record in DB
async function verifyAdminRequester(req: Request): Promise<TeacherRecord | null> {
  const teacher = await verifyTeacherOrAdminRequester(req);
  if (!isAdminTeacherRecord(teacher)) return null;
  return teacher;
}

// Admin: Get all registered teachers (includes passwords only if caller is a verified Admin)
app.get('/api/auth/teachers', async (req: Request, res: Response) => {
  try {
    const admin = await verifyAdminRequester(req);
    const teachers = await getAllTeachers();

    if (admin) {
      return res.json({ teachers, isCallerAdmin: true });
    }

    res.json({
      teachers: teachers.map((t) => ({
        id: t.id,
        name: t.name,
        email: t.email,
        isAdmin: t.isAdmin,
      })),
      isCallerAdmin: false,
    });
  } catch (e) {
    console.error('[API] Error fetching teachers:', e);
    res.status(500).json({ error: 'Failed to retrieve teachers' });
  }
});

// Admin: Authorize / create a new teacher account
app.post('/api/auth/add-teacher', async (req: Request, res: Response) => {
  const admin = await verifyAdminRequester(req);
  if (!admin) {
    return res.status(403).json({
      error: 'Permission denied: Only administrators can create teacher accounts.',
    });
  }

  const { name, email, password, isAdmin } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Name, email, and password required' });
  }

  const isChuck = email.trim().toLowerCase() === 'chuckacr1501@gmail.com';
  const id = `teacher-${Date.now()}`;
  const newTeacher: TeacherRecord = {
    id,
    name: name.trim(),
    email: email.trim(),
    password: password.trim(),
    isAdmin: isChuck ? true : Boolean(isAdmin),
  };

  await addTeacher(newTeacher);

  res.json({
    success: true,
    teacher: newTeacher,
  });
});

// Admin: Edit teacher account details (name, email, password, role)
app.put('/api/auth/teachers/:id', async (req: Request, res: Response) => {
  const admin = await verifyAdminRequester(req);
  if (!admin) {
    return res.status(403).json({
      error: 'Teachers cannot edit information of admins and other teachers. Administrator permission is required.',
    });
  }

  const { id } = req.params;
  const { name, email, password, isAdmin } = req.body;

  const existing = await getTeacherById(id);
  if (!existing) {
    return res.status(404).json({ error: 'Teacher account not found.' });
  }

  const isChuck = (email || existing.email).toLowerCase() === 'chuckacr1501@gmail.com' || existing.id === 'teacher-chuck';

  const updated = await updateTeacher(id, {
    name: name?.trim(),
    email: email?.trim(),
    password: password?.trim(),
    isAdmin: isChuck ? true : isAdmin !== undefined ? Boolean(isAdmin) : existing.isAdmin,
  });

  res.json({ success: true, teacher: updated });
});

// Admin: Delete a teacher account
app.delete('/api/auth/teachers/:id', async (req: Request, res: Response) => {
  const admin = await verifyAdminRequester(req);
  if (!admin) {
    return res.status(403).json({
      error: 'Permission denied: Only administrators can delete teacher accounts.',
    });
  }

  const { id } = req.params;
  const existing = await getTeacherById(id);
  if (!existing) {
    return res.status(404).json({ error: 'Teacher account not found.' });
  }

  if (existing.email.toLowerCase() === 'chuckacr1501@gmail.com' || existing.id === 'teacher-chuck') {
    return res.status(403).json({
      error: 'Cannot delete the primary administrator account (chuckacr1501@gmail.com).',
    });
  }

  await deleteTeacher(id);
  res.json({ success: true, id });
});

// Public student registration is disabled (student accounts are managed by teachers)
app.post('/api/auth/student-register', async (_req: Request, res: Response) => {
  return res.status(403).json({
    error: 'Student self-registration is disabled. Student accounts must be created by an authorized teacher.',
  });
});

// Teacher / Admin: Get registered student accounts
// - If caller is verified Admin: gets all students across all classes
// - If caller is verified Teacher: gets only students assigned to their class
app.get('/api/teacher/students', async (req: Request, res: Response) => {
  try {
    const teacher = await verifyTeacherOrAdminRequester(req);
    if (!teacher) {
      return res.status(403).json({ error: 'Teacher or administrator access required.' });
    }
    const callerIsAdmin = isAdminTeacherRecord(teacher);
    const students = callerIsAdmin
      ? await getAllStudents()
      : await getAllStudents(teacher.id);

    res.json({
      students,
      isCallerAdmin: callerIsAdmin,
      callerTeacherId: teacher.id,
    });
  } catch (e) {
    console.error('[API] Error fetching student accounts:', e);
    res.status(500).json({ error: 'Failed to retrieve students' });
  }
});

// Teacher / Admin: Create a new student account (automatically assigned to teacher's class)
app.post('/api/teacher/students', async (req: Request, res: Response) => {
  const teacher = await verifyTeacherOrAdminRequester(req);
  if (!teacher) {
    return res.status(403).json({ error: 'Only teachers or administrators can create student accounts.' });
  }
  const callerIsAdmin = isAdminTeacherRecord(teacher);

  const { name, email, password, teacherId, teacherName, className } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Name, email/username, and password required' });
  }

  // If admin specified a specific teacher, use it; otherwise assign to the logged-in teacher
  const assignedTeacherId = (callerIsAdmin && teacherId) ? teacherId : teacher.id;
  const assignedTeacherName = (callerIsAdmin && teacherName) ? teacherName : teacher.name;
  const assignedClassName = className || `${assignedTeacherName}'s Class`;

  const existing = await findStudent(email);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email or username already exists.' });
  }

  const newStudent: StudentRecord = {
    id: `student-${Date.now()}`,
    name: name.trim(),
    email: email.trim(),
    password: password.trim(),
    teacherId: assignedTeacherId,
    teacherName: assignedTeacherName,
    className: assignedClassName,
    createdAt: new Date().toISOString(),
  };

  await addStudent(newStudent);

  res.json({
    success: true,
    student: newStudent,
  });
});

// Teacher / Admin: Edit student username, display name, password
// - Teacher can ONLY edit students in their class
// - Admin can edit any student
app.put('/api/teacher/students/:id', async (req: Request, res: Response) => {
  const teacher = await verifyTeacherOrAdminRequester(req);
  if (!teacher) {
    return res.status(403).json({ error: 'Only teachers or administrators can edit student accounts.' });
  }
  const callerIsAdmin = isAdminTeacherRecord(teacher);

  const { id } = req.params;
  const { name, email, password, teacherId, teacherName, className } = req.body;
  if (!id) {
    return res.status(400).json({ error: 'Student ID required' });
  }

  const existing = await getStudentById(id);
  if (!existing) {
    return res.status(404).json({ error: 'Student account not found.' });
  }

  // Only the teacher of that class or an administrator can edit this student account
  const isClassTeacher = existing.teacherId === teacher.id;
  const isEmailMatch = existing.teacherId === teacher.email.toLowerCase();

  if (!callerIsAdmin && !isClassTeacher && !isEmailMatch) {
    return res.status(403).json({
      error: 'Permission denied: Only the teacher of this class or an administrator can edit this student account.',
    });
  }

  if (email && email.trim().toLowerCase() !== existing.email.toLowerCase()) {
    const collision = await findStudent(email.trim());
    if (collision && collision.id !== id) {
      return res.status(409).json({ error: 'An account with this email or username already exists.' });
    }
  }

  const updated = await updateStudent(id, {
    name: name?.trim(),
    email: email?.trim(),
    password: password?.trim(),
    teacherId: callerIsAdmin && teacherId ? teacherId : existing.teacherId,
    teacherName: callerIsAdmin && teacherName ? teacherName : existing.teacherName,
    className: callerIsAdmin && className ? className : existing.className,
  });

  res.json({ success: true, student: updated });
});

// Teacher / Admin: Delete a student account
// - Teacher can ONLY delete students in their class
// - Admin can delete any student
app.delete('/api/teacher/students/:id', async (req: Request, res: Response) => {
  const teacher = await verifyTeacherOrAdminRequester(req);
  if (!teacher) {
    return res.status(403).json({ error: 'Only teachers or administrators can delete student accounts.' });
  }
  const callerIsAdmin = isAdminTeacherRecord(teacher);

  const { id } = req.params;
  if (!id) {
    return res.status(400).json({ error: 'Student ID required' });
  }

  const existing = await getStudentById(id);
  if (!existing) {
    return res.status(404).json({ error: 'Student account not found' });
  }

  const isClassTeacher = existing.teacherId === teacher.id;
  const isEmailMatch = existing.teacherId === teacher.email.toLowerCase();

  if (!callerIsAdmin && !isClassTeacher && !isEmailMatch) {
    return res.status(403).json({
      error: 'Permission denied: Only the teacher of this class or an administrator can delete this student account.',
    });
  }

  try {
    await deleteStudent(id);
    res.json({ success: true, id });
  } catch (e) {
    console.error('[API] Error deleting student account:', e);
    res.status(500).json({ error: 'Failed to delete student account' });
  }
});

// Student Login API (Backed by PostgreSQL / DB)
app.post('/api/auth/student-login', async (req: Request, res: Response) => {
  const username = req.body.username || req.body.email;
  const password = req.body.password;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username/Email and password required' });
  }

  const found = await findStudent(username);
  if (!found || found.password !== password) {
    return res.status(401).json({ error: 'Invalid student username/email or password.' });
  }

  res.json({
    success: true,
    user: {
      id: found.id,
      name: found.name,
      email: found.email,
      role: 'student',
    },
  });
});

// Student Private Lessons API (Private to each student, not shared with others)
app.get('/api/student-lessons', async (req: Request, res: Response) => {
  const studentId = (req.headers['x-student-id'] || req.query.studentId) as string;
  if (!studentId) {
    return res.json({ lessons: [] });
  }

  try {
    const lessons = await getStudentLessons(studentId);
    const normalized = lessons.map((l: any) => ({
      ...l,
      questions: Array.isArray(l.questions)
        ? l.questions.map((q: any) => normalizeQuestionPoints(q))
        : [],
    }));
    res.json({ lessons: normalized });
  } catch (e) {
    console.error('[API] Error getting student lessons:', e);
    res.status(500).json({ error: 'Failed to retrieve student lessons' });
  }
});

app.post('/api/student-lessons', async (req: Request, res: Response) => {
  const studentId = (req.headers['x-student-id'] || req.body.studentId) as string;
  const lesson = req.body.lesson || req.body;
  if (!studentId || !lesson || !lesson.id) {
    return res.status(400).json({ error: 'Student ID and valid lesson required' });
  }

  if (Array.isArray(lesson.questions)) {
    lesson.questions = lesson.questions.map((q: any) => normalizeQuestionPoints(q));
  }

  try {
    const saved = await saveStudentLesson(studentId, lesson);
    res.json({ success: true, lesson: saved });
  } catch (e) {
    console.error('[API] Error saving student private lesson:', e);
    res.status(500).json({ error: 'Failed to save student lesson' });
  }
});

app.delete('/api/student-lessons/:id', async (req: Request, res: Response) => {
  const studentId = (req.headers['x-student-id'] || req.query.studentId) as string;
  const { id } = req.params;
  if (!studentId) {
    return res.status(400).json({ error: 'Student ID required' });
  }

  try {
    await deleteStudentLesson(studentId, id);
    res.json({ success: true, id });
  } catch (e) {
    console.error('[API] Error deleting student lesson:', e);
    res.status(500).json({ error: 'Failed to delete student lesson' });
  }
});

// Helper functions for database persistence and session reports
let sessionReports: any[] = [];
try {
  if (fs.existsSync(REPORTS_FILE)) {
    const raw = fs.readFileSync(REPORTS_FILE, 'utf-8');
    sessionReports = JSON.parse(raw);
  }
} catch (e) {
  console.warn('Could not read REPORTS_FILE, initializing empty/seed:', e);
}

// Seed initial session report if empty
if (!sessionReports || sessionReports.length === 0) {
  sessionReports = [
    {
      sessionId: 'sess-live-918234',
      pin: '918234',
      lessonId: 'lesson-curiosity-science',
      lessonTitle: 'Curiosity: The Science of Learning',
      teacherId: 'teacher-chuck',
      teacherName: 'Chuck',
      mode: 'live',
      createdAt: Date.now() - 86400000 * 2,
      endedAt: Date.now() - 86400000 * 2 + 1800000,
      totalStudents: 4,
      averageScore: 88,
      students: [
        {
          id: 'stu-alex',
          name: 'Alex Johnson',
          score: 30,
          maxScore: 30,
          percentage: 100,
          answers: { 'q1': { answer: 'a', isCorrect: true, points: 10 }, 'q2': { answer: 'true', isCorrect: true, points: 10 }, 'q3': { answer: 'hippocampus', isCorrect: true, points: 10 } },
          isBot: true,
          completedAt: new Date(Date.now() - 86400000 * 2 + 1500000).toLocaleString(),
        },
        {
          id: 'stu-maya',
          name: 'Maya Lin',
          score: 25,
          maxScore: 30,
          percentage: 83,
          answers: { 'q1': { answer: 'a', isCorrect: true, points: 10 }, 'q2': { answer: 'true', isCorrect: true, points: 10 }, 'q3': { answer: 'dopamine', isCorrect: false, points: 0 } },
          isBot: true,
          completedAt: new Date(Date.now() - 86400000 * 2 + 1600000).toLocaleString(),
        },
        {
          id: 'stu-liam',
          name: 'Liam Davies',
          score: 20,
          maxScore: 30,
          percentage: 67,
          answers: { 'q1': { answer: 'b', isCorrect: false, points: 0 }, 'q2': { answer: 'true', isCorrect: true, points: 10 }, 'q3': { answer: 'hippocampus', isCorrect: true, points: 10 } },
          isBot: true,
          completedAt: new Date(Date.now() - 86400000 * 2 + 1700000).toLocaleString(),
        },
        {
          id: 'stu-chloe',
          name: 'Chloe Dubois',
          score: 30,
          maxScore: 30,
          percentage: 100,
          answers: { 'q1': { answer: 'a', isCorrect: true, points: 10 }, 'q2': { answer: 'true', isCorrect: true, points: 10 }, 'q3': { answer: 'hippocampus', isCorrect: true, points: 10 } },
          isBot: true,
          completedAt: new Date(Date.now() - 86400000 * 2 + 1800000).toLocaleString(),
        },
      ],
      questionStats: {
        'q1': { questionId: 'q1', prompt: 'According to cognitive psychology, what causes curiosity?', type: 'multiple_choice', totalAnswered: 4, correctCount: 3, accuracy: 75 },
        'q2': { questionId: 'q2', prompt: 'Satisfying curiosity activates the dopamine reward pathway.', type: 'true_false', totalAnswered: 4, correctCount: 4, accuracy: 100 },
        'q3': { questionId: 'q3', prompt: 'Which part of the brain is primed when curiosity is activated?', type: 'close_ended', totalAnswered: 4, correctCount: 3, accuracy: 75 },
      },
    },
  ];
  try {
    fs.writeFileSync(REPORTS_FILE, JSON.stringify(sessionReports, null, 2), 'utf-8');
  } catch (e) {}
}

async function archiveLiveSession(session: LiveSession) {
  const lesson = await getLessonById(session.lessonId);
  const questions: any[] = lesson?.questions || [];
  const maxPossiblePoints = calculateTotalMaxPoints(questions);

  const studentsList = Object.values(session.students);
  const questionStats: Record<string, any> = {};

  questions.forEach((q: any) => {
    let totalAnswered = 0;
    let correctCount = 0;
    studentsList.forEach((stu) => {
      const stuAns = stu.answers[q.id];
      if (stuAns) {
        totalAnswered++;
        if (stuAns.isCorrect) correctCount++;
      }
    });
    questionStats[q.id] = {
      questionId: q.id,
      prompt: q.prompt,
      type: q.type,
      totalAnswered,
      correctCount,
      accuracy: totalAnswered > 0 ? Math.round((correctCount / totalAnswered) * 100) : 0,
    };
  });

  const studentsFormatted = studentsList.map((stu) => {
    const stuScore = stu.score || 0;
    const percentage = maxPossiblePoints > 0 ? Math.round((stuScore / maxPossiblePoints) * 100) : 100;
    return {
      id: stu.id,
      name: stu.name,
      score: stuScore,
      maxScore: maxPossiblePoints,
      percentage,
      answers: stu.answers,
      isBot: stu.isBot || false,
      joinedAt: stu.joinedAt,
      completedAt: new Date().toLocaleString(),
    };
  });

  const avgScore =
    studentsFormatted.length > 0
      ? Math.round(studentsFormatted.reduce((acc, s) => acc + s.percentage, 0) / studentsFormatted.length)
      : 0;

  const report = {
    sessionId: `live-sess-${session.pin}-${Date.now()}`,
    pin: session.pin,
    lessonId: session.lessonId,
    lessonTitle: lesson ? lesson.title : 'Live Listening Lesson',
    teacherId: session.teacherId,
    teacherName: session.teacherName || 'Teacher',
    mode: 'live',
    createdAt: session.createdAt || Date.now() - 900000,
    endedAt: Date.now(),
    totalStudents: studentsFormatted.length,
    averageScore: avgScore,
    students: studentsFormatted,
    questionStats,
  };

  await saveSessionReport(report);

  const endedAt = Date.now();
  endedSessionPins[session.pin] = endedAt;
  if (liveSyncTimers[session.pin]) {
    clearTimeout(liveSyncTimers[session.pin]);
    delete liveSyncTimers[session.pin];
  }
  delete liveSessions[session.pin];
  persistLiveSessions();
  await markLiveSessionEndedInDb(session.pin, session.lessonId, session.teacherId, endedAt);

  return report;
}

// REST API for Live Sessions
app.post('/api/live/create', async (req: Request, res: Response) => {
  const { lessonId, teacherId = 'teacher-chuck', teacherName = 'Chuck' } = req.body;

  // Auto-end and archive any active sessions previously hosted by this teacher
  for (const oldPin of Object.keys(liveSessions)) {
    const s = liveSessions[oldPin];
    if (s && s.teacherId === teacherId) {
      await archiveLiveSession(s);
    }
  }

  // Generate a friendly 6-digit pin
  const pin = Math.floor(100000 + Math.random() * 900000).toString();

  liveSessions[pin] = {
    pin,
    lessonId,
    teacherId,
    teacherName,
    currentTime: 0,
    isPlaying: false,
    playbackSpeed: 1,
    currentQuestionId: null,
    revealedFeedbackForQuestionId: null,
    revealedKeyQuestionIds: [],
    activeVocabWord: null,
    activeStudentResponse: null,
    allowEditAnswer: false,
    allowStudentCaptions: false,
    allowStudentVideo: false,
    autoPauseAtCheckpoints: true,
    isCompleted: false,
    students: {},
    lastUpdated: Date.now(),
    createdAt: Date.now(),
  };

  persistLiveSession(pin, { immediate: true });

  res.json({ success: true, session: liveSessions[pin] });
});

// Get the currently active live session hosted by a specific teacher (used to resume after refresh/tab switch)
app.get('/api/live/active-teacher', (req: Request, res: Response) => {
  const teacherId = (
    req.query.teacherId ||
    req.headers['x-teacher-id'] ||
    req.headers['x-user-id'] ||
    ''
  )
    .toString()
    .trim();

  if (!teacherId) {
    return res.status(400).json({ error: 'teacherId is required' });
  }

  const active = Object.values(liveSessions)
    .filter((s) => s && !s.isCompleted && s.teacherId === teacherId)
    .sort((a, b) => (b.lastUpdated || b.createdAt || 0) - (a.lastUpdated || a.createdAt || 0));

  res.json({ session: active[0] || null });
});

// Explicit endpoint to end live session and archive its report
app.post('/api/live/end', async (req: Request, res: Response) => {
  const { pin } = req.body;
  if (!pin) {
    return res.status(400).json({ error: 'Session PIN is required' });
  }

  const session = liveSessions[pin];
  if (!session) {
    if (endedSessionPins[pin]) {
      return res.json({ success: true, message: 'Session was already ended', isEnded: true });
    }
    return res.status(404).json({ error: 'Active session not found' });
  }

  const report = await archiveLiveSession(session);
  res.json({ success: true, report, message: 'Session ended and archived successfully' });
});

app.get('/api/live/session/:pin', (req: Request, res: Response) => {
  const { pin } = req.params;
  if (endedSessionPins[pin]) {
    return res.status(410).json({ error: 'This live session has ended by the teacher.', isEnded: true });
  }
  const session = liveSessions[pin];
  if (!session) {
    return res.status(404).json({ error: 'Session not found or has expired' });
  }
  res.json({ session });
});

app.post('/api/live/join', (req: Request, res: Response) => {
  const { pin, studentId, studentName } = req.body;
  if (endedSessionPins[pin]) {
    return res.status(400).json({ error: 'This session has already ended by the teacher. Students can no longer join.' });
  }
  const session = liveSessions[pin];
  if (!session) {
    return res.status(404).json({ error: 'Invalid room PIN. Please check the code with your teacher.' });
  }

  const id = studentId || `stu-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
  session.students[id] = {
    id,
    name: studentName || 'Student',
    score: 0,
    answers: {},
    joinedAt: Date.now(),
  };
  session.lastUpdated = Date.now();
  persistLiveSession(pin, { immediate: true });

  res.json({ success: true, studentId: id, session });
});

// Update live session state (supported via /api/live/update-state and /api/live/update alias)
const handleUpdateSessionState = (req: Request, res: Response) => {
  const { pin, currentTime, isPlaying, playbackSpeed, currentQuestionId, isCompleted, activeVocabWord, activeStudentResponse, allowEditAnswer, allowStudentCaptions, allowStudentVideo, autoPauseAtCheckpoints, revealedKeyQuestionIds } = req.body;
  const session = liveSessions[pin];
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  let hasImportantChange = false;
  if (currentTime !== undefined) session.currentTime = currentTime;
  if (isPlaying !== undefined) { session.isPlaying = isPlaying; hasImportantChange = true; }
  if (playbackSpeed !== undefined) { session.playbackSpeed = playbackSpeed; hasImportantChange = true; }
  if (currentQuestionId !== undefined) { session.currentQuestionId = currentQuestionId; hasImportantChange = true; }
  if (isCompleted !== undefined) { session.isCompleted = isCompleted; hasImportantChange = true; }
  if (allowEditAnswer !== undefined) { session.allowEditAnswer = Boolean(allowEditAnswer); hasImportantChange = true; }
  if (allowStudentCaptions !== undefined) { session.allowStudentCaptions = Boolean(allowStudentCaptions); hasImportantChange = true; }
  if (allowStudentVideo !== undefined) { session.allowStudentVideo = Boolean(allowStudentVideo); hasImportantChange = true; }
  if (autoPauseAtCheckpoints !== undefined) { session.autoPauseAtCheckpoints = Boolean(autoPauseAtCheckpoints); hasImportantChange = true; }
  if (Array.isArray(revealedKeyQuestionIds)) {
    session.revealedKeyQuestionIds = revealedKeyQuestionIds.filter((id) => typeof id === 'string');
    hasImportantChange = true;
  }
  if (activeVocabWord !== undefined) {
    session.activeVocabWord = activeVocabWord;
    if (activeVocabWord) {
      session.isPlaying = false;
    }
    hasImportantChange = true;
  }
  if (activeStudentResponse !== undefined) {
    session.activeStudentResponse = activeStudentResponse;
    hasImportantChange = true;
  }
  session.lastUpdated = Date.now();
  persistLiveSession(pin, { immediate: hasImportantChange });

  res.json({ success: true, session });
};

app.post('/api/live/update-state', handleUpdateSessionState);
app.post('/api/live/update', handleUpdateSessionState);

// Teacher reveals or hides the answer key for a specific question to the whole class
app.post('/api/live/show-key', (req: Request, res: Response) => {
  const { pin, questionId, show } = req.body;
  const session = liveSessions[pin];
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }
  if (!questionId || typeof questionId !== 'string') {
    return res.status(400).json({ error: 'questionId is required' });
  }

  const current = Array.isArray(session.revealedKeyQuestionIds)
    ? session.revealedKeyQuestionIds
    : [];
  const shouldShow = show !== undefined ? Boolean(show) : !current.includes(questionId);

  if (shouldShow) {
    session.revealedKeyQuestionIds = current.includes(questionId)
      ? current
      : [...current, questionId];
    session.revealedFeedbackForQuestionId = questionId;
  } else {
    session.revealedKeyQuestionIds = current.filter((id) => id !== questionId);
    if (session.revealedFeedbackForQuestionId === questionId) {
      session.revealedFeedbackForQuestionId = null;
    }
  }
  session.lastUpdated = Date.now();
  persistLiveSession(pin, { immediate: true });

  res.json({ success: true, session });
});

// Legacy reveal-feedback alias (also reveals key for questionId)
app.post('/api/live/reveal-feedback', (req: Request, res: Response) => {
  const { pin, questionId } = req.body;
  const session = liveSessions[pin];
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  session.revealedFeedbackForQuestionId = questionId;
  if (questionId && typeof questionId === 'string') {
    const current = Array.isArray(session.revealedKeyQuestionIds)
      ? session.revealedKeyQuestionIds
      : [];
    if (!current.includes(questionId)) {
      session.revealedKeyQuestionIds = [...current, questionId];
    }
  }
  session.lastUpdated = Date.now();
  persistLiveSession(pin, { immediate: true });

  res.json({ success: true, session });
});

// Student submits an answer in live room (with support for editing answers if permitted by teacher)
app.post('/api/live/submit-answer', (req: Request, res: Response) => {
  const { pin, studentId, questionId, answer, isCorrect, points = 0 } = req.body;
  const session = liveSessions[pin];
  if (!session || !session.students[studentId]) {
    return res.status(404).json({ error: 'Student or session not found' });
  }

  const existingAnswer = session.students[studentId].answers[questionId];
  if (existingAnswer && !session.allowEditAnswer) {
    return res.status(403).json({ error: 'Editing answers is locked by your teacher.' });
  }

  // Adjust score if updating an existing answer
  if (existingAnswer) {
    session.students[studentId].score = Math.max(0, session.students[studentId].score - (existingAnswer.points || 0));
  }

  session.students[studentId].answers[questionId] = {
    answer,
    isCorrect,
    points,
    submittedAt: Date.now(),
  };
  session.students[studentId].score += (points || 0);
  session.lastUpdated = Date.now();
  persistLiveSession(pin, { immediate: true });

  res.json({ success: true, session });
});

// Simulated student bots engine for live classroom testing
app.post('/api/live/add-bot-students', (req: Request, res: Response) => {
  const { pin, count = 4 } = req.body;
  const session = liveSessions[pin];
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  const sampleBots = [
    { name: 'Alex Johnson', id: 'bot-alex' },
    { name: 'Maya Lin', id: 'bot-maya' },
    { name: 'Liam Davies', id: 'bot-liam' },
    { name: 'Chloe Dubois', id: 'bot-chloe' },
    { name: 'Kenji Sato', id: 'bot-kenji' },
    { name: 'Sofia Rodriguez', id: 'bot-sofia' },
  ];

  const added: string[] = [];
  sampleBots.slice(0, count).forEach(bot => {
    session.students[bot.id] = {
      id: bot.id,
      name: bot.name,
      isBot: true,
      score: 0,
      answers: {},
      joinedAt: Date.now(),
    };
    added.push(bot.name);
  });

  session.lastUpdated = Date.now();
  persistLiveSession(pin, { immediate: true });
  res.json({ success: true, added, session });
});

// Bot auto-answer trigger when teacher opens a question in live session
app.post('/api/live/bot-answer', async (req: Request, res: Response) => {
  const { pin, questionId, questionType, correctAnswer, options = [] } = req.body;
  const session = liveSessions[pin];
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  const lesson = await getLessonById(session.lessonId);
  const targetQuestion = lesson?.questions?.find((q: any) => q.id === questionId);
  const effectiveType = targetQuestion?.type || questionType;
  const questionMaxPoints =
    effectiveType === 'open_ended'
      ? 0
      : targetQuestion
      ? getQuestionMaxPoints(targetQuestion)
      : 10;

  const botIds = Object.keys(session.students).filter(id => session.students[id].isBot);
  botIds.forEach(botId => {
    const student = session.students[botId];
    if (student.answers[questionId]) return;

    if (effectiveType === 'open_ended') {
      student.answers[questionId] = {
        answer: 'I noticed key details from the speaker about the main idea.',
        isCorrect: true,
        points: 0,
        submittedAt: Date.now(),
      };
      return;
    }

    // 75% chance of correct answer to simulate a realistic classroom
    const isCorrect = Math.random() < 0.75;
    let chosenAnswer = correctAnswer;

    if (!isCorrect && options.length > 1) {
      const wrongOptions = options.filter((opt: any) => opt.id !== correctAnswer && opt.text !== correctAnswer);
      if (wrongOptions.length > 0) {
        chosenAnswer = wrongOptions[Math.floor(Math.random() * wrongOptions.length)].id || wrongOptions[0].text;
      }
    }

    const awarded = isCorrect ? questionMaxPoints : 0;
    student.answers[questionId] = {
      answer: chosenAnswer,
      isCorrect,
      points: awarded,
      submittedAt: Date.now(),
    };
    if (awarded > 0) student.score += awarded;
  });

  session.lastUpdated = Date.now();
  persistLiveSession(pin, { immediate: true });
  res.json({ success: true, session });
});

// ==========================================
// Gemini AI Endpoints
// ==========================================

// AI Audio / Video Transcription & Subtitle Generation (Teachers & Admins only)
app.post('/api/ai/transcribe', async (req: Request, res: Response) => {
  try {
    const teacher = await verifyTeacherOrAdminRequester(req);
    if (!teacher) {
      return res.status(403).json({
        error: 'Permission denied: AI features are restricted to teachers and admins only.',
      });
    }
    const ai = getGeminiClient();
    const { mediaTitle, mediaDescription, sampleTranscript } = req.body;

    const prompt = `You are an expert ESL/EFL listening curriculum specialist.
Generate a structured, timed subtitle transcript for an English listening lesson titled "${mediaTitle || 'English Conversation'}".
Context / Topic: ${mediaDescription || 'Natural English listening exercise'}.
${sampleTranscript ? `Reference transcript content: "${sampleTranscript}"` : ''}

Output an array of 5 to 10 timed caption lines in JSON format.
Each caption must have:
- start: float number (seconds)
- end: float number (seconds)
- text: natural spoken English text spoken in that segment
- speaker: speaker name or role (e.g. "Narrator", "Emma", "David")

Return strictly JSON matching this structure.`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              start: { type: Type.NUMBER },
              end: { type: Type.NUMBER },
              text: { type: Type.STRING },
              speaker: { type: Type.STRING },
            },
            required: ['start', 'end', 'text'],
          },
        },
      },
    });

    const parsed = parseGeminiJson<any[]>(response.text, []);
    res.json({ success: true, captions: Array.isArray(parsed) ? parsed : [] });
  } catch (err: any) {
    console.error('Error in /api/ai/transcribe:', err);
    const { status, message } = formatGeminiError(err, 'Failed to generate transcription');
    res.status(status).json({ error: message });
  }
});

// AI Vocabulary Enrichment (Teachers & Admins only)
app.post('/api/ai/vocab-enrich', async (req: Request, res: Response) => {
  try {
    const teacher = await verifyTeacherOrAdminRequester(req);
    if (!teacher) {
      return res.status(403).json({
        error: 'Permission denied: AI features are restricted to teachers and admins only.',
      });
    }
    const transcriptText = typeof req.body?.transcriptText === 'string' ? req.body.transcriptText.trim() : '';
    if (!transcriptText) {
      return res.status(400).json({
        error: 'Please add captions, a lesson title, or description before running AI vocabulary detection.',
      });
    }

    const ai = getGeminiClient();

    const prompt = `Analyze this English listening lesson text for ESL/EFL learners:
"""
${transcriptText}
"""
Identify 4 to 8 challenging or notable vocabulary words, phrasal verbs, or idioms present in or directly relevant to this text.
Assign accurate CEFR levels (A1, A2, B1, B2, C1, or C2).
For each entry provide:
- word: the target word or phrase in base/root form
- inflections: array containing ONLY inflected or conjugated forms of this word/phrase that literally appear in the text above (e.g. include "tried on" ONLY if "tried on" actually appears in the text). If no inflected forms appear in the text above, return an empty array [] — NEVER add forms that do not appear in the text!
- vietnameseTranslation: concise, natural Vietnamese translation of the word/phrase in this context
- phonetic: IPA phonetic pronunciation (e.g. "/ɪnˈtrɪn.zɪk/")
- cefrLevel: one of "A1", "A2", "B1", "B2", "C1", "C2"
- partOfSpeech: one of "noun", "verb", "adjective", "adverb", "idiom", "phrasal verb", "pronoun", "preposition", "conjunction", "determiner", "interjection"
- definition: clear, learner-friendly definition
- example: an illustrative example sentence showing natural usage
- cambridgeSlug: lowercase hyphenated Cambridge Dictionary URL slug (e.g. "intrinsic", "take-for-granted")`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction:
          'You are an expert ESL/EFL lexicographer and curriculum designer. Return accurate CEFR-graded vocabulary entries with inflections and Vietnamese translations strictly matching the JSON schema.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              word: { type: Type.STRING },
              inflections: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              vietnameseTranslation: { type: Type.STRING },
              phonetic: { type: Type.STRING },
              cefrLevel: { type: Type.STRING },
              partOfSpeech: { type: Type.STRING },
              definition: { type: Type.STRING },
              example: { type: Type.STRING },
              cambridgeSlug: { type: Type.STRING },
            },
            required: [
              'word',
              'inflections',
              'vietnameseTranslation',
              'phonetic',
              'cefrLevel',
              'partOfSpeech',
              'definition',
              'example',
            ],
          },
        },
      },
    });

    const allowedLevels = new Set(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
    const allowedPos = new Set([
      'noun',
      'verb',
      'adjective',
      'adverb',
      'pronoun',
      'preposition',
      'conjunction',
      'determiner',
      'interjection',
      'idiom',
      'phrasal verb',
    ]);

    const rawList = parseGeminiJson<any[]>(response.text, []);
    const words = (Array.isArray(rawList) ? rawList : [])
      .filter((item) => item && typeof item.word === 'string' && item.word.trim().length > 0)
      .map((item) => {
        const cleanWord = item.word.trim();
        const normalizedLevel = String(item.cefrLevel || 'B2').toUpperCase().trim();
        const normalizedPos = String(item.partOfSpeech || 'noun').toLowerCase().trim();
        const slugSource =
          typeof item.cambridgeSlug === 'string' && item.cambridgeSlug.trim()
            ? item.cambridgeSlug.trim()
            : cleanWord;
        const rawInflections = Array.isArray(item.inflections) ? item.inflections : [];
        const seenInf = new Set<string>([cleanWord.toLowerCase()]);
        const doesInflectionAppearInTranscript = (term: string): boolean => {
          const tokens = term
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
          if (tokens.length === 0) return false;
          const patternStr = tokens.join('\\s+');
          const regex = new RegExp(`(?<![\\p{L}\\p{N}_])${patternStr}(?![\\p{L}\\p{N}_])`, 'iu');
          return regex.test(transcriptText);
        };
        const cleanInflections: string[] = [];
        for (const inf of rawInflections) {
          if (typeof inf !== 'string') continue;
          const trimmed = inf.trim();
          const lower = trimmed.toLowerCase();
          if (trimmed && !seenInf.has(lower) && doesInflectionAppearInTranscript(trimmed)) {
            seenInf.add(lower);
            cleanInflections.push(trimmed);
          }
        }
        const viTrans =
          typeof item.vietnameseTranslation === 'string'
            ? item.vietnameseTranslation.trim()
            : '';

        return {
          word: cleanWord,
          inflections: cleanInflections.length > 0 ? cleanInflections : undefined,
          vietnameseTranslation: viTrans || undefined,
          phonetic: typeof item.phonetic === 'string' ? item.phonetic.trim() : '',
          cefrLevel: allowedLevels.has(normalizedLevel) ? normalizedLevel : 'B2',
          partOfSpeech: allowedPos.has(normalizedPos) ? normalizedPos : 'noun',
          definition: typeof item.definition === 'string' ? item.definition.trim() : '',
          example: typeof item.example === 'string' ? item.example.trim() : '',
          cambridgeSlug: slugSource
            .toLowerCase()
            .replace(/[^\w\s-]/g, '')
            .replace(/\s+/g, '-'),
        };
      });

    res.json({ success: true, words });
  } catch (err: any) {
    console.error('Error in /api/ai/vocab-enrich:', err);
    const { status, message } = formatGeminiError(err, 'Failed to enrich vocabulary');
    res.status(status).json({ error: message });
  }
});

// AI Formative Assessment Question Generator (Teachers & Admins only)
app.post('/api/ai/generate-questions', async (req: Request, res: Response) => {
  try {
    const teacher = await verifyTeacherOrAdminRequester(req);
    if (!teacher) {
      return res.status(403).json({
        error: 'Permission denied: AI features are restricted to teachers and admins only.',
      });
    }
    const ai = getGeminiClient();
    const { transcript, videoDuration = 180 } = req.body;

    const prompt = `Based on the following English listening transcript:
"""
${transcript}
"""
Total video duration: ${videoDuration} seconds.
Create 3 high-quality formative listening assessment questions placed at meaningful timestamp checkpoints.
Include a variety of question types:
- multiple_choice (with 4 options, 1 correct)
- true_false (with True / False)
- matching (matching 3 terms with definitions or causes with effects)
- drag_and_drop (categorizing 4-6 items into 2-3 categories)
- close_ended (short answer / fill-in-the-blank where students type a word heard)
- open_ended (reflection or synthesis question)

For each question:
- timestamp: integer seconds where the video should pause (must be between 10 and ${videoDuration - 10})
- type: 'multiple_choice' | 'true_false' | 'matching' | 'drag_and_drop' | 'close_ended' | 'open_ended'
- prompt: clear instruction or question testing listening comprehension
- options: array of { id: string, text: string } (for multiple_choice and true_false)
- correctAnswer: correct option id or string value
- matchingPairs: array of { left: string, right: string } (for matching type)
- categories: array of { id: string, name: string, items: string[] } (for drag_and_drop type)
- tip: optional helpful hint for students (string)
- explanation: educational explanation why this is correct and what listener should notice

Return strictly a JSON array.`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
      },
    });

    const parsed = parseGeminiJson<any[]>(response.text, []);
    res.json({ success: true, questions: Array.isArray(parsed) ? parsed : [] });
  } catch (err: any) {
    console.error('Error in /api/ai/generate-questions:', err);
    const { status, message } = formatGeminiError(err, 'Failed to generate questions');
    res.status(status).json({ error: message });
  }
});

// AI Feedback for Open-Ended Responses (Teachers & Admins only)
app.post('/api/ai/grade-open-ended', async (req: Request, res: Response) => {
  try {
    const teacher = await verifyTeacherOrAdminRequester(req);
    if (!teacher) {
      return res.status(403).json({
        error: 'Permission denied: AI features are restricted to teachers and admins only.',
      });
    }
    const ai = getGeminiClient();
    const { questionPrompt, studentAnswer, listeningContext } = req.body;

    const prompt = `You are a supportive, encouraging English teacher assessing an ESL student's listening comprehension.
Question: "${questionPrompt}"
Listening context: "${listeningContext || ''}"
Student's answer: "${studentAnswer}"

Evaluate their listening comprehension and English expression.
Provide:
- score: integer from 0 to 100
- isPassing: boolean
- feedback: warm, encouraging 2-sentence feedback acknowledging what they understood well and offering one linguistic tip.

Return JSON.`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            score: { type: Type.INTEGER },
            isPassing: { type: Type.BOOLEAN },
            feedback: { type: Type.STRING },
          },
          required: ['score', 'isPassing', 'feedback'],
        },
      },
    });

    const parsed = parseGeminiJson<Record<string, any>>(response.text, {});
    res.json({ success: true, result: parsed });
  } catch (err: any) {
    console.error('Error in /api/ai/grade-open-ended:', err);
    const { status, message } = formatGeminiError(err, 'Failed to grade response');
    res.status(status).json({ error: message });
  }
});

// YouTube Metadata / Original Duration Extraction
app.post('/api/youtube/metadata', async (req: Request, res: Response) => {
  try {
    const { videoUrl, videoId: providedId } = req.body || {};
    let videoId = typeof providedId === 'string' ? providedId.trim() : '';
    if (!videoId && typeof videoUrl === 'string') {
      const match = videoUrl.match(/^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=|shorts\/)([^#&?]*).*/);
      if (match && match[2] && match[2].length === 11) {
        videoId = match[2];
      }
    }

    if (!videoId) {
      return res.status(400).json({ error: 'Valid YouTube URL or Video ID is required' });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const ytRes = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    clearTimeout(timeout);

    if (!ytRes.ok) {
      return res.json({ success: false, duration: 0 });
    }

    const html = await ytRes.text();
    let duration = 0;

    const lengthSecMatch = html.match(/"lengthSeconds":"(\d+)"/);
    if (lengthSecMatch && lengthSecMatch[1]) {
      duration = parseInt(lengthSecMatch[1], 10);
    }

    if (!duration) {
      const approxMsMatch = html.match(/"approxDurationMs":"(\d+)"/);
      if (approxMsMatch && approxMsMatch[1]) {
        duration = Math.round(parseInt(approxMsMatch[1], 10) / 1000);
      }
    }

    if (!duration) {
      const isoMatch = html.match(/itemprop="duration" content="PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?"/);
      if (isoMatch) {
        const hrs = parseInt(isoMatch[1] || '0', 10);
        const mins = parseInt(isoMatch[2] || '0', 10);
        const secs = parseInt(isoMatch[3] || '0', 10);
        duration = hrs * 3600 + mins * 60 + secs;
      }
    }

    return res.json({ success: duration > 0, duration: Number.isFinite(duration) && duration > 0 ? duration : 0 });
  } catch (err) {
    console.warn('Could not fetch YouTube metadata:', err);
    return res.json({ success: false, duration: 0 });
  }
});

function extractYouTubeVideoId(videoUrl?: string, providedId?: string): string {
  if (typeof providedId === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(providedId.trim())) {
    return providedId.trim();
  }
  if (typeof videoUrl === 'string') {
    const match = videoUrl.match(
      /^.*(youtu\.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=|shorts\/)([^#&?]*).*/
    );
    if (match && match[2] && /^[a-zA-Z0-9_-]{11}$/.test(match[2])) {
      return match[2];
    }
  }
  return '';
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCharCode(code) : _;
    })
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function extractDirectYouTubeCaptions(videoId: string): Promise<any[] | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const watchRes = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!watchRes.ok) return null;

    const html = await watchRes.text();
    const tracksIdx = html.indexOf('"captionTracks":');
    if (tracksIdx === -1) return null;

    const arrayStart = html.indexOf('[', tracksIdx);
    if (arrayStart === -1) return null;

    let depth = 0;
    let arrayEnd = -1;
    let inString = false;
    let escaped = false;
    for (let i = arrayStart; i < Math.min(html.length, arrayStart + 50000); i++) {
      const ch = html[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && inString) {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (!inString) {
        if (ch === '[') depth++;
        else if (ch === ']') {
          depth--;
          if (depth === 0) {
            arrayEnd = i;
            break;
          }
        }
      }
    }
    if (arrayEnd === -1) return null;

    const tracks = JSON.parse(html.slice(arrayStart, arrayEnd + 1));
    if (!Array.isArray(tracks) || tracks.length === 0) return null;

    // Prefer manual English track, then any English track (including ASR), then first track
    const selected =
      tracks.find((t: any) => t?.languageCode === 'en' && t?.kind !== 'asr') ||
      tracks.find((t: any) => String(t?.languageCode || '').startsWith('en') && t?.kind !== 'asr') ||
      tracks.find((t: any) => String(t?.languageCode || '').startsWith('en')) ||
      tracks[0];

    if (!selected?.baseUrl) return null;

    // Try JSON3 timedtext format first (cleaner segmentation)
    const json3Url = selected.baseUrl.includes('fmt=')
      ? selected.baseUrl.replace(/fmt=[^&]+/, 'fmt=json3')
      : `${selected.baseUrl}&fmt=json3`;

    const capRes = await fetch(json3Url, { signal: controller.signal });
    if (capRes.ok) {
      const text = await capRes.text();
      if (text.trim().startsWith('{')) {
        const parsed = JSON.parse(text);
        const events = Array.isArray(parsed?.events) ? parsed.events : [];
        const segments: any[] = [];
        for (const ev of events) {
          if (!Array.isArray(ev?.segs) || typeof ev?.tStartMs !== 'number') continue;
          const line = decodeHtmlEntities(ev.segs.map((s: any) => s?.utf8 || '').join(''));
          if (!line) continue;
          const start = Math.round((ev.tStartMs / 1000) * 10) / 10;
          const durSec = typeof ev.dDurationMs === 'number' && ev.dDurationMs > 0 ? ev.dDurationMs / 1000 : 3.5;
          const end = Math.round((start + durSec) * 10) / 10;
          segments.push({
            id: `yt-cap-${segments.length + 1}`,
            start,
            end: Math.max(start + 0.5, end),
            text: line,
          });
        }
        if (segments.length > 0) return segments;
      } else if (text.includes('<text')) {
        const regex = /<text start="([\d.]+)"(?: dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g;
        const segments: any[] = [];
        let m;
        while ((m = regex.exec(text)) !== null) {
          const start = Math.round(parseFloat(m[1]) * 10) / 10;
          const dur = m[2] ? parseFloat(m[2]) : 3.5;
          const clean = decodeHtmlEntities(m[3].replace(/<[^>]+>/g, ''));
          if (!clean) continue;
          segments.push({
            id: `yt-cap-${segments.length + 1}`,
            start,
            end: Math.max(start + 0.5, Math.round((start + dur) * 10) / 10),
            text: clean,
          });
        }
        if (segments.length > 0) return segments;
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function generateWithRetry(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['models']['generateContent']>[0],
  maxAttempts = 2
) {
  let lastErr: any;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await ai.models.generateContent(params);
    } catch (err: any) {
      lastErr = err;
      const status = Number(err?.status || err?.statusCode || 0);
      const msg = String(err?.message || '');
      const isTransient =
        status === 503 || status === 429 || /UNAVAILABLE|high demand|overloaded/i.test(msg);
      if (!isTransient || attempt >= maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw lastErr;
}

// Real YouTube Transcript & Captions Extraction (Direct YouTube tracks + Gemini Multimodal Video Transcription)
app.post('/api/youtube/transcript', async (req: Request, res: Response) => {
  try {
    const { videoUrl, videoId: providedId, trimStart, trimEnd, duration } = req.body || {};
    const videoId = extractYouTubeVideoId(videoUrl, providedId);

    if (!videoId) {
      return res.status(400).json({ error: 'Valid YouTube URL or 11-character Video ID is required.' });
    }

    const effectiveStart = Math.max(0, Math.floor(Number(trimStart) || 0));
    const parsedTrimEnd = Number(trimEnd) > effectiveStart ? Math.ceil(Number(trimEnd)) : undefined;
    const parsedDuration = Number(duration) > effectiveStart ? Math.ceil(Number(duration)) : undefined;
    const effectiveEnd = parsedTrimEnd ?? parsedDuration;

    // Step 1: Attempt fast direct public YouTube caption extraction (returns immediately if allowed)
    const directCaptions = await extractDirectYouTubeCaptions(videoId);
    if (directCaptions && directCaptions.length > 0) {
      const filtered = directCaptions
        .filter((c) => c.end > effectiveStart && (!parsedTrimEnd || c.start < parsedTrimEnd))
        .map((c, idx) => ({ ...c, id: `yt-cap-${idx + 1}` }));
      const finalDirect = filtered.length > 0 ? filtered : directCaptions;
      return res.json({ success: true, source: 'youtube_captions', captions: finalDirect });
    }

    // Step 2: Verify the YouTube video actually exists and is publicly accessible via oEmbed
    const oembedCtrl = new AbortController();
    const oembedTimer = setTimeout(() => oembedCtrl.abort(), 4500);
    try {
      const oembedRes = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
        { signal: oembedCtrl.signal }
      );
      if (oembedRes.status === 404) {
        return res.status(404).json({
          error:
            'This YouTube video could not be found or is private/deleted. Please verify the YouTube link.',
        });
      }
      if (oembedRes.status === 401 || oembedRes.status === 403) {
        return res.status(403).json({
          error:
            'This YouTube video disables external access/embedding and cannot be transcribed automatically. Please upload an .srt/.vtt file or paste the transcript manually.',
        });
      }
    } catch {
      // If oEmbed network lookup itself stalls, proceed and let Gemini handle validation
    } finally {
      clearTimeout(oembedTimer);
    }

    // Step 3: Gemini Multimodal YouTube Video Transcription (Teachers & Admins only)
    const teacher = await verifyTeacherOrAdminRequester(req);
    if (!teacher) {
      return res.status(403).json({
        error:
          'YouTube blocked direct caption downloads from this server. Teacher or Admin access is required to run AI video transcription.',
      });
    }

    const ai = getGeminiClient();
    const youtubeWatchUrl = `https://www.youtube.com/watch?v=${videoId}`;

    // Build time windows (chunk at 180s when duration/trimEnd > 210s to prevent truncation on long videos)
    const windows: Array<{ startOffset?: number; endOffset?: number }> = [];
    if (effectiveEnd !== undefined && effectiveEnd - effectiveStart > 210) {
      const MAX_CHUNKS = 10; // up to 30 minutes per import
      let cursor = effectiveStart;
      let count = 0;
      while (cursor < effectiveEnd && count < MAX_CHUNKS) {
        const nextEnd = Math.min(effectiveEnd, cursor + 180);
        windows.push({ startOffset: cursor, endOffset: nextEnd });
        cursor = nextEnd;
        count++;
      }
    } else if (effectiveStart > 0 || effectiveEnd !== undefined) {
      windows.push({
        startOffset: effectiveStart > 0 ? effectiveStart : undefined,
        endOffset: effectiveEnd,
      });
    } else {
      windows.push({});
    }

    const allSegments: Array<{ start: number; end: number; text: string; speaker?: string }> = [];

    for (const win of windows) {
      const videoPart: any = {
        fileData: { fileUri: youtubeWatchUrl },
      };
      if (win.startOffset !== undefined || win.endOffset !== undefined) {
        videoPart.videoMetadata = {
          ...(win.startOffset !== undefined ? { startOffset: `${win.startOffset}s` } : {}),
          ...(win.endOffset !== undefined ? { endOffset: `${win.endOffset}s` } : {}),
        };
      }

      const rangeHint =
        win.startOffset !== undefined && win.endOffset !== undefined
          ? `Focus strictly on the segment from ${win.startOffset}s to ${win.endOffset}s and use absolute timestamps from the start of the video.`
          : 'Use accurate absolute timestamps in seconds from the start of the video.';

      const response = await generateWithRetry(ai, {
        model: 'gemini-4-hydrogen',
        contents: [
          videoPart,
          {
            text: `Listen carefully to the actual spoken audio in this YouTube video and transcribe what is genuinely spoken verbatim into timed caption segments.
Rules:
- Transcribe ONLY words actually spoken in the video; never invent or summarize dialogue.
- Keep each caption line concise (1 natural sentence or ~4 to 9 seconds).
- ${rangeHint}
- Set "speaker" only when a specific speaker name/role is clearly identifiable; otherwise omit it or leave it empty.
- If there is no spoken speech in this segment, return an empty JSON array [].`,
          },
        ],
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                start: { type: Type.NUMBER },
                end: { type: Type.NUMBER },
                text: { type: Type.STRING },
                speaker: { type: Type.STRING },
              },
              required: ['start', 'end', 'text'],
            },
          },
        },
      });

      const parsed = parseGeminiJson<any[]>(response.text, []);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const text = typeof item?.text === 'string' ? item.text.trim() : '';
          if (!text) continue;
          const rawStart = Number(item?.start);
          const rawEnd = Number(item?.end);
          const start = Number.isFinite(rawStart) ? Math.max(0, Math.round(rawStart * 10) / 10) : 0;
          const end = Number.isFinite(rawEnd)
            ? Math.max(start + 0.5, Math.round(rawEnd * 10) / 10)
            : Math.round((start + 4) * 10) / 10;

          const rawSpeaker = typeof item?.speaker === 'string' ? item.speaker.trim() : '';
          const speaker =
            rawSpeaker && !['speaker', 'unknown', 'none', 'n/a'].includes(rawSpeaker.toLowerCase())
              ? rawSpeaker
              : undefined;

          allSegments.push({ start, end, text, speaker });
        }
      }
    }

    if (allSegments.length === 0) {
      return res.status(422).json({
        error:
          'No spoken dialogue was detected in this YouTube video segment. If this video has instrumental audio only, you can type or upload captions manually.',
      });
    }

    allSegments.sort((a, b) => a.start - b.start);
    const formatted = allSegments.map((seg, idx) => ({
      id: `yt-cap-${idx + 1}`,
      start: seg.start,
      end: seg.end,
      text: seg.text,
      ...(seg.speaker ? { speaker: seg.speaker } : {}),
    }));

    return res.json({
      success: true,
      source: 'gemini_youtube_transcription',
      captions: formatted,
    });
  } catch (err: any) {
    console.error('Error in /api/youtube/transcript:', err);
    const { status, message } = formatGeminiError(
      err,
      'Failed to import or transcribe YouTube captions.'
    );
    return res.status(status).json({ error: message });
  }
});

// Shared server lessons store with persistent disk database
let serverLessons: any[] = [];
try {
  if (fs.existsSync(LESSONS_FILE)) {
    const raw = fs.readFileSync(LESSONS_FILE, 'utf-8');
    serverLessons = JSON.parse(raw);
  }
} catch (e) {
  console.warn('Could not read LESSONS_FILE, fallback to INITIAL_LESSONS:', e);
}

if (!serverLessons || serverLessons.length === 0) {
  serverLessons = [...INITIAL_LESSONS];
  try {
    fs.writeFileSync(LESSONS_FILE, JSON.stringify(serverLessons, null, 2), 'utf-8');
  } catch (e) {
    console.warn('Failed to initialize LESSONS_FILE on disk:', e);
  }
}

function saveLessonsToDisk() {
  try {
    fs.writeFileSync(LESSONS_FILE, JSON.stringify(serverLessons, null, 2), 'utf-8');
  } catch (e) {
    console.error('Failed to write lessons database to disk:', e);
  }
}

// Helper middleware/check for teacher-only operations
function isTeacherAuthorized(req: Request): boolean {
  const roleHeader = (req.headers['x-user-role'] || req.headers['role'] || '') as string;
  const bodyRole = req.body?.userRole as string | undefined;
  return roleHeader.toLowerCase() === 'teacher' || bodyRole === 'teacher';
}

// Lessons CRUD API (Backed by PostgreSQL / DB)
app.get('/api/lessons', async (req: Request, res: Response) => {
  const { role = 'student' } = req.query;
  try {
    const lessons = await getAllLessons(role === 'teacher');
    const normalized = lessons.map((l: any) => ({
      ...l,
      questions: Array.isArray(l.questions)
        ? l.questions.map((q: any) => normalizeQuestionPoints(q))
        : [],
    }));
    res.json({ lessons: normalized });
  } catch (e) {
    console.error('[API] Error getting lessons:', e);
    res.status(500).json({ error: 'Failed to retrieve lessons' });
  }
});

app.post('/api/lessons', async (req: Request, res: Response) => {
  if (!isTeacherAuthorized(req)) {
    return res.status(403).json({
      error: 'Permission denied: Only teachers can create, edit, or publish lessons to the central library.',
    });
  }

  const lesson = req.body;
  if (!lesson || !lesson.id) {
    return res.status(400).json({ error: 'Valid lesson object required' });
  }

  // Ensure isPublished defaults to true if not specified
  if (lesson.isPublished === undefined) {
    lesson.isPublished = true;
  }

  if (Array.isArray(lesson.questions)) {
    lesson.questions = lesson.questions.map((q: any) => normalizeQuestionPoints(q));
  }

  try {
    const saved = await saveLesson(lesson);
    res.json({ success: true, lesson: saved });
  } catch (e) {
    console.error('[API] Error saving lesson:', e);
    res.status(500).json({ error: 'Failed to save lesson' });
  }
});

app.delete('/api/lessons/:id', async (req: Request, res: Response) => {
  if (!isTeacherAuthorized(req)) {
    return res.status(403).json({
      error: 'Permission denied: Only teachers can delete lessons.',
    });
  }

  const { id } = req.params;
  try {
    await deleteLesson(id);
    res.json({ success: true, id });
  } catch (e) {
    console.error('[API] Error deleting lesson:', e);
    res.status(500).json({ error: 'Failed to delete lesson' });
  }
});

const handlePublishStatus = async (req: Request, res: Response) => {
  if (!isTeacherAuthorized(req)) {
    return res.status(403).json({
      error: 'Permission denied: Only teachers can publish or unpublish lessons.',
    });
  }

  const { id } = req.params;
  const { isPublished } = req.body;
  try {
    await setLessonPublishStatus(id, !!isPublished);
    const updated = await getLessonById(id);
    res.json({ success: true, lesson: updated });
  } catch (e) {
    console.error('[API] Error updating publish status:', e);
    res.status(500).json({ error: 'Failed to update lesson publish status' });
  }
};

app.patch('/api/lessons/:id/publish', handlePublishStatus);
app.put('/api/lessons/:id/publish', handlePublishStatus);

// ==========================================
// Session Reports API (Per-Session Analytics)
// ==========================================

// Get all session reports (optionally filtered by lessonId or studentId)
app.get('/api/reports/sessions', async (req: Request, res: Response) => {
  const { lessonId, role = 'teacher', studentId } = req.query;
  try {
    let reports = await getAllReports(role as string, studentId as string | undefined);
    if (lessonId && typeof lessonId === 'string') {
      reports = reports.filter((r) => r.lessonId === lessonId);
    }
    res.json({ success: true, reports });
  } catch (e) {
    console.error('[API] Error getting session reports:', e);
    res.status(500).json({ error: 'Failed to retrieve session reports' });
  }
});

// Get a single session report
app.get('/api/reports/sessions/:sessionId', async (req: Request, res: Response) => {
  const { sessionId } = req.params;
  try {
    const reports = await getAllReports('teacher');
    const report = reports.find((r) => r.sessionId === sessionId);
    if (!report) {
      return res.status(404).json({ error: 'Session report not found' });
    }
    res.json({ success: true, report });
  } catch (e) {
    console.error('[API] Error getting session report:', e);
    res.status(500).json({ error: 'Failed to retrieve session report' });
  }
});

// Record homework submission as an individual session report
app.post('/api/reports/homework', async (req: Request, res: Response) => {
  const { submission } = req.body;
  if (!submission || !submission.lessonId) {
    return res.status(400).json({ error: 'Valid homework submission required' });
  }

  try {
    const lesson = await getLessonById(submission.lessonId);
    const questions: any[] = lesson?.questions || [];

    const questionStats: Record<string, any> = {};
    questions.forEach((q: any) => {
      const studentAns = submission.answers ? submission.answers[q.id] : null;
      const isCorrect = studentAns?.isCorrect;
      questionStats[q.id] = {
        questionId: q.id,
        prompt: q.prompt,
        type: q.type,
        totalAnswered: studentAns ? 1 : 0,
        correctCount: isCorrect ? 1 : 0,
        accuracy: studentAns ? (isCorrect ? 100 : 0) : 0,
      };
    });

    const computedMaxScore =
      questions.length > 0
        ? calculateTotalMaxPoints(questions)
        : (submission.maxScore || 0);
    const totalScore = submission.totalScore || 0;
    const computedPercentage =
      computedMaxScore > 0
        ? Math.round((totalScore / computedMaxScore) * 100)
        : (submission.percentage ?? 100);

    const hwReport = {
      sessionId: `hw-sess-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      pin: '',
      lessonId: submission.lessonId,
      lessonTitle: lesson ? lesson.title : 'Practice Assignment',
      teacherId: lesson ? lesson.teacherId : '',
      teacherName: '',
      mode: 'homework',
      createdAt: Date.now() - 600000,
      endedAt: Date.now(),
      totalStudents: 1,
      averageScore: computedPercentage,
      students: [
        {
          id: submission.studentId,
          name: submission.studentName,
          score: totalScore,
          maxScore: computedMaxScore,
          percentage: computedPercentage,
          answers: submission.answers || {},
          completedAt: submission.completedAt || new Date().toLocaleString(),
        },
      ],
      questionStats,
    };

    await saveSessionReport(hwReport);
    res.json({ success: true, report: hwReport });
  } catch (e) {
    console.error('[API] Error saving homework report:', e);
    res.status(500).json({ error: 'Failed to save homework report' });
  }
});

// Delete a session report
app.delete('/api/reports/sessions/:sessionId', async (req: Request, res: Response) => {
  const { sessionId } = req.params;
  try {
    await deleteSessionReport(sessionId);
    res.json({ success: true, sessionId });
  } catch (e) {
    console.error('[API] Error deleting session report:', e);
    res.status(500).json({ error: 'Failed to delete session report' });
  }
});

// ==========================================
// Student Saved Personal Vocabulary API (Database Persistent)
// ==========================================

app.get('/api/student-vocab/:studentId', async (req: Request, res: Response) => {
  const studentId = decodeURIComponent(req.params.studentId || '').trim();
  if (!studentId || studentId === 'student-guest') {
    return res.json({ success: true, items: [] });
  }
  try {
    const items = await getStudentSavedVocab(studentId);
    res.json({ success: true, items });
  } catch (e) {
    console.error('[API] Error fetching student saved vocabulary:', e);
    res.status(500).json({ error: 'Failed to fetch saved vocabulary' });
  }
});

app.post('/api/student-vocab/:studentId/sync', async (req: Request, res: Response) => {
  const studentId = decodeURIComponent(req.params.studentId || '').trim();
  if (!studentId || studentId === 'student-guest') {
    return res.json({ success: true, items: [] });
  }
  try {
    const localItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const items = await syncStudentSavedVocab(studentId, localItems);
    res.json({ success: true, items });
  } catch (e) {
    console.error('[API] Error syncing student saved vocabulary:', e);
    res.status(500).json({ error: 'Failed to sync saved vocabulary' });
  }
});

app.post('/api/student-vocab/:studentId', async (req: Request, res: Response) => {
  const studentId = decodeURIComponent(req.params.studentId || '').trim();
  if (!studentId || studentId === 'student-guest') {
    return res.status(400).json({ error: 'Valid studentId required for database storage' });
  }
  const item = req.body?.item;
  if (!item || typeof item.word !== 'string' || !item.word.trim()) {
    return res.status(400).json({ error: 'Valid vocabulary item with word is required' });
  }
  try {
    const items = await saveStudentSavedVocabWord(studentId, item);
    res.json({ success: true, items });
  } catch (e) {
    console.error('[API] Error saving student vocabulary word:', e);
    res.status(500).json({ error: 'Failed to save vocabulary word' });
  }
});

app.delete('/api/student-vocab/:studentId/:word', async (req: Request, res: Response) => {
  const studentId = decodeURIComponent(req.params.studentId || '').trim();
  const word = decodeURIComponent(req.params.word || '').trim();
  if (!studentId || studentId === 'student-guest' || !word) {
    return res.status(400).json({ error: 'Valid studentId and word required' });
  }
  try {
    const items = await deleteStudentSavedVocabWord(studentId, word);
    res.json({ success: true, items });
  } catch (e) {
    console.error('[API] Error removing student vocabulary word:', e);
    res.status(500).json({ error: 'Failed to remove vocabulary word' });
  }
});

// ==========================================
// Classroom LMS API Endpoints
// ==========================================

async function verifyClassTeacherOwner(req: Request, classId: string) {
  const teacher = await verifyTeacherOrAdminRequester(req);
  if (!teacher) return null;
  const classroom = await getClassById(classId);
  if (!classroom) return { teacher, classroom: null };
  if (teacher.isAdmin || classroom.teacherId === teacher.id) {
    return { teacher, classroom };
  }
  return null;
}

app.get('/api/classes', async (req: Request, res: Response) => {
  try {
    const teacher = await verifyTeacherOrAdminRequester(req);
    if (teacher) {
      const classes = await getClassesForTeacher(teacher.id, Boolean(teacher.isAdmin));
      return res.json({ classes });
    }
    const studentId = (
      req.headers['x-student-id'] ||
      req.headers['x-user-id'] ||
      req.query.studentId ||
      ''
    )
      .toString()
      .trim();
    if (!studentId || studentId === 'student-guest') {
      return res.status(401).json({ error: 'Please sign in to access Classroom.' });
    }
    const student = await getStudentById(studentId);
    if (!student) {
      return res.status(401).json({ error: 'Student account not found.' });
    }
    const classes = await getClassesForStudent(student.id);
    return res.json({ classes });
  } catch (e) {
    console.error('[API] Error loading classes:', e);
    res.status(500).json({ error: 'Failed to load classes' });
  }
});

app.post('/api/classes', async (req: Request, res: Response) => {
  const teacher = await verifyTeacherOrAdminRequester(req);
  if (!teacher) {
    return res.status(403).json({ error: 'Only teachers can create classes.' });
  }
  const name = (req.body?.name || '').toString().trim();
  const description = (req.body?.description || '').toString().trim();
  const level = (req.body?.level || '').toString().trim();
  if (!name) {
    return res.status(400).json({ error: 'Class name is required.' });
  }
  try {
    let joinCode = generateClassJoinCode();
    for (let i = 0; i < 5; i++) {
      const collision = await getClassByJoinCode(joinCode);
      if (!collision) break;
      joinCode = generateClassJoinCode();
    }
    const classroom = await createClassRecord({
      id: `cls-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      description,
      level,
      joinCode,
      teacherId: teacher.id,
      teacherName: teacher.name,
    });
    res.json({ success: true, classroom });
  } catch (e) {
    console.error('[API] Error creating class:', e);
    res.status(500).json({ error: 'Failed to create class' });
  }
});

app.post('/api/classes/join', async (req: Request, res: Response) => {
  const studentId = (
    req.headers['x-student-id'] ||
    req.headers['x-user-id'] ||
    req.body?.studentId ||
    ''
  )
    .toString()
    .trim();
  const joinCode = (req.body?.joinCode || '').toString().trim().toUpperCase();
  if (!studentId || studentId === 'student-guest') {
    return res.status(401).json({ error: 'Please sign in as a student to join a class.' });
  }
  if (!joinCode) {
    return res.status(400).json({ error: 'Class join code is required.' });
  }
  try {
    const student = await getStudentById(studentId);
    if (!student) {
      return res.status(404).json({ error: 'Student account not found.' });
    }
    const classroom = await getClassByJoinCode(joinCode);
    if (!classroom) {
      return res.status(404).json({ error: 'No class found with that join code.' });
    }
    await enrollStudentInClass(classroom.id, {
      id: student.id,
      name: student.name,
      email: student.email,
    });
    res.json({ success: true, classroom });
  } catch (e) {
    console.error('[API] Error joining class:', e);
    res.status(500).json({ error: 'Failed to join class' });
  }
});

app.get('/api/classes/:classId', async (req: Request, res: Response) => {
  const { classId } = req.params;
  try {
    const classroom = await getClassById(classId);
    if (!classroom) {
      return res.status(404).json({ error: 'Class not found.' });
    }

    const teacher = await verifyTeacherOrAdminRequester(req);
    const isOwnerTeacher = Boolean(
      teacher && (teacher.isAdmin || classroom.teacherId === teacher.id)
    );

    let studentId = '';
    if (!isOwnerTeacher) {
      studentId = (
        req.headers['x-student-id'] ||
        req.headers['x-user-id'] ||
        req.query.studentId ||
        ''
      )
        .toString()
        .trim();
      if (!studentId || studentId === 'student-guest') {
        return res.status(401).json({ error: 'Please sign in to view this class.' });
      }
      const enrollmentsCheck = await getClassEnrollments(classId);
      const isEnrolled = enrollmentsCheck.some((e) => e.studentId === studentId);
      if (!isEnrolled) {
        return res.status(403).json({ error: 'You are not enrolled in this class.' });
      }
    }

    const [enrollments, announcements, assignments, submissions] = await Promise.all([
      getClassEnrollments(classId),
      getClassAnnouncements(classId),
      getClassAssignments(classId),
      getSubmissionsForClass(classId, isOwnerTeacher ? undefined : studentId),
    ]);

    res.json({
      classroom: {
        ...classroom,
        studentCount: enrollments.length,
        assignmentCount: assignments.length,
      },
      enrollments,
      announcements,
      assignments,
      submissions,
      isTeacherOwner: isOwnerTeacher,
    });
  } catch (e) {
    console.error('[API] Error loading class detail:', e);
    res.status(500).json({ error: 'Failed to load class details' });
  }
});

app.delete('/api/classes/:classId', async (req: Request, res: Response) => {
  const check = await verifyClassTeacherOwner(req, req.params.classId);
  if (!check) return res.status(403).json({ error: 'Permission denied.' });
  if (!check.classroom) return res.status(404).json({ error: 'Class not found.' });
  try {
    await deleteClassRecord(req.params.classId);
    res.json({ success: true });
  } catch (e) {
    console.error('[API] Error deleting class:', e);
    res.status(500).json({ error: 'Failed to delete class' });
  }
});

app.post('/api/classes/:classId/regenerate-code', async (req: Request, res: Response) => {
  const check = await verifyClassTeacherOwner(req, req.params.classId);
  if (!check) return res.status(403).json({ error: 'Permission denied.' });
  if (!check.classroom) return res.status(404).json({ error: 'Class not found.' });
  try {
    let joinCode = generateClassJoinCode();
    for (let i = 0; i < 5; i++) {
      const collision = await getClassByJoinCode(joinCode);
      if (!collision) break;
      joinCode = generateClassJoinCode();
    }
    await updateClassJoinCode(req.params.classId, joinCode);
    res.json({ success: true, joinCode });
  } catch (e) {
    console.error('[API] Error regenerating join code:', e);
    res.status(500).json({ error: 'Failed to regenerate code' });
  }
});

app.post('/api/classes/:classId/enroll', async (req: Request, res: Response) => {
  const check = await verifyClassTeacherOwner(req, req.params.classId);
  if (!check) return res.status(403).json({ error: 'Permission denied.' });
  if (!check.classroom) return res.status(404).json({ error: 'Class not found.' });

  const studentIds: string[] = Array.isArray(req.body?.studentIds)
    ? req.body.studentIds
    : req.body?.studentId
    ? [req.body.studentId]
    : [];
  if (studentIds.length === 0) {
    return res.status(400).json({ error: 'Select at least one student to add.' });
  }

  try {
    const added = [];
    for (const sid of studentIds) {
      const student = await getStudentById(sid);
      if (student) {
        const rec = await enrollStudentInClass(req.params.classId, {
          id: student.id,
          name: student.name,
          email: student.email,
        });
        added.push(rec);
      }
    }
    const enrollments = await getClassEnrollments(req.params.classId);
    res.json({ success: true, addedCount: added.length, enrollments });
  } catch (e) {
    console.error('[API] Error enrolling students:', e);
    res.status(500).json({ error: 'Failed to add students' });
  }
});

app.delete('/api/classes/:classId/enroll/:studentId', async (req: Request, res: Response) => {
  const check = await verifyClassTeacherOwner(req, req.params.classId);
  if (!check) return res.status(403).json({ error: 'Permission denied.' });
  if (!check.classroom) return res.status(404).json({ error: 'Class not found.' });
  try {
    await unenrollStudentFromClass(req.params.classId, req.params.studentId);
    res.json({ success: true });
  } catch (e) {
    console.error('[API] Error removing student from class:', e);
    res.status(500).json({ error: 'Failed to remove student' });
  }
});

app.post('/api/classes/:classId/announcements', async (req: Request, res: Response) => {
  const check = await verifyClassTeacherOwner(req, req.params.classId);
  if (!check) return res.status(403).json({ error: 'Permission denied.' });
  if (!check.classroom) return res.status(404).json({ error: 'Class not found.' });

  const title = (req.body?.title || '').toString().trim();
  const body = (req.body?.body || '').toString().trim();
  if (!title && !body) {
    return res.status(400).json({ error: 'Announcement title or message is required.' });
  }
  try {
    const announcement = await createClassAnnouncement({
      id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      classId: req.params.classId,
      authorId: check.teacher.id,
      authorName: check.teacher.name,
      title: title || 'Class Announcement',
      body,
    });
    res.json({ success: true, announcement });
  } catch (e) {
    console.error('[API] Error creating announcement:', e);
    res.status(500).json({ error: 'Failed to post announcement' });
  }
});

app.delete('/api/classes/:classId/announcements/:announcementId', async (req: Request, res: Response) => {
  const check = await verifyClassTeacherOwner(req, req.params.classId);
  if (!check) return res.status(403).json({ error: 'Permission denied.' });
  if (!check.classroom) return res.status(404).json({ error: 'Class not found.' });
  try {
    await deleteClassAnnouncement(req.params.announcementId, req.params.classId);
    res.json({ success: true });
  } catch (e) {
    console.error('[API] Error deleting announcement:', e);
    res.status(500).json({ error: 'Failed to delete announcement' });
  }
});

app.post('/api/classes/:classId/assignments', async (req: Request, res: Response) => {
  const check = await verifyClassTeacherOwner(req, req.params.classId);
  if (!check) return res.status(403).json({ error: 'Permission denied.' });
  if (!check.classroom) return res.status(404).json({ error: 'Class not found.' });

  const title = (req.body?.title || '').toString().trim();
  const instructions = (req.body?.instructions || '').toString().trim();
  const moduleType = (req.body?.moduleType || 'listening').toString().trim().toLowerCase();
  const resourceId = (req.body?.resourceId || '').toString().trim();
  let resourceTitle = (req.body?.resourceTitle || '').toString().trim();
  let maxScore = Number(req.body?.maxScore || 0);
  const dueAt = req.body?.dueAt ? req.body.dueAt.toString().trim() : null;

  if (!resourceId) {
    return res.status(400).json({ error: 'Please select a lesson or activity to assign.' });
  }

  try {
    if (moduleType === 'listening') {
      const lesson = await getLessonById(resourceId);
      if (lesson) {
        if (!resourceTitle) resourceTitle = lesson.title;
        if (!maxScore || maxScore <= 0) {
          maxScore = calculateTotalMaxPoints(lesson.questions || []);
        }
      }
    }
    const assignment = await createClassAssignment({
      id: `asg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      classId: req.params.classId,
      teacherId: check.teacher.id,
      title: title || resourceTitle || 'Assigned Activity',
      instructions,
      moduleType,
      resourceId,
      resourceTitle: resourceTitle || title || 'Assigned Lesson',
      maxScore: Math.max(0, maxScore),
      dueAt,
    });
    res.json({ success: true, assignment });
  } catch (e) {
    console.error('[API] Error creating assignment:', e);
    res.status(500).json({ error: 'Failed to create assignment' });
  }
});

app.delete('/api/classes/:classId/assignments/:assignmentId', async (req: Request, res: Response) => {
  const check = await verifyClassTeacherOwner(req, req.params.classId);
  if (!check) return res.status(403).json({ error: 'Permission denied.' });
  if (!check.classroom) return res.status(404).json({ error: 'Class not found.' });
  try {
    await deleteClassAssignment(req.params.assignmentId, req.params.classId);
    res.json({ success: true });
  } catch (e) {
    console.error('[API] Error deleting assignment:', e);
    res.status(500).json({ error: 'Failed to delete assignment' });
  }
});

app.get('/api/assignments/:assignmentId/report', async (req: Request, res: Response) => {
  try {
    const assignment = await getAssignmentById(req.params.assignmentId);
    if (!assignment) {
      return res.status(404).json({ error: 'Assignment not found.' });
    }
    const check = await verifyClassTeacherOwner(req, assignment.classId);
    if (!check) return res.status(403).json({ error: 'Permission denied.' });

    const [enrollments, submissions] = await Promise.all([
      getClassEnrollments(assignment.classId),
      getSubmissionsForAssignment(assignment.id),
    ]);
    res.json({ assignment, enrollments, submissions });
  } catch (e) {
    console.error('[API] Error loading assignment report:', e);
    res.status(500).json({ error: 'Failed to load assignment report' });
  }
});

app.post('/api/assignments/:assignmentId/submit', async (req: Request, res: Response) => {
  const studentId = (
    req.headers['x-student-id'] ||
    req.headers['x-user-id'] ||
    req.body?.studentId ||
    ''
  )
    .toString()
    .trim();
  if (!studentId || studentId === 'student-guest') {
    return res.status(401).json({ error: 'Please sign in as a student to submit assignments.' });
  }
  try {
    const assignment = await getAssignmentById(req.params.assignmentId);
    if (!assignment) {
      return res.status(404).json({ error: 'Assignment not found.' });
    }
    const student = await getStudentById(studentId);
    if (!student) {
      return res.status(404).json({ error: 'Student account not found.' });
    }
    const enrollments = await getClassEnrollments(assignment.classId);
    if (!enrollments.some((e) => e.studentId === student.id)) {
      return res.status(403).json({ error: 'You are not enrolled in this class.' });
    }

    const answers = req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : {};
    const maxScore = Number(req.body?.maxScore ?? assignment.maxScore ?? 0);
    const autoScore = Number(req.body?.autoScore ?? req.body?.totalScore ?? 0);

    const submission = await upsertAssignmentSubmission({
      id: `asub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      assignmentId: assignment.id,
      classId: assignment.classId,
      studentId: student.id,
      studentName: student.name,
      answers,
      autoScore,
      maxScore,
    });

    // Mirror into standard homework reports for teacher Analytics
    if (assignment.moduleType === 'listening') {
      const lesson = await getLessonById(assignment.resourceId);
      const percentage = maxScore > 0 ? Math.round((autoScore / maxScore) * 100) : 100;
      await saveSessionReport({
        sessionId: `hw-asg-${assignment.id}-${student.id}-${Date.now()}`,
        lessonId: assignment.resourceId,
        lessonTitle: lesson ? lesson.title : assignment.resourceTitle,
        teacherId: assignment.teacherId,
        teacherName: 'Teacher',
        mode: 'homework',
        createdAt: Date.now(),
        endedAt: Date.now(),
        totalStudents: 1,
        averageScore: percentage,
        students: [
          {
            id: student.id,
            name: student.name,
            score: autoScore,
            maxScore,
            percentage,
            answers,
            completedAt: new Date().toLocaleString(),
          },
        ],
      }).catch(() => {});
    }

    res.json({ success: true, submission });
  } catch (e) {
    console.error('[API] Error submitting assignment:', e);
    res.status(500).json({ error: 'Failed to submit assignment' });
  }
});

app.post('/api/submissions/:submissionId/grade', async (req: Request, res: Response) => {
  try {
    const existing = await getSubmissionById(req.params.submissionId);
    if (!existing) {
      return res.status(404).json({ error: 'Submission not found.' });
    }
    const check = await verifyClassTeacherOwner(req, existing.classId);
    if (!check) return res.status(403).json({ error: 'Permission denied.' });

    const rawScore = req.body?.teacherScore;
    const teacherScore =
      rawScore === null || rawScore === undefined || rawScore === ''
        ? null
        : Math.max(0, Number(rawScore));
    const feedback = (req.body?.feedback || '').toString().trim();

    const updated = await gradeAssignmentSubmission(
      existing.id,
      Number.isFinite(teacherScore) ? teacherScore : null,
      feedback
    );
    res.json({ success: true, submission: updated });
  } catch (e) {
    console.error('[API] Error grading submission:', e);
    res.status(500).json({ error: 'Failed to save grade' });
  }
});

// Health & Database Connection Check (redacted: no credentials exposed)
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    database: getDatabaseStatus(),
  });
});

// Admin-only (password-verified): Export full database backup snapshot as JSON
app.post('/api/admin/db-backup', async (req: Request, res: Response) => {
  const admin = await verifyAdminWithPassword(req);
  if (!admin) {
    return res.status(403).json({
      error: 'Administrator authentication failed. Please enter your current Admin password.',
    });
  }

  try {
    const snapshot = await exportDatabaseSnapshot();
    res.json({ success: true, snapshot });
  } catch (err: any) {
    console.error('[API] Error exporting database backup:', err?.message || err);
    res.status(500).json({ error: 'Failed to export database backup.' });
  }
});

// Admin-only (password-verified): Migrate active PostgreSQL data directly to Supabase Session Pooler URI
app.post('/api/admin/migrate-to-supabase', async (req: Request, res: Response) => {
  const admin = await verifyAdminWithPassword(req);
  if (!admin) {
    return res.status(403).json({
      error: 'Administrator authentication failed. Please enter your current Admin password.',
    });
  }

  const sourcePool = getActivePool();
  if (!sourcePool) {
    return res.status(400).json({
      error:
        'Source PostgreSQL database is not connected on this server. Run this from your live Render service while it is still connected to your Render database.',
    });
  }

  const rawTargetUrl = typeof req.body?.targetDatabaseUrl === 'string' ? req.body.targetDatabaseUrl : '';
  const check = validateTargetUrl(
    rawTargetUrl,
    process.env.DATABASE_URL || process.env.SUPABASE_DATABASE_URL || ''
  );
  if (check.valid === false) {
    return res.status(400).json({ error: check.error });
  }

  try {
    const result = await migratePostgresToTarget(sourcePool, check.normalizedUrl);
    const allOk = result.counts.every((c) => c.ok);
    res.json({
      success: allOk,
      ...result,
    });
  } catch (err: any) {
    console.error('[API] Database migration to Supabase failed:', err?.message || err);
    res.status(500).json({
      error:
        err?.message ||
        'Could not connect or copy data to Supabase. Double-check your Session Pooler URI, password, and region.',
    });
  }
});

// Setup Vite middleware in dev or static serving in production
async function startServer() {
  // Initialize Database tables and seeds (Supabase / Render PostgreSQL or fallback)
  await initDatabase(INITIAL_LESSONS);

  // Hydrate active and recently ended live sessions from Supabase / PostgreSQL when active
  const dbLiveState = await loadPersistedLiveSessionsFromDb();
  if (dbLiveState) {
    Object.keys(liveSessions).forEach((k) => delete liveSessions[k]);
    Object.keys(endedSessionPins).forEach((k) => delete endedSessionPins[k]);
    Object.assign(liveSessions, dbLiveState.liveSessions);
    Object.assign(endedSessionPins, dbLiveState.endedSessionPins);
    persistLiveSessions();
    console.log(
      `[Live] Hydrated ${Object.keys(dbLiveState.liveSessions).length} active and ${Object.keys(dbLiveState.endedSessionPins).length} ended live session(s) from PostgreSQL.`
    );
  }

  const isDev = process.env.NODE_ENV !== 'production';

  if (isDev) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`All Ears listening platform running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
