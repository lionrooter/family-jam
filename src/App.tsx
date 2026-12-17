import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Gauge,
  GraduationCap,
  HeartHandshake,
  Mic,
  MicOff,
  Monitor,
  Music4,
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
  NoteEvent,
  PitchReading,
  RemoteCommand,
  RoomSharedState,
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
  type CooperativeScoreState,
} from './engine/scoring';
import {
  generateRoomCode,
  normalizeRoomCode,
  RoomSyncClient,
  type SyncTransport,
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
import { ControllerView } from './components/ControllerView';
import { SongbookDrawer } from './components/SongbookDrawer';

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

function parseInitialRoute(): { mode: AppMode; roomCode: string } {
  if (typeof window === 'undefined') {
    return { mode: 'jam', roomCode: 'JAM4' };
  }
  const url = new URL(window.location.href);
  const path = url.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  const modeParam = (url.searchParams.get('mode') || path || 'jam').toLowerCase();
  const validModes: AppMode[] = ['jam', 'learn', 'practice', 'tuner', 'kiosk', 'controller'];
  const mode: AppMode = validModes.includes(modeParam as AppMode)
    ? (modeParam as AppMode)
    : 'jam';

  const queryRoom = url.searchParams.get('room');
  const savedRoom = window.sessionStorage.getItem('family-jam:room');
  const roomCode = queryRoom
    ? normalizeRoomCode(queryRoom)
    : savedRoom
    ? normalizeRoomCode(savedRoom)
    : generateRoomCode();
  window.sessionStorage.setItem('family-jam:room', roomCode);

  return { mode, roomCode };
}

const MODE_NAV: Array<{ id: AppMode; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'jam', label: 'Family Jam', icon: HeartHandshake },
  { id: 'learn', label: 'Learn', icon: GraduationCap },
  { id: 'practice', label: 'Practice', icon: Gauge },
  { id: 'tuner', label: 'Tuner', icon: Waves },
  { id: 'kiosk', label: 'Kiosk', icon: Monitor },
  { id: 'controller', label: 'Remote', icon: Smartphone },
];

export const App: React.FC = () => {
  const initial = useMemo(() => parseInitialRoute(), []);
  const [mode, setMode] = useState<AppMode>(initial.mode);
  const [roomCode, setRoomCode] = useState<string>(initial.roomCode);
  const [songId, setSongId] = useState<string>(SONGS[0].id);
  const [settings, setSettings] = useState<UserSettings>(() => loadSettings());
  const [progress, setProgress] = useState(() => loadProgress());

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
  const [copiedUrl, setCopiedUrl] = useState(false);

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
  const [syncStatus, setSyncStatus] = useState<{
    transport: SyncTransport;
    peerCount: number;
  }>({ transport: 'connecting', peerCount: 1 });
  const [remoteSnapshot, setRemoteSnapshot] = useState<RoomSharedState | null>(null);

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

  // Refs for RAF audio-clock loop and non-stale handlers
  const beatRef = useRef(0);
  const isPlayingRef = useRef(false);
  const lastAudioTimeRef = useRef<number | null>(null);
  const lastStrumBeatRef = useRef(-1);
  const lastMetronomeBeatRef = useRef(-1);
  const matchedIdsRef = useRef<Set<string>>(new Set());
  const passedIdsRef = useRef<Set<string>>(new Set());
  const learnStepMatchedMidisRef = useRef<Set<number>>(new Set());
  const lastAcousticMidiRef = useRef<{ midi: number; ts: number } | null>(null);

  const micRef = useRef<MicrophonePitchInput | null>(null);
  const midiRef = useRef<WebMidiInput | null>(null);
  const syncRef = useRef<RoomSyncClient | null>(null);

  const modeRef = useRef(mode);
  const songRef = useRef(song);
  const settingsRef = useRef(settings);
  const filteredNotesRef = useRef(filteredNotes);
  const learnStepsRef = useRef(learnSteps);
  const learnStepIndexRef = useRef(learnStepIndex);
  const loopSectionIdRef = useRef(loopSectionId);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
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

  const updateSettings = useCallback((patch: Partial<UserSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const ensureAudioUnlocked = useCallback(async () => {
    const ok = await synthEngine.unlock();
    if (ok) {
      setAudioUnlocked(true);
      setHardwareLatencyMs(synthEngine.getHardwareLatencyMs());
    }
    return ok;
  }, []);

  // Unlock AudioContext on first user gesture and resume when returning to iPad Safari tab
  useEffect(() => {
    const handleFirstGesture = () => {
      void ensureAudioUnlocked();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void ensureAudioUnlocked();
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

  const resetPlayback = useCallback(
    (targetBeat = 0, keepPlaying = false) => {
      beatRef.current = targetBeat;
      setCurrentBeat(targetBeat);
      lastAudioTimeRef.current = null;
      lastStrumBeatRef.current = -1;
      lastMetronomeBeatRef.current = -1;
      matchedIdsRef.current = new Set();
      passedIdsRef.current = new Set();
      learnStepMatchedMidisRef.current = new Set();
      setMatchedNoteIds(new Set());
      setScore(createInitialScore());
      setLastFeedback(null);
      setLearnStepIndex(0);
      setLearnEncouragement('Tap or press the highlighted piano key with the matching finger number!');
      setIsPlaying(keepPlaying);
    },
    []
  );

  const handleSelectSong = useCallback(
    (nextSongId: string) => {
      setSongId(nextSongId);
      setLoopSectionId(null);
      resetPlayback(0, false);
    },
    [resetPlayback]
  );

  // Reflect mode & room in URL cleanly without full reloads
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.pathname = mode === 'jam' ? '/' : `/${mode}`;
    url.searchParams.set('room', roomCode);
    url.searchParams.delete('mode');
    window.history.replaceState({}, '', url.toString());
    window.sessionStorage.setItem('family-jam:room', roomCode);
  }, [mode, roomCode]);

  // Core note activation handler (shared by Touch Piano, Computer Keyboard, Web MIDI, and Acoustic Mic)
  const handleNoteInput = useCallback(
    (midi: number, velocity: number, source: 'touch' | 'midi' | 'keyboard' | 'mic') => {
      void ensureAudioUnlocked();
      if (source !== 'mic') {
        synthEngine.noteOn(midi, velocity, `${source}-${midi}`);
      }

      setActiveNotes((prev) => {
        const next = new Set(prev);
        next.add(midi);
        return next;
      });

      const currentMode = modeRef.current;
      const curSettings = settingsRef.current;
      const curSong = songRef.current;

      // Kiosk Auto-Start on first note when armed
      if (currentMode === 'kiosk' && curSettings.kioskAutoStart && !isPlayingRef.current) {
        setIsPlaying(true);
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

      // Real-time Cooperative Hit Evaluation (Jam / Practice / Kiosk / Flowing Learn)
      if (isPlayingRef.current || currentMode === 'jam' || currentMode === 'practice' || currentMode === 'kiosk') {
        const hit = evaluateNoteHit(
          midi,
          beatRef.current,
          curSong.bpm,
          curSettings.tempoMultiplier,
          filteredNotesRef.current,
          matchedIdsRef.current,
          curSettings.playerDifficulties.piano
        );
        if (hit) {
          matchedIdsRef.current.add(hit.note.id);
          setMatchedNoteIds(new Set(matchedIdsRef.current));
          setScore((prev) => applyCooperativeHit(prev, hit.rating));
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
    [ensureAudioUnlocked]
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

      // Latency compensation shifts visual beat slightly so falling bars match acoustic arrival
      const totalLatencySec = (hardwareLatencyMs + curSettings.latencyOffsetMs) / 1000;
      const nextBeat = beatRef.current + dt * beatsPerSec;
      const activeSection = curSong.sections.find((s) => s.id === loopSectionIdRef.current) ?? null;

      if (activeSection && nextBeat >= activeSection.endBeat) {
        beatRef.current = activeSection.startBeat;
        lastStrumBeatRef.current = Math.floor(activeSection.startBeat) - 1;
        lastMetronomeBeatRef.current = Math.floor(activeSection.startBeat) - 1;
        matchedIdsRef.current = new Set();
        passedIdsRef.current = new Set();
        setMatchedNoteIds(new Set());
      } else if (nextBeat >= curSong.durationBeats) {
        beatRef.current = curSong.durationBeats;
        setCurrentBeat(curSong.durationBeats);
        setIsPlaying(false);
        setScore((curScore) => {
          setProgress((prev) => recordSongProgress(prev, curSong.id, curScore.harmonyPercent));
          return curScore;
        });
        return;
      } else {
        beatRef.current = nextBeat;
      }

      const displayBeat = Math.max(0, beatRef.current - totalLatencySec * beatsPerSec);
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

      // Pass-through check for unhit notes (cooperative no-fail accounting)
      for (const note of filteredNotesRef.current) {
        if (
          beatRef.current - note.startBeat > 0.65 &&
          !matchedIdsRef.current.has(note.id) &&
          !passedIdsRef.current.has(note.id)
        ) {
          passedIdsRef.current.add(note.id);
          setScore((prev) => applyCooperativePass(prev));
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, hardwareLatencyMs]);

  // Desktop Computer Keyboard input (ignores typing inside inputs)
  useEffect(() => {
    const downKeys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      if (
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
      if (!reading || modeRef.current === 'tuner') return;

      const now = Date.now();
      const prev = lastAcousticMidiRef.current;
      // Trigger acoustic note match on fresh note onset (or after 350ms sustain re-attack)
      if (!prev || prev.midi !== reading.nearestMidi || now - prev.ts > 450) {
        if (Math.abs(reading.cents) <= 35 && reading.clarity >= 0.85) {
          lastAcousticMidiRef.current = { midi: reading.nearestMidi, ts: now };
          handleNoteInput(reading.nearestMidi, 0.8, 'mic');
          window.setTimeout(() => handleNoteRelease(reading.nearestMidi, 'mic'), 180);
        }
      }
    },
    [handleNoteInput, handleNoteRelease]
  );

  const startMic = useCallback(async () => {
    await ensureAudioUnlocked();
    if (!micRef.current) {
      micRef.current = new MicrophonePitchInput(handlePitchReading, setMicState);
    }
    await micRef.current.start();
  }, [ensureAudioUnlocked, handlePitchReading]);

  const stopMic = useCallback(() => {
    micRef.current?.stop();
    setPitch(null);
  }, []);

  useEffect(() => {
    return () => {
      micRef.current?.stop();
    };
  }, []);

  // Room Sync (WebSocket + BroadcastChannel)
  const handleRemoteCommand = useCallback(
    (cmd: RemoteCommand) => {
      if (modeRef.current === 'controller') return;
      switch (cmd.action) {
        case 'selectSong':
          handleSelectSong(cmd.songId);
          break;
        case 'setMode':
          setMode(cmd.mode);
          break;
        case 'play':
          void ensureAudioUnlocked();
          setIsPlaying(true);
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
        case 'toggleBacking':
          updateSettings({ backingTrackEnabled: !settingsRef.current.backingTrackEnabled });
          break;
        case 'toggleMetronome':
          updateSettings({ metronomeEnabled: !settingsRef.current.metronomeEnabled });
          break;
        case 'setLoopSection':
          setLoopSectionId(cmd.sectionId);
          break;
      }
    },
    [ensureAudioUnlocked, handleSelectSong, resetPlayback, updateSettings]
  );

  useEffect(() => {
    const client = new RoomSyncClient(roomCode, {
      onState: (shared) => {
        setRemoteSnapshot(shared);
      },
      onCommand: handleRemoteCommand,
      onStatus: ({ transport, peerCount }) => {
        setSyncStatus({ transport, peerCount });
      },
    });
    syncRef.current = client;
    return () => {
      client.destroy();
      syncRef.current = null;
    };
  }, [roomCode, handleRemoteCommand]);

  // Display roles publish canonical state snapshots to connected controllers
  const localSharedState: RoomSharedState = useMemo(
    () => ({
      mode,
      songId,
      isPlaying,
      tempoMultiplier: settings.tempoMultiplier,
      currentBeat: Math.round(currentBeat * 10) / 10,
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
      currentBeat,
      settings.backingTrackEnabled,
      settings.metronomeEnabled,
      settings.waitForNote,
      loopSectionId,
      score.harmonyPercent,
    ]
  );

  useEffect(() => {
    if (mode === 'controller') return;
    syncRef.current?.publishState(localSharedState);
  }, [
    mode,
    songId,
    isPlaying,
    settings.tempoMultiplier,
    settings.backingTrackEnabled,
    settings.metronomeEnabled,
    settings.waitForNote,
    loopSectionId,
    syncStatus.peerCount,
    localSharedState,
  ]);

  const sendControllerCommand = useCallback((cmd: RemoteCommand) => {
    syncRef.current?.sendCommand(cmd);
    // Optimistically reflect state in controller UI even if standalone
    setRemoteSnapshot((prev) => {
      const base: RoomSharedState = prev ?? localSharedState;
      switch (cmd.action) {
        case 'selectSong':
          return { ...base, songId: cmd.songId, isPlaying: false, updatedAt: Date.now() };
        case 'setMode':
          return { ...base, mode: cmd.mode, updatedAt: Date.now() };
        case 'play':
          return { ...base, isPlaying: true, updatedAt: Date.now() };
        case 'pause':
          return { ...base, isPlaying: false, updatedAt: Date.now() };
        case 'restart':
          return { ...base, isPlaying: false, currentBeat: 0, updatedAt: Date.now() };
        case 'setTempo':
          return { ...base, tempoMultiplier: cmd.tempoMultiplier, updatedAt: Date.now() };
        case 'toggleBacking':
          return { ...base, backingTrackEnabled: !base.backingTrackEnabled, updatedAt: Date.now() };
        case 'toggleMetronome':
          return { ...base, metronomeEnabled: !base.metronomeEnabled, updatedAt: Date.now() };
        default:
          return base;
      }
    });
  }, [localSharedState]);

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

  const copyControllerUrl = async () => {
    try {
      await navigator.clipboard.writeText(controllerUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Clipboard may be restricted in headless contexts
    }
  };

  // Expose lightweight deterministic test hook for Playwright synthetic mic/MIDI testing
  useEffect(() => {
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

  return (
    <div className="safe-top safe-bottom flex min-h-screen flex-col bg-[#090f1d] text-slate-50">
      {/* Top Studio Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-5">
          {/* Brand */}
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 shadow-lg shadow-amber-500/20">
              <Music4 className="h-5 w-5" />
            </div>
            <div className="leading-tight">
              <div className="text-sm font-black tracking-tight text-white sm:text-base">
                Family Jam
              </div>
              <div className="hidden text-[10px] font-semibold text-slate-400 sm:block">
                Cooperative Music Studio
              </div>
            </div>
          </div>

          {/* Primary Mode Tabs */}
          <nav
            aria-label="Primary app modes"
            className="order-3 flex w-full flex-wrap items-center gap-1 pb-0.5 md:order-2 md:w-auto md:flex-nowrap md:pb-0"
          >
            {MODE_NAV.map((item) => {
              const Icon = item.icon;
              const active = mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`nav-mode-${item.id}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setMode(item.id)}
                  className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-extrabold sm:px-3 ${
                    active
                      ? 'bg-amber-400 text-slate-950 shadow-md shadow-amber-500/20'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Hardware & Audio Status Cluster */}
          <div className="order-2 flex items-center gap-1.5 md:order-3">
            <button
              type="button"
              onClick={() => void ensureAudioUnlocked()}
              data-testid="audio-unlock-btn"
              title={audioUnlocked ? 'Web Audio engine unlocked' : 'Tap to unlock iPad/browser audio'}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition ${
                audioUnlocked
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-400/60 bg-amber-400/15 text-amber-200 animate-pulse'
              }`}
            >
              {audioUnlocked ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{audioUnlocked ? 'Sound Ready' : 'Enable Sound'}</span>
            </button>

            <button
              type="button"
              onClick={isMicActive ? stopMic : () => void startMic()}
              data-testid="header-mic-btn"
              title={micState.message}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold ${
                isMicActive
                  ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {isMicActive ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{isMicActive ? 'Mic On' : 'Mic'}</span>
            </button>

            <div
              title={midiState.message}
              data-testid="midi-status-badge"
              className={`hidden min-h-[38px] items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold lg:inline-flex ${
                midiState.status === 'connected'
                  ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                  : 'border-slate-800 bg-slate-900 text-slate-400'
              }`}
            >
              <Piano className="h-3.5 w-3.5" />
              <span>
                {midiState.status === 'connected'
                  ? `MIDI (${midiState.devices.length})`
                  : midiState.status === 'unsupported'
                  ? 'Touch / Mic'
                  : 'MIDI Ready'}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setPairModalOpen(true)}
              data-testid="pair-room-btn"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-sky-300 hover:bg-slate-800"
            >
              <Radio className="h-3.5 w-3.5" />
              <span>{roomCode}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Workspace */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-3 py-3 sm:px-5 sm:py-4">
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
            onTogglePlay={togglePlay}
            onRestart={() => {
              const sec = song.sections.find((s) => s.id === loopSectionId);
              resetPlayback(sec?.startBeat ?? 0, false);
            }}
            onSetLoopSection={(id) => {
              setLoopSectionId(id);
              const sec = song.sections.find((s) => s.id === id);
              if (sec) resetPlayback(sec.startBeat, isPlaying);
            }}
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

        {mode === 'kiosk' && (
          <KioskView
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
            onTogglePlay={togglePlay}
            onRestart={() => resetPlayback(0, false)}
            onToggleAutoStart={() =>
              updateSettings({ kioskAutoStart: !settings.kioskAutoStart })
            }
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
            remoteState={remoteSnapshot ?? localSharedState}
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
          aria-label="Pair remote controller"
          data-testid="pair-modal"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black text-white">Pair Remote Controller</h2>
              <button
                type="button"
                onClick={() => setPairModalOpen(false)}
                aria-label="Close pairing dialog"
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-800 text-slate-300 hover:bg-slate-700"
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
                Room Code ({syncStatus.transport === 'websocket' ? `${syncStatus.peerCount} connected` : syncStatus.transport})
              </div>
              <div className="mt-1 text-3xl font-black tracking-[0.2em] text-amber-300">
                {roomCode}
              </div>
            </div>

            <div className="mt-3 flex gap-2">
              <input
                type="text"
                readOnly
                value={controllerUrl}
                aria-label="Remote controller link"
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-300"
              />
              <button
                type="button"
                onClick={() => void copyControllerUrl()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-black text-slate-950 hover:bg-amber-300"
              >
                {copiedUrl ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copiedUrl ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              <span>Zero sign-in · Ephemeral local-network room</span>
              <button
                type="button"
                onClick={() => {
                  setPairModalOpen(false);
                  setMode('controller');
                }}
                className="font-bold text-sky-300 hover:underline"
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
