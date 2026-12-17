import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookmarkPlus,
  CheckCircle2,
  Circle,
  ClipboardList,
  Download,
  FileJson,
  Mic,
  Plus,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import type { Song } from '../types/music';
import {
  formatTimestamp,
  isValidLocalAnalyzerUrl,
  parsePracticePlanJson,
  type LessonMarker,
  type LessonWorkspaceState,
  type PracticeAssignment,
} from '../engine/practicePlan';
import {
  LocalLessonRecorder,
  type RecordedAudioClip,
  type RecorderStatus,
} from '../audio/lessonRecorder';

interface LessonsViewProps {
  songs: Song[];
  workspace: LessonWorkspaceState;
  onUpdateWorkspace: (next: LessonWorkspaceState) => void;
  onLaunchPractice: (assignment: PracticeAssignment) => void;
}

export const LessonsView: React.FC<LessonsViewProps> = ({
  songs,
  workspace,
  onUpdateWorkspace,
  onLaunchPractice,
}) => {
  const [selectedStudentId, setSelectedStudentId] = useState(
    workspace.students[0]?.id ?? 'student-1'
  );
  const [recorderStatus, setRecorderStatus] = useState<RecorderStatus>('idle');
  const [recorderMessage, setRecorderMessage] = useState(
    '100% local recording — audio stays on this device unless you explicitly send it to your own local analyzer.'
  );
  const [inputLevel, setInputLevel] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [markers, setMarkers] = useState<LessonMarker[]>([]);
  const [markerNoteDraft, setMarkerNoteDraft] = useState('');
  const [clip, setClip] = useState<RecordedAudioClip | null>(null);

  const [showImportPanel, setShowImportPanel] = useState(false);
  const [importJsonDraft, setImportJsonDraft] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newPieceTitle, setNewPieceTitle] = useState('');
  const [newSectionLabel, setNewSectionLabel] = useState('');
  const [newNotesText, setNewNotesText] = useState('');
  const [newTempoPct, setNewTempoPct] = useState(85);
  const [newLinkedSongId, setNewLinkedSongId] = useState('');

  const [analyzerDraftUrl, setAnalyzerDraftUrl] = useState(workspace.localAnalyzerUrl);
  const [analyzerBusy, setAnalyzerBusy] = useState(false);
  const [analyzerMessage, setAnalyzerMessage] = useState<string | null>(null);

  const recorderRef = useRef<LocalLessonRecorder | null>(null);
  const clipUrlRef = useRef<string | null>(null);

  useEffect(() => {
    const rec = new LocalLessonRecorder({
      onStatusChange: (status, msg) => {
        setRecorderStatus(status);
        setRecorderMessage(msg);
      },
      onLevel: setInputLevel,
      onElapsed: setElapsedSec,
      onClipReady: (nextClip) => {
        if (clipUrlRef.current) {
          URL.revokeObjectURL(clipUrlRef.current);
        }
        clipUrlRef.current = nextClip.url;
        setClip(nextClip);
      },
    });
    recorderRef.current = rec;
    return () => {
      rec.stop();
      if (clipUrlRef.current) {
        URL.revokeObjectURL(clipUrlRef.current);
      }
    };
  }, []);

  const activeStudent =
    workspace.students.find((s) => s.id === selectedStudentId) ?? workspace.students[0];

  const studentAssignments = workspace.assignments.filter(
    (a) => a.studentId === activeStudent.id
  );

  const startRecording = async () => {
    setMarkers([
      {
        id: `m-start-${Date.now()}`,
        timestampSec: 0,
        type: 'student-turn',
        studentId: activeStudent.id,
        text: `${activeStudent.label} starts lesson`,
      },
    ]);
    await recorderRef.current?.start();
  };

  const stopRecording = () => {
    recorderRef.current?.stop();
  };

  const switchStudentTurn = (targetStudentId: string) => {
    setSelectedStudentId(targetStudentId);
    if (recorderStatus === 'recording') {
      const target = workspace.students.find((s) => s.id === targetStudentId);
      setMarkers((prev) => [
        ...prev,
        {
          id: `m-turn-${Date.now()}`,
          timestampSec: elapsedSec,
          type: 'student-turn',
          studentId: targetStudentId,
          text: `Switched to ${target?.label ?? targetStudentId}`,
        },
      ]);
    }
  };

  const stampSectionMarker = (e: React.FormEvent) => {
    e.preventDefault();
    const note = markerNoteDraft.trim() || `Section note for ${activeStudent.label}`;
    setMarkers((prev) => [
      ...prev,
      {
        id: `m-note-${Date.now()}`,
        timestampSec: elapsedSec,
        type: 'section-note',
        studentId: activeStudent.id,
        text: note,
      },
    ]);
    setMarkerNoteDraft('');
  };

  const downloadAudio = () => {
    if (!clip) return;
    const a = document.createElement('a');
    a.href = clip.url;
    a.download = `lesson-${new Date().toISOString().slice(0, 10)}.${clip.extension}`;
    a.click();
  };

  const downloadMarkers = () => {
    const payload = {
      version: 1,
      recordedAt: clip?.createdAt ?? new Date().toISOString(),
      durationSec: clip?.durationSec ?? elapsedSec,
      students: workspace.students,
      markers,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lesson-markers-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const sendToLocalAnalyzer = async () => {
    if (!clip) return;
    const trimmed = analyzerDraftUrl.trim();
    if (!trimmed || !isValidLocalAnalyzerUrl(trimmed)) {
      setAnalyzerMessage('Enter a valid localhost or HTTPS local analyzer URL first.');
      return;
    }
    onUpdateWorkspace({ ...workspace, localAnalyzerUrl: trimmed });
    setAnalyzerBusy(true);
    setAnalyzerMessage('Sending audio + markers to your local analyzer…');

    try {
      const form = new FormData();
      form.append('audio', clip.blob, `lesson.${clip.extension}`);
      form.append(
        'markers',
        JSON.stringify({ students: workspace.students, markers })
      );
      const res = await fetch(trimmed, { method: 'POST', body: form });
      if (!res.ok) {
        throw new Error(`Analyzer returned HTTP ${res.status}`);
      }
      const text = await res.text();
      const { bundle, error } = parsePracticePlanJson(text);
      if (error || !bundle) {
        throw new Error(error ?? 'Unexpected analyzer response');
      }
      onUpdateWorkspace({
        ...workspace,
        localAnalyzerUrl: trimmed,
        students: bundle.students,
        assignments: [...bundle.assignments, ...workspace.assignments],
        lastSummary: bundle.summary || workspace.lastSummary,
      });
      setAnalyzerMessage(
        `Imported ${bundle.assignments.length} practice assignment(s) from local analyzer!`
      );
    } catch (err) {
      setAnalyzerMessage(
        `Local analyzer request failed: ${err instanceof Error ? err.message : 'network error'}`
      );
    } finally {
      setAnalyzerBusy(false);
    }
  };

  const handleImportJson = (rawText: string) => {
    const { bundle, error } = parsePracticePlanJson(rawText);
    if (error || !bundle) {
      setImportError(error ?? 'Could not parse practice plan.');
      setImportSuccess(null);
      return;
    }
    onUpdateWorkspace({
      ...workspace,
      students: bundle.students,
      assignments: [...bundle.assignments, ...workspace.assignments],
      lastSummary: bundle.summary || workspace.lastSummary,
    });
    setSelectedStudentId(bundle.students[0].id);
    setImportError(null);
    setImportSuccess(
      `Imported ${bundle.assignments.length} practice assignment(s) across ${bundle.students.length} student(s).`
    );
    setImportJsonDraft('');
    setShowImportPanel(false);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    handleImportJson(text);
    e.target.value = '';
  };

  const handleAddManualAssignment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPieceTitle.trim()) return;
    const notes = newNotesText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const assignment: PracticeAssignment = {
      id: `manual-${Date.now()}`,
      studentId: activeStudent.id,
      pieceTitle: newPieceTitle.trim().slice(0, 80),
      sectionLabel: newSectionLabel.trim().slice(0, 60) || 'Full Piece',
      coachingNotes: notes.length > 0 ? notes : ['Focus on steady tempo and relaxed hands.'],
      targetTempoPct: Math.max(50, Math.min(125, newTempoPct)),
      songId: newLinkedSongId || undefined,
      checklist: [
        {
          id: `chk-${Date.now()}-1`,
          text: `Play ${newSectionLabel.trim() || 'section'} at ${newTempoPct}% tempo 3 times cleanly`,
          done: false,
        },
        {
          id: `chk-${Date.now()}-2`,
          text: 'Check finger numbers and steady rhythm before speeding up',
          done: false,
        },
      ],
      createdAt: new Date().toISOString(),
    };
    onUpdateWorkspace({
      ...workspace,
      assignments: [assignment, ...workspace.assignments],
    });
    setNewPieceTitle('');
    setNewSectionLabel('');
    setNewNotesText('');
    setNewTempoPct(85);
    setNewLinkedSongId('');
    setShowAddForm(false);
  };

  const toggleChecklistItem = (assignmentId: string, itemId: string) => {
    onUpdateWorkspace({
      ...workspace,
      assignments: workspace.assignments.map((a) =>
        a.id !== assignmentId
          ? a
          : {
              ...a,
              checklist: a.checklist.map((item) =>
                item.id === itemId ? { ...item, done: !item.done } : item
              ),
            }
      ),
    });
  };

  const deleteAssignment = (assignmentId: string) => {
    onUpdateWorkspace({
      ...workspace,
      assignments: workspace.assignments.filter((a) => a.id !== assignmentId),
    });
  };

  const renameStudent = (studentId: string, label: string) => {
    onUpdateWorkspace({
      ...workspace,
      students: workspace.students.map((s) =>
        s.id === studentId ? { ...s, label: label.slice(0, 28) } : s
      ),
    });
  };

  const isRecording = recorderStatus === 'recording';

  return (
    <div className="grid gap-4 lg:grid-cols-12" data-testid="lessons-view">
      {/* Left Column: Local-Only Lesson Recorder & Live Student Turn Markers */}
      <section className="space-y-4 rounded-3xl border border-slate-800 bg-slate-900/90 p-4 shadow-xl sm:p-5 lg:col-span-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              100% Local Audio · Zero Cloud Upload
            </span>
            <h1 className="mt-1 text-xl font-black text-white">Lesson Recorder</h1>
          </div>
          <span
            className={`rounded-xl px-3 py-1.5 font-mono text-sm font-black ${
              isRecording ? 'bg-rose-500/20 text-rose-200' : 'bg-slate-950 text-slate-300'
            }`}
            data-testid="lesson-recorder-timer"
          >
            {formatTimestamp(elapsedSec)}
          </span>
        </div>

        {/* Record / Stop Primary Action */}
        <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950/80 p-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={isRecording ? stopRecording : () => void startRecording()}
              data-testid="lesson-record-btn"
              className={`inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-black shadow-lg transition ${
                isRecording
                  ? 'bg-rose-500 text-white hover:bg-rose-400'
                  : 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
              }`}
            >
              {isRecording ? <Square className="h-4 w-4 fill-current" /> : <Mic className="h-4 w-4" />}
              {isRecording ? 'Stop Recording' : 'Record Lesson Locally'}
            </button>
          </div>

          {/* Live audio level meter */}
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span>Level</span>
            <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full rounded-full transition-all duration-75 ${
                  isRecording ? 'bg-rose-400' : 'bg-slate-600'
                }`}
                style={{ width: `${Math.round(inputLevel * 100)}%` }}
              />
            </div>
          </div>

          <p
            className={`text-xs leading-relaxed ${
              recorderStatus === 'error' ? 'text-amber-200' : 'text-slate-400'
            }`}
            data-testid="lesson-recorder-status"
          >
            {recorderMessage}
          </p>
        </div>

        {/* Student Turn Switcher */}
        <div className="space-y-2.5 rounded-2xl border border-slate-800 bg-slate-950/75 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-300">
            <Users className="h-3.5 w-3.5" />
            Active Student Turn {isRecording && '· Tap to Mark Switch'}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {workspace.students.map((student) => {
              const active = student.id === activeStudent.id;
              return (
                <button
                  key={student.id}
                  type="button"
                  data-testid={`lesson-student-turn-${student.id}`}
                  onClick={() => switchStudentTurn(student.id)}
                  className={`min-h-[46px] rounded-xl border px-3 py-2 text-sm font-black transition ${
                    active
                      ? 'border-amber-400 bg-amber-400 text-slate-950 shadow'
                      : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
                  }`}
                >
                  {student.label}
                </button>
              );
            })}
          </div>

          {/* Quick section marker form */}
          <form onSubmit={stampSectionMarker} className="mt-2 flex gap-2">
            <input
              type="text"
              value={markerNoteDraft}
              onChange={(e) => setMarkerNoteDraft(e.target.value)}
              placeholder={`Stamp note (e.g. "Bars 1–8 left hand")…`}
              aria-label="Lesson section marker note"
              data-testid="lesson-marker-input"
              className="min-h-[44px] flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
            <button
              type="submit"
              data-testid="lesson-stamp-marker-btn"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-sky-400 px-3.5 text-xs font-black text-slate-950 hover:bg-sky-300"
            >
              <BookmarkPlus className="h-4 w-4" />
              Mark
            </button>
          </form>

          {markers.length > 0 && (
            <div className="max-h-36 space-y-1.5 overflow-y-auto pt-1" data-testid="lesson-markers-list">
              {markers.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs"
                >
                  <span className="font-mono font-bold text-amber-300">
                    {formatTimestamp(m.timestampSec)}
                  </span>
                  <span className="flex-1 truncate text-slate-200">{m.text}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recorded Clip Playback, Download & Optional Local Analyzer */}
        {clip && (
          <div className="space-y-3 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-3.5">
            <div className="flex items-center justify-between text-xs font-bold text-emerald-200">
              <span>Recorded Clip Ready ({formatTimestamp(clip.durationSec)})</span>
              <span className="uppercase">{clip.extension}</span>
            </div>
            <audio controls src={clip.url} className="w-full" />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={downloadAudio}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-emerald-400 px-3 py-2 text-xs font-black text-slate-950 hover:bg-emerald-300"
              >
                <Download className="h-4 w-4" />
                Download Audio
              </button>
              <button
                type="button"
                onClick={downloadMarkers}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-slate-800 px-3 py-2 text-xs font-bold text-slate-100 hover:bg-slate-700"
              >
                <FileJson className="h-4 w-4 text-amber-300" />
                Markers JSON
              </button>
            </div>
          </div>
        )}

        {/* Runtime-Configured Local Analyzer Endpoint (never hardcoded) */}
        <details className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3">
          <summary className="cursor-pointer text-xs font-bold text-slate-300">
            Optional Self-Hosted Local Analyzer Endpoint
          </summary>
          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
            Point to your own local-network script (`tools/local-lesson-analyzer/analyze_lesson.py --serve`) to
            transcribe & auto-split recordings into Practice Plans on owned hardware.
          </p>
          <div className="mt-2 flex gap-2">
            <input
              type="url"
              value={analyzerDraftUrl}
              onChange={(e) => setAnalyzerDraftUrl(e.target.value)}
              placeholder="http://localhost:8791/analyze"
              aria-label="Local analyzer URL"
              className="min-h-[44px] flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs text-white placeholder:text-slate-500"
            />
            <button
              type="button"
              disabled={!clip || analyzerBusy}
              onClick={() => void sendToLocalAnalyzer()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 text-xs font-black text-slate-950 hover:bg-amber-300 disabled:opacity-45"
            >
              <Send className="h-3.5 w-3.5" />
              {analyzerBusy ? 'Analyzing…' : 'Analyze'}
            </button>
          </div>
          {analyzerMessage && (
            <p className="mt-1.5 text-[11px] text-amber-200">{analyzerMessage}</p>
          )}
        </details>
      </section>

      {/* Right Column: Structured Per-Student Practice Plans & Section Notes */}
      <section className="space-y-4 rounded-3xl border border-slate-800 bg-slate-900/90 p-4 shadow-xl sm:p-5 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-amber-300">
              <ClipboardList className="h-3.5 w-3.5" />
              Structured Practice Plans
            </span>
            <h2 className="text-xl font-black text-white">
              {activeStudent.label}’s Weekly Assignments
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowImportPanel((v) => !v);
                setShowAddForm(false);
                setImportError(null);
              }}
              data-testid="toggle-import-plan-btn"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-100 hover:bg-slate-700"
            >
              <Upload className="h-4 w-4 text-sky-300" />
              Import Plan JSON
            </button>
            <button
              type="button"
              onClick={() => {
                setShowAddForm((v) => !v);
                setShowImportPanel(false);
              }}
              data-testid="toggle-add-assignment-btn"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-black text-slate-950 hover:bg-amber-300"
            >
              <Plus className="h-4 w-4" />
              Add Assignment
            </button>
          </div>
        </div>

        {/* Runtime-editable Student Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          {workspace.students.map((student) => {
            const active = student.id === activeStudent.id;
            const count = workspace.assignments.filter((a) => a.studentId === student.id).length;
            return (
              <div
                key={student.id}
                className={`flex items-center gap-1.5 rounded-xl border px-2 py-1 ${
                  active
                    ? 'border-amber-400 bg-amber-400/15'
                    : 'border-slate-800 bg-slate-950/75'
                }`}
              >
                <button
                  type="button"
                  data-testid={`plan-tab-${student.id}`}
                  onClick={() => setSelectedStudentId(student.id)}
                  className="min-h-[38px] px-2 text-xs font-extrabold text-white"
                >
                  {student.label} ({count})
                </button>
                {active && (
                  <input
                    type="text"
                    value={student.label}
                    aria-label={`Rename ${student.id}`}
                    onChange={(e) => renameStudent(student.id, e.target.value)}
                    className="w-24 rounded-lg bg-slate-950 px-2 py-1 text-[11px] font-semibold text-amber-200 focus:outline-none focus:ring-1 focus:ring-amber-400"
                  />
                )}
              </div>
            );
          })}
        </div>

        {importSuccess && (
          <div
            className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-bold text-emerald-200"
            data-testid="plan-import-success"
          >
            {importSuccess}
          </div>
        )}

        {/* Import JSON Panel */}
        {showImportPanel && (
          <div
            className="space-y-3 rounded-2xl border border-sky-400/40 bg-slate-950/90 p-4"
            data-testid="plan-import-panel"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-extrabold text-sky-200">
                Import Practice Plan JSON (from local lesson analyzer)
              </div>
              <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-700">
                <Upload className="h-3.5 w-3.5" />
                Choose .json File
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={(e) => void handleImportFile(e)}
                  className="hidden"
                />
              </label>
            </div>
            <textarea
              rows={5}
              value={importJsonDraft}
              onChange={(e) => setImportJsonDraft(e.target.value)}
              placeholder='{"version":1,"students":[{"id":"student-1","label":"Student 1"}],"assignments":[...]}'
              data-testid="plan-import-textarea"
              className="w-full rounded-xl border border-slate-700 bg-slate-900 p-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
            {importError && (
              <div className="flex items-center gap-2 text-xs font-bold text-rose-300" role="alert">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{importError}</span>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportPanel(false)}
                className="min-h-[44px] rounded-xl bg-slate-800 px-4 py-2 text-xs font-bold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="plan-import-submit-btn"
                onClick={() => handleImportJson(importJsonDraft)}
                className="min-h-[44px] rounded-xl bg-sky-400 px-4 py-2 text-xs font-black text-slate-950 hover:bg-sky-300"
              >
                Import Plan
              </button>
            </div>
          </div>
        )}

        {/* Manual Assignment Creator */}
        {showAddForm && (
          <form
            onSubmit={handleAddManualAssignment}
            className="space-y-3 rounded-2xl border border-amber-400/40 bg-slate-950/90 p-4"
            data-testid="manual-assignment-form"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-bold text-slate-300">
                Piece / Song Title
                <input
                  type="text"
                  required
                  value={newPieceTitle}
                  onChange={(e) => setNewPieceTitle(e.target.value)}
                  placeholder="e.g. Minuet in C"
                  data-testid="assignment-title-input"
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-white"
                />
              </label>
              <label className="block text-xs font-bold text-slate-300">
                Section / Measures
                <input
                  type="text"
                  value={newSectionLabel}
                  onChange={(e) => setNewSectionLabel(e.target.value)}
                  placeholder="e.g. Bars 1–8 Right Hand"
                  data-testid="assignment-section-input"
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-white"
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-bold text-slate-300">
                Target Tempo: {newTempoPct}%
                <input
                  type="range"
                  min={50}
                  max={125}
                  step={5}
                  value={newTempoPct}
                  onChange={(e) => setNewTempoPct(Number(e.target.value))}
                  className="mt-2 w-full accent-amber-400"
                />
              </label>
              <label className="block text-xs font-bold text-slate-300">
                Link Songbook Chart (Optional)
                <select
                  value={newLinkedSongId}
                  onChange={(e) => setNewLinkedSongId(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs text-white"
                >
                  <option value="">Any / Sheet Music at Piano</option>
                  {songs.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block text-xs font-bold text-slate-300">
              Teacher Coaching Notes (one per line)
              <textarea
                rows={3}
                value={newNotesText}
                onChange={(e) => setNewNotesText(e.target.value)}
                placeholder={'Keep wrist relaxed on eighth notes\nCount out loud 1-2-3'}
                data-testid="assignment-notes-input"
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 p-3 text-xs text-white"
              />
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="min-h-[44px] rounded-xl bg-slate-800 px-4 py-2 text-xs font-bold text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="save-assignment-btn"
                className="min-h-[44px] rounded-xl bg-emerald-400 px-4 py-2 text-xs font-black text-slate-950 hover:bg-emerald-300"
              >
                Save Assignment
              </button>
            </div>
          </form>
        )}

        {/* Assignments List */}
        {studentAssignments.length === 0 ? (
          <div
            className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/60 px-6 py-10 text-center"
            data-testid="assignments-empty"
          >
            <ClipboardList className="mx-auto mb-2.5 h-8 w-8 text-amber-400" />
            <p className="text-sm font-extrabold text-white">
              No practice assignments yet for {activeStudent.label}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Record a lesson locally, import a Practice Plan JSON from the local analyzer script, or
              add section notes manually above.
            </p>
          </div>
        ) : (
          <div className="space-y-3" data-testid="assignments-list">
            {studentAssignments.map((assignment) => {
              const doneCount = assignment.checklist.filter((c) => c.done).length;
              return (
                <article
                  key={assignment.id}
                  data-testid={`assignment-card-${assignment.id}`}
                  className="rounded-2xl border border-slate-800 bg-slate-950/80 p-4 shadow-md"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-black text-white">
                          {assignment.pieceTitle}
                        </h3>
                        <span className="rounded-lg bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-bold text-sky-300">
                          {assignment.sectionLabel}
                        </span>
                        <span className="rounded-lg bg-amber-400/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-300">
                          Target {assignment.targetTempoPct}%
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid={`practice-assignment-${assignment.id}`}
                        onClick={() => onLaunchPractice(assignment)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-emerald-400 px-3.5 py-2 text-xs font-black text-slate-950 hover:bg-emerald-300"
                      >
                        Practice Now
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteAssignment(assignment.id)}
                        aria-label={`Delete assignment ${assignment.pieceTitle}`}
                        className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-slate-900 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {assignment.coachingNotes.length > 0 && (
                    <ul className="mt-2.5 space-y-1 text-xs text-slate-200">
                      {assignment.coachingNotes.map((note, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                          <span>{note}</span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {assignment.checklist.length > 0 && (
                    <div className="mt-3 space-y-1.5 border-t border-slate-800/80 pt-2.5">
                      <div className="text-[11px] font-bold text-slate-400">
                        Practice Checklist ({doneCount}/{assignment.checklist.length})
                      </div>
                      {assignment.checklist.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => toggleChecklistItem(assignment.id, item.id)}
                          className="flex min-h-[40px] w-full items-center gap-2 rounded-xl bg-slate-900/90 px-3 py-1.5 text-left text-xs transition hover:bg-slate-800"
                        >
                          {item.done ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                          ) : (
                            <Circle className="h-4 w-4 shrink-0 text-slate-500" />
                          )}
                          <span className={item.done ? 'text-slate-400 line-through' : 'text-slate-100'}>
                            {item.text}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
