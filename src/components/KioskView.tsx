import React, { useMemo } from 'react';
import { ArrowLeft, Monitor, Pause, Play, Radio, RotateCcw, Sparkles } from 'lucide-react';
import type { AutoRecordState } from '../audio/autoRecordEngine';
import type { RecorderStatus } from '../audio/lessonRecorder';
import { formatTimestamp } from '../engine/practicePlan';
import type { NoteEvent, Song, UserSettings } from '../types/music';
import type { CooperativeScoreState } from '../engine/scoring';
import type { SyncTransport } from '../sync/roomSync';
import { FallingNotesCanvas } from './FallingNotesCanvas';
import { PianoKeyboard, type KeyCue } from './PianoKeyboard';

interface KioskViewProps {
  song: Song;
  filteredNotes: NoteEvent[];
  currentBeat: number;
  isPlaying: boolean;
  score: CooperativeScoreState;
  activeNotes: Set<number>;
  matchedNoteIds: Set<string>;
  settings: UserSettings;
  roomCode: string;
  syncTransport: SyncTransport;
  peerCount: number;
  recorderStatus?: RecorderStatus;
  recorderElapsedSec?: number;
  autoRecordState?: AutoRecordState;
  onOpenLessons?: () => void;
  onTogglePlay: () => void;
  onRestart: () => void;
  onToggleAutoStart: () => void;
  onExitKiosk: () => void;
  onNoteDown: (midi: number, source: 'touch') => void;
  onNoteUp: (midi: number, source: 'touch') => void;
}

export const KioskView: React.FC<KioskViewProps> = ({
  song,
  filteredNotes,
  currentBeat,
  isPlaying,
  score,
  activeNotes,
  matchedNoteIds,
  settings,
  roomCode,
  syncTransport,
  peerCount,
  recorderStatus = 'idle',
  recorderElapsedSec = 0,
  autoRecordState = 'disarmed',
  onOpenLessons,
  onTogglePlay,
  onRestart,
  onToggleAutoStart,
  onExitKiosk,
  onNoteDown,
  onNoteUp,
}) => {
  const { activeChord, nextChord } = useMemo(() => {
    if (song.chords.length === 0) {
      return {
        activeChord: { symbol: 'C' },
        nextChord: null,
      };
    }
    let idx = 0;
    for (let i = 0; i < song.chords.length; i++) {
      if (currentBeat >= song.chords[i].startBeat) idx = i;
    }
    return {
      activeChord: song.chords[idx] ?? song.chords[0],
      nextChord: song.chords[idx + 1] ?? null,
    };
  }, [song.chords, currentBeat]);

  const activeLyric = useMemo(() => {
    let current = song.lyrics[0] ?? null;
    for (const line of song.lyrics) {
      if (currentBeat >= line.startBeat) current = line;
    }
    return current;
  }, [song.lyrics, currentBeat]);

  const activeCues: KeyCue[] = useMemo(() => {
    return filteredNotes
      .filter((n) => n.startBeat - currentBeat <= 0.75 && n.startBeat + n.durationBeats >= currentBeat - 0.1)
      .map((n) => ({ midi: n.midi, hand: n.hand, finger: n.finger }));
  }, [filteredNotes, currentBeat]);

  const effectiveBpm = Math.round(song.bpm * settings.tempoMultiplier);

  return (
    <div className="space-y-4" data-testid="kiosk-view">
      {/* Arm's-Length High-Contrast Header */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-slate-700 bg-slate-900/95 px-6 py-4 shadow-2xl">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5 text-sm font-bold uppercase tracking-wider text-amber-300">
            <Monitor className="h-4 w-4" />
            <span>Piano-Station Kiosk</span>
            <span className="text-slate-500">·</span>
            <span className="text-slate-200">{effectiveBpm} BPM</span>
            <span className="text-slate-500">·</span>
            <span className="text-emerald-300">Harmony {score.harmonyPercent}%</span>
          </div>
          <h1 className="mt-1 truncate text-3xl font-black tracking-tight text-white lg:text-4xl">
            {song.title}
          </h1>
        </div>

        {/* Giant Current + Next Chord Callout */}
        <div className="flex items-center gap-4">
          <div className="rounded-2xl border border-emerald-400/50 bg-emerald-400/15 px-5 py-2 text-center">
            <div className="text-xs font-bold uppercase tracking-wider text-emerald-200">
              Chord Now
            </div>
            <div className="text-4xl font-black text-white" data-testid="kiosk-current-chord">
              {activeChord.symbol}
            </div>
          </div>
          {nextChord && (
            <div className="rounded-2xl border border-slate-700 bg-slate-950/90 px-4 py-2 text-center">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Next
              </div>
              <div className="text-2xl font-extrabold text-amber-300">{nextChord.symbol}</div>
            </div>
          )}
        </div>

        {/* Arm's-Length Kiosk Actions & Remote Pairing */}
        <div className="flex flex-wrap items-center gap-2.5">
          {recorderStatus === 'recording' && (
            <button
              type="button"
              onClick={onOpenLessons}
              data-testid="kiosk-rec-pill"
              aria-label={`Recording active (${formatTimestamp(recorderElapsedSec)}) — open Lessons Studio`}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-2xl bg-rose-700 px-4 py-2 text-sm font-black text-white shadow hover:bg-rose-800"
            >
              <span className="h-2.5 w-2.5 rounded-full bg-white animate-pulse" />
              <span>REC {formatTimestamp(recorderElapsedSec)}</span>
            </button>
          )}
          {recorderStatus !== 'recording' && autoRecordState === 'armed' && (
            <button
              type="button"
              onClick={onOpenLessons}
              data-testid="kiosk-armed-pill"
              aria-label="Auto-record microphone armed — open Lessons Studio"
              className="inline-flex min-h-[48px] items-center gap-2 rounded-2xl border border-amber-400/60 bg-amber-400/15 px-4 py-2 text-sm font-extrabold text-amber-200 hover:bg-amber-400/25"
            >
              <Radio className="h-4 w-4" />
              <span>Auto-Rec Armed</span>
            </button>
          )}
          <div
            className="flex min-h-[48px] items-center gap-2 rounded-2xl border border-sky-400/50 bg-sky-500/15 px-4 py-2 text-sm font-extrabold text-sky-100"
            data-testid="kiosk-room-badge"
          >
            <Radio className="h-4 w-4 text-sky-300" />
            <span>Room {roomCode}</span>
            <span className="rounded-md bg-slate-950 px-2 py-0.5 text-xs text-slate-200">
              {syncTransport === 'websocket' ? `${peerCount} paired` : syncTransport}
            </span>
          </div>

          <button
            type="button"
            onClick={onToggleAutoStart}
            data-testid="kiosk-autostart-toggle"
            aria-pressed={settings.kioskAutoStart}
            className={`min-h-[48px] rounded-xl border px-4 py-2 text-sm font-extrabold ${
              settings.kioskAutoStart
                ? 'border-amber-400 bg-amber-400/15 text-amber-200'
                : 'border-slate-700 bg-slate-800 text-slate-400'
            }`}
          >
            Auto-Start: {settings.kioskAutoStart ? 'ARMED' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            data-testid="kiosk-play-btn"
            className={`inline-flex min-h-[48px] items-center gap-2 rounded-xl px-5 py-2 text-base font-black ${
              isPlaying
                ? 'bg-amber-400 text-slate-950'
                : 'bg-emerald-400 text-slate-950'
            }`}
          >
            {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
            {isPlaying ? 'Pause' : 'Start'}
          </button>

          <button
            type="button"
            onClick={onRestart}
            aria-label="Restart song"
            className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
          >
            <RotateCcw className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={onExitKiosk}
            data-testid="exit-kiosk-btn"
            className="inline-flex min-h-[48px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-sm font-bold text-slate-200 hover:bg-slate-700"
          >
            <ArrowLeft className="h-4 w-4" />
            Exit
          </button>
        </div>
      </section>

      {/* Arm's-Length Lyrics Banner */}
      <section className="flex items-center justify-center rounded-2xl border border-slate-800 bg-slate-950/90 px-6 py-4 text-center">
        {!isPlaying && settings.kioskAutoStart ? (
          <div className="flex items-center gap-2.5 text-xl font-extrabold text-amber-300 lg:text-2xl">
            <Sparkles className="h-6 w-6" />
            <span>Play any note on your MIDI or touch piano to start!</span>
          </div>
        ) : (
          <p className="text-2xl font-black tracking-tight text-white lg:text-3xl">
            {activeLyric?.text ?? song.subtitle}
          </p>
        )}
      </section>

      {/* Full-Width Stage (C3 to C6 = 3 full octaves for 27–32" piano monitors) */}
      <div>
        <FallingNotesCanvas
          notes={filteredNotes}
          currentBeat={currentBeat}
          startMidi={48}
          endMidi={84}
          matchedNoteIds={matchedNoteIds}
          showNoteLabels
          showFingerNumbers
          kioskMode
          timeSignatureTop={song.timeSignature[0]}
          heightClass="h-64 sm:h-72 lg:h-80"
        />
        <PianoKeyboard
          startMidi={48}
          endMidi={84}
          activeNotes={activeNotes}
          cues={activeCues}
          showNoteLabels
          showFingerNumbers
          largeLabels
          onNoteDown={onNoteDown}
          onNoteUp={onNoteUp}
        />
      </div>
    </div>
  );
};
