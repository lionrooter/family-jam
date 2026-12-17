export interface StudentProfile {
  id: string;
  label: string;
}

export interface LessonMarker {
  id: string;
  timestampSec: number;
  type: 'student-turn' | 'section-note';
  studentId: string;
  text: string;
}

export interface PracticeChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface PracticeAssignment {
  id: string;
  studentId: string;
  pieceTitle: string;
  sectionLabel: string;
  coachingNotes: string[];
  targetTempoPct: number;
  songId?: string;
  checklist: PracticeChecklistItem[];
  createdAt: string;
}

export interface PracticePlanBundle {
  version: 1;
  sessionDate: string;
  summary: string;
  students: StudentProfile[];
  assignments: PracticeAssignment[];
}

export interface LessonWorkspaceState {
  students: StudentProfile[];
  assignments: PracticeAssignment[];
  localAnalyzerUrl: string;
  lastSummary: string;
}

const STORAGE_KEY = 'family-jam:lessons:v1';

export const DEFAULT_LESSON_WORKSPACE: LessonWorkspaceState = {
  students: [
    { id: 'student-1', label: 'Student 1' },
    { id: 'student-2', label: 'Student 2' },
  ],
  assignments: [],
  localAnalyzerUrl: '',
  lastSummary: '',
};

export function isValidLocalAnalyzerUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function formatTimestamp(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function loadLessonWorkspace(): LessonWorkspaceState {
  if (typeof window === 'undefined') return DEFAULT_LESSON_WORKSPACE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_LESSON_WORKSPACE;
    const parsed = JSON.parse(raw) as Partial<LessonWorkspaceState>;
    const students =
      Array.isArray(parsed.students) && parsed.students.length > 0
        ? parsed.students
            .filter(
              (s): s is StudentProfile =>
                Boolean(s && typeof s.id === 'string' && typeof s.label === 'string')
            )
            .map((s) => ({ id: s.id.slice(0, 32), label: s.label.trim().slice(0, 28) || 'Student' }))
        : DEFAULT_LESSON_WORKSPACE.students;

    const assignments = Array.isArray(parsed.assignments)
      ? parsed.assignments.filter(isValidAssignment)
      : [];

    const localAnalyzerUrl =
      typeof parsed.localAnalyzerUrl === 'string' && isValidLocalAnalyzerUrl(parsed.localAnalyzerUrl)
        ? parsed.localAnalyzerUrl.trim()
        : '';

    return {
      students,
      assignments,
      localAnalyzerUrl,
      lastSummary: typeof parsed.lastSummary === 'string' ? parsed.lastSummary.slice(0, 600) : '',
    };
  } catch {
    return DEFAULT_LESSON_WORKSPACE;
  }
}

export function saveLessonWorkspace(state: LessonWorkspaceState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in private browsing
  }
}

function isValidAssignment(raw: unknown): raw is PracticeAssignment {
  if (!raw || typeof raw !== 'object') return false;
  const a = raw as Record<string, unknown>;
  return (
    typeof a.id === 'string' &&
    typeof a.studentId === 'string' &&
    typeof a.pieceTitle === 'string' &&
    typeof a.sectionLabel === 'string' &&
    Array.isArray(a.coachingNotes) &&
    typeof a.targetTempoPct === 'number' &&
    Number.isFinite(a.targetTempoPct) &&
    Array.isArray(a.checklist)
  );
}

/**
 * Parses and sanitizes a PracticePlanBundle v1 JSON payload (e.g., from local Whisper + local LLM analyzer).
 */
export function parsePracticePlanJson(rawText: string): {
  bundle: PracticePlanBundle | null;
  error: string | null;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { bundle: null, error: 'Invalid JSON format. Please paste or upload valid Practice Plan JSON.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { bundle: null, error: 'Practice plan must be a JSON object.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.assignments) || obj.assignments.length === 0) {
    return {
      bundle: null,
      error: 'Practice plan JSON must include a non-empty "assignments" array.',
    };
  }

  const students: StudentProfile[] =
    Array.isArray(obj.students) && obj.students.length > 0
      ? obj.students
          .filter(
            (s): s is Record<string, unknown> =>
              Boolean(s && typeof s === 'object' && typeof (s as Record<string, unknown>).id === 'string')
          )
          .map((s, idx) => ({
            id: String(s.id).slice(0, 32),
            label:
              typeof s.label === 'string' && s.label.trim().length > 0
                ? s.label.trim().slice(0, 28)
                : `Student ${idx + 1}`,
          }))
      : DEFAULT_LESSON_WORKSPACE.students;

  const validStudentIds = new Set(students.map((s) => s.id));
  const fallbackStudentId = students[0].id;
  const nowIso = new Date().toISOString();

  const assignments: PracticeAssignment[] = [];
  for (let i = 0; i < obj.assignments.length; i++) {
    const item = obj.assignments[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const pieceTitle =
      typeof rec.pieceTitle === 'string' && rec.pieceTitle.trim().length > 0
        ? rec.pieceTitle.trim().slice(0, 80)
        : `Practice Piece ${i + 1}`;
    const sectionLabel =
      typeof rec.sectionLabel === 'string' && rec.sectionLabel.trim().length > 0
        ? rec.sectionLabel.trim().slice(0, 60)
        : 'Full Piece';
    const rawStudentId = typeof rec.studentId === 'string' ? rec.studentId : fallbackStudentId;
    const studentId = validStudentIds.has(rawStudentId) ? rawStudentId : fallbackStudentId;
    const targetTempoPct =
      typeof rec.targetTempoPct === 'number' && Number.isFinite(rec.targetTempoPct)
        ? Math.max(50, Math.min(125, Math.round(rec.targetTempoPct)))
        : 85;
    const coachingNotes = Array.isArray(rec.coachingNotes)
      ? rec.coachingNotes
          .filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
          .map((n) => n.trim().slice(0, 220))
          .slice(0, 8)
      : [];
    const checklist: PracticeChecklistItem[] = Array.isArray(rec.checklist)
      ? rec.checklist
          .map((c, cIdx) => {
            if (typeof c === 'string' && c.trim().length > 0) {
              return { id: `chk-${i}-${cIdx}`, text: c.trim().slice(0, 140), done: false };
            }
            if (c && typeof c === 'object' && typeof (c as Record<string, unknown>).text === 'string') {
              const cObj = c as Record<string, unknown>;
              return {
                id: typeof cObj.id === 'string' ? cObj.id.slice(0, 40) : `chk-${i}-${cIdx}`,
                text: String(cObj.text).trim().slice(0, 140),
                done: Boolean(cObj.done),
              };
            }
            return null;
          })
          .filter((c): c is PracticeChecklistItem => Boolean(c && c.text.length > 0))
          .slice(0, 10)
      : [];

    assignments.push({
      id:
        typeof rec.id === 'string' && rec.id.trim().length > 0
          ? rec.id.trim().slice(0, 48)
          : `assign-${Date.now()}-${i}`,
      studentId,
      pieceTitle,
      sectionLabel,
      coachingNotes,
      targetTempoPct,
      songId: typeof rec.songId === 'string' ? rec.songId.trim().slice(0, 60) : undefined,
      checklist:
        checklist.length > 0
          ? checklist
          : [{ id: `chk-${i}-0`, text: `Practice ${sectionLabel} slowly 3 times`, done: false }],
      createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : nowIso,
    });
  }

  if (assignments.length === 0) {
    return { bundle: null, error: 'No valid practice assignments were found in the JSON.' };
  }

  return {
    bundle: {
      version: 1,
      sessionDate:
        typeof obj.sessionDate === 'string' ? obj.sessionDate : nowIso.slice(0, 10),
      summary: typeof obj.summary === 'string' ? obj.summary.trim().slice(0, 500) : '',
      students,
      assignments,
    },
    error: null,
  };
}
