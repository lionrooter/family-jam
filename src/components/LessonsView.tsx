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
  History,
  Mic,
  Play,
  Plus,
  Radio,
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
  mergeAssignmentsUnique,
  mergeStudentProfiles,
  parsePracticePlanJson,
  type LessonMarker,
  type LessonWorkspaceState,
  type PracticeAssignment,
} from '../engine/practicePlan';
import type { RecordedAudioClip, RecorderStatus } from '../audio/lessonRecorder';
import type { AutoRecordState } from '../audio/autoRecordEngine';
import type { PracticeCoachAnalysis } from '../engine/melodyCoach';
import {
  loadSessionAudioBlob,
  MAX_SAVED_SESSIONS,
  type SavedPracticeSession,
} from '../state/sessionArchive';
import { PracticeCoachCard } from './PracticeCoachCard';

export interface LessonRecorderSessionProps {
  status: RecorderStatus;
  message: string;
  inputLevel: number;
  elapsedSec: number;
  recordingStudentId: string;
  markers: LessonMarker[];
  clip: RecordedAudioClip | null;
  autoRecordState: AutoRecordState;
  autoRecordSilenceSec: number | null;
  onToggleAutoRecord: () => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onSwitchRecordingStudent: (studentId: string) => void;
  onStampMarker: (noteText: string) => void;
}

interface LessonsViewProps {
  songs: Song[];
  workspace: LessonWorkspaceState;
  recorder: LessonRecorderSessionProps;
  coachAnalysis: PracticeCoachAnalysis;
  savedSessions: SavedPracticeSession[];
  archiveError: string | null;
  onDismissArchiveError: () => void;
  isMicListening: boolean;
  onStartPitchMic: () => void;
  onStopPitchMic: () => void;
  onClearCoachNotes: () => void;
  onOpenMatchedSong: (songId: string) => void;
  onSaveCoachAssignment: (studentId: string) => void;
  onDeleteSavedSession: (sessionId: string) => Promise<boolean>;
  onUpdateWorkspace: (next: LessonWorkspaceState) => void;
  onLaunchPractice: (assignment: PracticeAssignment) => void;
}

export const LessonsView: React.FC<LessonsViewProps> = ({
  songs,
  workspace,
  recorder,
  coachAnalysis,
  savedSessions,
  archiveError,
  onDismissArchiveError,
  isMicListening,
  onStartPitchMic,
  onStopPitchMic,
  onClearCoachNotes,
  onOpenMatchedSong,
  onSaveCoachAssignment,
  onDeleteSavedSession,
  onUpdateWorkspace,
  onLaunchPractice,
}) => {
  // Independent selection for viewing weekly plans vs active student turn being recorded
  const [planStudentId, setPlanStudentId] = useState(
    workspace.students[0]?.id ?? 'student-1'
  );
  const [markerNoteDraft, setMarkerNoteDraft] = useState('');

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
  const [confirmUploadChecked, setConfirmUploadChecked] = useState(false);
  const [analyzerBusy, setAnalyzerBusy] = useState(false);
  const [analyzerMessage, setAnalyzerMessage] = useState<string | null>(null);

  const activePlanStudent =
    workspace.students.find((s) => s.id === planStudentId) ?? workspace.students[0];
  const activeRecordingStudent =
    workspace.students.find((s) => s.id === recorder.recordingStudentId) ?? workspace.students[0];

  const studentAssignments = workspace.assignments.filter(
    (a) => a.studentId === activePlanStudent.id
  );

  const stampSectionMarker = (e: React.FormEvent) => {
    e.preventDefault();
    const note = markerNoteDraft.trim() || `Section note for ${activeRecordingStudent.label}`;
    recorder.onStampMarker(note);
    setMarkerNoteDraft('');
  };

  const downloadAudio = () => {
    if (!recorder.clip) return;
    const a = document.createElement('a');
    a.href = recorder.clip.url;
    a.download = `lesson-${new Date().toISOString().slice(0, 10)}.${recorder.clip.extension}`;
    a.click();
  };

  const downloadPracticeLog = () => {
    const sessions = savedSessions.map(session => ({
      createdAt: session.createdAt,
      durationSec: session.durationSec,
      studentLabel: session.studentLabel,
      detectedSongTitle: session.detectedSongTitle,
      detectedKey: session.detectedKey,
      noteCount: session.noteCount,
      coachingBullets: session.coachingBullets,
    }));
    const blob = new Blob([JSON.stringify({ version: 1, sessions }, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `practice-log-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  const downloadMarkers = () => {
    const payload = {
      version: 1,
      recordedAt: recorder.clip?.createdAt ?? new Date().toISOString(),
      durationSec: recorder.clip?.durationSec ?? recorder.elapsedSec,
      students: workspace.students,
      markers: recorder.markers,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lesson-markers-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const parsedAnalyzerHost = (() => {
    const trimmed = analyzerDraftUrl.trim();
    if (!trimmed) return null;
    try {
      return new URL(trimmed).host;
    } catch {
      return null;
    }
  })();

  const sendToLocalAnalyzer = async () => {
    if (!recorder.clip) return;
    const trimmed = analyzerDraftUrl.trim();
    if (!isValidLocalAnalyzerUrl(trimmed)) {
      setAnalyzerMessage(
        'Only private/local analyzer URLs are allowed (http://localhost, http://127.0.0.1, or https:// on a private LAN/.local/.ts.net host).'
      );
      return;
    }
    if (!confirmUploadChecked) {
      setAnalyzerMessage(
        `Please check the confirmation box below to transmit audio & student markers to ${parsedAnalyzerHost}.`
      );
      return;
    }

    onUpdateWorkspace({ ...workspace, localAnalyzerUrl: trimmed });
    setAnalyzerBusy(true);
    setAnalyzerMessage(`Sending audio + markers to ${parsedAnalyzerHost}…`);

    try {
      const form = new FormData();
      form.append('audio', recorder.clip.blob, `lesson.${recorder.clip.extension}`);
      form.append(
        'markers',
        JSON.stringify({ students: workspace.students, markers: recorder.markers })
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
      const mergedStudents = mergeStudentProfiles(workspace.students, bundle.students);
      const mergedAssignments = mergeAssignmentsUnique(workspace.assignments, bundle.assignments);
      onUpdateWorkspace({
        ...workspace,
        localAnalyzerUrl: trimmed,
        students: mergedStudents,
        assignments: mergedAssignments,
        lastSummary: bundle.summary || workspace.lastSummary,
      });
      setAnalyzerMessage(
        `Imported ${bundle.assignments.length} practice assignment(s) from ${parsedAnalyzerHost}!`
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
    const mergedStudents = mergeStudentProfiles(workspace.students, bundle.students);
    const mergedAssignments = mergeAssignmentsUnique(workspace.assignments, bundle.assignments);
    onUpdateWorkspace({
      ...workspace,
      students: mergedStudents,
      assignments: mergedAssignments,
      lastSummary: bundle.summary || workspace.lastSummary,
    });
    setPlanStudentId(bundle.students[0].id);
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
    const id = `manual-${Date.now()}`;
    const assignment: PracticeAssignment = {
      id,
      studentId: activePlanStudent.id,
      pieceTitle: newPieceTitle.trim().slice(0, 80),
      sectionLabel: newSectionLabel.trim().slice(0, 60) || 'Full Piece',
      coachingNotes: notes.length > 0 ? notes : ['Focus on steady tempo and relaxed hands.'],
      targetTempoPct: Math.max(50, Math.min(125, newTempoPct)),
      songId: newLinkedSongId || undefined,
      checklist: [
        {
          id: `${id}-c1`,
          text: `Play ${newSectionLabel.trim() || 'section'} at ${newTempoPct}% tempo 3 times cleanly`,
          done: false,
        },
        {
          id: `${id}-c2`,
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

  const isRecording = recorder.status === 'recording';
  const isStarting = recorder.status === 'starting';
  const isAutoArmed = recorder.autoRecordState !== 'disarmed';

  // Lazy single-session audio URL loader (avoids retaining 25 blobs/object URLs in iPad RAM)
  const [activePlayback, setActivePlayback] = useState<{ sessionId: string; url: string } | null>(
    null
  );
  const [loadingAudioId, setLoadingAudioId] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [archiveNotice, setArchiveNotice] = useState<string | null>(null);
  const activePlaybackUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (activePlaybackUrlRef.current) {
        URL.revokeObjectURL(activePlaybackUrlRef.current);
        activePlaybackUrlRef.current = null;
      }
    };
  }, []);

  const handleLoadSessionPlayback = async (session: SavedPracticeSession) => {
    if (activePlayback?.sessionId === session.id) return;
    setLoadingAudioId(session.id);
    setArchiveNotice(null);
    const blob = await loadSessionAudioBlob(session.id);
    setLoadingAudioId(null);
    if (!blob) {
      setArchiveNotice('Audio data for this session is unavailable in device storage.');
      return;
    }
    if (activePlaybackUrlRef.current) {
      URL.revokeObjectURL(activePlaybackUrlRef.current);
    }
    const url = URL.createObjectURL(blob);
    activePlaybackUrlRef.current = url;
    setActivePlayback({ sessionId: session.id, url });
  };

  const handleDownloadArchivedSession = async (session: SavedPracticeSession) => {
    setArchiveNotice(null);
    const blob = await loadSessionAudioBlob(session.id);
    if (!blob) {
      setArchiveNotice('Could not read saved audio from device storage for download.');
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `practice-${session.createdAt.slice(0, 10)}-${session.id.slice(-4)}.${session.audioExtension}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleConfirmDeleteSession = async (sessionId: string) => {
    const ok = await onDeleteSavedSession(sessionId);
    setPendingDeleteId(null);
    if (ok) {
      if (activePlayback?.sessionId === sessionId) {
        if (activePlaybackUrlRef.current) {
          URL.revokeObjectURL(activePlaybackUrlRef.current);
          activePlaybackUrlRef.current = null;
        }
        setActivePlayback(null);
      }
      setArchiveNotice('Saved practice session removed from this device.');
    }
  };

  return (
    <div className="space-y-4" data-testid="lessons-view">
      {/* Top Full-Width Live Melody Finder & Practice Coach */}
      <PracticeCoachCard
        analysis={coachAnalysis}
        studentLabel={activePlanStudent.label}
        isMicListening={isMicListening}
        isRecordingActive={isRecording || isStarting}
        onStartListening={onStartPitchMic}
        onStopListening={onStopPitchMic}
        onClearNotes={onClearCoachNotes}
        onOpenMatchedSong={onOpenMatchedSong}
        onSaveAsAssignment={() => onSaveCoachAssignment(activePlanStudent.id)}
      />

      <div className="grid gap-4 lg:grid-cols-12">
      {/* Left Column: Local-Only Lesson Recorder & Live Student Turn Markers */}
      <section className="space-y-4 rounded-3xl border border-slate-800 bg-slate-900/90 p-4 shadow-xl sm:p-5 lg:col-span-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              Recorded Locally · Stays on Device Until Exported
            </span>
            <h1 className="mt-1 text-xl font-black text-white">Lesson Recorder</h1>
          </div>
          <span
            className={`rounded-xl px-3 py-1.5 font-mono text-sm font-black ${
              isRecording ? 'bg-rose-600 text-white' : 'bg-slate-950 text-slate-200'
            }`}
            data-testid="lesson-recorder-timer"
          >
            {formatTimestamp(recorder.elapsedSec)}
          </span>
        </div>

        {/* Auto-Record on Piano Activity Card */}
        <div className="space-y-2 rounded-2xl border border-sky-400/35 bg-sky-500/10 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-sky-200">
              <Radio className="h-4 w-4 text-sky-300" />
              <span>Auto-Record When Piano Plays</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {recorder.autoRecordState === 'recording' && recorder.autoRecordSilenceSec !== null && (
                <span
                  className="rounded-lg bg-rose-950/90 px-2.5 py-1 text-[11px] font-bold text-rose-200"
                  aria-live="polite"
                  data-testid="auto-record-countdown"
                >
                  Saves in {recorder.autoRecordSilenceSec}s
                </span>
              )}
              <button
                type="button"
                aria-pressed={isAutoArmed}
                data-testid="auto-record-toggle"
                onClick={recorder.onToggleAutoRecord}
                className={`min-h-[44px] rounded-xl px-3.5 py-2 text-xs font-black transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                  isAutoArmed
                    ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                    : 'bg-slate-800 text-slate-100 hover:bg-slate-700'
                }`}
              >
                {recorder.autoRecordState === 'recording'
                  ? 'Auto-Recording · Disarm'
                  : isAutoArmed
                  ? 'ARMED · Disarm'
                  : 'Enable Auto-Record'}
              </button>
            </div>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-200">
            Starts local microphone recording after 3 musical notes across ≥2 pitches (via mic or
            USB MIDI) and saves to this device after 20s of silence. Other loud pitched room sounds
            or TV music may also trigger capture, and ambient room conversation is recorded while
            active — audio stays 100% on this device.
          </p>
        </div>

        {/* Record / Stop Primary Action */}
        <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950/80 p-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isStarting}
              onClick={isRecording ? recorder.onStopRecording : recorder.onStartRecording}
              data-testid="lesson-record-btn"
              className={`inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-black shadow-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:opacity-60 ${
                isRecording
                  ? 'bg-rose-700 text-white hover:bg-rose-800'
                  : 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
              }`}
            >
              {isRecording ? (
                <Square className="h-4 w-4 fill-current" />
              ) : (
                <Mic className="h-4 w-4" />
              )}
              {isStarting
                ? 'Starting Mic…'
                : isRecording
                ? 'Stop Recording'
                : 'Record Lesson Locally'}
            </button>
          </div>

          {/* Live audio level meter */}
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <span>Level</span>
            <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full rounded-full ${isRecording ? 'bg-rose-400' : 'bg-slate-600'}`}
                style={{ width: `${Math.round(recorder.inputLevel * 100)}%` }}
              />
            </div>
          </div>

          <p
            className={`text-xs leading-relaxed ${
              recorder.status === 'error' ? 'text-amber-200' : 'text-slate-300'
            }`}
            data-testid="lesson-recorder-status"
          >
            {recorder.message}
          </p>
        </div>

        {/* Recording Student Turn Switcher (decoupled from Weekly Assignments tab) */}
        <div className="space-y-2.5 rounded-2xl border border-slate-800 bg-slate-950/75 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-300">
            <Users className="h-3.5 w-3.5" />
            Recording Turn {isRecording ? '· Tap to Stamp Switch' : '· Starting Student'}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {workspace.students.map((student) => {
              const active = student.id === activeRecordingStudent.id;
              return (
                <button
                  key={student.id}
                  type="button"
                  aria-pressed={active}
                  data-testid={`lesson-student-turn-${student.id}`}
                  onClick={() => recorder.onSwitchRecordingStudent(student.id)}
                  className={`min-h-[46px] rounded-xl border px-3 py-2 text-sm font-black transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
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
              placeholder='Stamp note (e.g. "Bars 1–8 left hand")…'
              aria-label="Lesson section marker note"
              data-testid="lesson-marker-input"
              className="min-h-[44px] flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs text-white placeholder:text-slate-400 focus:border-amber-400 focus:outline-none"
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

          {recorder.markers.length > 0 && (
            <div
              className="max-h-36 space-y-1.5 overflow-y-auto pt-1"
              data-testid="lesson-markers-list"
            >
              {recorder.markers.map((m) => (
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

        {/* Recorded Clip Playback, Download & Optional Private Local Analyzer */}
        {recorder.clip && (
          <div className="space-y-3 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-3.5">
            <div className="flex items-center justify-between text-xs font-bold text-emerald-200">
              <span>Recorded Clip Ready ({formatTimestamp(recorder.clip.durationSec)})</span>
              <span className="uppercase">{recorder.clip.extension}</span>
            </div>
            <audio controls src={recorder.clip.url} className="w-full" />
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

        {/* Runtime-Configured Private/Local Analyzer Endpoint (never hardcoded, explicit confirmation) */}
        <details className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3">
          <summary className="cursor-pointer py-1 text-xs font-bold text-slate-200">
            Optional Self-Hosted Private Analyzer Endpoint
          </summary>
          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-300">
            Only private/local destinations (`localhost`, `127.0.0.1`, RFC1918 LAN, `.local`, or
            `.ts.net` over HTTPS) are permitted. Public cloud endpoints are blocked.
          </p>
          <div className="mt-2 flex gap-2">
            <input
              type="url"
              value={analyzerDraftUrl}
              onChange={(e) => {
                setAnalyzerDraftUrl(e.target.value);
                setConfirmUploadChecked(false);
              }}
              placeholder="http://127.0.0.1:8791/analyze"
              aria-label="Private local analyzer URL"
              className="min-h-[44px] flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs text-white placeholder:text-slate-400"
            />
            <button
              type="button"
              disabled={!recorder.clip || analyzerBusy || !confirmUploadChecked}
              onClick={() => void sendToLocalAnalyzer()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 text-xs font-black text-slate-950 hover:bg-amber-300 disabled:opacity-45"
            >
              <Send className="h-3.5 w-3.5" />
              {analyzerBusy ? 'Analyzing…' : 'Analyze'}
            </button>
          </div>
          {parsedAnalyzerHost && (
            <label className="mt-2 flex min-h-[44px] cursor-pointer items-center gap-2 text-[11px] text-slate-300">
              <input
                type="checkbox"
                checked={confirmUploadChecked}
                onChange={(e) => setConfirmUploadChecked(e.target.checked)}
                className="h-4 w-4 accent-amber-400"
              />
              <span>
                Confirm transmitting recorded audio and student markers to{' '}
                <strong className="text-amber-200">{parsedAnalyzerHost}</strong>
              </span>
            </label>
          )}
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
              {activePlanStudent.label}’s Weekly Assignments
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

        {/* Runtime-editable Student Tabs (all >=44px touch targets + aria-selected) */}
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Student practice plans">
          {workspace.students.map((student) => {
            const active = student.id === activePlanStudent.id;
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
                  role="tab"
                  aria-selected={active}
                  data-testid={`plan-tab-${student.id}`}
                  onClick={() => setPlanStudentId(student.id)}
                  className="min-h-[44px] px-2.5 text-xs font-extrabold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                >
                  {student.label} ({count})
                </button>
                {active && (
                  <input
                    type="text"
                    value={student.label}
                    aria-label={`Rename ${student.id}`}
                    onChange={(e) => renameStudent(student.id, e.target.value)}
                    className="min-h-[40px] w-24 rounded-lg bg-slate-950 px-2 py-1 text-xs font-semibold text-amber-200 focus:outline-none focus:ring-2 focus:ring-amber-400"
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
              <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-xl bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700">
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
              className="w-full rounded-xl border border-slate-700 bg-slate-900 p-3 font-mono text-xs text-slate-100 placeholder:text-slate-400 focus:border-amber-400 focus:outline-none"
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
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-white placeholder:text-slate-400"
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
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm text-white placeholder:text-slate-400"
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
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 p-3 text-xs text-white placeholder:text-slate-400"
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
              No practice assignments yet for {activePlanStudent.label}
            </p>
            <p className="mt-1 text-xs text-slate-300">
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
                        className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-slate-900 text-slate-300 hover:bg-rose-500/20 hover:text-rose-200"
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
                      <div className="text-[11px] font-bold text-slate-300">
                        Practice Checklist ({doneCount}/{assignment.checklist.length})
                      </div>
                      {assignment.checklist.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          aria-pressed={item.done}
                          onClick={() => toggleChecklistItem(assignment.id, item.id)}
                          className="flex min-h-[44px] w-full items-center gap-2 rounded-xl bg-slate-900/90 px-3 py-2 text-left text-xs transition hover:bg-slate-800"
                        >
                          {item.done ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                          ) : (
                            <Circle className="h-4 w-4 shrink-0 text-slate-400" />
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
        {/* Saved On-Device Practice & Lesson Archive (IndexedDB) */}
        <div
          className="space-y-2.5 border-t border-slate-800 pt-4"
          data-testid="saved-sessions-archive"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-sky-300">
              <History className="h-4 w-4" />
              Recent Recorded Practice Sessions ({savedSessions.length}/{MAX_SAVED_SESSIONS} on this device)
            </div>
            {savedSessions.length > 0 && (
              <button type="button" onClick={downloadPracticeLog}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-sky-200 px-3 text-xs font-bold text-slate-950 hover:bg-sky-100">
                <Download className="h-4 w-4" />
                Export Practice Log JSON
              </button>
            )}
          </div>

          {archiveError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/45 bg-rose-500/15 px-3 py-2 text-xs text-rose-100"
              data-testid="archive-error-banner"
            >
              <span>{archiveError}</span>
              <button
                type="button"
                onClick={onDismissArchiveError}
                className="min-h-[44px] rounded-lg bg-rose-900/80 px-3 py-1 font-bold text-white hover:bg-rose-800"
              >
                Dismiss
              </button>
            </div>
          )}

          {archiveNotice && (
            <div
              aria-live="polite"
              className="rounded-xl border border-slate-700 bg-slate-950/90 px-3 py-2 text-xs text-slate-200"
            >
              {archiveNotice}
            </div>
          )}

          {savedSessions.length === 0 ? (
            <div
              className="rounded-2xl border border-dashed border-slate-700 bg-slate-950/60 p-4 text-xs text-slate-300"
              data-testid="saved-sessions-empty"
            >
              No recorded practice sessions saved on this device yet. Enable{' '}
              <strong className="text-white">Auto-Record</strong> or tap{' '}
              <strong className="text-white">Record Lesson Locally</strong> to save clips here
              (keeps up to {MAX_SAVED_SESSIONS} newest sessions locally in browser storage).
            </div>
          ) : (
            <div className="space-y-2.5">
              {savedSessions.map((session) => {
                const dateLabel = new Date(session.createdAt).toLocaleString([], {
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                });
                const title =
                  session.detectedSongTitle ??
                  (session.detectedKey
                    ? `Practice in ${session.detectedKey}`
                    : `${session.studentLabel} Session`);
                const isLoadedForPlay = activePlayback?.sessionId === session.id;
                const isConfirmingDelete = pendingDeleteId === session.id;

                return (
                  <div
                    key={session.id}
                    data-testid={`saved-session-${session.id}`}
                    className="space-y-2 rounded-2xl border border-slate-800 bg-slate-950/80 p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-black text-white">{title}</span>
                          <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                            {session.triggerMode === 'auto-piano' ? 'Auto-Recorded' : 'Manual'}
                          </span>
                          <span className="rounded-md bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-200">
                            {session.studentLabel}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-300">
                          {dateLabel} · {formatTimestamp(session.durationSec)} · {session.noteCount} notes
                        </div>
                      </div>

                      {isConfirmingDelete ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleConfirmDeleteSession(session.id)}
                            aria-label={`Confirm delete ${title} from ${dateLabel}`}
                            className="min-h-[44px] rounded-xl bg-rose-700 px-3 py-2 text-xs font-black text-white hover:bg-rose-800"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteId(null)}
                            className="min-h-[44px] rounded-xl bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setPendingDeleteId(session.id)}
                          aria-label={`Delete recording ${title} from ${dateLabel}`}
                          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-slate-900 text-slate-300 hover:bg-rose-500/20 hover:text-rose-200"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    {session.coachingBullets.length > 0 && (
                      <p className="text-slate-200">{session.coachingBullets[0]}</p>
                    )}

                    {session.hasAudio !== false && (
                      <div className="flex flex-wrap items-center gap-2">
                        {isLoadedForPlay && activePlayback ? (
                          <audio
                            controls
                            autoPlay
                            src={activePlayback.url}
                            aria-label={`Audio playback for ${title} from ${dateLabel}`}
                            className="h-10 flex-1"
                          />
                        ) : (
                          <button
                            type="button"
                            disabled={loadingAudioId === session.id}
                            onClick={() => void handleLoadSessionPlayback(session)}
                            aria-label={`Play recording ${title} from ${dateLabel}`}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-sky-500/20 px-3.5 py-2 text-xs font-extrabold text-sky-100 hover:bg-sky-500/30"
                          >
                            <Play className="h-3.5 w-3.5" />
                            {loadingAudioId === session.id ? 'Loading…' : 'Play Recording'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDownloadArchivedSession(session)}
                          aria-label={`Download recording ${title} from ${dateLabel}`}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-100 hover:bg-slate-700"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
      </div>
    </div>
  );
};
