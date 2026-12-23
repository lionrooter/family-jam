import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  AudioLines,
  BookOpen,
  Library,
  Mic,
  MicOff,
  Music4,
  Pause,
  Play,
  Radio,
  Repeat,
  RotateCcw,
  Square,
  UserPlus,
} from 'lucide-react';
import type { AutoRecordState } from '../audio/autoRecordEngine';
import type { RecorderStatus } from '../audio/lessonRecorder';
import { buildChimeInGuide } from '../engine/chimeInAdvisor';
import { formatTimestamp } from '../engine/practicePlan';
import type { LiveJam, NoteEvent, Song, StationMode, UserSettings } from '../types/music';
import type { CooperativeScoreState } from '../engine/scoring';
import type { SyncTransport } from '../sync/roomSync';
import { chordTones, Palette } from './ChimeInView';
import { FallingNotesCanvas } from './FallingNotesCanvas';
import { PianoKeyboard, type KeyCue } from './PianoKeyboard';

const START_MIDI = 48;
const END_MIDI = 84;

const STATIONS: Array<{ id: StationMode; label: string; icon: typeof BookOpen }> = [
  { id: 'book', label: 'Book', icon: BookOpen },
  { id: 'song', label: 'Song', icon: Music4 },
  { id: 'jam', label: 'Jam', icon: AudioLines },
];

const bigButton =
  'flex min-h-[72px] min-w-0 touch-manipulation items-center justify-center gap-2 rounded-2xl px-3 text-lg font-black sm:gap-3 sm:text-xl';
const quietButton = 'bg-slate-800 text-slate-100 hover:bg-slate-700';

interface KioskViewProps {
  stationMode: StationMode;
  onSelectStation: (station: StationMode) => void;
  song: Song;
  filteredNotes: NoteEvent[];
  currentBeat: number;
  isPlaying: boolean;
  loopSectionId: string | null;
  onSetLoopSection: (sectionId: string | null) => void;
  score: CooperativeScoreState;
  activeNotes: Set<number>;
  matchedNoteIds: Set<string>;
  settings: UserSettings;
  liveJam: LiveJam;
  onHighlightChord: (chord: string) => void;
  roomCode: string;
  syncTransport: SyncTransport;
  peerCount: number;
  recorderStatus: RecorderStatus;
  recorderElapsedSec: number;
  autoRecordState: AutoRecordState;
  isMicStarting: boolean;
  recordingProblem: string | null;
  practiceSaved: boolean;
  onToggleAutoRecord: () => void;
  onStopRecording: () => void;
  onOpenLessons: () => void;
  onOpenSongbook: () => void;
  onOpenPairing: () => void;
  onTogglePlay: () => void;
  onRestart: () => void;
  onToggleAutoStart: () => void;
  onExitKiosk: () => void;
  onNoteDown: (midi: number, source: 'touch') => void;
  onNoteUp: (midi: number, source: 'touch') => void;
}

export const KioskView: React.FC<KioskViewProps> = (props) => {
  const {
    stationMode,
    onSelectStation,
    song,
    loopSectionId,
    onSetLoopSection,
    settings,
    roomCode,
    syncTransport,
    peerCount,
    recorderStatus,
    recorderElapsedSec,
    autoRecordState,
    onOpenLessons,
    onToggleAutoStart,
    onExitKiosk,
  } = props;

  const [loopOpen, setLoopOpen] = useState(false);
  const barRef = useRef<HTMLDivElement | null>(null);
  const loopButtonRef = useRef<HTMLButtonElement | null>(null);
  const loopSection = song.sections.find((s) => s.id === loopSectionId) ?? null;
  const showLoopPicker = loopOpen && stationMode === 'song';

  useEffect(() => {
    if (!showLoopPicker) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setLoopOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setLoopOpen(false);
      loopButtonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [showLoopPicker]);

  return (
    <div
      className="flex min-h-[calc(100dvh-3.25rem)] flex-col gap-3"
      data-testid="kiosk-view"
      data-station={stationMode}
    >
      {/* Status strip: everything a child does not need while playing */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {stationMode !== 'book' && recorderStatus === 'recording' && (
          <button
            type="button"
            onClick={onOpenLessons}
            data-testid="kiosk-rec-pill"
            aria-label={`Recording active (${formatTimestamp(recorderElapsedSec)}) — open Lessons Studio`}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-rose-700 px-4 text-sm font-black text-white hover:bg-rose-800"
          >
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-white motion-reduce:animate-none" />
            REC {formatTimestamp(recorderElapsedSec)}
          </button>
        )}
        {stationMode !== 'book' && recorderStatus !== 'recording' && autoRecordState === 'armed' && (
          <button
            type="button"
            onClick={onOpenLessons}
            data-testid="kiosk-armed-pill"
            aria-label="Auto-record microphone armed — open Lessons Studio"
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-amber-400/60 px-4 text-sm font-bold text-amber-200 hover:bg-amber-400/15"
          >
            <Mic className="h-4 w-4" />
            Ready to record
          </button>
        )}
        {stationMode === 'song' && (
          <button
            type="button"
            onClick={onToggleAutoStart}
            data-testid="kiosk-autostart-toggle"
            aria-pressed={settings.kioskAutoStart}
            className={`min-h-[48px] rounded-xl border px-4 text-sm font-bold ${
              settings.kioskAutoStart
                ? 'border-amber-400/60 text-amber-200'
                : 'border-slate-700 text-slate-300'
            }`}
          >
            Start on first note: {settings.kioskAutoStart ? 'On' : 'Off'}
          </button>
        )}
        <div
          className="flex min-h-[48px] items-center gap-2 px-2 text-sm font-bold text-sky-200"
          data-testid="kiosk-room-badge"
        >
          <Radio className="h-4 w-4" />
          Room {roomCode} · {syncTransport === 'websocket' ? `${peerCount} paired` : syncTransport}
        </div>
        <button
          type="button"
          onClick={onExitKiosk}
          data-testid="exit-kiosk-btn"
          className="inline-flex min-h-[48px] items-center gap-1.5 rounded-xl px-4 text-sm font-bold text-slate-300 hover:bg-slate-800"
        >
          <ArrowLeft className="h-4 w-4" />
          Exit
        </button>
      </div>

      <div className="flex flex-1 flex-col justify-center">
        {stationMode === 'book' && <BookStage {...props} />}
        {stationMode === 'song' && <SongStage {...props} loopSection={loopSection} />}
        {stationMode === 'jam' && <JamStage {...props} />}
      </div>

      {/* Always in the same place, sized for a child reaching over from the keys */}
      <div
        ref={barRef}
        role="group"
        aria-label="Piano screen controls"
        data-testid="station-bar"
        className="sticky bottom-[calc(0.75rem+max(0.75rem,env(safe-area-inset-bottom)))] z-20 flex flex-wrap gap-2 rounded-3xl border border-slate-700 bg-slate-950 p-2 shadow-2xl sm:bottom-[calc(1rem+max(0.75rem,env(safe-area-inset-bottom)))]"
      >
        {showLoopPicker && (
          <div
            id="station-loop-picker"
            role="group"
            aria-label="Choose a part to repeat"
            data-testid="station-loop-picker"
            className="absolute inset-x-0 bottom-full mb-2 rounded-3xl border border-sky-400/50 bg-slate-900 p-4 shadow-2xl"
          >
            <h2 className="mb-3 text-lg font-black text-white">Which part do you want to repeat?</h2>
            <div className="flex flex-wrap gap-2">
              {[{ id: null, name: 'Whole song' }, ...song.sections].map((section) => (
                <button
                  key={section.id ?? 'whole'}
                  type="button"
                  aria-pressed={loopSectionId === section.id}
                  onClick={() => {
                    onSetLoopSection(section.id);
                    setLoopOpen(false);
                    loopButtonRef.current?.focus();
                  }}
                  className={`${bigButton} flex-auto basis-40 ${
                    loopSectionId === section.id ? 'bg-sky-300 text-slate-950' : quietButton
                  }`}
                >
                  {section.name}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid flex-[3] basis-[21rem] grid-cols-4 gap-2">
          {STATIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              data-testid={`station-${id}`}
              aria-pressed={stationMode === id}
              onClick={() => {
                setLoopOpen(false);
                onSelectStation(id);
              }}
              className={`${bigButton} max-sm:flex-col max-sm:gap-1 max-sm:text-base ${
                stationMode === id ? 'bg-amber-400 text-slate-950' : quietButton
              }`}
            >
              <Icon className="h-6 w-6 shrink-0" aria-hidden />
              {label}
            </button>
          ))}
          <button
            ref={loopButtonRef}
            type="button"
            data-testid="station-loop"
            aria-expanded={showLoopPicker}
            aria-controls={showLoopPicker ? 'station-loop-picker' : undefined}
            onClick={() => {
              onSelectStation('song');
              setLoopOpen(!showLoopPicker);
            }}
            className={`${bigButton} max-sm:flex-col max-sm:gap-1 max-sm:text-base ${
              stationMode === 'song' && loopSection ? 'bg-sky-300 text-slate-950' : quietButton
            }`}
          >
            <Repeat className="h-6 w-6 shrink-0" aria-hidden />
            <span className="min-w-0 text-left max-sm:text-center">
              Loop
              {stationMode === 'song' && loopSection && (
                <span className="block truncate text-xs font-bold">{loopSection.name}</span>
              )}
            </span>
          </button>
        </div>

        <div className="flex flex-[2] basis-72 gap-2">
          <StationAction {...props} />
        </div>
      </div>
    </div>
  );
};

/** The one main action for the current mode, always at the right end of the bar. */
const StationAction: React.FC<KioskViewProps> = ({
  stationMode,
  isPlaying,
  recorderStatus,
  autoRecordState,
  isMicStarting,
  onToggleAutoRecord,
  onStopRecording,
  onOpenSongbook,
  onOpenPairing,
  onRestart,
  onTogglePlay,
}) => {
  if (stationMode === 'song') {
    return (
      <>
        <button
          type="button"
          onClick={onOpenSongbook}
          data-testid="kiosk-songbook-btn"
          className={`${bigButton} flex-1 ${quietButton}`}
        >
          <Library className="h-6 w-6 shrink-0 max-sm:hidden" aria-hidden />
          Songbook
        </button>
        <button
          type="button"
          onClick={onRestart}
          aria-label="Back to the start"
          data-testid="kiosk-restart-btn"
          className={`${bigButton} min-w-[72px] ${quietButton}`}
        >
          <RotateCcw className="h-6 w-6" aria-hidden />
        </button>
        <button
          type="button"
          onClick={onTogglePlay}
          data-testid="kiosk-play-btn"
          className={`${bigButton} flex-1 bg-emerald-400 text-slate-950 hover:bg-emerald-300`}
        >
          {isPlaying ? <Pause className="h-6 w-6" aria-hidden /> : <Play className="h-6 w-6" aria-hidden />}
          {isPlaying ? 'Pause' : 'Start'}
        </button>
      </>
    );
  }

  if (stationMode === 'jam') {
    return (
      <button
        type="button"
        onClick={onOpenPairing}
        data-testid="station-add-player"
        className={`${bigButton} flex-1 ${quietButton}`}
      >
        <UserPlus className="h-6 w-6" aria-hidden />
        Add a player
      </button>
    );
  }

  const starting = isMicStarting || recorderStatus === 'starting';
  const action =
    recorderStatus === 'recording'
      ? { label: 'Stop and save', icon: Square, run: onStopRecording, tone: `${quietButton} [&>svg]:fill-rose-400 [&>svg]:text-rose-400` }
      : autoRecordState !== 'disarmed'
        ? { label: 'Stop listening', icon: MicOff, run: onToggleAutoRecord, tone: quietButton }
        : { label: 'Record my practice', icon: Mic, run: onToggleAutoRecord, tone: 'bg-emerald-400 text-slate-950 hover:bg-emerald-300' };
  const Icon = action.icon;
  return (
    <button
      type="button"
      onClick={action.run}
      disabled={starting}
      data-testid="book-record-btn"
      className={`${bigButton} flex-1 disabled:opacity-60 ${action.tone}`}
    >
      <Icon className="h-6 w-6 shrink-0" aria-hidden />
      {starting ? 'Starting…' : action.label}
    </button>
  );
};

const BookStage: React.FC<KioskViewProps> = ({
  recorderStatus,
  recorderElapsedSec,
  autoRecordState,
  recordingProblem,
  practiceSaved,
}) => {
  const recording = recorderStatus === 'recording';
  const auto = autoRecordState !== 'disarmed';
  let headline = 'Play from your book';
  let detail = 'Songs stay off while you practice.';
  if (recording) {
    headline = 'Recording your practice';
    detail = auto
      ? 'It saves on this device after 20 seconds of quiet.'
      : 'Tap Stop and save when you finish.';
  } else if (practiceSaved) {
    headline = 'Practice saved';
    detail = auto ? 'Play again to start a new recording.' : 'You can listen to it in Lessons.';
  } else if (auto) {
    headline = 'Ready when you are';
    detail = 'Recording starts when you play a few notes.';
  }

  return (
    <section className="px-4 py-8 text-center" data-testid="book-stage">
      <div aria-live="polite">
        <h1 className="text-4xl font-black tracking-tight text-balance text-slate-100 sm:text-6xl">
          {headline}
        </h1>
        <p className="mt-4 text-xl font-semibold text-slate-300 sm:text-2xl">{detail}</p>
      </div>
      {recording && (
        <p
          className="mt-8 inline-flex items-center gap-3 text-2xl font-bold tabular-nums text-rose-300 sm:text-3xl"
          data-testid="book-rec-time"
        >
          <span className="h-3.5 w-3.5 rounded-full bg-rose-400" aria-hidden />
          {formatTimestamp(recorderElapsedSec)}
        </p>
      )}
      {recordingProblem && (
        <p
          role="alert"
          data-testid="book-problem"
          className="mx-auto mt-8 flex max-w-2xl items-center justify-center gap-3 rounded-2xl border border-amber-400/60 px-5 py-4 text-left text-lg font-semibold text-amber-100"
        >
          <AlertTriangle className="h-6 w-6 shrink-0 text-amber-300" aria-hidden />
          {recordingProblem}
        </p>
      )}
    </section>
  );
};

const SongStage: React.FC<KioskViewProps & { loopSection: Song['sections'][number] | null }> = ({
  song,
  filteredNotes,
  currentBeat,
  isPlaying,
  loopSection,
  score,
  activeNotes,
  matchedNoteIds,
  settings,
  onNoteDown,
  onNoteUp,
}) => {
  const chordIndex = Math.max(0, song.chords.filter((c) => currentBeat >= c.startBeat).length - 1);
  const activeChord = song.chords[chordIndex] ?? { symbol: 'C' };
  const followingChord = song.chords[chordIndex + 1] ?? null;
  // At the end of a loop, the next chord is the first one of that part.
  const nextChord =
    loopSection && (!followingChord || followingChord.startBeat >= loopSection.endBeat)
      ? (song.chords.find((c) => c.startBeat >= loopSection.startBeat) ?? null)
      : followingChord;
  const activeLyric =
    song.lyrics.filter((line) => currentBeat >= line.startBeat).at(-1) ?? song.lyrics[0];
  const activeCues: KeyCue[] = useMemo(
    () =>
      filteredNotes
        .filter(
          (n) =>
            n.startBeat - currentBeat <= 0.75 && n.startBeat + n.durationBeats >= currentBeat - 0.1
        )
        .map((n) => ({ midi: n.midi, hand: n.hand, finger: n.finger })),
    [filteredNotes, currentBeat]
  );

  return (
    <div className="space-y-3">
      <section className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-2">
        <div className="min-w-0 flex-1 basis-40 sm:basis-72">
          <h1 className="truncate text-xl font-bold text-slate-300">
            {song.title}
          </h1>
          <p className="mt-1 text-xl font-black tracking-tight text-white sm:text-2xl lg:text-4xl">
            {!isPlaying && settings.kioskAutoStart
              ? 'Play any note to start'
              : (activeLyric?.text ?? song.subtitle)}
          </p>
          <p className="mt-1 text-sm font-bold text-slate-300">
            {Math.round(song.bpm * settings.tempoMultiplier)} BPM · Harmony {score.harmonyPercent}%
          </p>
        </div>
        <div className="flex items-center text-center sm:gap-3">
          <div className="rounded-2xl bg-emerald-400/15 px-3 py-2 sm:min-w-24 sm:px-5">
            <div className="text-sm font-bold text-emerald-200">Chord now</div>
            <div className="text-4xl font-black text-white sm:text-5xl" data-testid="kiosk-current-chord">
              {activeChord.symbol}
            </div>
          </div>
          {nextChord && (
            <div className="px-3 py-2 sm:min-w-20">
              <div className="text-sm font-bold text-slate-300">Next</div>
              <div className="text-3xl font-black text-amber-300">{nextChord.symbol}</div>
            </div>
          )}
        </div>
      </section>

      {/* C3 to C6. The canvas takes the height left over, so the keys always clear the button bar. */}
      <div>
        <FallingNotesCanvas
          notes={filteredNotes}
          currentBeat={currentBeat}
          startMidi={START_MIDI}
          endMidi={END_MIDI}
          matchedNoteIds={matchedNoteIds}
          activeSection={loopSection}
          showNoteLabels
          showFingerNumbers
          kioskMode
          timeSignatureTop={song.timeSignature[0]}
          heightClass="h-[clamp(8rem,calc(100dvh-42rem),36rem)] sm:h-[clamp(10rem,calc(100dvh-37rem),36rem)]"
        />
        <PianoKeyboard
          startMidi={START_MIDI}
          endMidi={END_MIDI}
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

const JamStage: React.FC<KioskViewProps> = ({
  liveJam,
  onHighlightChord,
  activeNotes,
  onNoteDown,
  onNoteUp,
}) => {
  const guide = buildChimeInGuide({
    keyName: liveJam.detectedKey ?? 'A Minor',
    bpm: liveJam.estimatedBpm ?? 68,
    instrument: 'piano',
    difficulty: 'easy',
  });
  const chord =
    liveJam.highlightedChord && guide.recommendedChords.includes(liveJam.highlightedChord)
      ? liveJam.highlightedChord
      : null;
  const cues: KeyCue[] = chord
    ? chordTones(chord, guide.transposeSemitones).map((midi) => ({ midi, hand: 'right' }))
    : [];

  return (
    <section className="space-y-6" data-testid="jam-stage">
      <div className="grid items-end gap-6 px-2 md:grid-cols-2">
        <div>
          <h1 className="text-4xl font-black tracking-tight text-white lg:text-6xl" data-testid="jam-key">
            {liveJam.detectedKey ?? 'Play anything'}
          </h1>
          <p className="mt-3 text-xl font-semibold text-slate-300">
            {liveJam.detectedKey
              ? `Everyone can join in this key${
                  liveJam.estimatedBpm ? ` at about ${liveJam.estimatedBpm} beats a minute` : ''
                }.`
              : 'After a few notes, this shows the key you are in.'}
          </p>
        </div>
        <div>
          <h2 className="mb-3 text-xl font-bold text-slate-200">
            {liveJam.detectedKey ? 'Chords that fit' : 'Try these chords'}
          </h2>
          <Palette
            guide={guide}
            active={chord}
            instrument="piano"
            onHighlight={onHighlightChord}
            large
          />
        </div>
      </div>
      <PianoKeyboard
        startMidi={START_MIDI}
        endMidi={END_MIDI}
        activeNotes={activeNotes}
        cues={cues}
        showNoteLabels
        largeLabels
        onNoteDown={onNoteDown}
        onNoteUp={onNoteUp}
      />
    </section>
  );
};
