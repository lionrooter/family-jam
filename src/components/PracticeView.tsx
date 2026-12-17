import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Camera,
  CameraOff,
  Gauge,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  ShieldCheck,
  Timer,
} from 'lucide-react';
import type { NoteEvent, Song, SongProgress, SongSection, UserSettings } from '../types/music';
import type { CooperativeScoreState } from '../engine/scoring';
import type { PracticeAssignment } from '../engine/practicePlan';
import { FallingNotesCanvas } from './FallingNotesCanvas';
import { PianoKeyboard, type KeyCue } from './PianoKeyboard';

interface PracticeViewProps {
  song: Song;
  filteredNotes: NoteEvent[];
  currentBeat: number;
  isPlaying: boolean;
  loopSectionId: string | null;
  score: CooperativeScoreState;
  hardwareLatencyMs: number;
  activeNotes: Set<number>;
  matchedNoteIds: Set<string>;
  settings: UserSettings;
  progress: Record<string, SongProgress>;
  activeAssignment?: PracticeAssignment | null;
  onClearAssignment?: () => void;
  onTogglePlay: () => void;
  onRestart: () => void;
  onSetLoopSection: (sectionId: string | null) => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onNoteDown: (midi: number, source: 'touch') => void;
  onNoteUp: (midi: number, source: 'touch') => void;
}

const TEMPO_PRESETS = [0.5, 0.75, 1.0, 1.15, 1.25];

export const PracticeView: React.FC<PracticeViewProps> = ({
  song,
  filteredNotes,
  currentBeat,
  isPlaying,
  loopSectionId,
  score,
  hardwareLatencyMs,
  activeNotes,
  matchedNoteIds,
  settings,
  progress,
  activeAssignment = null,
  onClearAssignment,
  onTogglePlay,
  onRestart,
  onSetLoopSection,
  onUpdateSettings,
  onNoteDown,
  onNoteUp,
}) => {
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [cameraStatus, setCameraStatus] = useState(
    'Disabled by default. Optional local-only overhead keyboard preview — never recorded or uploaded.'
  );
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  const activeSection: SongSection | null =
    song.sections.find((s) => s.id === loopSectionId) ?? null;

  const activeCues: KeyCue[] = filteredNotes
    .filter((n) => n.startBeat - currentBeat <= 0.75 && n.startBeat + n.durationBeats >= currentBeat - 0.1)
    .map((n) => ({ midi: n.midi, hand: n.hand, finger: n.finger }));

  const stopCamera = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraEnabled(false);
  };

  useEffect(() => {
    return () => {
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const toggleCamera = async () => {
    if (cameraEnabled) {
      stopCamera();
      setCameraStatus('Overhead camera preview turned off.');
      return;
    }

    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraStatus(
        'Camera preview requires HTTPS and browser camera support. Preview remains disabled.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      cameraStreamRef.current = stream;
      setCameraEnabled(true);
      setCameraStatus('Local-only overhead camera preview active (never recorded or uploaded).');
      window.requestAnimationFrame(() => {
        if (videoRef.current && cameraStreamRef.current === stream) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch {
      setCameraStatus('Camera permission was declined or no camera is available.');
      setCameraEnabled(false);
    }
  };

  const tempoPercent = Math.round(settings.tempoMultiplier * 100);
  const effectiveBpm = Math.round(song.bpm * settings.tempoMultiplier);
  const totalLatencyMs = hardwareLatencyMs + settings.latencyOffsetMs;
  const songStat = progress[song.id];

  return (
    <div className="space-y-3" data-testid="practice-view">
      {activeAssignment && (
        <section
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/45 bg-amber-400/10 px-4 py-3"
          data-testid="practice-lesson-banner"
        >
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
              Active Teacher Assignment · {activeAssignment.sectionLabel} · Target{' '}
              {activeAssignment.targetTempoPct}%
            </div>
            <div className="text-sm font-black text-white">{activeAssignment.pieceTitle}</div>
            {activeAssignment.coachingNotes.length > 0 && (
              <p className="mt-0.5 text-xs text-amber-100">
                {activeAssignment.coachingNotes.join(' · ')}
              </p>
            )}
          </div>
          {onClearAssignment && (
            <button
              type="button"
              onClick={onClearAssignment}
              className="min-h-[40px] rounded-xl bg-slate-900/80 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-800"
            >
              Dismiss
            </button>
          )}
        </section>
      )}
      {/* Control Cards */}
      <div className="grid gap-3 lg:grid-cols-12">
        {/* Tempo & Loop */}
        <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
                <Gauge className="h-3.5 w-3.5" />
                Rhythm & Tempo Trainer
              </span>
              <h1 className="text-lg font-black text-white">{song.title}</h1>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onTogglePlay}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2 text-xs font-black text-slate-950 hover:bg-emerald-300"
              >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                {isPlaying ? 'Pause' : 'Practice'}
              </button>
              <button
                type="button"
                onClick={onRestart}
                aria-label="Restart practice loop"
                className="inline-flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ metronomeEnabled: !settings.metronomeEnabled })}
                aria-pressed={settings.metronomeEnabled}
                className={`inline-flex min-h-[42px] items-center gap-1 rounded-xl border px-3 py-2 text-xs font-bold ${
                  settings.metronomeEnabled
                    ? 'border-amber-400 bg-amber-400/15 text-amber-200'
                    : 'border-slate-700 bg-slate-800 text-slate-400'
                }`}
              >
                <Timer className="h-4 w-4" />
                Click
              </button>
            </div>
          </div>

          {/* Tempo Slider 50%–125% */}
          <div className="rounded-xl bg-slate-950/75 p-3">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-slate-300">Tempo Speed</span>
              <span className="text-amber-300" data-testid="practice-tempo-readout">
                {tempoPercent}% ({effectiveBpm} BPM)
              </span>
            </div>
            <input
              type="range"
              min={50}
              max={125}
              step={5}
              value={tempoPercent}
              aria-label="Tempo percentage"
              data-testid="practice-tempo-slider"
              onChange={(e) =>
                onUpdateSettings({ tempoMultiplier: Number(e.target.value) / 100 })
              }
              className="mt-2 w-full accent-amber-400"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {TEMPO_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onUpdateSettings({ tempoMultiplier: preset })}
                  className={`min-h-[44px] min-w-[52px] rounded-xl px-3 py-2 text-xs font-bold ${
                    Math.abs(settings.tempoMultiplier - preset) < 0.01
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {Math.round(preset * 100)}%
                </button>
              ))}
            </div>
          </div>

          {/* Section Looper */}
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-300">
              <Repeat className="h-3.5 w-3.5 text-sky-400" />
              Loop Section
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onSetLoopSection(null)}
                className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-bold ${
                  loopSectionId === null
                    ? 'bg-sky-400 text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                Full Song
              </button>
              {song.sections.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  data-testid={`loop-section-${sec.id}`}
                  onClick={() => onSetLoopSection(sec.id)}
                  className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-bold ${
                    loopSectionId === sec.id
                      ? 'bg-sky-400 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {sec.name}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Latency Calibration & Accuracy Stats */}
        <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-4 lg:col-span-5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-300">
              <Activity className="h-4 w-4" />
              Audio / Visual Calibration
            </span>
            <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] font-bold text-slate-300">
              HW: {hardwareLatencyMs}ms
            </span>
          </div>

          <div className="rounded-xl bg-slate-950/75 p-3">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-slate-300">Latency Offset</span>
              <span className="text-emerald-300" data-testid="latency-offset-readout">
                {settings.latencyOffsetMs >= 0 ? `+${settings.latencyOffsetMs}` : settings.latencyOffsetMs} ms
                (Total {totalLatencyMs} ms)
              </span>
            </div>
            <input
              type="range"
              min={-150}
              max={150}
              step={5}
              value={settings.latencyOffsetMs}
              aria-label="Audio visual latency offset in milliseconds"
              data-testid="latency-slider"
              onChange={(e) => onUpdateSettings({ latencyOffsetMs: Number(e.target.value) })}
              className="mt-2 w-full accent-emerald-400"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              Shift positive (+) for Bluetooth speakers or TV audio delay so notes align tightly with the hit line.
            </p>
          </div>

          {/* Accuracy Breakdown */}
          <div className="grid grid-cols-4 gap-2 text-center">
            <div className="rounded-xl bg-slate-950/75 p-2">
              <div className="text-lg font-black text-emerald-300">{score.perfectHits}</div>
              <div className="text-[10px] font-bold text-slate-400">Perfect</div>
            </div>
            <div className="rounded-xl bg-slate-950/75 p-2">
              <div className="text-lg font-black text-amber-300">{score.greatHits}</div>
              <div className="text-[10px] font-bold text-slate-400">Great</div>
            </div>
            <div className="rounded-xl bg-slate-950/75 p-2">
              <div className="text-lg font-black text-sky-300">{score.bestStreak}</div>
              <div className="text-[10px] font-bold text-slate-400">Best Streak</div>
            </div>
            <div className="rounded-xl bg-slate-950/75 p-2">
              <div className="text-lg font-black text-white">
                {songStat ? `${songStat.bestHarmony}%` : '—'}
              </div>
              <div className="text-[10px] font-bold text-slate-400">Best Score</div>
            </div>
          </div>

          {/* Optional Local-Only Overhead Camera Scaffold */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                Overhead Hand Camera (Local Only)
              </div>
              <button
                type="button"
                onClick={toggleCamera}
                data-testid="overhead-camera-toggle"
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-bold ${
                  cameraEnabled
                    ? 'bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
                    : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {cameraEnabled ? <CameraOff className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
                {cameraEnabled ? 'Stop Preview' : 'Enable Preview'}
              </button>
            </div>
            <p className="mt-1 text-[11px] text-slate-400">{cameraStatus}</p>
            {cameraEnabled && (
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className="mt-2 h-32 w-full rounded-lg border border-slate-700 object-cover"
              />
            )}
          </div>
        </section>
      </div>

      {/* Practice Falling Notes & Keyboard */}
      <div>
        <FallingNotesCanvas
          notes={filteredNotes}
          currentBeat={currentBeat}
          matchedNoteIds={matchedNoteIds}
          activeSection={activeSection}
          showNoteLabels={settings.showNoteLabels}
          showFingerNumbers={settings.showFingerNumbers}
          timeSignatureTop={song.timeSignature[0]}
          heightClass="h-40 sm:h-44 lg:h-48"
        />
        <PianoKeyboard
          activeNotes={activeNotes}
          cues={activeCues}
          compact
          showNoteLabels={settings.showNoteLabels}
          showFingerNumbers={settings.showFingerNumbers}
          onNoteDown={onNoteDown}
          onNoteUp={onNoteUp}
        />
      </div>
    </div>
  );
};
