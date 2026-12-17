import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  HeartHandshake,
  Music,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type {
  ChordEvent,
  Difficulty,
  HitFeedback,
  InstrumentId,
  LyricLine,
  NoteEvent,
  Song,
  UserSettings,
} from '../types/music';
import type { CooperativeScoreState } from '../engine/scoring';
import { FallingNotesCanvas } from './FallingNotesCanvas';
import { PianoKeyboard, type KeyCue } from './PianoKeyboard';
import { ChordDiagramCard } from './ChordDiagramCard';

interface FamilyJamViewProps {
  song: Song;
  filteredNotes: NoteEvent[];
  currentBeat: number;
  isPlaying: boolean;
  score: CooperativeScoreState;
  lastFeedback: HitFeedback | null;
  activeNotes: Set<number>;
  matchedNoteIds: Set<string>;
  settings: UserSettings;
  onTogglePlay: () => void;
  onRestart: () => void;
  onOpenSongbook: () => void;
  onNoteDown: (midi: number, source: 'touch') => void;
  onNoteUp: (midi: number, source: 'touch') => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onPreviewChord: (symbol: string) => void;
}

const INSTRUMENTS: Array<{
  id: InstrumentId;
  defaultLabel: string;
  color: string;
  supportsDifficulty: boolean;
}> = [
  {
    id: 'piano',
    defaultLabel: 'Piano',
    color: 'border-amber-400/50 bg-amber-400/10 text-amber-200',
    supportsDifficulty: true,
  },
  {
    id: 'guitar',
    defaultLabel: 'Guitar',
    color: 'border-emerald-400/50 bg-emerald-400/10 text-emerald-200',
    supportsDifficulty: true,
  },
  {
    id: 'ukulele',
    defaultLabel: 'Ukulele',
    color: 'border-purple-400/50 bg-purple-400/10 text-purple-200',
    supportsDifficulty: true,
  },
  {
    id: 'vocals',
    defaultLabel: 'Vocals',
    color: 'border-rose-400/50 bg-rose-400/10 text-rose-200',
    supportsDifficulty: false,
  },
];

export const FamilyJamView: React.FC<FamilyJamViewProps> = ({
  song,
  filteredNotes,
  currentBeat,
  isPlaying,
  score,
  lastFeedback,
  activeNotes,
  matchedNoteIds,
  settings,
  onTogglePlay,
  onRestart,
  onOpenSongbook,
  onNoteDown,
  onNoteUp,
  onUpdateSettings,
  onPreviewChord,
}) => {
  const [showPlayersConfig, setShowPlayersConfig] = useState(false);
  const [wideTouchKeys, setWideTouchKeys] = useState(false);

  const keyRange = wideTouchKeys ? { start: 53, end: 76 } : { start: 48, end: 79 };

  const { activeChord, nextChord, strumIndex } = useMemo(() => {
    if (song.chords.length === 0) {
      return {
        activeChord: {
          id: 'fallback',
          symbol: 'C',
          startBeat: 0,
          durationBeats: 4,
          strumPattern: ['D' as const],
        },
        nextChord: null,
        strumIndex: 0,
      };
    }
    let idx = 0;
    for (let i = 0; i < song.chords.length; i++) {
      const c = song.chords[i];
      if (currentBeat >= c.startBeat && currentBeat < c.startBeat + c.durationBeats) {
        idx = i;
        break;
      }
      if (currentBeat >= c.startBeat) idx = i;
    }
    const current: ChordEvent = song.chords[idx] ?? song.chords[0];
    const next: ChordEvent | null = song.chords[idx + 1] ?? null;
    const beatInChord = Math.max(0, currentBeat - current.startBeat);
    const step = Math.floor(beatInChord) % Math.max(1, current.strumPattern.length);
    return { activeChord: current, nextChord: next, strumIndex: step };
  }, [song.chords, currentBeat]);

  const { activeLyric, nextLyric } = useMemo(() => {
    if (song.lyrics.length === 0) {
      return { activeLyric: null, nextLyric: null };
    }
    let idx = 0;
    for (let i = 0; i < song.lyrics.length; i++) {
      const line = song.lyrics[i];
      if (currentBeat >= line.startBeat && currentBeat < line.endBeat) {
        idx = i;
        break;
      }
      if (currentBeat >= line.startBeat) idx = i;
    }
    const current: LyricLine | null = song.lyrics[idx] ?? null;
    const next: LyricLine | null = song.lyrics[idx + 1] ?? null;
    return { activeLyric: current, nextLyric: next };
  }, [song.lyrics, currentBeat]);

  const activeCues: KeyCue[] = useMemo(() => {
    return filteredNotes
      .filter((n) => n.startBeat - currentBeat <= 0.75 && n.startBeat + n.durationBeats >= currentBeat - 0.1)
      .map((n) => ({ midi: n.midi, hand: n.hand, finger: n.finger }));
  }, [filteredNotes, currentBeat]);

  const showPiano = settings.activeInstruments.piano;
  const showSideChords = settings.activeInstruments.guitar || settings.activeInstruments.ukulele;
  const effectiveBpm = Math.round(song.bpm * settings.tempoMultiplier);
  const progressPct = Math.min(100, Math.max(0, (currentBeat / Math.max(1, song.durationBeats)) * 100));

  const toggleInstrument = (id: InstrumentId) => {
    onUpdateSettings({
      activeInstruments: {
        ...settings.activeInstruments,
        [id]: !settings.activeInstruments[id],
      },
    });
  };

  const setDifficulty = (id: InstrumentId, diff: Difficulty) => {
    onUpdateSettings({
      playerDifficulties: {
        ...settings.playerDifficulties,
        [id]: diff,
      },
    });
  };

  const setPlayerLabel = (id: InstrumentId, label: string) => {
    onUpdateSettings({
      playerLabels: {
        ...settings.playerLabels,
        [id]: label.slice(0, 24),
      },
    });
  };

  return (
    <div className="space-y-3" data-testid="family-jam-view">
      {/* Song header & transport bar */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/85 p-3.5 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-300">
                <HeartHandshake className="h-3.5 w-3.5" />
                Cooperative No-Fail Jam
              </span>
              <span className="text-xs font-semibold text-slate-400">
                {song.keySignature} · {song.timeSignature[0]}/{song.timeSignature[1]} · {effectiveBpm} BPM
              </span>
            </div>
            <h1 className="mt-1 truncate text-xl font-black tracking-tight text-white sm:text-2xl">
              {song.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenSongbook}
              data-testid="open-songbook-btn"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-sm font-bold text-slate-100 hover:bg-slate-700"
            >
              <BookOpen className="h-4 w-4 text-amber-300" />
              Songbook
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              data-testid="play-pause-btn"
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2 text-sm font-black shadow-lg transition ${
                isPlaying
                  ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                  : 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
              }`}
            >
              {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              {isPlaying ? 'Pause' : 'Start Jam'}
            </button>

            <button
              type="button"
              onClick={onRestart}
              aria-label="Restart song"
              data-testid="restart-btn"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
            >
              <RotateCcw className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => onUpdateSettings({ backingTrackEnabled: !settings.backingTrackEnabled })}
              aria-pressed={settings.backingTrackEnabled}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold ${
                settings.backingTrackEnabled
                  ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                  : 'border-slate-700 bg-slate-800/80 text-slate-400'
              }`}
            >
              <Volume2 className="h-4 w-4" />
              Backing
            </button>

            <button
              type="button"
              onClick={() => setShowPlayersConfig((v) => !v)}
              data-testid="configure-players-btn"
              aria-expanded={showPlayersConfig}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
            >
              <SlidersHorizontal className="h-4 w-4 text-amber-300" />
              Band
            </button>
          </div>
        </div>

        {/* Song progress & Cooperative Harmony Strip */}
        <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
          <div className="flex items-center gap-3 rounded-xl bg-slate-950/75 px-3.5 py-2 sm:col-span-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-amber-300" />
              <span className="text-xs font-bold text-amber-200" data-testid="harmony-encouragement">
                {lastFeedback ? `${lastFeedback.rating.toUpperCase()} · ${lastFeedback.noteName}` : score.encouragement}
              </span>
            </div>
            <div className="ml-auto flex items-center gap-3 text-xs font-bold">
              <span className="text-emerald-300" data-testid="harmony-percent">
                Harmony {score.harmonyPercent}%
              </span>
              <span className="text-sky-300" data-testid="group-points">
                {score.points} pts
              </span>
              <span className="text-amber-300">Streak {score.streak}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-xl bg-slate-950/75 px-3 py-2">
            <span className="text-[11px] font-bold text-slate-400">Song</span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <span className="text-[11px] font-bold text-slate-300">
              {Math.min(song.durationBeats, Math.floor(currentBeat))}/{song.durationBeats}
            </span>
          </div>
        </div>

        {/* Configurable Band & per-instrument difficulty drawer */}
        {showPlayersConfig && (
          <div
            className="mt-3 grid gap-2.5 rounded-xl border border-slate-700/80 bg-slate-950/90 p-3 sm:grid-cols-2 lg:grid-cols-4"
            data-testid="band-config-panel"
          >
            {INSTRUMENTS.map((inst) => {
              const active = settings.activeInstruments[inst.id];
              const diff = settings.playerDifficulties[inst.id];
              const label = settings.playerLabels[inst.id] || inst.defaultLabel;
              return (
                <div
                  key={inst.id}
                  className={`rounded-xl border p-2.5 ${active ? inst.color : 'border-slate-800 bg-slate-900/60 text-slate-400'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={label}
                      aria-label={`${inst.defaultLabel} player label`}
                      onChange={(e) => setPlayerLabel(inst.id, e.target.value)}
                      className="min-h-[40px] w-28 rounded-lg bg-slate-950/70 px-2.5 py-1 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />
                    <button
                      type="button"
                      onClick={() => toggleInstrument(inst.id)}
                      className={`min-h-[40px] rounded-lg px-3 py-1 text-xs font-extrabold ${
                        active ? 'bg-emerald-400 text-slate-950' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {active ? 'Active' : 'Off'}
                    </button>
                  </div>
                  {inst.supportsDifficulty ? (
                    <div className="mt-2 flex gap-1">
                      {(['easy', 'standard', 'full'] as const).map((level) => (
                        <button
                          key={level}
                          type="button"
                          onClick={() => setDifficulty(inst.id, level)}
                          className={`min-h-[38px] flex-1 rounded-lg py-1 text-[11px] font-bold capitalize ${
                            diff === level
                              ? 'bg-white text-slate-950'
                              : 'bg-slate-900/80 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          {level}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2.5 text-[11px] text-slate-400">
                      Synchronized sing-along lyrics banner
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Synchronized Lyrics Banner */}
      {settings.activeInstruments.vocals && activeLyric && (
        <section
          className="flex flex-col items-center justify-center rounded-2xl border border-rose-500/25 bg-gradient-to-r from-slate-900 via-slate-900/95 to-slate-900 px-4 py-3 text-center shadow-lg"
          aria-live="polite"
          data-testid="lyrics-banner"
        >
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-rose-300">
            <Music className="h-3 w-3" />
            {settings.playerLabels.vocals || 'Vocals'}
          </div>
          <p className="mt-0.5 text-lg font-extrabold tracking-tight text-white sm:text-2xl">
            {activeLyric.text}
          </p>
          {nextLyric && (
            <p className="mt-0.5 text-xs font-medium text-slate-400 sm:text-sm">
              Next: {nextLyric.text}
            </p>
          )}
        </section>
      )}

      {/* Main Split Stage: Piano Falling Notes + Companion Guitar/Ukulele Cards */}
      <div className={`grid gap-3 ${showPiano && showSideChords ? 'lg:grid-cols-12' : ''}`}>
        {showPiano && (
          <div className={showSideChords ? 'lg:col-span-8 xl:col-span-9' : ''}>
            <FallingNotesCanvas
              notes={filteredNotes}
              currentBeat={currentBeat}
              startMidi={keyRange.start}
              endMidi={keyRange.end}
              matchedNoteIds={matchedNoteIds}
              showNoteLabels={settings.showNoteLabels}
              showFingerNumbers={settings.showFingerNumbers}
              timeSignatureTop={song.timeSignature[0]}
              heightClass="h-48 sm:h-56 lg:h-60"
              headerRight={
                <button
                  type="button"
                  data-testid="piano-range-toggle"
                  onClick={() => setWideTouchKeys((v) => !v)}
                  className="rounded-lg bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-slate-200 hover:bg-slate-700"
                >
                  {wideTouchKeys ? 'Keys: Wide Touch (2 Oct)' : 'Keys: Standard (2.5 Oct)'}
                </button>
              }
            />
            <PianoKeyboard
              startMidi={keyRange.start}
              endMidi={keyRange.end}
              activeNotes={activeNotes}
              cues={activeCues}
              showNoteLabels={settings.showNoteLabels}
              showFingerNumbers={settings.showFingerNumbers}
              onNoteDown={onNoteDown}
              onNoteUp={onNoteUp}
            />
          </div>
        )}

        {showSideChords && (
          <div
            className={
              showPiano
                ? 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-4 lg:grid-cols-1 xl:col-span-3'
                : 'grid grid-cols-1 gap-3 sm:grid-cols-2'
            }
          >
            {settings.activeInstruments.guitar && (
              <ChordDiagramCard
                instrument="guitar"
                playerLabel={`${settings.playerLabels.guitar || 'Guitar'} · ${settings.playerDifficulties.guitar}`}
                chordSymbol={activeChord.symbol}
                nextChordSymbol={nextChord?.symbol}
                strumPattern={activeChord.strumPattern}
                activeStrumIndex={strumIndex}
                simplified={settings.playerDifficulties.guitar === 'easy'}
                accentClass="border-emerald-500/40"
                onStrumPreview={() => onPreviewChord(activeChord.symbol)}
              />
            )}
            {settings.activeInstruments.ukulele && (
              <ChordDiagramCard
                instrument="ukulele"
                playerLabel={`${settings.playerLabels.ukulele || 'Ukulele'} · ${settings.playerDifficulties.ukulele}`}
                chordSymbol={activeChord.symbol}
                nextChordSymbol={nextChord?.symbol}
                strumPattern={activeChord.strumPattern}
                activeStrumIndex={strumIndex}
                simplified={settings.playerDifficulties.ukulele === 'easy'}
                accentClass="border-purple-500/40"
                onStrumPreview={() => onPreviewChord(activeChord.symbol)}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};
