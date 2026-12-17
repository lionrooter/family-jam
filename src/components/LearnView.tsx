import React, { useMemo } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Hand,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type { Hand as HandType, NoteEvent, Song, UserSettings } from '../types/music';
import { midiToNoteName } from '../audio/pitchEngine';
import type { LearnStep } from '../engine/scoring';
import { FallingNotesCanvas } from './FallingNotesCanvas';
import { PianoKeyboard, type KeyCue } from './PianoKeyboard';

interface LearnViewProps {
  song: Song;
  learnNotes: NoteEvent[];
  learnSteps: LearnStep[];
  currentStepIndex: number;
  currentBeat: number;
  isPlaying: boolean;
  handFilter: 'both' | HandType;
  activeNotes: Set<number>;
  matchedNoteIds: Set<string>;
  lastEncouragement: string;
  settings: UserSettings;
  onChangeHandFilter: (filter: 'both' | HandType) => void;
  onToggleWaitForNote: () => void;
  onTogglePlay: () => void;
  onRestart: () => void;
  onOpenSongbook: () => void;
  onPlayDemoStep: (notes: NoteEvent[]) => void;
  onNoteDown: (midi: number, source: 'touch') => void;
  onNoteUp: (midi: number, source: 'touch') => void;
}

export const LearnView: React.FC<LearnViewProps> = ({
  song,
  learnNotes,
  learnSteps,
  currentStepIndex,
  currentBeat,
  isPlaying,
  handFilter,
  activeNotes,
  matchedNoteIds,
  lastEncouragement,
  settings,
  onChangeHandFilter,
  onToggleWaitForNote,
  onTogglePlay,
  onRestart,
  onOpenSongbook,
  onPlayDemoStep,
  onNoteDown,
  onNoteUp,
}) => {
  // In Wait-for-Note mode, track explicit step index; in flowing mode, derive active step from playback beat.
  const effectiveStepIndex = useMemo(() => {
    if (settings.waitForNote || learnSteps.length === 0) return currentStepIndex;
    if (currentBeat >= song.durationBeats - 0.05) return learnSteps.length;
    const found = learnSteps.findIndex((s) => s.beat >= currentBeat - 0.2);
    return found === -1 ? learnSteps.length : found;
  }, [settings.waitForNote, currentStepIndex, learnSteps, currentBeat, song.durationBeats]);

  const currentStep = learnSteps[effectiveStepIndex] ?? null;
  const lessonComplete = learnSteps.length > 0 && effectiveStepIndex >= learnSteps.length;

  const cues: KeyCue[] = useMemo(() => {
    if (!currentStep) return [];
    return currentStep.notes.map((n) => ({
      midi: n.midi,
      hand: n.hand,
      finger: n.finger,
    }));
  }, [currentStep]);

  const progressPct =
    learnSteps.length > 0
      ? Math.min(100, Math.round((effectiveStepIndex / learnSteps.length) * 100))
      : 0;

  return (
    <div className="space-y-3" data-testid="learn-view">
      {/* Lesson Controls & Step Callout */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-bold text-sky-300">
              <Hand className="h-3.5 w-3.5" />
              Guided Piano Lesson
            </span>
            <h1 className="mt-1 text-xl font-black text-white sm:text-2xl">{song.title}</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenSongbook}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
            >
              <BookOpen className="h-4 w-4 text-amber-300" />
              Change Song
            </button>

            <button
              type="button"
              onClick={onToggleWaitForNote}
              data-testid="wait-for-note-toggle"
              aria-pressed={settings.waitForNote}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition ${
                settings.waitForNote
                  ? 'border-amber-400 bg-amber-400/15 text-amber-200'
                  : 'border-slate-700 bg-slate-800 text-slate-400'
              }`}
            >
              Wait-for-Note: {settings.waitForNote ? 'ON' : 'OFF'}
            </button>

            {!settings.waitForNote && (
              <button
                type="button"
                onClick={onTogglePlay}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2 text-xs font-black text-slate-950 hover:bg-emerald-300"
              >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                {isPlaying ? 'Pause' : 'Play'}
              </button>
            )}

            <button
              type="button"
              onClick={onRestart}
              aria-label="Restart lesson"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Hand Selector + Target Note Banner */}
        <div className="mt-3.5 grid gap-3 lg:grid-cols-12">
          <div className="flex flex-col justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 lg:col-span-8">
            {lessonComplete ? (
              <div className="flex items-center gap-3" data-testid="lesson-complete-banner">
                <CheckCircle2 className="h-9 w-9 shrink-0 text-emerald-400" />
                <div>
                  <div className="text-lg font-black text-emerald-300">
                    Lesson Complete! Fantastic job!
                  </div>
                  <p className="text-xs text-slate-300">
                    Try switching to Both Hands or jump into Family Jam to play with the full band.
                  </p>
                </div>
              </div>
            ) : currentStep ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    {settings.waitForNote ? 'Play this highlighted key to advance' : 'Upcoming Note'}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2" data-testid="learn-target-cue">
                    {currentStep.notes.map((n) => (
                      <span
                        key={n.id}
                        className={`inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-sm font-black ${
                          n.hand === 'right'
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-sky-400 text-slate-950'
                        }`}
                      >
                        <span>{n.hand === 'right' ? 'RH' : 'LH'}</span>
                        <span>·</span>
                        <span>Finger {n.finger}</span>
                        <span>·</span>
                        <span>{midiToNoteName(n.midi)}</span>
                      </span>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onPlayDemoStep(currentStep.notes)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
                >
                  <Volume2 className="h-4 w-4 text-amber-300" />
                  Hear Note
                </button>
              </div>
            ) : null}

            <div className="flex items-center gap-3 pt-1">
              <Sparkles className="h-4 w-4 text-amber-300" />
              <span className="text-xs font-semibold text-amber-200">{lastEncouragement}</span>
              <span className="ml-auto text-xs font-bold text-slate-400" data-testid="learn-step-counter">
                Step {Math.min(effectiveStepIndex + 1, learnSteps.length)} / {learnSteps.length} ({progressPct}%)
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 lg:col-span-4">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Hand Focus
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {(['right', 'left', 'both'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChangeHandFilter(mode)}
                  className={`min-h-[40px] rounded-lg px-2 py-2 text-xs font-extrabold capitalize transition ${
                    handFilter === mode
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {mode === 'both' ? 'Both' : `${mode} Hand`}
                </button>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-slate-400">
              Finger numbers 1 (thumb) through 5 (pinky) appear on both falling notes and keys.
            </p>
          </div>
        </div>
      </section>

      {/* Visual Guide + Interactive Piano */}
      <div>
        <FallingNotesCanvas
          notes={learnNotes}
          currentBeat={currentBeat}
          matchedNoteIds={matchedNoteIds}
          showNoteLabels
          showFingerNumbers
          timeSignatureTop={song.timeSignature[0]}
          heightClass="h-52 sm:h-60"
        />
        <PianoKeyboard
          activeNotes={activeNotes}
          cues={cues}
          showNoteLabels
          showFingerNumbers
          onNoteDown={onNoteDown}
          onNoteUp={onNoteUp}
        />
      </div>
    </div>
  );
};
