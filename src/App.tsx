import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardList,
  Copy,
  Gauge,
  GraduationCap,
  HeartHandshake,
  Menu,
  Mic,
  MicOff,
  Monitor,
  Music4,
  Orbit,
  Piano,
  Radio,
  Smartphone,
  Volume2,
  VolumeX,
  Waves,
  X,
} from 'lucide-react';
import type {
  AppMode,
  Hand,
  HitFeedback,
  LiveJam,
  NoteEvent,
  PitchReading,
  RemoteCommand,
  RoomSharedState,
  StationMode,
  UserSettings,
} from './types/music';
import { SONGS, getSongById } from './data/songs';
import { synthEngine } from './audio/synthEngine';
import { MicrophonePitchInput, type MicStateSnapshot } from './audio/micInput';
import { WebMidiInput, type MidiStateSnapshot } from './audio/midiInput';
import { midiToNoteName } from './audio/pitchEngine';
import {
  applyCooperativeHit,
  applyCooperativePass,
  buildLearnSteps,
  createInitialScore,
  evaluateNoteHit,
  filterNotesByDifficulty,
  getMissThresholdBeats,
  type CooperativeScoreState,
} from './engine/scoring';
import {
  generateRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
  RoomSyncClient,
  type RoomSyncStatus,
} from './sync/roomSync';
import {
  loadProgress,
  loadSettings,
  recordSongProgress,
  saveSettings,
} from './state/storage';
import { FamilyJamView } from './components/FamilyJamView';
import { LearnView } from './components/LearnView';
import { PracticeView } from './components/PracticeView';
import { TunerView } from './components/TunerView';
import { KioskView } from './components/KioskView';
import { ChimeInView, LeadPalette } from './components/ChimeInView';
import { ControllerView } from './components/ControllerView';
import { LessonsView } from './components/LessonsView';
import { SongbookDrawer } from './components/SongbookDrawer';
import {
  formatTimestamp,
  loadLessonWorkspace,
  saveLessonWorkspace,
  type LessonMarker,
  type LessonWorkspaceState,
  type PracticeAssignment,
} from './engine/practicePlan';
import {
  LocalLessonRecorder,
  type RecordedAudioClip,
  type RecorderStatus,
} from './audio/lessonRecorder';
import {
  AutoRecordStateMachine,
  type AutoRecordState,
} from './audio/autoRecordEngine';
import {
  analyzePracticeNotes,
  buildAssignmentFromCoach,
  type PlayedNoteEvent,
} from './engine/melodyCoach';
import {
  deleteSessionFromArchive,
  loadSavedSessions,
  saveSessionToArchive,
  type SavedPracticeSession,
} from './state/sessionArchive';

const COMPUTER_KEY_TO_MIDI: Record<string, number> = {
  z: 48, // C3
  x: 50, // D3
  c: 52, // E3
  v: 53, // F3
  b: 55, // G3
  n: 57, // A3
  m: 59, // B3
  a: 60, // C4
  w: 61, // C#4
  s: 62, // D4
  e: 63, // D#4
  d: 64, // E4
  f: 65, // F4
  t: 66, // F#4
  g: 67, // G4
  y: 68, // G#4
  h: 69, // A4
  u: 70, // A#4
  j: 71, // B4
  k: 72, // C5
  o: 73, // C#5
  l: 74, // D5
};

const MIC_ANALYSIS_LATENCY_MS = 55;

function parseInitialRoute(): { mode: AppMode; roomCode: string; solo?: boolean } {
  if (typeof window === 'undefined') {
    return { mode: 'jam', roomCode: generateRoomCode() };
  }
  const url = new URL(window.location.href);
  const path = url.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  const modeParam = (url.searchParams.get('mode') || path || 'jam').toLowerCase();
  const validModes: AppMode[] = [
    'jam',
    'learn',
    'practice',
    'tuner',
    'lessons',
    'kiosk',
    'controller',
    'companion',
  ];
  const mode: AppMode = modeParam === 'chime-in' ? 'companion' : validModes.includes(modeParam as AppMode)
    ? (modeParam as AppMode)
    : 'jam';

  const queryRoom = url.searchParams.get('room');
  const savedRoom = window.sessionStorage.getItem('family-jam:room');
  const roomCode =
    queryRoom && isValidRoomCode(queryRoom)
      ? normalizeRoomCode(queryRoom)
      : savedRoom && isValidRoomCode(savedRoom)
      ? normalizeRoomCode(savedRoom)
      : generateRoomCode();
  window.sessionStorage.setItem('family-jam:room', roomCode);

  return { mode, roomCode, solo: mode === 'companion' && !queryRoom };
}

const MODE_NAV: Array<{
  id: AppMode;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'jam', label: 'Family Jam', icon: HeartHandshake },
  { id: 'learn', label: 'Learn', icon: GraduationCap },
  { id: 'practice', label: 'Practice', icon: Gauge },
  { id: 'tuner', label: 'Tuner', icon: Waves },
  { id: 'lessons', label: 'Lessons', icon: ClipboardList },
  { id: 'kiosk', label: 'Kiosk', icon: Monitor },
  { id: 'companion', label: 'Chime In', icon: Orbit },
  { id: 'controller', label: 'Remote', icon: Smartphone },
];

export const App: React.FC = () => {
  const initial = useMemo(() => parseInitialRoute(), []);
  const [mode, setMode] = useState<AppMode>(initial.mode);
  // The piano screen opens in Book so playing from a paper book never starts a song.
  const [stationMode, setStationMode] = useState<StationMode>('book');
  const [roomCode, setRoomCode] = useState<string>(initial.roomCode);
  const [songId, setSongId] = useState<string>(SONGS[0].id);
  const [settings, setSettings] = useState<UserSettings>(() => loadSettings());
  const [progress, setProgress] = useState(() => loadProgress());
  const [lessonWorkspace, setLessonWorkspace] = useState<LessonWorkspaceState>(() =>
    loadLessonWorkspace()
  );
  const [activeAssignment, setActiveAssignment] = useState<PracticeAssignment | null>(null);
  const [savedTempoBeforeAssignment, setSavedTempoBeforeAssignment] = useState<number | null>(null);

  // Persistent lesson recorder state hosted at App level so tab switches never drop recordings
  const [recorderStatus, setRecorderStatus] = useState<RecorderStatus>('idle');
  const [recorderMessage, setRecorderMessage] = useState(
    'Recorded locally — audio stays on this device unless you download or explicitly send to your own private analyzer.'
  );
  const [recorderLevel, setRecorderLevel] = useState(0);
  const [recorderElapsedSec, setRecorderElapsedSec] = useState(0);
  const [recordingStudentId, setRecordingStudentId] = useState(
    () => loadLessonWorkspace().students[0]?.id ?? 'student-1'
  );
  const [lessonMarkers, setLessonMarkers] = useState<LessonMarker[]>([]);
  const [recordedClip, setRecordedClip] = useState<RecordedAudioClip | null>(null);
  const [autoRecordState, setAutoRecordState] = useState<AutoRecordState>('disarmed');
  const [autoRecordSilenceSec, setAutoRecordSilenceSec] = useState<number | null>(null);
  const [recentPlayedNotes, setRecentPlayedNotes] = useState<PlayedNoteEvent[]>([]);
  const [liveStart, setLiveStart] = useState(0);
  const [savedSessions, setSavedSessions] = useState<SavedPracticeSession[]>([]);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [hasUnsavedClip, setHasUnsavedClip] = useState(false);

  const lessonRecorderRef = useRef<LocalLessonRecorder | null>(null);
  const recorderStatusRef = useRef<RecorderStatus>('idle');
  const recordedClipUrlRef = useRef<string | null>(null);
  const autoRecordMachineRef = useRef(new AutoRecordStateMachine({ silenceTimeoutMs: 20_000 }));
  const lastTriggerModeRef = useRef<'manual' | 'auto-piano'>('manual');
  const recentPlayedNotesRef = useRef<PlayedNoteEvent[]>([]);
  const sessionNotesRef = useRef<PlayedNoteEvent[]>([]);
  const sessionMarkersRef = useRef<LessonMarker[]>([]);
  const lessonMarkersRef = useRef<LessonMarker[]>([]);
  const lessonWorkspaceRef = useRef(lessonWorkspace);
  const recordingStudentIdRef = useRef(recordingStudentId);
  const lastSynthNoteAtMsRef = useRef(0);
  const micStartedByAutoRecordRef = useRef(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentBeat, setCurrentBeat] = useState(0);
  const [loopSectionId, setLoopSectionId] = useState<string | null>(null);
  const [handFilter, setHandFilter] = useState<'both' | Hand>('right');
  const [learnStepIndex, setLearnStepIndex] = useState(0);
  const [learnEncouragement, setLearnEncouragement] = useState(
    'Tap or press the highlighted piano key with the matching finger number!'
  );

  const [score, setScore] = useState<CooperativeScoreState>(() => createInitialScore());
  const [lastFeedback, setLastFeedback] = useState<HitFeedback | null>(null);
  const [activeNotes, setActiveNotes] = useState<Set<number>>(() => new Set());
  const [matchedNoteIds, setMatchedNoteIds] = useState<Set<string>>(() => new Set());

  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [hardwareLatencyMs, setHardwareLatencyMs] = useState(0);
  const [songbookOpen, setSongbookOpen] = useState(false);
  const [pairModalOpen, setPairModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState('');
  const [pairInstrument, setPairInstrument] = useState('ukulele');
  const [highlightedChord, setHighlightedChord] = useState<string | null>(null);
  const [dismissedMicAlert, setDismissedMicAlert] = useState(false);

  const [pitch, setPitch] = useState<PitchReading | null>(null);
  const [micState, setMicState] = useState<MicStateSnapshot>({
    status: 'idle',
    engine: 'none',
    message: 'Microphone off. Tap Mic to tune or play acoustically.',
    rms: 0,
    sampleRate: 48000,
  });
  const [midiState, setMidiState] = useState<MidiStateSnapshot>({
    status: 'idle',
    devices: [],
    message: 'Checking Web MIDI…',
  });
  const [syncStatus, setSyncStatus] = useState<RoomSyncStatus>({
    roomCode, transport: 'connecting', peerCount: 1, displayCount: 0, companionCount: 0,
  });
  const [remoteSnapshot, setRemoteSnapshot] = useState<RoomSharedState | null>(null);

  const pairDialogRef = useRef<HTMLDivElement | null>(null);
  const pairCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const pairPreviousFocusRef = useRef<HTMLElement | null>(null);

  const song = useMemo(() => getSongById(songId), [songId]);

  const filteredNotes = useMemo(
    () => filterNotesByDifficulty(song.notes, settings.playerDifficulties.piano),
    [song.notes, settings.playerDifficulties.piano]
  );

  const learnNotes = useMemo(() => {
    const base = filterNotesByDifficulty(
      song.notes,
      handFilter === 'right' ? 'easy' : 'standard'
    );
    if (handFilter === 'both') return base;
    return base.filter((n) => n.hand === handFilter);
  }, [song.notes, handFilter]);

  const learnSteps = useMemo(() => buildLearnSteps(learnNotes), [learnNotes]);
  const liveAnalysis = useMemo(
    () => analyzePracticeNotes(recentPlayedNotes.slice(-24).filter(note => note.timestampMs >= liveStart)),
    [recentPlayedNotes, liveStart]
  );
  const coachAnalysis = useMemo(
    () => mode === 'lessons' ? analyzePracticeNotes(recentPlayedNotes) : liveAnalysis,
    [mode, recentPlayedNotes, liveAnalysis]
  );
  const liveJam = useMemo<LiveJam>(() => ({
    detectedKey: liveAnalysis.detectedKey?.keyName ?? null,
    estimatedBpm: liveAnalysis.estimatedBpm,
    matchedSongTitle: liveAnalysis.topMatch?.fingerprint.title ?? null,
    matchedSongId: liveAnalysis.topMatch?.fingerprint.songId ?? null,
    recentNotesText: liveAnalysis.recentNotesText,
    highlightedChord,
  }), [liveAnalysis, highlightedChord]);

  // Refs for RAF audio-clock loop and non-stale handlers
  const beatRef = useRef(0);
  const displayedBeatRef = useRef(0);
  const isPlayingRef = useRef(false);
  const lastAudioTimeRef = useRef<number | null>(null);
  const lastStrumBeatRef = useRef(-1);
  const lastMetronomeBeatRef = useRef(-1);
  const matchedIdsRef = useRef<Set<string>>(new Set());
  const passedIdsRef = useRef<Set<string>>(new Set());
  const learnStepMatchedMidisRef = useRef<Set<number>>(new Set());
  const lastAcousticMidiRef = useRef<{ midi: number; ts: number } | null>(null);
  const acousticNoteReleasedRef = useRef(true);
  const scoreRef = useRef(score);
  const hardwareLatencyRef = useRef(hardwareLatencyMs);

  const micRef = useRef<MicrophonePitchInput | null>(null);
  const midiRef = useRef<WebMidiInput | null>(null);
  const syncRef = useRef<RoomSyncClient | null>(null);

  const modeRef = useRef(mode);
  const stationModeRef = useRef(stationMode);
  const songRef = useRef(song);
  const settingsRef = useRef(settings);
  const filteredNotesRef = useRef(filteredNotes);
  const learnStepsRef = useRef(learnSteps);
  const learnStepIndexRef = useRef(learnStepIndex);
  const loopSectionIdRef = useRef(loopSectionId);
  const modalOpenRef = useRef(false);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    stationModeRef.current = stationMode;
  }, [stationMode]);
  useEffect(() => {
    songRef.current = song;
  }, [song]);
  useEffect(() => {
    settingsRef.current = settings;
    saveSettings(settings);
  }, [settings]);
  useEffect(() => {
    filteredNotesRef.current = filteredNotes;
  }, [filteredNotes]);
  useEffect(() => {
    learnStepsRef.current = learnSteps;
  }, [learnSteps]);
  useEffect(() => {
    learnStepIndexRef.current = learnStepIndex;
  }, [learnStepIndex]);
  useEffect(() => {
    loopSectionIdRef.current = loopSectionId;
  }, [loopSectionId]);
  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);
  useEffect(() => {
    scoreRef.current = score;
  }, [score]);
  useEffect(() => {
    hardwareLatencyRef.current = hardwareLatencyMs;
  }, [hardwareLatencyMs]);
  useEffect(() => {
    modalOpenRef.current = songbookOpen || pairModalOpen;
  }, [songbookOpen, pairModalOpen]);
  useEffect(() => {
    recentPlayedNotesRef.current = recentPlayedNotes;
  }, [recentPlayedNotes]);
  useEffect(() => {
    lessonMarkersRef.current = lessonMarkers;
  }, [lessonMarkers]);
  useEffect(() => {
    lessonWorkspaceRef.current = lessonWorkspace;
  }, [lessonWorkspace]);
  useEffect(() => {
    recordingStudentIdRef.current = recordingStudentId;
  }, [recordingStudentId]);

  // Load local IndexedDB practice session archive on mount
  useEffect(() => {
    let active = true;
    void loadSavedSessions().then((items) => {
      if (active) setSavedSessions(items);
    });
    return () => {
      active = false;
    };
  }, []);

  // Accessible focus management & Escape dismissal for Pair modal
  useEffect(() => {
    if (!pairModalOpen) return;
    pairPreviousFocusRef.current = document.activeElement as HTMLElement | null;
    window.requestAnimationFrame(() => {
      pairCloseBtnRef.current?.focus();
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setPairModalOpen(false);
        return;
      }
      if (e.key === 'Tab' && pairDialogRef.current) {
        const focusables = pairDialogRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      pairPreviousFocusRef.current?.focus?.();
    };
  }, [pairModalOpen]);

  const updateSettings = useCallback((patch: Partial<UserSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const ensureAudioUnlocked = useCallback(async () => {
    const ok = await synthEngine.unlock();
    if (ok) {
      setAudioUnlocked(true);
      const hwMs = synthEngine.getHardwareLatencyMs();
      setHardwareLatencyMs(hwMs);
      hardwareLatencyRef.current = hwMs;
    }
    return ok;
  }, []);

  // Unlock AudioContext on first user gesture and resume synth + mic when returning to iPad Safari tab
  useEffect(() => {
    const handleFirstGesture = () => {
      void ensureAudioUnlocked();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void ensureAudioUnlocked();
        void micRef.current?.resumeIfNeeded();
      }
    };
    window.addEventListener('pointerdown', handleFirstGesture, { passive: true });
    window.addEventListener('keydown', handleFirstGesture, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [ensureAudioUnlocked]);

  const resetPlayback = useCallback((targetBeat = 0, keepPlaying = false) => {
    beatRef.current = targetBeat;
    displayedBeatRef.current = targetBeat;
    setCurrentBeat(targetBeat);
    lastAudioTimeRef.current = null;
    lastStrumBeatRef.current = Math.floor(targetBeat) - 1;
    lastMetronomeBeatRef.current = Math.floor(targetBeat) - 1;
    matchedIdsRef.current = new Set();
    passedIdsRef.current = new Set();
    learnStepMatchedMidisRef.current = new Set();
    setMatchedNoteIds(new Set());
    const freshScore = createInitialScore();
    scoreRef.current = freshScore;
    setScore(freshScore);
    setLastFeedback(null);
    learnStepIndexRef.current = 0;
    setLearnStepIndex(0);
    setLearnEncouragement('Tap or press the highlighted piano key with the matching finger number!');
    setIsPlaying(keepPlaying);
  }, []);

  const handleSelectSong = useCallback(
    (nextSongId: string) => {
      setLiveStart(Date.now());
      setHighlightedChord(null);
      setSongId(nextSongId);
      setLoopSectionId(null);
      resetPlayback(0, false);
    },
    [resetPlayback]
  );

  // Opening the piano screen while a song plays keeps that song going.
  const openMode = useCallback((next: AppMode) => {
    if (next === 'kiosk' && isPlayingRef.current) setStationMode('song');
    setMode(next);
  }, []);

  // Book and Jam never play a song, whichever screen or button started it.
  useEffect(() => {
    if (mode === 'kiosk' && stationMode !== 'song' && isPlaying) setIsPlaying(false);
  }, [mode, stationMode, isPlaying]);

  const selectLoopSection = useCallback(
    (sectionId: string | null) => {
      setLoopSectionId(sectionId);
      const section = songRef.current.sections.find((s) => s.id === sectionId);
      if (section) resetPlayback(section.startBeat, isPlayingRef.current);
    },
    [resetPlayback]
  );

  const restartLoopOrSong = useCallback(() => {
    const section = songRef.current.sections.find((s) => s.id === loopSectionIdRef.current);
    resetPlayback(section?.startBeat ?? 0, false);
  }, [resetPlayback]);

  // Reflect mode & room in URL cleanly without full reloads
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.pathname = mode === 'jam' ? '/' : mode === 'companion' ? '/chime-in' : `/${mode}`;
    url.searchParams.set('room', roomCode);
    url.searchParams.delete('mode');
    window.history.replaceState({}, '', url.toString());
    window.sessionStorage.setItem('family-jam:room', roomCode);
  }, [mode, roomCode]);

  // Core note activation handler (shared by Touch Piano, Computer Keyboard, Web MIDI, and Acoustic Mic)
  const handleNoteInput = useCallback(
    (midi: number, velocity: number, source: 'touch' | 'midi' | 'keyboard' | 'mic') => {
      const nowMs = Date.now();
      const station = modeRef.current === 'kiosk' ? stationModeRef.current : null;
      void ensureAudioUnlocked();
      if (source !== 'mic') {
        lastSynthNoteAtMsRef.current = nowMs;
        // In Book mode the real piano is the only sound (a USB piano would otherwise be doubled).
        if (station !== 'book') synthEngine.noteOn(midi, velocity, `${source}-${midi}`);
      }

      setActiveNotes((prev) => {
        const next = new Set(prev);
        next.add(midi);
        return next;
      });

      const noteEvent: PlayedNoteEvent = { midi, timestampMs: nowMs, source };
      const previousNote = recentPlayedNotesRef.current.at(-1);
      if (previousNote && nowMs - previousNote.timestampMs > 8000) {
        setLiveStart(nowMs);
        setHighlightedChord(null);
      }
      setRecentPlayedNotes((prev) => {
        const next = [...prev, noteEvent];
        return next.length > 80 ? next.slice(-80) : next;
      });
      if (recorderStatusRef.current === 'recording') {
        sessionNotesRef.current.push(noteEvent);
      }

      // Feed Auto-Record state machine ONLY for physical piano input (mic/midi), NEVER while
      // a manual recording is running, a start is in flight, or our own backing track is playing via mic.
      const recStatus = recorderStatusRef.current;
      const isAutoRecording =
        recStatus === 'recording' && lastTriggerModeRef.current === 'auto-piano';
      const isRecorderFree =
        recStatus === 'idle' || recStatus === 'stopped' || recStatus === 'error';
      const isBackingMicEcho =
        source === 'mic' && isPlayingRef.current && settingsRef.current.backingTrackEnabled;

      if ((isRecorderFree || isAutoRecording) && !isBackingMicEcho) {
        const autoAction = autoRecordMachineRef.current.onMusicalNote(midi, nowMs, source);
        if (autoAction.type === 'start-recording') {
          const rec = lessonRecorderRef.current;
          if (!rec) {
            autoRecordMachineRef.current.arm();
          } else {
            lastTriggerModeRef.current = 'auto-piano';
            sessionNotesRef.current = [noteEvent];
            sessionMarkersRef.current = [];
            void rec.start(micRef.current?.getStream()).then((started) => {
              if (!started) {
                if (autoRecordMachineRef.current.getState() === 'recording') {
                  autoRecordMachineRef.current.arm();
                  setAutoRecordState('armed');
                  setAutoRecordSilenceSec(null);
                }
                return;
              }
              setAutoRecordState('recording');
              const activeStu =
                lessonWorkspaceRef.current.students.find(
                  (s) => s.id === recordingStudentIdRef.current
                ) ?? lessonWorkspaceRef.current.students[0];
              if (activeStu) {
                const startMarker: LessonMarker = {
                  id: `m-auto-${nowMs}`,
                  timestampSec: 0,
                  type: 'student-turn',
                  studentId: activeStu.id,
                  text: `${activeStu.label} auto-started at piano`,
                };
                sessionMarkersRef.current = [startMarker];
                setLessonMarkers((prev) => [startMarker, ...prev]);
              }
            });
          }
        }
      }

      // Book and Jam only listen: no song start and no scoring.
      if (station === 'book' || station === 'jam') return;

      const currentMode = modeRef.current;
      const curSettings = settingsRef.current;
      const curSong = songRef.current;

      // Kiosk Auto-Start on first note when armed (reset to 0 if song already ended)
      if (currentMode === 'kiosk' && curSettings.kioskAutoStart && !isPlayingRef.current) {
        if (beatRef.current >= curSong.durationBeats - 0.1) {
          resetPlayback(0, true);
        } else {
          setIsPlaying(true);
        }
      }

      // Learn Mode Wait-for-Note step progression
      if (currentMode === 'learn' && curSettings.waitForNote) {
        const steps = learnStepsRef.current;
        const idx = learnStepIndexRef.current;
        const step = steps[idx];
        if (step) {
          const requiredMidis = new Set(step.notes.map((n) => n.midi));
          if (requiredMidis.has(midi)) {
            learnStepMatchedMidisRef.current.add(midi);
            const allHit = [...requiredMidis].every((m) =>
              learnStepMatchedMidisRef.current.has(m)
            );
            if (allHit) {
              const nextMatched = new Set(matchedIdsRef.current);
              step.notes.forEach((n) => nextMatched.add(n.id));
              matchedIdsRef.current = nextMatched;
              setMatchedNoteIds(new Set(nextMatched));
              learnStepMatchedMidisRef.current = new Set();

              const nextIdx = idx + 1;
              // Update ref synchronously so rapid consecutive MIDI/touch notes evaluate against the new step
              learnStepIndexRef.current = nextIdx;
              setLearnStepIndex(nextIdx);

              if (nextIdx < steps.length) {
                const nextBeat = steps[nextIdx].beat;
                beatRef.current = nextBeat;
                setCurrentBeat(nextBeat);
                setLearnEncouragement(
                  `Great ${midiToNoteName(midi)}! Next up: ${steps[nextIdx].notes
                    .map((n) => midiToNoteName(n.midi))
                    .join(' + ')}`
                );
              } else {
                beatRef.current = curSong.durationBeats;
                setCurrentBeat(curSong.durationBeats);
                setLearnEncouragement('Bravo! You finished every step of this lesson!');
                setProgress((prev) => recordSongProgress(prev, curSong.id, 100));
              }
            } else {
              setLearnEncouragement(
                `Nice ${midiToNoteName(midi)}! Press the companion note too to complete the chord.`
              );
            }
          } else {
            const expected = step.notes.map((n) => midiToNoteName(n.midi)).join(' + ');
            setLearnEncouragement(
              `You played ${midiToNoteName(midi)} — try the highlighted ${expected} key!`
            );
          }
        }
        return;
      }

      // Real-time Cooperative Hit Evaluation using latency-compensated musical beat
      if (
        isPlayingRef.current ||
        currentMode === 'jam' ||
        currentMode === 'practice' ||
        currentMode === 'kiosk'
      ) {
        const effectiveBpm = curSong.bpm * curSettings.tempoMultiplier;
        const beatsPerSec = effectiveBpm / 60;
        const extraMicMs = source === 'mic' ? MIC_ANALYSIS_LATENCY_MS : 0;
        const latencySec =
          (hardwareLatencyRef.current + curSettings.latencyOffsetMs + extraMicMs) / 1000;
        const gradingBeat = Math.max(0, beatRef.current - latencySec * beatsPerSec);

        const hit = evaluateNoteHit(
          midi,
          gradingBeat,
          curSong.bpm,
          curSettings.tempoMultiplier,
          filteredNotesRef.current,
          matchedIdsRef.current,
          curSettings.playerDifficulties.piano,
          passedIdsRef.current
        );
        if (hit) {
          matchedIdsRef.current.add(hit.note.id);
          setMatchedNoteIds(new Set(matchedIdsRef.current));
          const updatedScore = applyCooperativeHit(scoreRef.current, hit.rating);
          scoreRef.current = updatedScore;
          setScore(updatedScore);
          setLastFeedback({
            id: hit.note.id,
            rating: hit.rating,
            noteName: midiToNoteName(hit.note.midi),
            deltaMs: hit.deltaMs,
            timestamp: Date.now(),
          });
        }
      }
    },
    [ensureAudioUnlocked, resetPlayback]
  );

  const handleNoteRelease = useCallback(
    (midi: number, source: 'touch' | 'midi' | 'keyboard' | 'mic') => {
      if (source !== 'mic') {
        synthEngine.noteOff(`${source}-${midi}`);
      }
      setActiveNotes((prev) => {
        if (!prev.has(midi)) return prev;
        const next = new Set(prev);
        next.delete(midi);
        return next;
      });
    },
    []
  );

  // Synchronize Learn wait-for-note initial playhead to first step beat
  useEffect(() => {
    if (mode === 'learn' && settings.waitForNote) {
      setIsPlaying(false);
      const firstBeat = learnSteps[0]?.beat ?? 0;
      beatRef.current = firstBeat;
      setCurrentBeat(firstBeat);
      learnStepIndexRef.current = 0;
      setLearnStepIndex(0);
      matchedIdsRef.current = new Set();
      setMatchedNoteIds(new Set());
      learnStepMatchedMidisRef.current = new Set();
    }
  }, [mode, settings.waitForNote, handFilter, songId, learnSteps]);

  // Audio-Clock Playback & Backing Scheduler Loop
  useEffect(() => {
    if (!isPlaying) {
      lastAudioTimeRef.current = null;
      return;
    }

    let rafId = 0;
    const tick = () => {
      const nowAudio = synthEngine.getAudioTime();
      if (lastAudioTimeRef.current === null) {
        lastAudioTimeRef.current = nowAudio;
      }
      const dt = Math.max(0, Math.min(0.1, nowAudio - lastAudioTimeRef.current));
      lastAudioTimeRef.current = nowAudio;

      const curSong = songRef.current;
      const curSettings = settingsRef.current;
      const effectiveBpm = curSong.bpm * curSettings.tempoMultiplier;
      const beatsPerSec = effectiveBpm / 60;

      const totalLatencySec = (hardwareLatencyRef.current + curSettings.latencyOffsetMs) / 1000;
      const nextBeat = beatRef.current + dt * beatsPerSec;
      const activeSection = curSong.sections.find((s) => s.id === loopSectionIdRef.current) ?? null;

      if (activeSection && nextBeat >= activeSection.endBeat) {
        // Carry over fractional remainder so section loops stay phase-accurate
        const overflow = nextBeat - activeSection.endBeat;
        const span = Math.max(0.25, activeSection.endBeat - activeSection.startBeat);
        const wrapped = activeSection.startBeat + (overflow % span);
        beatRef.current = wrapped;
        lastStrumBeatRef.current = Math.floor(wrapped) - 1;
        lastMetronomeBeatRef.current = Math.floor(wrapped) - 1;
        matchedIdsRef.current = new Set();
        passedIdsRef.current = new Set();
        setMatchedNoteIds(new Set());
      } else if (nextBeat >= curSong.durationBeats) {
        beatRef.current = curSong.durationBeats;
        setCurrentBeat(curSong.durationBeats);
        setIsPlaying(false);
        const finalHarmony = scoreRef.current.harmonyPercent;
        setProgress((prev) => recordSongProgress(prev, curSong.id, finalHarmony));
        return;
      } else {
        beatRef.current = nextBeat;
      }

      const displayBeat = Math.max(0, beatRef.current - totalLatencySec * beatsPerSec);
      displayedBeatRef.current = displayBeat;
      setCurrentBeat(displayBeat);

      const wholeBeat = Math.floor(beatRef.current);

      // Backing track chord strums
      if (curSettings.backingTrackEnabled && wholeBeat !== lastStrumBeatRef.current) {
        lastStrumBeatRef.current = wholeBeat;
        const activeChord =
          curSong.chords.find(
            (c) => beatRef.current >= c.startBeat && beatRef.current < c.startBeat + c.durationBeats
          ) ?? curSong.chords[0];
        if (activeChord) {
          const offset = Math.max(0, wholeBeat - Math.floor(activeChord.startBeat));
          const step = activeChord.strumPattern[offset % activeChord.strumPattern.length];
          if (step === 'D' || step === 'U') {
            synthEngine.playChordStrum(activeChord.symbol, step, nowAudio + 0.015, 0.2);
          }
        }
      }

      // Optional Metronome Click
      if (curSettings.metronomeEnabled && wholeBeat !== lastMetronomeBeatRef.current) {
        lastMetronomeBeatRef.current = wholeBeat;
        const isDownbeat = wholeBeat % curSong.timeSignature[0] === 0;
        synthEngine.playMetronomeClick(isDownbeat, nowAudio + 0.01);
      }

      // Pass-through check aligned with displayBeat and largest hit window so hits are never double-counted
      const missThresholdBeats = getMissThresholdBeats(
        curSong.bpm,
        curSettings.tempoMultiplier,
        curSettings.playerDifficulties.piano
      );
      for (const note of filteredNotesRef.current) {
        if (
          displayBeat - note.startBeat > missThresholdBeats &&
          !matchedIdsRef.current.has(note.id) &&
          !passedIdsRef.current.has(note.id)
        ) {
          passedIdsRef.current.add(note.id);
          const updatedScore = applyCooperativePass(scoreRef.current);
          scoreRef.current = updatedScore;
          setScore(updatedScore);
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying]);

  // Desktop Computer Keyboard input (suspended inside inputs and while dialogs are open)
  useEffect(() => {
    const downKeys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        modalOpenRef.current ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      const midi = COMPUTER_KEY_TO_MIDI[key];
      if (midi !== undefined && !downKeys.has(key)) {
        downKeys.add(key);
        handleNoteInput(midi, 0.82, 'keyboard');
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const midi = COMPUTER_KEY_TO_MIDI[key];
      if (midi !== undefined && downKeys.has(key)) {
        downKeys.delete(key);
        handleNoteRelease(midi, 'keyboard');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleNoteInput, handleNoteRelease]);

  // Web MIDI lifecycle
  useEffect(() => {
    const midi = new WebMidiInput({
      onNoteOn: (note, vel) => handleNoteInput(note, vel, 'midi'),
      onNoteOff: (note) => handleNoteRelease(note, 'midi'),
      onStateChange: (snapshot) => setMidiState(snapshot),
    });
    midiRef.current = midi;
    void midi.connect();
    return () => {
      midi.disconnect();
      midiRef.current = null;
    };
  }, [handleNoteInput, handleNoteRelease]);

  // Acoustic Microphone pitch input lifecycle
  const handlePitchReading = useCallback(
    (reading: PitchReading | null) => {
      setPitch(reading);
      if (!reading) {
        acousticNoteReleasedRef.current = true;
        return;
      }
      if (modeRef.current === 'tuner') return;

      const now = Date.now();
      // Suppress acoustic mic echo from our own touch/keyboard/MIDI synth notes
      if (now - lastSynthNoteAtMsRef.current < 260) return;

      const prev = lastAcousticMidiRef.current;
      const isNewNote = !prev || prev.midi !== reading.nearestMidi;
      const allowSamePitchRetrigger =
        modeRef.current === 'learn' && settingsRef.current.waitForNote
          ? acousticNoteReleasedRef.current
          : acousticNoteReleasedRef.current || (prev !== null && now - prev.ts > 450);

      if ((isNewNote || allowSamePitchRetrigger) && Math.abs(reading.cents) <= 35 && reading.clarity >= 0.85) {
        lastAcousticMidiRef.current = { midi: reading.nearestMidi, ts: now };
        acousticNoteReleasedRef.current = false;
        handleNoteInput(reading.nearestMidi, 0.8, 'mic');
        window.setTimeout(() => handleNoteRelease(reading.nearestMidi, 'mic'), 180);
      }
    },
    [handleNoteInput, handleNoteRelease]
  );

  const startMic = useCallback(async (): Promise<boolean> => {
    if (recorderStatusRef.current === 'starting' || recorderStatusRef.current === 'recording') {
      setRecorderMessage('Stop active recording before changing microphone input.');
      return false;
    }
    setDismissedMicAlert(false);
    await ensureAudioUnlocked();
    if (!micRef.current) {
      micRef.current = new MicrophonePitchInput(handlePitchReading, setMicState);
    }
    await micRef.current.start();
    const stream = micRef.current.getStream();
    return Boolean(stream && stream.active && stream.getAudioTracks().some((t) => t.readyState === 'live'));
  }, [ensureAudioUnlocked, handlePitchReading]);

  const stopMic = useCallback(() => {
    if (recorderStatusRef.current === 'starting' || recorderStatusRef.current === 'recording') {
      setRecorderMessage('Stop active recording before turning off the microphone.');
      return;
    }
    micStartedByAutoRecordRef.current = false;
    if (autoRecordMachineRef.current.getState() !== 'disarmed') {
      autoRecordMachineRef.current.disarm();
      setAutoRecordState('disarmed');
      setAutoRecordSilenceSec(null);
    }
    micRef.current?.stop();
    setPitch(null);
  }, []);

  // Persistent LocalLessonRecorder lifecycle at App level
  useEffect(() => {
    const rec = new LocalLessonRecorder({
      onStatusChange: (status, msg) => {
        recorderStatusRef.current = status;
        setRecorderStatus(status);
        setRecorderMessage(msg);
        // If recording ends externally (mic unplugged, track ended, error), keep auto-record state machine in sync
        if (
          (status === 'stopped' || status === 'error' || status === 'idle') &&
          autoRecordMachineRef.current.getState() === 'recording'
        ) {
          autoRecordMachineRef.current.arm();
          setAutoRecordState('armed');
          setAutoRecordSilenceSec(null);
        }
      },
      onLevel: setRecorderLevel,
      onElapsed: setRecorderElapsedSec,
      onClipReady: (nextClip) => {
        if (recordedClipUrlRef.current) {
          URL.revokeObjectURL(recordedClipUrlRef.current);
        }
        recordedClipUrlRef.current = nextClip.url;
        setRecordedClip(nextClip);

        // Analyze ONLY the notes and markers captured during this specific recording session
        const sessionNotes = [...sessionNotesRef.current];
        const sessionMarkers = [...sessionMarkersRef.current];
        const analysis = analyzePracticeNotes(sessionNotes);
        const ws = lessonWorkspaceRef.current;
        const stu =
          ws.students.find((s) => s.id === recordingStudentIdRef.current) ?? ws.students[0];
        const session: SavedPracticeSession = {
          id: `session-${Date.now()}`,
          createdAt: nextClip.createdAt,
          durationSec: nextClip.durationSec,
          studentId: stu?.id ?? 'student-1',
          studentLabel: stu?.label ?? 'Student 1',
          triggerMode: lastTriggerModeRef.current,
          detectedSongTitle: analysis.topMatch?.fingerprint.title ?? null,
          detectedKey: analysis.detectedKey?.keyName ?? null,
          noteCount: analysis.noteCount,
          coachingBullets: analysis.coachingBullets.slice(0, 3),
          markers: sessionMarkers,
          audioMimeType: nextClip.mimeType,
          audioExtension: nextClip.extension,
          audioBlob: nextClip.blob,
        };
        void saveSessionToArchive(session).then((result) => {
          if (result.ok) {
            setArchiveError(null);
            setHasUnsavedClip(false);
            void loadSavedSessions().then(setSavedSessions);
          } else {
            setArchiveError(
              result.error ??
                'Could not persist recording to on-device storage. Use Download Audio so it is not lost.'
            );
            setHasUnsavedClip(true);
          }
        });
      },
    });
    lessonRecorderRef.current = rec;
    return () => {
      rec.dispose();
      lessonRecorderRef.current = null;
      if (recordedClipUrlRef.current) {
        URL.revokeObjectURL(recordedClipUrlRef.current);
        recordedClipUrlRef.current = null;
      }
    };
  }, []);

  // 1-second silence watchdog for Auto-Record on Piano Activity
  useEffect(() => {
    if (autoRecordState === 'disarmed') {
      setAutoRecordSilenceSec(null);
      return;
    }
    const timer = window.setInterval(() => {
      const now = Date.now();
      const action = autoRecordMachineRef.current.onTick(now);
      if (action.type === 'stop-recording') {
        setAutoRecordState('armed');
        setAutoRecordSilenceSec(null);
        if (
          recorderStatusRef.current === 'recording' &&
          lastTriggerModeRef.current === 'auto-piano'
        ) {
          lessonRecorderRef.current?.stop();
        }
      } else {
        setAutoRecordSilenceSec(autoRecordMachineRef.current.getSilenceCountdownSec(now));
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [autoRecordState]);

  const toggleAutoRecord = useCallback(async () => {
    if (autoRecordMachineRef.current.getState() !== 'disarmed') {
      const disarmAction = autoRecordMachineRef.current.disarm();
      setAutoRecordState('disarmed');
      setAutoRecordSilenceSec(null);
      if (
        disarmAction.type === 'stop-recording' &&
        recorderStatusRef.current === 'recording' &&
        lastTriggerModeRef.current === 'auto-piano'
      ) {
        lessonRecorderRef.current?.stop();
      }
      if (
        micStartedByAutoRecordRef.current &&
        recorderStatusRef.current !== 'recording' &&
        recorderStatusRef.current !== 'starting'
      ) {
        micStartedByAutoRecordRef.current = false;
        micRef.current?.stop();
        setPitch(null);
      }
      setRecorderMessage('Auto-Record disarmed. Tap Enable Auto-Record or Record Lesson Locally anytime.');
      return;
    }

    // Request/verify live microphone permission BEFORE arming (never show ARMED if mic failed!)
    const hadMicAlready = Boolean(micRef.current?.getStream()?.active);
    const micReady = hadMicAlready ? true : await startMic();
    if (!micReady) {
      setAutoRecordState('disarmed');
      setRecorderMessage(
        'Microphone permission is required to arm Auto-Record. Allow Microphone access and try again.'
      );
      return;
    }

    micStartedByAutoRecordRef.current = !hadMicAlready;
    autoRecordMachineRef.current.arm();
    setAutoRecordState('armed');
    setRecorderMessage(
      'Auto-Record ARMED — listening locally for 3+ musical notes (mic or USB MIDI). Recording starts automatically.'
    );
  }, [startMic]);

  const startLessonRecording = useCallback(() => {
    if (recorderStatusRef.current === 'starting' || recorderStatusRef.current === 'recording') {
      return;
    }
    lastTriggerModeRef.current = 'manual';
    sessionNotesRef.current = [];
    sessionMarkersRef.current = [];
    const activeStu =
      lessonWorkspace.students.find((s) => s.id === recordingStudentId) ??
      lessonWorkspace.students[0];
    // Reuse active pitch mic stream if already open (avoids dual-getUserMedia contention on iPad Safari)
    void lessonRecorderRef.current?.start(micRef.current?.getStream()).then((started) => {
      if (!started || !activeStu) return;
      const startMarker: LessonMarker = {
        id: `m-start-${Date.now()}`,
        timestampSec: 0,
        type: 'student-turn',
        studentId: activeStu.id,
        text: `${activeStu.label} starts lesson`,
      };
      sessionMarkersRef.current = [startMarker];
      setLessonMarkers((prev) => [startMarker, ...prev]);
    });
  }, [lessonWorkspace.students, recordingStudentId]);

  const stopLessonRecording = useCallback(() => {
    if (autoRecordMachineRef.current.getState() === 'recording') {
      autoRecordMachineRef.current.arm();
      setAutoRecordState('armed');
      setAutoRecordSilenceSec(null);
    }
    lessonRecorderRef.current?.stop();
  }, []);

  const switchRecordingStudent = useCallback(
    (studentId: string) => {
      setRecordingStudentId(studentId);
      if (recorderStatusRef.current === 'recording') {
        const target = lessonWorkspace.students.find((s) => s.id === studentId);
        const turnMarker: LessonMarker = {
          id: `m-turn-${Date.now()}`,
          timestampSec: recorderElapsedSec,
          type: 'student-turn',
          studentId,
          text: `Switched to ${target?.label ?? studentId}`,
        };
        sessionMarkersRef.current.push(turnMarker);
        setLessonMarkers((prev) => [...prev, turnMarker]);
      }
    },
    [lessonWorkspace.students, recorderElapsedSec]
  );

  const stampLessonMarker = useCallback(
    (noteText: string) => {
      const noteMarker: LessonMarker = {
        id: `m-note-${Date.now()}`,
        timestampSec: recorderElapsedSec,
        type: 'section-note',
        studentId: recordingStudentId,
        text: noteText,
      };
      if (recorderStatusRef.current === 'recording') {
        sessionMarkersRef.current.push(noteMarker);
      }
      setLessonMarkers((prev) => [...prev, noteMarker]);
    },
    [recorderElapsedSec, recordingStudentId]
  );

  // Warn before closing/reloading page while actively recording OR if archive persistence failed
  useEffect(() => {
    if (recorderStatus !== 'recording' && !hasUnsavedClip) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [recorderStatus, hasUnsavedClip]);

  useEffect(() => {
    return () => {
      micRef.current?.stop();
    };
  }, []);

  // Room Sync (WebSocket + BroadcastChannel)
  const handleRemoteCommand = useCallback(
    (cmd: RemoteCommand) => {
      if (modeRef.current === 'controller' || modeRef.current === 'companion') return;
      switch (cmd.action) {
        case 'highlightChord':
          setHighlightedChord(cmd.chord);
          break;
        case 'selectSong':
          if (modeRef.current === 'kiosk') setStationMode('song');
          handleSelectSong(cmd.songId);
          break;
        case 'setMode':
          openMode(cmd.mode);
          break;
        case 'play':
          if (modeRef.current === 'kiosk') setStationMode('song');
          void ensureAudioUnlocked();
          if (beatRef.current >= songRef.current.durationBeats - 0.1) {
            resetPlayback(0, true);
          } else {
            setIsPlaying(true);
          }
          break;
        case 'pause':
          setIsPlaying(false);
          break;
        case 'restart':
          resetPlayback(0, false);
          break;
        case 'setTempo':
          updateSettings({ tempoMultiplier: Math.max(0.5, Math.min(1.25, cmd.tempoMultiplier)) });
          break;
        case 'setBacking':
          updateSettings({ backingTrackEnabled: cmd.enabled });
          break;
        case 'setMetronome':
          updateSettings({ metronomeEnabled: cmd.enabled });
          break;
        case 'setLoopSection':
          setLoopSectionId(cmd.sectionId);
          break;
      }
    },
    [ensureAudioUnlocked, handleSelectSong, openMode, resetPlayback, updateSettings]
  );

  const syncRole = mode === 'controller' || mode === 'companion' ? mode : 'display';

  useEffect(() => {
    setRemoteSnapshot(null);
    setHighlightedChord(null);
    if (syncRole !== 'display') setIsPlaying(false);
    const client = new RoomSyncClient(roomCode, syncRole, {
      onState: setRemoteSnapshot,
      onCommand: handleRemoteCommand,
      onStatus: status => {
        setSyncStatus(status);
        if (!status.displayCount) setRemoteSnapshot(null);
      },
    });
    syncRef.current = client;
    return () => {
      client.destroy();
      syncRef.current = null;
    };
  }, [roomCode, syncRole, handleRemoteCommand]);

  const pausedBeat = isPlaying ? 0 : currentBeat;
  useEffect(() => {
    if (!isPlaying) displayedBeatRef.current = pausedBeat;
  }, [isPlaying, pausedBeat]);
  const activeChordId = song.chords.find(c => currentBeat < c.startBeat + c.durationBeats)?.id;
  const discreteDisplayState: RoomSharedState = useMemo(
    () => ({
      mode,
      songId,
      isPlaying,
      tempoMultiplier: settings.tempoMultiplier,
      currentBeat: pausedBeat,
      backingTrackEnabled: settings.backingTrackEnabled,
      metronomeEnabled: settings.metronomeEnabled,
      waitForNote: settings.waitForNote,
      loopSectionId,
      harmonyPercent: score.harmonyPercent,
      updatedAt: Date.now(),
    }),
    [
      mode,
      songId,
      isPlaying,
      settings.tempoMultiplier,
      settings.backingTrackEnabled,
      settings.metronomeEnabled,
      settings.waitForNote,
      loopSectionId,
      score.harmonyPercent,
      pausedBeat,
    ]
  );

  const latestJam = useRef(liveJam);
  const pendingJam = useRef<number | undefined>(undefined);
  const publish = useCallback(() => {
    window.clearTimeout(pendingJam.current);
    syncRef.current?.publishState({
      ...discreteDisplayState,
      liveJam: latestJam.current,
      currentBeat: isPlaying ? displayedBeatRef.current : pausedBeat,
      updatedAt: Date.now(),
    });
  }, [discreteDisplayState, isPlaying, pausedBeat]);

  useEffect(() => {
    latestJam.current = liveJam;
    if (syncRole !== 'display') return;
    pendingJam.current = window.setTimeout(publish, 150);
    return () => window.clearTimeout(pendingJam.current);
  }, [liveJam, publish, syncRole]);

  useEffect(() => {
    if (syncRole !== 'display') return;
    publish();
    if (!isPlaying) return;
    const interval = window.setInterval(publish, 500);
    return () => window.clearInterval(interval);
  }, [syncRole, roomCode, publish, activeChordId, isPlaying, highlightedChord,
    syncStatus.peerCount, syncStatus.transport]);

  const sendControllerCommand = useCallback((cmd: RemoteCommand) => {
    syncRef.current?.sendCommand(cmd);
  }, []);

  const updateLessonWorkspace = useCallback((next: LessonWorkspaceState) => {
    setLessonWorkspace(next);
    saveLessonWorkspace(next);
  }, []);

  const handleLaunchAssignmentPractice = useCallback(
    (assignment: PracticeAssignment) => {
      if (savedTempoBeforeAssignment === null) {
        setSavedTempoBeforeAssignment(settingsRef.current.tempoMultiplier);
      }
      setActiveAssignment(assignment);
      updateSettings({
        tempoMultiplier: Math.max(0.5, Math.min(1.25, assignment.targetTempoPct / 100)),
      });
      if (assignment.songId && SONGS.some((s) => s.id === assignment.songId)) {
        handleSelectSong(assignment.songId);
      }
      setMode('practice');
    },
    [handleSelectSong, savedTempoBeforeAssignment, updateSettings]
  );

  const handleClearAssignment = useCallback(() => {
    setActiveAssignment(null);
    if (savedTempoBeforeAssignment !== null) {
      updateSettings({ tempoMultiplier: savedTempoBeforeAssignment });
      setSavedTempoBeforeAssignment(null);
    }
  }, [savedTempoBeforeAssignment, updateSettings]);

  const handleOpenMatchedSong = useCallback(
    (matchedSongId: string) => {
      handleSelectSong(matchedSongId);
      setMode('learn');
    },
    [handleSelectSong]
  );

  const handleSaveCoachAssignment = useCallback(
    (studentId: string) => {
      const assignment = buildAssignmentFromCoach(coachAnalysis, studentId);
      updateLessonWorkspace({
        ...lessonWorkspace,
        assignments: [assignment, ...lessonWorkspace.assignments],
      });
    },
    [coachAnalysis, lessonWorkspace, updateLessonWorkspace]
  );

  const handleDeleteSavedSession = useCallback(async (sessionId: string): Promise<boolean> => {
    const res = await deleteSessionFromArchive(sessionId);
    if (res.ok) {
      setArchiveError(null);
      setSavedSessions((prev) => prev.filter((s) => s.id !== sessionId));
      return true;
    }
    setArchiveError(res.error ?? 'Could not delete saved session from device storage.');
    return false;
  }, []);

  const togglePlay = useCallback(() => {
    void ensureAudioUnlocked();
    if (beatRef.current >= songRef.current.durationBeats - 0.1) {
      resetPlayback(0, true);
      return;
    }
    setIsPlaying((prev) => !prev);
  }, [ensureAudioUnlocked, resetPlayback]);

  const handlePlayDemoStep = useCallback(
    (notes: NoteEvent[]) => {
      void ensureAudioUnlocked();
      notes.forEach((n) => synthEngine.playTimedNote(n.midi, 0.75, 0.75));
    },
    [ensureAudioUnlocked]
  );

  const handlePreviewChord = useCallback(
    (symbol: string) => {
      void ensureAudioUnlocked();
      synthEngine.playChordStrum(symbol, 'D', undefined, 0.32);
    },
    [ensureAudioUnlocked]
  );

  const handlePlayReferenceTone = useCallback(
    (midi: number) => {
      void ensureAudioUnlocked();
      synthEngine.playReferenceTone(midi, 1.4);
    },
    [ensureAudioUnlocked]
  );

  const controllerUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/controller?room=${encodeURIComponent(roomCode)}`
      : `/controller?room=${roomCode}`;

  const companionUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/chime-in?room=${encodeURIComponent(roomCode)}&instrument=${encodeURIComponent(pairInstrument)}`;
  const copyRoomUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
      window.setTimeout(() => setCopiedUrl(''), 2000);
    } catch {
      const link = pairDialogRef.current?.querySelector(url === companionUrl ? 'a' : 'input');
      if (link instanceof HTMLInputElement) link.select();
      else if (link) window.getSelection()?.selectAllChildren(link);
      setCopiedUrl('manual');
    }
  };

  // Expose deterministic test hook only in dev or explicit ?e2e=1 verification runs
  useEffect(() => {
    const allowBridge =
      !import.meta.env.PROD || new URLSearchParams(window.location.search).has('e2e');
    if (!allowBridge) return;

    const win = window as unknown as {
      __familyJamTest?: {
        injectPitch: (reading: PitchReading | null) => void;
        triggerMidiNote: (midi: number) => void;
        setMicError: (status: MicStateSnapshot['status'], message: string) => void;
      };
    };
    win.__familyJamTest = {
      injectPitch: (reading) => handlePitchReading(reading),
      triggerMidiNote: (midi) => {
        handleNoteInput(midi, 0.9, 'midi');
        window.setTimeout(() => handleNoteRelease(midi, 'midi'), 160);
      },
      setMicError: (status, message) => {
        setDismissedMicAlert(false);
        setMicState({
          status,
          engine: 'none',
          message,
          rms: 0,
          sampleRate: 48000,
        });
      },
    };
    return () => {
      delete win.__familyJamTest;
    };
  }, [handlePitchReading, handleNoteInput, handleNoteRelease]);

  const isMicActive = micState.status === 'listening';
  const isMicStarting = micState.status === 'starting';
  const hasMicError =
    micState.status === 'not-secure-context' ||
    micState.status === 'permission-denied' ||
    micState.status === 'no-microphone' ||
    micState.status === 'unsupported' ||
    micState.status === 'error';

  const midiBadgeLabel =
    midiState.status === 'connected'
      ? `MIDI (${midiState.devices.length})`
      : midiState.status === 'denied'
      ? 'MIDI Denied'
      : midiState.status === 'unsupported'
      ? 'Touch / Mic'
      : 'MIDI Ready';

  const currentModeMeta = MODE_NAV.find((m) => m.id === mode) ?? MODE_NAV[0];

  return (
    <div className="safe-top safe-bottom flex min-h-screen flex-col bg-[#090f1d] text-slate-50">
      {/* Top Studio Navigation Bar (hidden in Kiosk mode to reclaim full monitor space) */}
      {mode !== 'kiosk' && (
        <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/95 backdrop-blur-md">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-1.5 px-2.5 py-2 sm:gap-2 sm:px-5">
            {/* Brand + Compact Mobile Mode Picker */}
            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 shadow-lg shadow-amber-500/20 sm:h-10 sm:w-10">
                <Music4 className="h-5 w-5" />
              </div>
              <div className="hidden whitespace-nowrap leading-tight min-[1150px]:block">
                <div className="text-sm font-black tracking-tight text-white sm:text-base">
                  Family Jam
                </div>
                <div className="hidden text-[10px] font-semibold text-slate-400 xl:block">
                  Cooperative Music Studio
                </div>
              </div>

              {/* Mobile single-button mode menu (< lg) */}
              <div className="relative lg:hidden">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen((v) => !v)}
                  data-testid="mobile-mode-menu-btn"
                  aria-expanded={mobileMenuOpen}
                  aria-label="Switch app mode"
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-400/15 px-3 py-2 text-xs font-extrabold text-amber-200"
                >
                  <Menu className="h-4 w-4 shrink-0" />
                  <span>{currentModeMeta.label}</span>
                </button>

                {mobileMenuOpen && (
                  <div
                    className="absolute left-0 mt-2 w-48 rounded-2xl border border-slate-700 bg-slate-900 p-1.5 shadow-2xl"
                    data-testid="mobile-mode-menu"
                  >
                    {MODE_NAV.map((item) => {
                      const Icon = item.icon;
                      const active = mode === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            openMode(item.id);
                            setMobileMenuOpen(false);
                          }}
                          className={`flex min-h-[44px] w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-extrabold ${
                            active
                              ? 'bg-amber-400 text-slate-950'
                              : 'text-slate-200 hover:bg-slate-800'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Desktop & iPad Mode Tabs (>= lg, all >=44px touch targets) */}
            <nav aria-label="Primary app modes" className="hidden items-center gap-1 lg:flex">
              {MODE_NAV.map((item) => {
                const Icon = item.icon;
                const active = mode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`nav-mode-${item.id}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => openMode(item.id)}
                    className={`inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2 py-2 text-xs font-extrabold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 min-[1400px]:px-2.5 ${
                      active
                        ? 'bg-amber-400 text-slate-950 shadow-md shadow-amber-500/20'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Hardware & Audio Status Cluster (all >=44px touch targets) */}
            <div className="flex items-center gap-1.5">
              {recorderStatus === 'recording' && mode !== 'lessons' && (
                <button
                  type="button"
                  onClick={() => setMode('lessons')}
                  data-testid="header-rec-pill"
                  aria-label={`Recording active (${formatTimestamp(recorderElapsedSec)}) — open Lessons Studio`}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-rose-700 px-3 py-2 text-xs font-black text-white shadow hover:bg-rose-800"
                >
                  <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
                  <span>REC {formatTimestamp(recorderElapsedSec)}</span>
                </button>
              )}
              {recorderStatus !== 'recording' &&
                autoRecordState === 'armed' &&
                mode !== 'lessons' && (
                  <button
                    type="button"
                    onClick={() => setMode('lessons')}
                    data-testid="header-armed-pill"
                    aria-label="Auto-record microphone armed — open Lessons Studio"
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-400/15 px-3 py-2 text-xs font-extrabold text-amber-200 hover:bg-amber-400/25"
                  >
                    <Radio className="h-3.5 w-3.5" />
                    <span className="hidden min-[1500px]:inline">Auto-Rec Armed</span>
                  </button>
                )}

              <button
                type="button"
                onClick={() => void ensureAudioUnlocked()}
                data-testid="audio-unlock-btn"
                title={audioUnlocked ? 'Web Audio engine unlocked' : 'Tap to unlock iPad/browser audio'}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-bold ${
                  audioUnlocked
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-amber-400/60 bg-amber-400/15 text-amber-200'
                }`}
              >
                {audioUnlocked ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                <span className="hidden 2xl:inline">{audioUnlocked ? 'Sound Ready' : 'Enable Sound'}</span>
              </button>

              <button
                type="button"
                disabled={isMicStarting || recorderStatus === 'recording'}
                onClick={isMicActive ? stopMic : () => void startMic()}
                data-testid="header-mic-btn"
                title={
                  recorderStatus === 'recording'
                    ? 'Pitch mic locked while Lesson Recorder is active'
                    : micState.message
                }
                className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-bold disabled:opacity-50 ${
                  isMicActive
                    ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                    : hasMicError
                    ? 'border-amber-400/60 bg-amber-500/15 text-amber-200'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {isMicActive ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                <span className="hidden 2xl:inline">
                  {isMicStarting ? 'Starting…' : isMicActive ? 'Mic On' : 'Mic'}
                </span>
              </button>

              <div
                title={midiState.message}
                data-testid="midi-status-badge"
                className={`hidden min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-bold 2xl:inline-flex ${
                  midiState.status === 'connected'
                    ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                    : midiState.status === 'denied'
                    ? 'border-amber-400/60 bg-amber-500/15 text-amber-200'
                    : 'border-slate-800 bg-slate-900 text-slate-400'
                }`}
              >
                <Piano className="h-4 w-4" />
                <span>{midiBadgeLabel}</span>
              </div>

              <button
                type="button"
                onClick={() => setPairModalOpen(true)}
                data-testid="pair-room-btn"
                aria-label={`Pair room ${roomCode}`}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-sky-300 hover:bg-slate-800"
              >
                <Radio className="h-4 w-4" />
                <span className={roomCode.length > 7 ? 'hidden sm:inline' : ''}>{roomCode}</span>
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Global Actionable Microphone Error Banner (outside Tuner, where Tuner renders its own card) */}
      {hasMicError && !dismissedMicAlert && mode !== 'tuner' && (
        <div
          className="mx-auto mt-2.5 flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-2 px-3 sm:px-5"
          role="alert"
          data-testid="global-mic-error"
        >
          <div className="flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/50 bg-amber-500/10 px-4 py-2.5 text-amber-100">
            <div className="flex min-w-0 flex-1 items-center gap-2.5 text-xs">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
              <span>{micState.message}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void startMic()}
                className="min-h-[44px] rounded-xl bg-amber-400 px-4 py-2 text-xs font-black text-slate-950 hover:bg-amber-300"
              >
                Retry Mic
              </button>
              <button
                type="button"
                onClick={() => setDismissedMicAlert(true)}
                aria-label="Dismiss microphone alert"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-slate-900/70 text-amber-200 hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Workspace */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-3 py-3 sm:px-5 sm:py-4">
        {syncRole === 'display' && syncStatus.companionCount > 0 &&
          !(mode === 'kiosk' && stationMode !== 'song') && (
          <LeadPalette liveJam={liveJam} onHighlight={setHighlightedChord} />
        )}
        {mode === 'companion' && (
          <ChimeInView roomCode={roomCode} snapshot={syncStatus.displayCount ? remoteSnapshot : null}
            send={sendControllerCommand} solo={Boolean(initial.solo)} localJam={liveJam} />
        )}
        {mode === 'jam' && (
          <FamilyJamView
            song={song}
            filteredNotes={filteredNotes}
            currentBeat={currentBeat}
            isPlaying={isPlaying}
            score={score}
            lastFeedback={lastFeedback}
            activeNotes={activeNotes}
            matchedNoteIds={matchedNoteIds}
            settings={settings}
            onTogglePlay={togglePlay}
            onRestart={() => resetPlayback(0, false)}
            onOpenSongbook={() => setSongbookOpen(true)}
            onNoteDown={(m) => handleNoteInput(m, 0.85, 'touch')}
            onNoteUp={(m) => handleNoteRelease(m, 'touch')}
            onUpdateSettings={updateSettings}
            onPreviewChord={handlePreviewChord}
          />
        )}

        {mode === 'learn' && (
          <LearnView
            song={song}
            learnNotes={learnNotes}
            learnSteps={learnSteps}
            currentStepIndex={learnStepIndex}
            currentBeat={currentBeat}
            isPlaying={isPlaying}
            handFilter={handFilter}
            activeNotes={activeNotes}
            matchedNoteIds={matchedNoteIds}
            lastEncouragement={learnEncouragement}
            settings={settings}
            onChangeHandFilter={setHandFilter}
            onToggleWaitForNote={() => updateSettings({ waitForNote: !settings.waitForNote })}
            onTogglePlay={togglePlay}
            onRestart={() => resetPlayback(learnSteps[0]?.beat ?? 0, false)}
            onOpenSongbook={() => setSongbookOpen(true)}
            onPlayDemoStep={handlePlayDemoStep}
            onNoteDown={(m) => handleNoteInput(m, 0.85, 'touch')}
            onNoteUp={(m) => handleNoteRelease(m, 'touch')}
          />
        )}

        {mode === 'practice' && (
          <PracticeView
            song={song}
            filteredNotes={filteredNotes}
            currentBeat={currentBeat}
            isPlaying={isPlaying}
            loopSectionId={loopSectionId}
            score={score}
            hardwareLatencyMs={hardwareLatencyMs}
            activeNotes={activeNotes}
            matchedNoteIds={matchedNoteIds}
            settings={settings}
            progress={progress}
            activeAssignment={activeAssignment}
            onClearAssignment={handleClearAssignment}
            onTogglePlay={togglePlay}
            onRestart={restartLoopOrSong}
            onSetLoopSection={selectLoopSection}
            onUpdateSettings={updateSettings}
            onNoteDown={(m) => handleNoteInput(m, 0.85, 'touch')}
            onNoteUp={(m) => handleNoteRelease(m, 'touch')}
          />
        )}

        {mode === 'tuner' && (
          <TunerView
            pitch={pitch}
            micState={micState}
            onStartMic={() => void startMic()}
            onStopMic={stopMic}
            onPlayReferenceTone={handlePlayReferenceTone}
          />
        )}

        {mode === 'lessons' && (
          <LessonsView
            songs={SONGS}
            workspace={lessonWorkspace}
            recorder={{
              status: recorderStatus,
              message: recorderMessage,
              inputLevel: recorderLevel,
              elapsedSec: recorderElapsedSec,
              recordingStudentId,
              markers: lessonMarkers,
              clip: recordedClip,
              autoRecordState,
              autoRecordSilenceSec,
              onToggleAutoRecord: () => void toggleAutoRecord(),
              onStartRecording: startLessonRecording,
              onStopRecording: stopLessonRecording,
              onSwitchRecordingStudent: switchRecordingStudent,
              onStampMarker: stampLessonMarker,
            }}
            coachAnalysis={coachAnalysis}
            savedSessions={savedSessions}
            archiveError={archiveError}
            onDismissArchiveError={() => setArchiveError(null)}
            isMicListening={isMicActive}
            onStartPitchMic={() => void startMic()}
            onStopPitchMic={stopMic}
            onClearCoachNotes={() => setRecentPlayedNotes([])}
            onOpenMatchedSong={handleOpenMatchedSong}
            onSaveCoachAssignment={handleSaveCoachAssignment}
            onDeleteSavedSession={handleDeleteSavedSession}
            onUpdateWorkspace={updateLessonWorkspace}
            onLaunchPractice={handleLaunchAssignmentPractice}
          />
        )}

        {mode === 'kiosk' && (
          <KioskView
            stationMode={stationMode}
            onSelectStation={setStationMode}
            loopSectionId={loopSectionId}
            onSetLoopSection={selectLoopSection}
            liveJam={liveJam}
            onHighlightChord={setHighlightedChord}
            onOpenSongbook={() => setSongbookOpen(true)}
            onOpenPairing={() => setPairModalOpen(true)}
            song={song}
            filteredNotes={filteredNotes}
            currentBeat={currentBeat}
            isPlaying={isPlaying}
            score={score}
            activeNotes={activeNotes}
            matchedNoteIds={matchedNoteIds}
            settings={settings}
            roomCode={roomCode}
            syncTransport={syncStatus.transport}
            peerCount={syncStatus.peerCount}
            recorderStatus={recorderStatus}
            recorderElapsedSec={recorderElapsedSec}
            autoRecordState={autoRecordState}
            isMicStarting={isMicStarting}
            recordingProblem={
              archiveError ?? (recorderStatus === 'error' ? recorderMessage : null)
            }
            practiceSaved={savedSessions.some((s) => s.createdAt === recordedClip?.createdAt)}
            onToggleAutoRecord={() => void toggleAutoRecord()}
            onStopRecording={stopLessonRecording}
            onOpenLessons={() => setMode('lessons')}
            onTogglePlay={togglePlay}
            onRestart={restartLoopOrSong}
            onToggleAutoStart={() =>
              updateSettings({ kioskAutoStart: !settings.kioskAutoStart })
            }
            onExitKiosk={() => setMode('jam')}
            onNoteDown={(m) => handleNoteInput(m, 0.85, 'touch')}
            onNoteUp={(m) => handleNoteRelease(m, 'touch')}
          />
        )}

        {mode === 'controller' && (
          <ControllerView
            songs={SONGS}
            roomCode={roomCode}
            syncTransport={syncStatus.transport}
            peerCount={syncStatus.peerCount}
            displayCount={syncStatus.displayCount}
            displayConfirmed={remoteSnapshot !== null}
            remoteState={remoteSnapshot ?? discreteDisplayState}
            onChangeRoomCode={(code) => setRoomCode(normalizeRoomCode(code))}
            onSendCommand={sendControllerCommand}
          />
        )}
      </main>

      {/* Songbook Drawer */}
      <SongbookDrawer
        open={songbookOpen}
        songs={SONGS}
        currentSongId={songId}
        isPlaying={isPlaying}
        progress={progress}
        onSelectSong={handleSelectSong}
        onClose={() => setSongbookOpen(false)}
      />

      {/* Room Pairing & Remote Controller Modal */}
      {pairModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Pair a second screen"
          data-testid="pair-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPairModalOpen(false);
          }}
        >
          <div
            ref={pairDialogRef}
            className="max-h-full w-full max-w-md overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black text-white">Pair a Second Screen</h2>
              <button
                ref={pairCloseBtnRef}
                type="button"
                onClick={() => setPairModalOpen(false)}
                aria-label="Close pairing dialog"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-slate-800 text-slate-300 hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              Open the lightweight Remote Controller on a phone or side tablet to pick songs,
              adjust tempo, start/pause, or open the tuner on your piano-station display.
            </p>

            <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-center">
              <div className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
                Room Code (
                {syncStatus.transport === 'websocket'
                  ? `${syncStatus.peerCount} connected`
                  : syncStatus.transport}
                )
              </div>
              <div className="mt-1 text-xl font-black tracking-widest text-amber-300 sm:text-3xl">
                {roomCode}
              </div>
            </div>

            <div className="mt-3 flex gap-2">
              <input
                type="text"
                readOnly
                value={controllerUrl}
                aria-label="Remote controller link"
                className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-300"
              />
              <button
                type="button"
                onClick={() => void copyRoomUrl(controllerUrl)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-black text-slate-950 hover:bg-amber-300"
              >
                {copiedUrl === controllerUrl ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copiedUrl === controllerUrl ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="mt-4 space-y-2 border-t border-slate-700 pt-3 text-sm">
              <label className="flex flex-wrap items-center justify-between gap-2 font-bold">
                Chime-In 2nd Screen URL
                <select className="min-h-[44px] rounded-xl border border-slate-600 bg-slate-950 px-2"
                  value={pairInstrument} onChange={event => setPairInstrument(event.target.value)}>
                  <option value="ukulele">Ukulele</option>
                  <option value="guitar">Guitar</option>
                  <option value="piano">Piano</option>
                  <option value="vocals">Vocals</option>
                </select>
              </label>
              <div className="flex items-center gap-2">
                <a href={companionUrl} target="_blank" rel="noopener noreferrer" data-testid="pair-companion-link"
                  className="flex min-h-[44px] min-w-0 flex-1 items-center break-all text-xs text-sky-200 underline">
                  {companionUrl}
                </a>
                <button type="button" onClick={() => void copyRoomUrl(companionUrl)}
                  className="min-h-[44px] rounded-xl bg-sky-200 px-3 text-xs font-black text-slate-950">
                  {copiedUrl === companionUrl ? 'Copied' : 'Copy Link'}
                </button>
              </div>
            </div>

            {copiedUrl === 'manual' && (
              <p role="status" className="mt-2 text-xs text-amber-200">Clipboard unavailable. Copy the selected link manually.</p>
            )}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              <span>Zero sign-in · Ephemeral local-network room</span>
              <button
                type="button"
                onClick={() => {
                  setPairModalOpen(false);
                  setMode('controller');
                }}
                className="min-h-[44px] font-bold text-sky-300 hover:underline"
              >
                Open Controller Here →
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
