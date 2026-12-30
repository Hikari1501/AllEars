import pg from 'pg';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Lesson, SavedVocabItem } from '../src/types.ts';

const { Pool } = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface TeacherRecord {
  id: string;
  name: string;
  email: string;
  password: string;
  isAdmin: boolean;
}

export interface StudentRecord {
  id: string;
  name: string;
  email: string;
  password: string;
  createdAt?: string;
  teacherId?: string;
  teacherName?: string;
  className?: string;
}

// Fallback JSON data directories
const DATA_DIR = path.resolve(__dirname, '../data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const LESSONS_FILE = path.join(DATA_DIR, 'db-lessons.json');
const REPORTS_FILE = path.join(DATA_DIR, 'db-session-reports.json');
const TEACHERS_FILE = path.join(DATA_DIR, 'db-teachers.json');
const STUDENTS_FILE = path.join(DATA_DIR, 'db-students.json');
const STUDENT_LESSONS_FILE = path.join(DATA_DIR, 'db-student-lessons.json');
const STUDENT_VOCAB_FILE = path.join(DATA_DIR, 'db-student-vocab.json');
const CLASSROOM_FILE = path.join(DATA_DIR, 'db-classroom.json');

let pool: pg.Pool | null = null;
let isPostgresActive = false;

export interface DatabaseStatus {
  backend: 'postgres' | 'json-fallback';
  connected: boolean;
  provider: 'supabase' | 'postgres' | 'local-json';
  host?: string;
  port?: string;
  lastError?: string;
}

let dbStatus: DatabaseStatus = {
  backend: 'json-fallback',
  connected: false,
  provider: 'local-json',
};

export function getDatabaseStatus(): DatabaseStatus {
  return { ...dbStatus };
}

export function getActivePool(): pg.Pool | null {
  return isPostgresActive && pool ? pool : null;
}

export interface NormalizedPgConfig {
  connectionString: string;
  ssl: false | { rejectUnauthorized: false };
  host: string;
  port: string;
  isSupabase: boolean;
  isTransactionPooler: boolean;
  isDirectSupabaseHost: boolean;
}

/**
 * Normalizes a PostgreSQL connection string for Supabase (Free Plan / Session Pooler) & Render:
 * - Strips `sslmode` query params (unless `disable`) so `pg` v8+ does not override
 *   `ssl: { rejectUnauthorized: false }` and fail with SELF_SIGNED_CERT_IN_CHAIN.
 * - Detects localhost vs remote TLS, Supabase pooler vs direct IPv6 host, and transaction pooler port.
 */
export function createPgPoolConfig(rawUrl: string): NormalizedPgConfig {
  const trimmed = rawUrl.trim();
  let connectionString = trimmed;
  let host = 'unknown';
  let port = '5432';
  let isLocal = false;
  let sslMode = '';

  try {
    const parsed = new URL(trimmed);
    host = parsed.hostname || 'unknown';
    port = parsed.port || '5432';
    isLocal =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '[::1]';
    sslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();

    if (sslMode && sslMode !== 'disable') {
      parsed.searchParams.delete('sslmode');
      connectionString = parsed.toString();
    }
  } catch {
    isLocal = /localhost|127\.0\.0\.1/i.test(trimmed);
    const sslMatch = trimmed.match(/[?&]sslmode=([^&]+)/i);
    sslMode = sslMatch ? sslMatch[1].toLowerCase() : '';
    if (sslMode && sslMode !== 'disable') {
      connectionString = trimmed
        .replace(/([?&])sslmode=[^&]+&?/i, '$1')
        .replace(/[?&]$/, '');
    }
  }

  const isSupabase = /\.supabase\.(co|com|net)$/i.test(host) || /supabase/i.test(host);
  const isDirectSupabaseHost = /^db\.[^.]+\.supabase\.co$/i.test(host);
  const isTransactionPooler = port === '6543';

  return {
    connectionString,
    ssl: isLocal || sslMode === 'disable' ? false : { rejectUnauthorized: false },
    host,
    port,
    isSupabase,
    isTransactionPooler,
    isDirectSupabaseHost,
  };
}

export const SCHEMA_AND_MIGRATIONS_SQL = `
  CREATE TABLE IF NOT EXISTS teachers (
    id VARCHAR(128) PRIMARY KEY,
    name TEXT NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password TEXT NOT NULL,
    is_admin BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS students (
    id VARCHAR(128) PRIMARY KEY,
    name TEXT NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password TEXT NOT NULL,
    teacher_id VARCHAR(128),
    teacher_name TEXT,
    class_name TEXT,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS lessons (
    id VARCHAR(128) PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    background_info_text TEXT DEFAULT '',
    background_info_image_url TEXT,
    level VARCHAR(16) NOT NULL,
    media_type VARCHAR(32) NOT NULL,
    media_url TEXT NOT NULL,
    duration NUMERIC DEFAULT 0,
    trim_start NUMERIC DEFAULT NULL,
    trim_end NUMERIC DEFAULT NULL,
    prevent_skipping BOOLEAN DEFAULT FALSE,
    thumbnail_url TEXT,
    teacher_id VARCHAR(128),
    teacher_name TEXT,
    is_published BOOLEAN DEFAULT TRUE,
    captions JSONB DEFAULT '[]'::jsonb,
    questions JSONB DEFAULT '[]'::jsonb,
    difficult_words JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS student_lessons (
    id VARCHAR(128) PRIMARY KEY,
    student_id VARCHAR(128) NOT NULL,
    lesson_data JSONB NOT NULL,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_student_lessons_student_id ON student_lessons(student_id);

  CREATE TABLE IF NOT EXISTS session_reports (
    session_id VARCHAR(128) PRIMARY KEY,
    lesson_id VARCHAR(128),
    lesson_title TEXT,
    teacher_id VARCHAR(128),
    teacher_name TEXT,
    mode VARCHAR(32) NOT NULL,
    pin VARCHAR(32),
    data JSONB NOT NULL,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS student_vocab (
    id VARCHAR(255) PRIMARY KEY,
    student_id VARCHAR(128) NOT NULL,
    word TEXT NOT NULL,
    vocab_data JSONB NOT NULL,
    saved_at BIGINT NOT NULL,
    lesson_id VARCHAR(128),
    lesson_title TEXT,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_student_vocab_student_id ON student_vocab(student_id);

  CREATE TABLE IF NOT EXISTS live_sessions (
    pin VARCHAR(32) PRIMARY KEY,
    lesson_id VARCHAR(128),
    teacher_id VARCHAR(128),
    is_completed BOOLEAN DEFAULT FALSE,
    session_data JSONB,
    ended_at BIGINT,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_live_sessions_teacher_active ON live_sessions(teacher_id, is_completed);

  -- Self-healing schema migrations for Render & Supabase tables
  ALTER TABLE students ADD COLUMN IF NOT EXISTS teacher_id VARCHAR(128);
  ALTER TABLE students ADD COLUMN IF NOT EXISTS teacher_name TEXT;
  ALTER TABLE students ADD COLUMN IF NOT EXISTS class_name TEXT;
  UPDATE students SET teacher_id = 'teacher-chuck', teacher_name = 'Chuck', class_name = 'Chuck''s Class' WHERE teacher_id IS NULL;

  ALTER TABLE teachers ADD COLUMN IF NOT EXISTS is_admin BOOLEAN DEFAULT FALSE;
  UPDATE teachers SET is_admin = TRUE WHERE LOWER(email) = 'chuckacr1501@gmail.com';

  ALTER TABLE lessons ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';
  ALTER TABLE lessons ADD COLUMN IF NOT EXISTS background_info_text TEXT DEFAULT '';
  ALTER TABLE lessons ADD COLUMN IF NOT EXISTS background_info_image_url TEXT;
  ALTER TABLE lessons ADD COLUMN IF NOT EXISTS trim_start NUMERIC DEFAULT NULL;
  ALTER TABLE lessons ADD COLUMN IF NOT EXISTS trim_end NUMERIC DEFAULT NULL;
  ALTER TABLE lessons ALTER COLUMN duration SET DEFAULT 0;
  ALTER TABLE lessons ALTER COLUMN trim_start DROP DEFAULT;
  ALTER TABLE lessons ALTER COLUMN trim_end DROP DEFAULT;
  ALTER TABLE lessons ADD COLUMN IF NOT EXISTS prevent_skipping BOOLEAN DEFAULT FALSE;
  ALTER TABLE lessons ADD COLUMN IF NOT EXISTS thumbnail_url TEXT;
  ALTER TABLE lessons ADD COLUMN IF NOT EXISTS teacher_id VARCHAR(128);
  ALTER TABLE lessons ADD COLUMN IF NOT EXISTS teacher_name TEXT;
  ALTER TABLE lessons ADD COLUMN IF NOT EXISTS is_published BOOLEAN DEFAULT TRUE;
  ALTER TABLE lessons ADD COLUMN IF NOT EXISTS captions JSONB DEFAULT '[]'::jsonb;
  ALTER TABLE lessons ADD COLUMN IF NOT EXISTS questions JSONB DEFAULT '[]'::jsonb;
  ALTER TABLE lessons ADD COLUMN IF NOT EXISTS difficult_words JSONB DEFAULT '[]'::jsonb;

  -- On Supabase, enable RLS without public policies so anon/Data API cannot read/write tables,
  -- while the backend postgres owner role retains full server-side access.
  DO $$
  BEGIN
    IF current_user IN ('postgres', 'supabase_admin') THEN
      ALTER TABLE teachers ENABLE ROW LEVEL SECURITY;
      ALTER TABLE students ENABLE ROW LEVEL SECURITY;
      ALTER TABLE lessons ENABLE ROW LEVEL SECURITY;
      ALTER TABLE student_lessons ENABLE ROW LEVEL SECURITY;
      ALTER TABLE session_reports ENABLE ROW LEVEL SECURITY;
      ALTER TABLE student_vocab ENABLE ROW LEVEL SECURITY;
      ALTER TABLE live_sessions ENABLE ROW LEVEL SECURITY;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END $$;

  -- Classroom LMS tables (Supabase PostgreSQL)
  CREATE TABLE IF NOT EXISTS classes (
    id VARCHAR(128) PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    level VARCHAR(32) DEFAULT '',
    join_code VARCHAR(16) UNIQUE NOT NULL,
    teacher_id VARCHAR(128) NOT NULL,
    teacher_name TEXT NOT NULL,
    created_at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_classes_teacher_id ON classes(teacher_id);

  CREATE TABLE IF NOT EXISTS class_enrollments (
    class_id VARCHAR(128) NOT NULL,
    student_id VARCHAR(128) NOT NULL,
    student_name TEXT NOT NULL,
    student_email TEXT DEFAULT '',
    enrolled_at BIGINT NOT NULL,
    PRIMARY KEY (class_id, student_id)
  );
  CREATE INDEX IF NOT EXISTS idx_class_enrollments_student_id ON class_enrollments(student_id);

  CREATE TABLE IF NOT EXISTS class_announcements (
    id VARCHAR(128) PRIMARY KEY,
    class_id VARCHAR(128) NOT NULL,
    author_id VARCHAR(128) NOT NULL,
    author_name TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT DEFAULT '',
    created_at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_class_announcements_class_id ON class_announcements(class_id);

  CREATE TABLE IF NOT EXISTS class_assignments (
    id VARCHAR(128) PRIMARY KEY,
    class_id VARCHAR(128) NOT NULL,
    teacher_id VARCHAR(128) NOT NULL,
    title TEXT NOT NULL,
    instructions TEXT DEFAULT '',
    module_type VARCHAR(32) NOT NULL DEFAULT 'listening',
    resource_id VARCHAR(128) NOT NULL,
    resource_title TEXT NOT NULL,
    max_score NUMERIC DEFAULT 0,
    due_at TEXT,
    created_at BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_class_assignments_class_id ON class_assignments(class_id);

  CREATE TABLE IF NOT EXISTS assignment_submissions (
    id VARCHAR(128) PRIMARY KEY,
    assignment_id VARCHAR(128) NOT NULL,
    class_id VARCHAR(128) NOT NULL,
    student_id VARCHAR(128) NOT NULL,
    student_name TEXT NOT NULL,
    answers JSONB DEFAULT '{}'::jsonb,
    auto_score NUMERIC DEFAULT 0,
    teacher_score NUMERIC,
    max_score NUMERIC DEFAULT 0,
    feedback TEXT DEFAULT '',
    status VARCHAR(24) NOT NULL DEFAULT 'submitted',
    submitted_at BIGINT NOT NULL,
    graded_at BIGINT,
    UNIQUE (assignment_id, student_id)
  );
  CREATE INDEX IF NOT EXISTS idx_assignment_submissions_class_id ON assignment_submissions(class_id);
  CREATE INDEX IF NOT EXISTS idx_assignment_submissions_assignment_id ON assignment_submissions(assignment_id);

  DO $$
  BEGIN
    IF current_user IN ('postgres', 'supabase_admin') THEN
      ALTER TABLE classes ENABLE ROW LEVEL SECURITY;
      ALTER TABLE class_enrollments ENABLE ROW LEVEL SECURITY;
      ALTER TABLE class_announcements ENABLE ROW LEVEL SECURITY;
      ALTER TABLE class_assignments ENABLE ROW LEVEL SECURITY;
      ALTER TABLE assignment_submissions ENABLE ROW LEVEL SECURITY;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END $$;
`;

export async function ensureSchema(client: pg.PoolClient | pg.Pool): Promise<void> {
  await client.query(SCHEMA_AND_MIGRATIONS_SQL);
}

// Default admin teacher: Chuck
export const DEFAULT_TEACHER: TeacherRecord = {
  id: 'teacher-chuck',
  name: 'Chuck',
  email: 'ChuckACR1501@gmail.com',
  password: 'password123',
  isAdmin: true,
};

// Fallback in-memory stores
let memoryTeachers: Record<string, TeacherRecord> = {
  'chuck': DEFAULT_TEACHER,
  'chuckacr1501@gmail.com': DEFAULT_TEACHER,
};
let memoryStudents: Record<string, StudentRecord> = {};
let memoryStudentLessons: Record<string, Lesson[]> = {};
let memoryStudentVocab: Record<string, SavedVocabItem[]> = {};
let memoryLessons: Lesson[] = [];
let memoryReports: any[] = [];

// Helper to safely parse JSON from file
function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (fs.existsSync(filePath)) {
      const data = fs.readFileSync(filePath, 'utf-8');
      return JSON.parse(data);
    }
  } catch (e) {
    console.warn(`[DB] Could not read ${filePath}:`, e);
  }
  return fallback;
}

function writeJsonSafe(filePath: string, data: any) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  } catch (e) {
    console.warn(`[DB] Could not write ${filePath}:`, e);
  }
}

/**
 * Initialize Database: Connects to Supabase / Render PostgreSQL or sets up local JSON fallback
 */
export async function initDatabase(initialLessons: Lesson[]) {
  const dbUrl = (process.env.DATABASE_URL || process.env.SUPABASE_DATABASE_URL || '').trim();

  if (dbUrl) {
    const pgConfig = createPgPoolConfig(dbUrl);
    const provider: 'supabase' | 'postgres' = pgConfig.isSupabase ? 'supabase' : 'postgres';

    try {
      console.log(
        `[DB] Connecting to ${provider === 'supabase' ? 'Supabase ' : ''}PostgreSQL (${pgConfig.host}:${pgConfig.port})...`
      );
      if (pgConfig.isDirectSupabaseHost) {
        console.warn(
          '[DB] Notice: Using direct Supabase host (db.*.supabase.co), which is IPv6-only on Free Plan. On IPv4 hosts like Render, use the Supabase Session Pooler URL (*.pooler.supabase.com:5432).'
        );
      }
      if (pgConfig.isTransactionPooler) {
        console.warn(
          '[DB] Notice: Port 6543 (Transaction Pooler) detected. For a persistent Express server, Session Pooler (port 5432) is recommended.'
        );
      }

      const parsedPoolMax = Number(process.env.DB_POOL_MAX);
      const poolMax = Number.isFinite(parsedPoolMax) && parsedPoolMax >= 2 ? parsedPoolMax : 10;

      pool = new Pool({
        connectionString: pgConfig.connectionString,
        ssl: pgConfig.ssl,
        max: poolMax,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 15000,
        keepAlive: true,
        keepAliveInitialDelayMillis: 10000,
      });

      // Prevent unhandled 'error' events when Supabase/Render pooler closes idle connections
      pool.on('error', (err) => {
        console.error('[DB] Unexpected PostgreSQL pool error:', err.message);
      });

      // Verify connection
      const client = await pool.connect();
      try {
        console.log('[DB] PostgreSQL connection established successfully.');

        // Create / migrate tables
        await ensureSchema(client);

        // Seed Chuck's default teacher record ONLY if not already present (preserves custom display name, email, and password)
        const existingAdminRes = await client.query(
          'SELECT id FROM teachers WHERE id = $1 OR LOWER(email) = LOWER($2) LIMIT 1',
          [DEFAULT_TEACHER.id, DEFAULT_TEACHER.email]
        );
        if (existingAdminRes.rows.length > 0) {
          await client.query(
            'UPDATE teachers SET is_admin = TRUE WHERE id = $1',
            [existingAdminRes.rows[0].id]
          );
        } else {
          await client.query(
            `INSERT INTO teachers (id, name, email, password, is_admin)
             VALUES ($1, $2, $3, $4, $5)`,
            [DEFAULT_TEACHER.id, DEFAULT_TEACHER.name, DEFAULT_TEACHER.email, DEFAULT_TEACHER.password, DEFAULT_TEACHER.isAdmin]
          );
        }

        // Seed initial catalog lessons only if table is completely empty
        const countRes = await client.query('SELECT COUNT(*) FROM lessons');
        const count = parseInt(countRes.rows[0].count, 10);
        if (count === 0 && initialLessons.length > 0) {
          console.log(`[DB] Seeding ${initialLessons.length} initial lessons into PostgreSQL...`);
          for (const l of initialLessons) {
            await client.query(`
              INSERT INTO lessons (
                id, title, description, level, media_type, media_url, duration, trim_start, trim_end,
                prevent_skipping, thumbnail_url, teacher_id, teacher_name, is_published,
                captions, questions, difficult_words
              ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
              ON CONFLICT (id) DO NOTHING;
            `, [
              l.id,
              l.title,
              l.description || '',
              l.level,
              l.mediaType,
              l.mediaUrl,
              l.duration || 0,
              l.trimStart && l.trimStart > 0 ? l.trimStart : null,
              l.trimEnd && l.trimEnd > 0 ? l.trimEnd : null,
              l.preventSkipping || false,
              l.thumbnailUrl || null,
              l.teacherId || 'teacher-chuck',
              l.teacherName || 'Chuck',
              l.isPublished !== false,
              JSON.stringify(l.captions || []),
              JSON.stringify(l.questions || []),
              JSON.stringify(l.difficultWords || []),
            ]);
          }
        }
      } finally {
        client.release();
      }

      isPostgresActive = true;
      dbStatus = {
        backend: 'postgres',
        connected: true,
        provider,
        host: pgConfig.host,
        port: pgConfig.port,
      };
      console.log(`[DB] ${provider === 'supabase' ? 'Supabase' : 'PostgreSQL'} tables ready.`);
      return;
    } catch (err: any) {
      console.error('[DB] Failed to initialize PostgreSQL, switching to local JSON fallback:', err?.message || err);
      isPostgresActive = false;
      dbStatus = {
        backend: 'json-fallback',
        connected: false,
        provider: 'local-json',
        host: pgConfig.host,
        port: pgConfig.port,
        lastError: err?.message || 'Connection failed',
      };
      if (pool) {
        try {
          await pool.end();
        } catch {
          // ignore cleanup failure
        }
        pool = null;
      }
    }
  } else {
    console.log('[DB] No DATABASE_URL provided. Operating with local persistent JSON fallback.');
    dbStatus = {
      backend: 'json-fallback',
      connected: false,
      provider: 'local-json',
    };
  }

  // Local JSON fallback initialization
  const savedTeachers = readJsonSafe<Record<string, TeacherRecord>>(TEACHERS_FILE, {});
  const savedChuck = Object.values(savedTeachers).find(
    (t) => t.id === 'teacher-chuck' || t.email?.toLowerCase() === 'chuckacr1501@gmail.com'
  );
  if (savedChuck) {
    savedChuck.isAdmin = true;
    const cleaned: Record<string, TeacherRecord> = {};
    Object.entries(savedTeachers).forEach(([k, val]) => {
      if (val && val.id !== savedChuck.id) {
        cleaned[k] = val;
      }
    });
    cleaned[savedChuck.email.toLowerCase()] = savedChuck;
    cleaned[savedChuck.name.toLowerCase()] = savedChuck;
    cleaned[savedChuck.id] = savedChuck;
    memoryTeachers = cleaned;
  } else if (Object.keys(savedTeachers).length > 0) {
    memoryTeachers = { ...savedTeachers };
  }
  // Guarantee primary admin is always marked Admin
  Object.values(memoryTeachers).forEach((t) => {
    if (t.id === 'teacher-chuck' || t.email?.toLowerCase() === 'chuckacr1501@gmail.com') {
      t.isAdmin = true;
    }
  });

  const savedStudents = readJsonSafe<Record<string, StudentRecord>>(STUDENTS_FILE, {});
  memoryStudents = { ...memoryStudents, ...savedStudents };
  // Ensure default teacher on legacy student records
  Object.values(memoryStudents).forEach((s) => {
    if (!s.teacherId) {
      s.teacherId = 'teacher-chuck';
      s.teacherName = 'Chuck';
      s.className = "Chuck's Class";
    }
  });

  const savedLessons = readJsonSafe<Lesson[]>(LESSONS_FILE, []);
  if (savedLessons && savedLessons.length > 0) {
    memoryLessons = savedLessons;
  } else {
    memoryLessons = initialLessons;
    writeJsonSafe(LESSONS_FILE, memoryLessons);
  }

  memoryReports = readJsonSafe<any[]>(REPORTS_FILE, []);
  memoryStudentLessons = readJsonSafe<Record<string, Lesson[]>>(STUDENT_LESSONS_FILE, {});
  memoryStudentVocab = readJsonSafe<Record<string, SavedVocabItem[]>>(STUDENT_VOCAB_FILE, {});
}

// -------------------------------------------------------------
// Teachers & Auth Operations
// -------------------------------------------------------------

export async function findTeacher(identifier: string): Promise<TeacherRecord | null> {
  const norm = identifier.trim().toLowerCase();

  if (isPostgresActive && pool) {
    try {
      const res = await pool.query(
        'SELECT * FROM teachers WHERE LOWER(email) = $1 OR LOWER(name) = $1 LIMIT 1',
        [norm]
      );
      if (res.rows.length > 0) {
        const row = res.rows[0];
        const isChuck = row.email.toLowerCase() === 'chuckacr1501@gmail.com';
        return {
          id: row.id,
          name: row.name,
          email: row.email,
          password: row.password,
          isAdmin: isChuck ? true : !!row.is_admin,
        };
      }
      return null;
    } catch (e) {
      console.error('[DB] Error querying teacher:', e);
    }
  }

  // Fallback
  const found = memoryTeachers[norm] ||
    Object.values(memoryTeachers).find((t) => t.email.toLowerCase() === norm || t.name.toLowerCase() === norm) ||
    null;
  if (found && found.email.toLowerCase() === 'chuckacr1501@gmail.com') {
    found.isAdmin = true;
  }
  return found;
}

export async function getTeacherById(id: string): Promise<TeacherRecord | null> {
  if (isPostgresActive && pool) {
    try {
      const res = await pool.query('SELECT * FROM teachers WHERE id = $1 LIMIT 1', [id]);
      if (res.rows.length > 0) {
        const row = res.rows[0];
        const isChuck = row.email.toLowerCase() === 'chuckacr1501@gmail.com';
        return {
          id: row.id,
          name: row.name,
          email: row.email,
          password: row.password,
          isAdmin: isChuck ? true : !!row.is_admin,
        };
      }
      return null;
    } catch (e) {
      console.error('[DB] Error querying teacher by id:', e);
    }
  }

  const found = Object.values(memoryTeachers).find((t) => t.id === id) || null;
  if (found && found.email.toLowerCase() === 'chuckacr1501@gmail.com') {
    found.isAdmin = true;
  }
  return found;
}

export async function addTeacher(newTeacher: TeacherRecord): Promise<TeacherRecord> {
  const isChuck = newTeacher.email.toLowerCase() === 'chuckacr1501@gmail.com';
  const teacherToAdd: TeacherRecord = {
    ...newTeacher,
    isAdmin: isChuck ? true : newTeacher.isAdmin,
  };

  if (isPostgresActive && pool) {
    try {
      await pool.query(
        `INSERT INTO teachers (id, name, email, password, is_admin)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (email) DO UPDATE SET password = EXCLUDED.password, name = EXCLUDED.name, is_admin = EXCLUDED.is_admin`,
        [teacherToAdd.id, teacherToAdd.name, teacherToAdd.email, teacherToAdd.password, teacherToAdd.isAdmin]
      );
      return teacherToAdd;
    } catch (e) {
      console.error('[DB] Error inserting teacher into PostgreSQL:', e);
    }
  }

  // Fallback
  memoryTeachers[teacherToAdd.email.toLowerCase()] = teacherToAdd;
  memoryTeachers[teacherToAdd.name.toLowerCase()] = teacherToAdd;
  memoryTeachers[teacherToAdd.id] = teacherToAdd;
  writeJsonSafe(TEACHERS_FILE, memoryTeachers);
  return teacherToAdd;
}

export async function updateTeacher(id: string, updates: { name?: string; email?: string; password?: string; isAdmin?: boolean }): Promise<TeacherRecord | null> {
  const existing = await getTeacherById(id);
  if (!existing) return null;

  const isChuck = (updates.email || existing.email).toLowerCase() === 'chuckacr1501@gmail.com' || existing.id === 'teacher-chuck';
  const updated: TeacherRecord = {
    id: existing.id,
    name: updates.name ? updates.name.trim() : existing.name,
    email: updates.email ? updates.email.trim() : existing.email,
    password: updates.password && updates.password.trim() ? updates.password.trim() : existing.password,
    isAdmin: isChuck ? true : updates.isAdmin !== undefined ? updates.isAdmin : existing.isAdmin,
  };

  if (isPostgresActive && pool) {
    try {
      await pool.query(
        `UPDATE teachers
         SET name = $1, email = $2, password = $3, is_admin = $4
         WHERE id = $5`,
        [updated.name, updated.email, updated.password, updated.isAdmin, id]
      );
    } catch (e) {
      console.error('[DB] Error updating teacher in PostgreSQL:', e);
    }
  }

  // Always keep fallback memory and JSON file synchronized
  Object.keys(memoryTeachers).forEach((key) => {
    if (memoryTeachers[key]?.id === id) {
      delete memoryTeachers[key];
    }
  });
  delete memoryTeachers[existing.email.toLowerCase()];
  delete memoryTeachers[existing.name.toLowerCase()];
  delete memoryTeachers[existing.id];
  memoryTeachers[updated.email.toLowerCase()] = updated;
  memoryTeachers[updated.name.toLowerCase()] = updated;
  memoryTeachers[updated.id] = updated;
  writeJsonSafe(TEACHERS_FILE, memoryTeachers);
  return updated;
}

export async function deleteTeacher(id: string): Promise<boolean> {
  if (isPostgresActive && pool) {
    try {
      await pool.query('DELETE FROM teachers WHERE id = $1', [id]);
      return true;
    } catch (e) {
      console.error('[DB] Error deleting teacher in PostgreSQL:', e);
    }
  }

  const existing = Object.values(memoryTeachers).find((t) => t.id === id);
  if (existing) {
    delete memoryTeachers[existing.email.toLowerCase()];
    delete memoryTeachers[existing.name.toLowerCase()];
    delete memoryTeachers[existing.id];
    writeJsonSafe(TEACHERS_FILE, memoryTeachers);
  }
  return true;
}

export async function getAllTeachers(): Promise<{ id: string; name: string; email: string; isAdmin: boolean; password?: string }[]> {
  if (isPostgresActive && pool) {
    try {
      const res = await pool.query('SELECT id, name, email, password, is_admin FROM teachers ORDER BY created_at ASC');
      return res.rows.map((r) => {
        const isChuck = r.email.toLowerCase() === 'chuckacr1501@gmail.com';
        return {
          id: r.id,
          name: r.name,
          email: r.email,
          password: r.password,
          isAdmin: isChuck ? true : !!r.is_admin,
        };
      });
    } catch (e) {
      console.error('[DB] Error fetching teachers:', e);
    }
  }

  // Fallback
  const list = Object.values(memoryTeachers);
  const seen = new Set<string>();
  return list.filter((t) => {
    const key = t.email.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map((t) => {
    const isChuck = t.email.toLowerCase() === 'chuckacr1501@gmail.com';
    return {
      id: t.id,
      name: t.name,
      email: t.email,
      password: t.password,
      isAdmin: isChuck ? true : t.isAdmin,
    };
  });
}

// -------------------------------------------------------------
// Lessons Operations
// -------------------------------------------------------------

function rowToLesson(row: any): Lesson {
  return {
    id: row.id,
    title: row.title,
    description: row.description || '',
    backgroundInfoText: row.background_info_text || undefined,
    backgroundInfoImageUrl: row.background_info_image_url || undefined,
    level: row.level,
    mediaType: row.media_type,
    mediaUrl: row.media_url,
    duration: row.duration !== null && row.duration !== undefined && Number(row.duration) > 0 ? Number(row.duration) : 0,
    trimStart: row.trim_start !== null && row.trim_start !== undefined && Number(row.trim_start) > 0 ? Number(row.trim_start) : undefined,
    trimEnd: row.trim_end !== null && row.trim_end !== undefined && Number(row.trim_end) > 0 ? Number(row.trim_end) : undefined,
    preventSkipping: !!row.prevent_skipping,
    thumbnailUrl: row.thumbnail_url || undefined,
    teacherId: row.teacher_id,
    teacherName: row.teacher_name,
    isPublished: row.is_published === null || row.is_published === undefined ? true : Boolean(row.is_published),
    captions: typeof row.captions === 'string' ? JSON.parse(row.captions) : (row.captions || []),
    questions: typeof row.questions === 'string' ? JSON.parse(row.questions) : (row.questions || []),
    difficultWords: typeof row.difficult_words === 'string' ? JSON.parse(row.difficult_words) : (row.difficult_words || []),
    createdAt: row.created_at ? new Date(row.created_at).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
  };
}

export async function getAllLessons(includeUnpublished: boolean): Promise<Lesson[]> {
  if (isPostgresActive && pool) {
    try {
      const query = includeUnpublished
        ? 'SELECT * FROM lessons ORDER BY created_at DESC'
        : 'SELECT * FROM lessons WHERE is_published IS NOT FALSE ORDER BY created_at DESC';
      const res = await pool.query(query);
      return res.rows.map(rowToLesson);
    } catch (e) {
      console.error('[DB] Error fetching lessons from PostgreSQL:', e);
    }
  }

  // Fallback
  return includeUnpublished
    ? memoryLessons
    : memoryLessons.filter((l) => l.isPublished !== false);
}

export async function getLessonById(id: string): Promise<Lesson | null> {
  if (isPostgresActive && pool) {
    try {
      const res = await pool.query('SELECT * FROM lessons WHERE id = $1 LIMIT 1', [id]);
      if (res.rows.length > 0) {
        return rowToLesson(res.rows[0]);
      }
      return null;
    } catch (e) {
      console.error('[DB] Error getting lesson by id:', e);
    }
  }

  return memoryLessons.find((l) => l.id === id) || null;
}

export async function saveLesson(lesson: Lesson): Promise<Lesson> {
  const normalizedDuration =
    typeof lesson.duration === 'number' && lesson.duration > 0 ? lesson.duration : 0;
  const normalizedTrimStart =
    typeof lesson.trimStart === 'number' && lesson.trimStart > 0 ? lesson.trimStart : undefined;
  const normalizedTrimEnd =
    typeof lesson.trimEnd === 'number' && lesson.trimEnd > (normalizedTrimStart || 0)
      ? lesson.trimEnd
      : undefined;

  const normalizedLesson: Lesson = {
    ...lesson,
    duration: normalizedDuration,
    trimStart: normalizedTrimStart,
    trimEnd: normalizedTrimEnd,
  };

  if (isPostgresActive && pool) {
    try {
      await pool.query(`
        INSERT INTO lessons (
          id, title, description, background_info_text, background_info_image_url,
          level, media_type, media_url, duration, trim_start, trim_end,
          prevent_skipping, thumbnail_url, teacher_id, teacher_name, is_published,
          captions, questions, difficult_words, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, CURRENT_TIMESTAMP)
        ON CONFLICT (id) DO UPDATE SET
          title = EXCLUDED.title,
          description = EXCLUDED.description,
          background_info_text = EXCLUDED.background_info_text,
          background_info_image_url = EXCLUDED.background_info_image_url,
          level = EXCLUDED.level,
          media_type = EXCLUDED.media_type,
          media_url = EXCLUDED.media_url,
          duration = EXCLUDED.duration,
          trim_start = EXCLUDED.trim_start,
          trim_end = EXCLUDED.trim_end,
          prevent_skipping = EXCLUDED.prevent_skipping,
          thumbnail_url = EXCLUDED.thumbnail_url,
          teacher_id = EXCLUDED.teacher_id,
          teacher_name = EXCLUDED.teacher_name,
          is_published = EXCLUDED.is_published,
          captions = EXCLUDED.captions,
          questions = EXCLUDED.questions,
          difficult_words = EXCLUDED.difficult_words,
          updated_at = CURRENT_TIMESTAMP;
      `, [
        normalizedLesson.id,
        normalizedLesson.title,
        normalizedLesson.description || '',
        normalizedLesson.backgroundInfoText || '',
        normalizedLesson.backgroundInfoImageUrl || null,
        normalizedLesson.level,
        normalizedLesson.mediaType,
        normalizedLesson.mediaUrl,
        normalizedLesson.duration,
        normalizedTrimStart ?? null,
        normalizedTrimEnd ?? null,
        normalizedLesson.preventSkipping || false,
        normalizedLesson.thumbnailUrl || null,
        normalizedLesson.teacherId || 'teacher-chuck',
        normalizedLesson.teacherName || 'Chuck',
        normalizedLesson.isPublished !== false,
        JSON.stringify(normalizedLesson.captions || []),
        JSON.stringify(normalizedLesson.questions || []),
        JSON.stringify(normalizedLesson.difficultWords || []),
      ]);
      return normalizedLesson;
    } catch (e) {
      console.error('[DB] Error saving lesson to PostgreSQL:', e);
    }
  }

  // Fallback
  const idx = memoryLessons.findIndex((l) => l.id === normalizedLesson.id);
  if (idx >= 0) {
    memoryLessons[idx] = normalizedLesson;
  } else {
    memoryLessons.unshift(normalizedLesson);
  }
  writeJsonSafe(LESSONS_FILE, memoryLessons);
  return normalizedLesson;
}

export async function deleteLesson(id: string): Promise<boolean> {
  if (isPostgresActive && pool) {
    try {
      await pool.query('DELETE FROM lessons WHERE id = $1', [id]);
      return true;
    } catch (e) {
      console.error('[DB] Error deleting lesson from PostgreSQL:', e);
    }
  }

  // Fallback
  memoryLessons = memoryLessons.filter((l) => l.id !== id);
  writeJsonSafe(LESSONS_FILE, memoryLessons);
  return true;
}

export async function setLessonPublishStatus(id: string, isPublished: boolean): Promise<boolean> {
  if (isPostgresActive && pool) {
    try {
      await pool.query('UPDATE lessons SET is_published = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2', [isPublished, id]);
      return true;
    } catch (e) {
      console.error('[DB] Error updating publish status:', e);
    }
  }

  // Fallback
  const l = memoryLessons.find((item) => item.id === id);
  if (l) {
    l.isPublished = isPublished;
    writeJsonSafe(LESSONS_FILE, memoryLessons);
    return true;
  }
  return false;
}

// -------------------------------------------------------------
// Session Reports Operations
// -------------------------------------------------------------

export async function getAllReports(role: string, studentId?: string): Promise<any[]> {
  if (isPostgresActive && pool) {
    try {
      const res = await pool.query('SELECT data FROM session_reports ORDER BY created_at DESC');
      let reports = res.rows.map((r) => typeof r.data === 'string' ? JSON.parse(r.data) : r.data);
      if (role === 'student' && studentId) {
        reports = reports.filter((rep: any) =>
          Array.isArray(rep.students) && rep.students.some((s: any) => s.id === studentId)
        );
      }
      return reports;
    } catch (e) {
      console.error('[DB] Error querying session reports:', e);
    }
  }

  // Fallback
  if (role === 'student' && studentId) {
    return memoryReports.filter((r) =>
      Array.isArray(r.students) && r.students.some((s: any) => s.id === studentId)
    );
  }
  return memoryReports;
}

export async function saveSessionReport(report: any): Promise<void> {
  if (isPostgresActive && pool) {
    try {
      await pool.query(`
        INSERT INTO session_reports (session_id, lesson_id, lesson_title, teacher_id, teacher_name, mode, pin, data)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (session_id) DO UPDATE SET data = EXCLUDED.data;
      `, [
        report.sessionId,
        report.lessonId || null,
        report.lessonTitle || '',
        report.teacherId || '',
        report.teacherName || '',
        report.mode || 'live',
        report.pin || '',
        JSON.stringify(report),
      ]);
      return;
    } catch (e) {
      console.error('[DB] Error saving session report to PostgreSQL:', e);
    }
  }

  // Fallback
  const existingIdx = memoryReports.findIndex((r) => r.sessionId === report.sessionId);
  if (existingIdx >= 0) {
    memoryReports[existingIdx] = report;
  } else {
    memoryReports.unshift(report);
  }
  writeJsonSafe(REPORTS_FILE, memoryReports);
}

export async function deleteSessionReport(sessionId: string): Promise<boolean> {
  if (isPostgresActive && pool) {
    try {
      await pool.query('DELETE FROM session_reports WHERE session_id = $1', [sessionId]);
      return true;
    } catch (e) {
      console.error('[DB] Error deleting session report from PostgreSQL:', e);
    }
  }

  // Fallback
  memoryReports = memoryReports.filter((r) => r.sessionId !== sessionId);
  writeJsonSafe(REPORTS_FILE, memoryReports);
  return true;
}

// -------------------------------------------------------------
// Student Accounts & Private Lessons Operations
// -------------------------------------------------------------

export async function findStudent(identifier: string): Promise<StudentRecord | null> {
  const norm = identifier.trim().toLowerCase();
  if (isPostgresActive && pool) {
    try {
      const res = await pool.query(
        'SELECT * FROM students WHERE LOWER(email) = $1 OR LOWER(name) = $1 LIMIT 1',
        [norm]
      );
      if (res.rows.length > 0) {
        const r = res.rows[0];
        return {
          id: r.id,
          name: r.name,
          email: r.email,
          password: r.password,
          createdAt: r.created_at,
          teacherId: r.teacher_id || 'teacher-chuck',
          teacherName: r.teacher_name || 'Chuck',
          className: r.class_name || (r.teacher_name ? `${r.teacher_name}'s Class` : "Chuck's Class"),
        };
      }
      return null;
    } catch (e) {
      console.error('[DB] Error finding student in PostgreSQL:', e);
    }
  }

  // Fallback
  return memoryStudents[norm] ||
    Object.values(memoryStudents).find((s) => s.email.toLowerCase() === norm || s.name.toLowerCase() === norm) ||
    null;
}

export async function getStudentById(id: string): Promise<StudentRecord | null> {
  if (isPostgresActive && pool) {
    try {
      const res = await pool.query('SELECT * FROM students WHERE id = $1 LIMIT 1', [id]);
      if (res.rows.length > 0) {
        const r = res.rows[0];
        return {
          id: r.id,
          name: r.name,
          email: r.email,
          password: r.password,
          createdAt: r.created_at,
          teacherId: r.teacher_id || 'teacher-chuck',
          teacherName: r.teacher_name || 'Chuck',
          className: r.class_name || (r.teacher_name ? `${r.teacher_name}'s Class` : "Chuck's Class"),
        };
      }
      return null;
    } catch (e) {
      console.error('[DB] Error finding student by id:', e);
    }
  }

  return Object.values(memoryStudents).find((s) => s.id === id) || null;
}

export async function addStudent(student: StudentRecord): Promise<StudentRecord> {
  const teacherId = student.teacherId || 'teacher-chuck';
  const teacherName = student.teacherName || 'Chuck';
  const className = student.className || `${teacherName}'s Class`;

  const record: StudentRecord = {
    ...student,
    teacherId,
    teacherName,
    className,
  };

  if (isPostgresActive && pool) {
    try {
      await pool.query(
        `INSERT INTO students (id, name, email, password, teacher_id, teacher_name, class_name)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (email) DO UPDATE SET
           password = EXCLUDED.password,
           name = EXCLUDED.name,
           teacher_id = EXCLUDED.teacher_id,
           teacher_name = EXCLUDED.teacher_name,
           class_name = EXCLUDED.class_name`,
        [record.id, record.name, record.email, record.password, record.teacherId, record.teacherName, record.className]
      );
      return record;
    } catch (e) {
      console.error('[DB] Error adding student to PostgreSQL:', e);
    }
  }

  // Fallback
  memoryStudents[record.email.toLowerCase()] = record;
  memoryStudents[record.name.toLowerCase()] = record;
  memoryStudents[record.id] = record;
  writeJsonSafe(STUDENTS_FILE, memoryStudents);
  return record;
}

export async function updateStudent(id: string, updates: { name?: string; email?: string; password?: string; teacherId?: string; teacherName?: string; className?: string }): Promise<StudentRecord | null> {
  const existing = await getStudentById(id);
  if (!existing) return null;

  const updated: StudentRecord = {
    id: existing.id,
    name: updates.name ? updates.name.trim() : existing.name,
    email: updates.email ? updates.email.trim() : existing.email,
    password: updates.password ? updates.password.trim() : existing.password,
    createdAt: existing.createdAt,
    teacherId: updates.teacherId !== undefined ? updates.teacherId : existing.teacherId,
    teacherName: updates.teacherName !== undefined ? updates.teacherName : existing.teacherName,
    className: updates.className !== undefined ? updates.className : existing.className,
  };

  if (isPostgresActive && pool) {
    try {
      await pool.query(
        `UPDATE students
         SET name = $1, email = $2, password = $3, teacher_id = $4, teacher_name = $5, class_name = $6
         WHERE id = $7`,
        [updated.name, updated.email, updated.password, updated.teacherId, updated.teacherName, updated.className, id]
      );
      return updated;
    } catch (e) {
      console.error('[DB] Error updating student in PostgreSQL:', e);
    }
  }

  // Fallback memory / JSON
  delete memoryStudents[existing.email.toLowerCase()];
  delete memoryStudents[existing.name.toLowerCase()];
  memoryStudents[updated.email.toLowerCase()] = updated;
  memoryStudents[updated.name.toLowerCase()] = updated;
  memoryStudents[updated.id] = updated;
  writeJsonSafe(STUDENTS_FILE, memoryStudents);
  return updated;
}

export async function getAllStudents(filterTeacherId?: string): Promise<StudentRecord[]> {
  if (isPostgresActive && pool) {
    try {
      const query = filterTeacherId
        ? 'SELECT id, name, email, password, created_at, teacher_id, teacher_name, class_name FROM students WHERE teacher_id = $1 ORDER BY created_at DESC'
        : 'SELECT id, name, email, password, created_at, teacher_id, teacher_name, class_name FROM students ORDER BY created_at DESC';
      const params = filterTeacherId ? [filterTeacherId] : [];
      const res = await pool.query(query, params);
      return res.rows.map((r) => ({
        id: r.id,
        name: r.name,
        email: r.email,
        password: r.password,
        createdAt: r.created_at,
        teacherId: r.teacher_id || 'teacher-chuck',
        teacherName: r.teacher_name || 'Chuck',
        className: r.class_name || (r.teacher_name ? `${r.teacher_name}'s Class` : "Chuck's Class"),
      }));
    } catch (e) {
      console.error('[DB] Error fetching all students from PostgreSQL:', e);
    }
  }

  // Fallback memory / JSON
  const list = Object.values(memoryStudents);
  const seen = new Set<string>();
  const unique = list.filter((s) => {
    const key = s.id || s.email.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map((s) => ({
    id: s.id,
    name: s.name,
    email: s.email,
    password: s.password,
    createdAt: s.createdAt || new Date().toISOString(),
    teacherId: s.teacherId || 'teacher-chuck',
    teacherName: s.teacherName || 'Chuck',
    className: s.className || (s.teacherName ? `${s.teacherName}'s Class` : "Chuck's Class"),
  }));

  if (filterTeacherId) {
    return unique.filter((s) => s.teacherId === filterTeacherId);
  }
  return unique;
}

export async function deleteStudent(studentId: string): Promise<boolean> {
  if (isPostgresActive && pool) {
    try {
      await pool.query('DELETE FROM student_lessons WHERE student_id = $1', [studentId]);
      await pool.query('DELETE FROM student_vocab WHERE student_id = $1', [studentId]);
      await pool.query('DELETE FROM students WHERE id = $1', [studentId]);
      return true;
    } catch (e) {
      console.error('[DB] Error deleting student from PostgreSQL:', e);
    }
  }

  // Fallback memory / JSON
  delete memoryStudentLessons[studentId];
  delete memoryStudentVocab[studentId];
  for (const k of Object.keys(memoryStudents)) {
    if (memoryStudents[k].id === studentId) {
      delete memoryStudents[k];
    }
  }
  writeJsonSafe(STUDENTS_FILE, memoryStudents);
  writeJsonSafe(STUDENT_LESSONS_FILE, memoryStudentLessons);
  writeJsonSafe(STUDENT_VOCAB_FILE, memoryStudentVocab);
  return true;
}

export async function getStudentLessons(studentId: string): Promise<Lesson[]> {
  if (isPostgresActive && pool) {
    try {
      const res = await pool.query(
        'SELECT lesson_data FROM student_lessons WHERE student_id = $1 ORDER BY updated_at DESC',
        [studentId]
      );
      return res.rows.map((r) => typeof r.lesson_data === 'string' ? JSON.parse(r.lesson_data) : r.lesson_data);
    } catch (e) {
      console.error('[DB] Error getting student private lessons from PostgreSQL:', e);
    }
  }

  // Fallback
  return memoryStudentLessons[studentId] || [];
}

export async function saveStudentLesson(studentId: string, lesson: Lesson): Promise<Lesson> {
  const markedLesson: Lesson = {
    ...lesson,
    isLocalStudentOnly: true,
  };

  if (isPostgresActive && pool) {
    try {
      await pool.query(
        `INSERT INTO student_lessons (id, student_id, lesson_data, updated_at)
         VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
         ON CONFLICT (id) DO UPDATE SET lesson_data = EXCLUDED.lesson_data, updated_at = CURRENT_TIMESTAMP`,
        [markedLesson.id, studentId, JSON.stringify(markedLesson)]
      );
      return markedLesson;
    } catch (e) {
      console.error('[DB] Error saving student private lesson to PostgreSQL:', e);
    }
  }

  // Fallback
  const list = memoryStudentLessons[studentId] || [];
  const idx = list.findIndex((l) => l.id === markedLesson.id);
  if (idx >= 0) {
    list[idx] = markedLesson;
  } else {
    list.unshift(markedLesson);
  }
  memoryStudentLessons[studentId] = list;
  writeJsonSafe(STUDENT_LESSONS_FILE, memoryStudentLessons);
  return markedLesson;
}

export async function deleteStudentLesson(studentId: string, lessonId: string): Promise<boolean> {
  if (isPostgresActive && pool) {
    try {
      await pool.query(
        'DELETE FROM student_lessons WHERE id = $1 AND student_id = $2',
        [lessonId, studentId]
      );
      return true;
    } catch (e) {
      console.error('[DB] Error deleting student private lesson from PostgreSQL:', e);
    }
  }

  // Fallback
  if (memoryStudentLessons[studentId]) {
    memoryStudentLessons[studentId] = memoryStudentLessons[studentId].filter((l) => l.id !== lessonId);
    writeJsonSafe(STUDENT_LESSONS_FILE, memoryStudentLessons);
  }
  return true;
}

// -------------------------------------------------------------
// Student Saved Vocabulary Operations
// -------------------------------------------------------------

function normalizeSavedVocabItem(raw: SavedVocabItem): SavedVocabItem {
  return {
    ...raw,
    word: String(raw.word || '').trim(),
    savedAt: Number(raw.savedAt) || Date.now(),
    lessonId: raw.lessonId || undefined,
    lessonTitle: raw.lessonTitle || undefined,
  };
}

export async function getStudentSavedVocab(studentId: string): Promise<SavedVocabItem[]> {
  if (!studentId) return [];
  if (isPostgresActive && pool) {
    try {
      const res = await pool.query(
        'SELECT vocab_data, saved_at, lesson_id, lesson_title FROM student_vocab WHERE student_id = $1 ORDER BY saved_at DESC',
        [studentId]
      );
      return res.rows.map((r) => {
        const data = typeof r.vocab_data === 'string' ? JSON.parse(r.vocab_data) : r.vocab_data;
        return normalizeSavedVocabItem({
          ...data,
          savedAt: Number(r.saved_at) || data.savedAt || Date.now(),
          lessonId: r.lesson_id || data.lessonId,
          lessonTitle: r.lesson_title || data.lessonTitle,
        });
      });
    } catch (e) {
      console.error('[DB] Error getting student saved vocabulary from PostgreSQL:', e);
    }
  }

  return [...(memoryStudentVocab[studentId] || [])].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
}

export async function saveStudentSavedVocabWord(
  studentId: string,
  item: SavedVocabItem
): Promise<SavedVocabItem[]> {
  const normalized = normalizeSavedVocabItem(item);
  if (!studentId || !normalized.word) return getStudentSavedVocab(studentId);
  const wordKey = normalized.word.toLowerCase();
  const rowId = `${studentId}::${wordKey}`;

  if (isPostgresActive && pool) {
    try {
      await pool.query(
        `INSERT INTO student_vocab (id, student_id, word, vocab_data, saved_at, lesson_id, lesson_title)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO UPDATE SET
           word = EXCLUDED.word,
           vocab_data = EXCLUDED.vocab_data,
           saved_at = EXCLUDED.saved_at,
           lesson_id = EXCLUDED.lesson_id,
           lesson_title = EXCLUDED.lesson_title`,
        [
          rowId,
          studentId,
          normalized.word,
          JSON.stringify(normalized),
          normalized.savedAt,
          normalized.lessonId || null,
          normalized.lessonTitle || null,
        ]
      );
      return await getStudentSavedVocab(studentId);
    } catch (e) {
      console.error('[DB] Error saving student vocabulary word to PostgreSQL:', e);
    }
  }

  const existing = memoryStudentVocab[studentId] || [];
  const filtered = existing.filter((w) => w.word.trim().toLowerCase() !== wordKey);
  memoryStudentVocab[studentId] = [normalized, ...filtered];
  writeJsonSafe(STUDENT_VOCAB_FILE, memoryStudentVocab);
  return memoryStudentVocab[studentId];
}

export async function deleteStudentSavedVocabWord(
  studentId: string,
  word: string
): Promise<SavedVocabItem[]> {
  const wordKey = (word || '').trim().toLowerCase();
  if (!studentId || !wordKey) return getStudentSavedVocab(studentId);
  const rowId = `${studentId}::${wordKey}`;

  if (isPostgresActive && pool) {
    try {
      await pool.query(
        'DELETE FROM student_vocab WHERE id = $1 OR (student_id = $2 AND LOWER(word) = $3)',
        [rowId, studentId, wordKey]
      );
      return await getStudentSavedVocab(studentId);
    } catch (e) {
      console.error('[DB] Error deleting student vocabulary word from PostgreSQL:', e);
    }
  }

  const existing = memoryStudentVocab[studentId] || [];
  memoryStudentVocab[studentId] = existing.filter((w) => w.word.trim().toLowerCase() !== wordKey);
  writeJsonSafe(STUDENT_VOCAB_FILE, memoryStudentVocab);
  return memoryStudentVocab[studentId];
}

export async function syncStudentSavedVocab(
  studentId: string,
  localItems: SavedVocabItem[]
): Promise<SavedVocabItem[]> {
  if (!studentId) return [];
  const validLocal = Array.isArray(localItems)
    ? localItems.map(normalizeSavedVocabItem).filter((w) => w.word.length > 0)
    : [];

  if (validLocal.length > 0) {
    const existing = await getStudentSavedVocab(studentId);
    const existingKeys = new Set(existing.map((w) => w.word.trim().toLowerCase()));
    for (const item of validLocal) {
      const key = item.word.toLowerCase();
      if (!existingKeys.has(key)) {
        existingKeys.add(key);
        await saveStudentSavedVocabWord(studentId, item);
      }
    }
  }

  return await getStudentSavedVocab(studentId);
}

// ==========================================
// Live Classroom Session Persistence (Supabase / PostgreSQL)
// ==========================================

const ENDED_PIN_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export async function loadPersistedLiveSessionsFromDb(): Promise<{
  liveSessions: Record<string, any>;
  endedSessionPins: Record<string, number>;
} | null> {
  if (!isPostgresActive || !pool) return null;
  try {
    const cutoff = Date.now() - ENDED_PIN_RETENTION_MS;
    await pool.query(
      'DELETE FROM live_sessions WHERE is_completed = TRUE AND ended_at IS NOT NULL AND ended_at < $1',
      [cutoff]
    );
    const { rows } = await pool.query(
      'SELECT pin, is_completed, session_data, ended_at FROM live_sessions'
    );
    const liveSessions: Record<string, any> = {};
    const endedSessionPins: Record<string, number> = {};
    for (const row of rows) {
      if (row.is_completed) {
        endedSessionPins[row.pin] = Number(row.ended_at || Date.now());
      } else if (row.session_data && typeof row.session_data === 'object') {
        liveSessions[row.pin] = row.session_data;
      }
    }
    return { liveSessions, endedSessionPins };
  } catch (e) {
    console.error('[DB] Error loading live sessions from PostgreSQL:', e);
    return null;
  }
}

export async function upsertLiveSessionInDb(session: any): Promise<void> {
  if (!isPostgresActive || !pool || !session?.pin) return;
  try {
    await pool.query(
      `INSERT INTO live_sessions (pin, lesson_id, teacher_id, is_completed, session_data, ended_at, updated_at)
       VALUES ($1, $2, $3, FALSE, $4, NULL, CURRENT_TIMESTAMP)
       ON CONFLICT (pin) DO UPDATE SET
         lesson_id = EXCLUDED.lesson_id,
         teacher_id = EXCLUDED.teacher_id,
         is_completed = FALSE,
         session_data = EXCLUDED.session_data,
         ended_at = NULL,
         updated_at = CURRENT_TIMESTAMP`,
      [
        session.pin,
        session.lessonId || null,
        session.teacherId || null,
        JSON.stringify(session),
      ]
    );
  } catch (e) {
    console.error('[DB] Error saving live session to PostgreSQL:', e);
  }
}

export async function markLiveSessionEndedInDb(
  pin: string,
  lessonId?: string,
  teacherId?: string,
  endedAt: number = Date.now()
): Promise<void> {
  if (!isPostgresActive || !pool || !pin) return;
  try {
    await pool.query(
      `INSERT INTO live_sessions (pin, lesson_id, teacher_id, is_completed, session_data, ended_at, updated_at)
       VALUES ($1, $2, $3, TRUE, NULL, $4, CURRENT_TIMESTAMP)
       ON CONFLICT (pin) DO UPDATE SET
         is_completed = TRUE,
         session_data = NULL,
         ended_at = EXCLUDED.ended_at,
         updated_at = CURRENT_TIMESTAMP`,
      [pin, lessonId || null, teacherId || null, endedAt]
    );
  } catch (e) {
    console.error('[DB] Error marking live session ended in PostgreSQL:', e);
  }
}

// ==========================================
// Classroom LMS Store (Supabase / PostgreSQL + local JSON fallback)
// ==========================================

export interface ClassroomStoreData {
  classes: Array<{
    id: string;
    name: string;
    description: string;
    level: string;
    joinCode: string;
    teacherId: string;
    teacherName: string;
    createdAt: number;
  }>;
  enrollments: Array<{
    classId: string;
    studentId: string;
    studentName: string;
    studentEmail: string;
    enrolledAt: number;
  }>;
  announcements: Array<{
    id: string;
    classId: string;
    authorId: string;
    authorName: string;
    title: string;
    body: string;
    createdAt: number;
  }>;
  assignments: Array<{
    id: string;
    classId: string;
    teacherId: string;
    title: string;
    instructions: string;
    moduleType: string;
    resourceId: string;
    resourceTitle: string;
    maxScore: number;
    dueAt: string | null;
    createdAt: number;
  }>;
  submissions: Array<{
    id: string;
    assignmentId: string;
    classId: string;
    studentId: string;
    studentName: string;
    answers: Record<string, any>;
    autoScore: number;
    teacherScore: number | null;
    maxScore: number;
    feedback: string;
    status: 'submitted' | 'graded';
    submittedAt: number;
    gradedAt: number | null;
  }>;
}

const emptyClassroomStore = (): ClassroomStoreData => ({
  classes: [],
  enrollments: [],
  announcements: [],
  assignments: [],
  submissions: [],
});

let memoryClassroom: ClassroomStoreData = (() => {
  try {
    if (fs.existsSync(CLASSROOM_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CLASSROOM_FILE, 'utf-8'));
      return {
        classes: Array.isArray(parsed?.classes) ? parsed.classes : [],
        enrollments: Array.isArray(parsed?.enrollments) ? parsed.enrollments : [],
        announcements: Array.isArray(parsed?.announcements) ? parsed.announcements : [],
        assignments: Array.isArray(parsed?.assignments) ? parsed.assignments : [],
        submissions: Array.isArray(parsed?.submissions) ? parsed.submissions : [],
      };
    }
  } catch {
    // ignore corrupt local fallback file
  }
  return emptyClassroomStore();
})();

function persistClassroomJson() {
  writeJsonSafe(CLASSROOM_FILE, memoryClassroom);
}

const mapClassRow = (r: any) => ({
  id: r.id,
  name: r.name,
  description: r.description || '',
  level: r.level || '',
  joinCode: r.join_code,
  teacherId: r.teacher_id,
  teacherName: r.teacher_name,
  studentCount: r.student_count !== undefined ? Number(r.student_count) : undefined,
  assignmentCount: r.assignment_count !== undefined ? Number(r.assignment_count) : undefined,
  createdAt: Number(r.created_at),
});

const mapEnrollmentRow = (r: any) => ({
  classId: r.class_id,
  studentId: r.student_id,
  studentName: r.student_name,
  studentEmail: r.student_email || '',
  enrolledAt: Number(r.enrolled_at),
});

const mapAnnouncementRow = (r: any) => ({
  id: r.id,
  classId: r.class_id,
  authorId: r.author_id,
  authorName: r.author_name,
  title: r.title,
  body: r.body || '',
  createdAt: Number(r.created_at),
});

const mapAssignmentRow = (r: any) => ({
  id: r.id,
  classId: r.class_id,
  teacherId: r.teacher_id,
  title: r.title,
  instructions: r.instructions || '',
  moduleType: r.module_type || 'listening',
  resourceId: r.resource_id,
  resourceTitle: r.resource_title,
  maxScore: Number(r.max_score || 0),
  dueAt: r.due_at || null,
  createdAt: Number(r.created_at),
});

const mapSubmissionRow = (r: any) => ({
  id: r.id,
  assignmentId: r.assignment_id,
  classId: r.class_id,
  studentId: r.student_id,
  studentName: r.student_name,
  answers: r.answers && typeof r.answers === 'object' ? r.answers : {},
  autoScore: Number(r.auto_score || 0),
  teacherScore: r.teacher_score !== null && r.teacher_score !== undefined ? Number(r.teacher_score) : null,
  maxScore: Number(r.max_score || 0),
  feedback: r.feedback || '',
  status: (r.status === 'graded' ? 'graded' : 'submitted') as 'submitted' | 'graded',
  submittedAt: Number(r.submitted_at),
  gradedAt: r.graded_at !== null && r.graded_at !== undefined ? Number(r.graded_at) : null,
});

export function generateClassJoinCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export async function getClassesForTeacher(teacherId: string, isAdmin: boolean) {
  if (isPostgresActive && pool) {
    try {
      const { rows } = await pool.query(
        `SELECT c.*,
                (SELECT COUNT(*) FROM class_enrollments e WHERE e.class_id = c.id) AS student_count,
                (SELECT COUNT(*) FROM class_assignments a WHERE a.class_id = c.id) AS assignment_count
         FROM classes c
         ${isAdmin ? '' : 'WHERE c.teacher_id = $1'}
         ORDER BY c.created_at DESC`,
        isAdmin ? [] : [teacherId]
      );
      return rows.map(mapClassRow);
    } catch (e) {
      console.error('[DB] Error loading teacher classes:', e);
    }
  }
  return memoryClassroom.classes
    .filter((c) => isAdmin || c.teacherId === teacherId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((c) => ({
      ...c,
      studentCount: memoryClassroom.enrollments.filter((e) => e.classId === c.id).length,
      assignmentCount: memoryClassroom.assignments.filter((a) => a.classId === c.id).length,
    }));
}

export async function getClassesForStudent(studentId: string) {
  if (isPostgresActive && pool) {
    try {
      const { rows } = await pool.query(
        `SELECT c.*,
                (SELECT COUNT(*) FROM class_enrollments e2 WHERE e2.class_id = c.id) AS student_count,
                (SELECT COUNT(*) FROM class_assignments a WHERE a.class_id = c.id) AS assignment_count
         FROM classes c
         INNER JOIN class_enrollments e ON e.class_id = c.id
         WHERE e.student_id = $1
         ORDER BY c.created_at DESC`,
        [studentId]
      );
      return rows.map(mapClassRow);
    } catch (e) {
      console.error('[DB] Error loading student classes:', e);
    }
  }
  const enrolledIds = new Set(
    memoryClassroom.enrollments.filter((e) => e.studentId === studentId).map((e) => e.classId)
  );
  return memoryClassroom.classes
    .filter((c) => enrolledIds.has(c.id))
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((c) => ({
      ...c,
      studentCount: memoryClassroom.enrollments.filter((e) => e.classId === c.id).length,
      assignmentCount: memoryClassroom.assignments.filter((a) => a.classId === c.id).length,
    }));
}

export async function getClassById(classId: string) {
  if (isPostgresActive && pool) {
    try {
      const { rows } = await pool.query(
        `SELECT c.*,
                (SELECT COUNT(*) FROM class_enrollments e WHERE e.class_id = c.id) AS student_count,
                (SELECT COUNT(*) FROM class_assignments a WHERE a.class_id = c.id) AS assignment_count
         FROM classes c WHERE c.id = $1`,
        [classId]
      );
      return rows[0] ? mapClassRow(rows[0]) : null;
    } catch (e) {
      console.error('[DB] Error getting class by id:', e);
    }
  }
  const c = memoryClassroom.classes.find((x) => x.id === classId);
  if (!c) return null;
  return {
    ...c,
    studentCount: memoryClassroom.enrollments.filter((e) => e.classId === c.id).length,
    assignmentCount: memoryClassroom.assignments.filter((a) => a.classId === c.id).length,
  };
}

export async function getClassByJoinCode(joinCode: string) {
  const normalized = joinCode.trim().toUpperCase();
  if (isPostgresActive && pool) {
    try {
      const { rows } = await pool.query(
        'SELECT * FROM classes WHERE UPPER(join_code) = $1',
        [normalized]
      );
      return rows[0] ? mapClassRow(rows[0]) : null;
    } catch (e) {
      console.error('[DB] Error finding class by join code:', e);
    }
  }
  return (
    memoryClassroom.classes.find((c) => c.joinCode.toUpperCase() === normalized) || null
  );
}

export async function createClassRecord(input: {
  id: string;
  name: string;
  description: string;
  level: string;
  joinCode: string;
  teacherId: string;
  teacherName: string;
}) {
  const createdAt = Date.now();
  if (isPostgresActive && pool) {
    try {
      await pool.query(
        `INSERT INTO classes (id, name, description, level, join_code, teacher_id, teacher_name, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          input.id,
          input.name,
          input.description,
          input.level,
          input.joinCode,
          input.teacherId,
          input.teacherName,
          createdAt,
        ]
      );
      return { ...input, studentCount: 0, assignmentCount: 0, createdAt };
    } catch (e) {
      console.error('[DB] Error creating class:', e);
      throw e;
    }
  }
  const rec = { ...input, createdAt };
  memoryClassroom.classes.unshift(rec);
  persistClassroomJson();
  return { ...rec, studentCount: 0, assignmentCount: 0 };
}

export async function updateClassJoinCode(classId: string, joinCode: string) {
  if (isPostgresActive && pool) {
    try {
      await pool.query('UPDATE classes SET join_code = $1 WHERE id = $2', [joinCode, classId]);
      return joinCode;
    } catch (e) {
      console.error('[DB] Error updating class join code:', e);
      throw e;
    }
  }
  const target = memoryClassroom.classes.find((c) => c.id === classId);
  if (target) {
    target.joinCode = joinCode;
    persistClassroomJson();
  }
  return joinCode;
}

export async function deleteClassRecord(classId: string) {
  if (isPostgresActive && pool) {
    try {
      await pool.query('DELETE FROM assignment_submissions WHERE class_id = $1', [classId]);
      await pool.query('DELETE FROM class_assignments WHERE class_id = $1', [classId]);
      await pool.query('DELETE FROM class_announcements WHERE class_id = $1', [classId]);
      await pool.query('DELETE FROM class_enrollments WHERE class_id = $1', [classId]);
      await pool.query('DELETE FROM classes WHERE id = $1', [classId]);
      return;
    } catch (e) {
      console.error('[DB] Error deleting class:', e);
      throw e;
    }
  }
  memoryClassroom.classes = memoryClassroom.classes.filter((c) => c.id !== classId);
  memoryClassroom.enrollments = memoryClassroom.enrollments.filter((e) => e.classId !== classId);
  memoryClassroom.announcements = memoryClassroom.announcements.filter((a) => a.classId !== classId);
  memoryClassroom.assignments = memoryClassroom.assignments.filter((a) => a.classId !== classId);
  memoryClassroom.submissions = memoryClassroom.submissions.filter((s) => s.classId !== classId);
  persistClassroomJson();
}

export async function getClassEnrollments(classId: string) {
  if (isPostgresActive && pool) {
    try {
      const { rows } = await pool.query(
        'SELECT * FROM class_enrollments WHERE class_id = $1 ORDER BY student_name ASC',
        [classId]
      );
      return rows.map(mapEnrollmentRow);
    } catch (e) {
      console.error('[DB] Error loading class enrollments:', e);
    }
  }
  return memoryClassroom.enrollments
    .filter((e) => e.classId === classId)
    .sort((a, b) => a.studentName.localeCompare(b.studentName));
}

export async function enrollStudentInClass(
  classId: string,
  student: { id: string; name: string; email?: string }
) {
  const enrolledAt = Date.now();
  if (isPostgresActive && pool) {
    try {
      await pool.query(
        `INSERT INTO class_enrollments (class_id, student_id, student_name, student_email, enrolled_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (class_id, student_id) DO UPDATE SET
           student_name = EXCLUDED.student_name,
           student_email = EXCLUDED.student_email`,
        [classId, student.id, student.name, student.email || '', enrolledAt]
      );
      return {
        classId,
        studentId: student.id,
        studentName: student.name,
        studentEmail: student.email || '',
        enrolledAt,
      };
    } catch (e) {
      console.error('[DB] Error enrolling student:', e);
      throw e;
    }
  }
  const existing = memoryClassroom.enrollments.find(
    (e) => e.classId === classId && e.studentId === student.id
  );
  if (existing) {
    existing.studentName = student.name;
    existing.studentEmail = student.email || '';
    persistClassroomJson();
    return existing;
  }
  const rec = {
    classId,
    studentId: student.id,
    studentName: student.name,
    studentEmail: student.email || '',
    enrolledAt,
  };
  memoryClassroom.enrollments.push(rec);
  persistClassroomJson();
  return rec;
}

export async function unenrollStudentFromClass(classId: string, studentId: string) {
  if (isPostgresActive && pool) {
    try {
      await pool.query(
        'DELETE FROM class_enrollments WHERE class_id = $1 AND student_id = $2',
        [classId, studentId]
      );
      return;
    } catch (e) {
      console.error('[DB] Error unenrolling student:', e);
      throw e;
    }
  }
  memoryClassroom.enrollments = memoryClassroom.enrollments.filter(
    (e) => !(e.classId === classId && e.studentId === studentId)
  );
  persistClassroomJson();
}

export async function getClassAnnouncements(classId: string) {
  if (isPostgresActive && pool) {
    try {
      const { rows } = await pool.query(
        'SELECT * FROM class_announcements WHERE class_id = $1 ORDER BY created_at DESC',
        [classId]
      );
      return rows.map(mapAnnouncementRow);
    } catch (e) {
      console.error('[DB] Error loading announcements:', e);
    }
  }
  return memoryClassroom.announcements
    .filter((a) => a.classId === classId)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function createClassAnnouncement(input: {
  id: string;
  classId: string;
  authorId: string;
  authorName: string;
  title: string;
  body: string;
}) {
  const createdAt = Date.now();
  if (isPostgresActive && pool) {
    try {
      await pool.query(
        `INSERT INTO class_announcements (id, class_id, author_id, author_name, title, body, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [input.id, input.classId, input.authorId, input.authorName, input.title, input.body, createdAt]
      );
      return { ...input, createdAt };
    } catch (e) {
      console.error('[DB] Error creating announcement:', e);
      throw e;
    }
  }
  const rec = { ...input, createdAt };
  memoryClassroom.announcements.unshift(rec);
  persistClassroomJson();
  return rec;
}

export async function deleteClassAnnouncement(announcementId: string, classId: string) {
  if (isPostgresActive && pool) {
    try {
      await pool.query(
        'DELETE FROM class_announcements WHERE id = $1 AND class_id = $2',
        [announcementId, classId]
      );
      return;
    } catch (e) {
      console.error('[DB] Error deleting announcement:', e);
      throw e;
    }
  }
  memoryClassroom.announcements = memoryClassroom.announcements.filter(
    (a) => !(a.id === announcementId && a.classId === classId)
  );
  persistClassroomJson();
}

export async function getClassAssignments(classId: string) {
  if (isPostgresActive && pool) {
    try {
      const { rows } = await pool.query(
        'SELECT * FROM class_assignments WHERE class_id = $1 ORDER BY created_at DESC',
        [classId]
      );
      return rows.map(mapAssignmentRow);
    } catch (e) {
      console.error('[DB] Error loading assignments:', e);
    }
  }
  return memoryClassroom.assignments
    .filter((a) => a.classId === classId)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function getAssignmentById(assignmentId: string) {
  if (isPostgresActive && pool) {
    try {
      const { rows } = await pool.query(
        'SELECT * FROM class_assignments WHERE id = $1',
        [assignmentId]
      );
      return rows[0] ? mapAssignmentRow(rows[0]) : null;
    } catch (e) {
      console.error('[DB] Error loading assignment:', e);
    }
  }
  return memoryClassroom.assignments.find((a) => a.id === assignmentId) || null;
}

export async function createClassAssignment(input: {
  id: string;
  classId: string;
  teacherId: string;
  title: string;
  instructions: string;
  moduleType: string;
  resourceId: string;
  resourceTitle: string;
  maxScore: number;
  dueAt: string | null;
}) {
  const createdAt = Date.now();
  if (isPostgresActive && pool) {
    try {
      await pool.query(
        `INSERT INTO class_assignments (id, class_id, teacher_id, title, instructions, module_type, resource_id, resource_title, max_score, due_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          input.id,
          input.classId,
          input.teacherId,
          input.title,
          input.instructions,
          input.moduleType,
          input.resourceId,
          input.resourceTitle,
          input.maxScore,
          input.dueAt,
          createdAt,
        ]
      );
      return { ...input, createdAt };
    } catch (e) {
      console.error('[DB] Error creating assignment:', e);
      throw e;
    }
  }
  const rec = { ...input, createdAt };
  memoryClassroom.assignments.unshift(rec);
  persistClassroomJson();
  return rec;
}

export async function deleteClassAssignment(assignmentId: string, classId: string) {
  if (isPostgresActive && pool) {
    try {
      await pool.query('DELETE FROM assignment_submissions WHERE assignment_id = $1', [assignmentId]);
      await pool.query('DELETE FROM class_assignments WHERE id = $1 AND class_id = $2', [
        assignmentId,
        classId,
      ]);
      return;
    } catch (e) {
      console.error('[DB] Error deleting assignment:', e);
      throw e;
    }
  }
  memoryClassroom.submissions = memoryClassroom.submissions.filter(
    (s) => s.assignmentId !== assignmentId
  );
  memoryClassroom.assignments = memoryClassroom.assignments.filter(
    (a) => !(a.id === assignmentId && a.classId === classId)
  );
  persistClassroomJson();
}

export async function getSubmissionsForClass(classId: string, studentId?: string) {
  if (isPostgresActive && pool) {
    try {
      const { rows } = await pool.query(
        studentId
          ? 'SELECT * FROM assignment_submissions WHERE class_id = $1 AND student_id = $2 ORDER BY submitted_at DESC'
          : 'SELECT * FROM assignment_submissions WHERE class_id = $1 ORDER BY submitted_at DESC',
        studentId ? [classId, studentId] : [classId]
      );
      return rows.map(mapSubmissionRow);
    } catch (e) {
      console.error('[DB] Error loading class submissions:', e);
    }
  }
  return memoryClassroom.submissions
    .filter((s) => s.classId === classId && (!studentId || s.studentId === studentId))
    .sort((a, b) => b.submittedAt - a.submittedAt);
}

export async function getSubmissionsForAssignment(assignmentId: string) {
  if (isPostgresActive && pool) {
    try {
      const { rows } = await pool.query(
        'SELECT * FROM assignment_submissions WHERE assignment_id = $1 ORDER BY submitted_at DESC',
        [assignmentId]
      );
      return rows.map(mapSubmissionRow);
    } catch (e) {
      console.error('[DB] Error loading assignment submissions:', e);
    }
  }
  return memoryClassroom.submissions
    .filter((s) => s.assignmentId === assignmentId)
    .sort((a, b) => b.submittedAt - a.submittedAt);
}

export async function getSubmissionById(submissionId: string) {
  if (isPostgresActive && pool) {
    try {
      const { rows } = await pool.query(
        'SELECT * FROM assignment_submissions WHERE id = $1',
        [submissionId]
      );
      return rows[0] ? mapSubmissionRow(rows[0]) : null;
    } catch (e) {
      console.error('[DB] Error loading submission by id:', e);
    }
  }
  return memoryClassroom.submissions.find((s) => s.id === submissionId) || null;
}

export async function upsertAssignmentSubmission(input: {
  id: string;
  assignmentId: string;
  classId: string;
  studentId: string;
  studentName: string;
  answers: Record<string, any>;
  autoScore: number;
  maxScore: number;
}) {
  const submittedAt = Date.now();
  if (isPostgresActive && pool) {
    try {
      const { rows } = await pool.query(
        `INSERT INTO assignment_submissions (id, assignment_id, class_id, student_id, student_name, answers, auto_score, teacher_score, max_score, feedback, status, submitted_at, graded_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, $8, '', 'submitted', $9, NULL)
         ON CONFLICT (assignment_id, student_id) DO UPDATE SET
           student_name = EXCLUDED.student_name,
           answers = EXCLUDED.answers,
           auto_score = EXCLUDED.auto_score,
           max_score = EXCLUDED.max_score,
           status = 'submitted',
           submitted_at = EXCLUDED.submitted_at
         RETURNING *`,
        [
          input.id,
          input.assignmentId,
          input.classId,
          input.studentId,
          input.studentName,
          JSON.stringify(input.answers || {}),
          input.autoScore,
          input.maxScore,
          submittedAt,
        ]
      );
      return mapSubmissionRow(rows[0]);
    } catch (e) {
      console.error('[DB] Error saving assignment submission:', e);
      throw e;
    }
  }
  const existing = memoryClassroom.submissions.find(
    (s) => s.assignmentId === input.assignmentId && s.studentId === input.studentId
  );
  if (existing) {
    existing.studentName = input.studentName;
    existing.answers = input.answers || {};
    existing.autoScore = input.autoScore;
    existing.maxScore = input.maxScore;
    existing.status = 'submitted';
    existing.submittedAt = submittedAt;
    persistClassroomJson();
    return existing;
  }
  const rec = {
    ...input,
    teacherScore: null,
    feedback: '',
    status: 'submitted' as const,
    submittedAt,
    gradedAt: null,
  };
  memoryClassroom.submissions.unshift(rec);
  persistClassroomJson();
  return rec;
}

export async function gradeAssignmentSubmission(
  submissionId: string,
  teacherScore: number | null,
  feedback: string
) {
  const gradedAt = Date.now();
  if (isPostgresActive && pool) {
    try {
      const { rows } = await pool.query(
        `UPDATE assignment_submissions
         SET teacher_score = $1, feedback = $2, status = 'graded', graded_at = $3
         WHERE id = $4
         RETURNING *`,
        [teacherScore, feedback, gradedAt, submissionId]
      );
      return rows[0] ? mapSubmissionRow(rows[0]) : null;
    } catch (e) {
      console.error('[DB] Error grading assignment submission:', e);
      throw e;
    }
  }
  const target = memoryClassroom.submissions.find((s) => s.id === submissionId);
  if (!target) return null;
  target.teacherScore = teacherScore;
  target.feedback = feedback;
  target.status = 'graded';
  target.gradedAt = gradedAt;
  persistClassroomJson();
  return target;
}



