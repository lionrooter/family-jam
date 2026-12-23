import { useEffect, useRef, useState } from 'react';
import { AudioLines, Music2, Orbit, Pause, Play, Radio } from 'lucide-react';
import { midiToNoteName } from '../audio/pitchEngine';
import { synthEngine } from '../audio/synthEngine';
import { getChordDefinition } from '../data/chords';
import { getSongById } from '../data/songs';
import { buildChimeInGuide, getDifficultyPatternForSong, transposeChordSymbol } from '../engine/chimeInAdvisor';
import type { Difficulty, InstrumentId, LiveJam, RemoteCommand, RoomSharedState, Song } from '../types/music';
import { ChordDiagram } from './ChordDiagramCard';

const control = 'min-h-[44px] rounded-xl px-2 text-sm font-bold text-slate-200 hover:bg-slate-700 aria-pressed:bg-amber-300 aria-pressed:text-slate-950';
const caption = 'text-xs font-bold uppercase tracking-widest text-slate-300';
const instruments = ['ukulele', 'guitar', 'piano', 'vocals'] as const;
const levels = ['easy', 'standard', 'full'] as const;

function Selector<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1 lg:flex-row lg:items-center lg:gap-3">
      <span className={caption}>{label}</span>
      <div className="flex flex-1 rounded-xl bg-slate-900 p-1">
        {options.map(option => (
          <button key={option} className={control + ' flex-1 capitalize'}
            aria-pressed={value === option} onClick={() => onChange(option)}>{option}</button>
        ))}
      </div>
    </div>
  );
}

function chordLabel(symbol: string, instrument: InstrumentId, shift: number) {
  return instrument === 'piano' || instrument === 'vocals' ? transposeChordSymbol(symbol, shift) : symbol;
}

export function chordTones(symbol: string, shift: number) {
  const chord = getChordDefinition(symbol);
  const intervals = new Set(chord.guitar.midiVoicing.map(midi => (midi - chord.bassMidi) % 12));
  return [...intervals].sort((a, b) => a - b).map(offset => chord.bassMidi + 12 + offset + shift);
}

async function preview(symbol: string, instrument: InstrumentId, shift: number) {
  if (!await synthEngine.unlock()) return;
  const notes = instrument === 'ukulele' || instrument === 'guitar'
    ? getChordDefinition(symbol)[instrument].midiVoicing.map(midi => midi + shift)
    : chordTones(symbol, shift);
  const start = synthEngine.getAudioTime();
  notes.forEach((midi, i) => synthEngine.playTimedNote(midi, 1, 0.28, start + i * 0.035));
}

function ChordCue({ symbol, instrument, shift = 0, lyric, next = false, live = false }: {
  symbol: string;
  instrument: InstrumentId;
  shift?: number;
  lyric?: string;
  next?: boolean;
  live?: boolean;
}) {
  const tones = chordTones(symbol, shift).map(midi => midiToNoteName(midi).replace(/\d+$/, ''));
  return (
    <div className={`flex min-w-0 ${live ? 'flex-row' : 'flex-col'} items-center justify-center gap-2 rounded-2xl border p-3 text-center sm:flex-row sm:gap-5 sm:p-5 ${next
      ? 'border-slate-700 bg-slate-900' : 'border-indigo-400/60 bg-gradient-to-br from-indigo-950 to-slate-900'}`}
      data-testid={next ? 'next-chord' : 'chord-now'}>
      <div>
        <div className={caption}>{next ? 'Next Chord' : 'Chord Now'}</div>
        <div className={`font-black tracking-tight ${next ? 'text-5xl text-slate-100 sm:text-6xl' : 'text-5xl text-amber-300 sm:text-8xl'}`}>{chordLabel(symbol, instrument, shift)}</div>
      </div>
      {instrument === 'ukulele' || instrument === 'guitar'
        ? <ChordDiagram instrument={instrument} chordSymbol={symbol}
            className={next ? 'h-32 w-full sm:h-40 sm:w-44' : 'h-36 max-w-full sm:h-56 sm:w-64'} />
        : <p className="text-xl font-bold text-indigo-100 sm:text-3xl">
            {instrument === 'vocals' && lyric ? lyric : tones.join(' · ')}
          </p>}
    </div>
  );
}

function Rhythm({ pattern, live = false, pulse }: {
  pattern: ReturnType<typeof getDifficultyPatternForSong>;
  live?: boolean;
  pulse?: number;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-900 p-4">
      <div className="min-w-0 flex-auto sm:basis-80">
        <h3 className="font-bold text-sky-200">How to {live ? 'Fit' : 'Chime'} In · {pattern.patternLabel}</h3>
        <p className="mt-1 text-sm text-slate-200">{pattern.howToFitInTips.join(' ')}</p>
      </div>
      <div className="flex w-full gap-1.5 sm:w-auto">
        {pattern.beatPattern.map((step, i) => (
          <span key={i} className={`flex min-h-11 flex-1 items-center justify-center rounded-xl px-1 text-xs font-bold sm:min-w-20 ${pulse === i
            ? 'bg-amber-300 text-slate-950' : 'bg-slate-800 text-slate-100'}`}>{step}</span>
        ))}
      </div>
    </div>
  );
}

type Guide = ReturnType<typeof buildChimeInGuide>;
type Highlight = (chord: string) => void;

export function Palette({ guide, active, onHighlight, instrument, large = false }: {
  guide: Guide;
  active: string | null;
  onHighlight: Highlight;
  instrument: InstrumentId;
  large?: boolean;
}) {
  return (
    <div className="grid grid-cols-4 gap-2">
      {guide.recommendedChords.map(symbol => (
        <button key={symbol} aria-pressed={active === symbol} data-testid={`fit-chord-${symbol}`}
          className={control + ` min-w-14 bg-slate-800 ${large ? '!min-h-24 !text-4xl' : '!text-xl'}`}
          onClick={() => {
            void preview(symbol, instrument, guide.transposeSemitones);
            onHighlight(symbol);
          }}>{chordLabel(symbol, instrument, guide.transposeSemitones)}</button>
      ))}
    </div>
  );
}

export function LeadPalette({ liveJam, onHighlight }: { liveJam: LiveJam; onHighlight: Highlight }) {
  const guide = buildChimeInGuide({ keyName: liveJam.detectedKey ?? 'A Minor',
    bpm: liveJam.estimatedBpm ?? 68, instrument: 'piano', difficulty: 'easy' });
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-400/50 bg-indigo-950 p-2.5"
      data-testid="lead-fit-in">
      <span className="px-1 text-sm font-bold text-indigo-100">
        Live Fit-In · {liveJam.detectedKey ?? 'A Minor preview'}
        {liveJam.highlightedChord && <strong className="text-amber-300"> · {transposeChordSymbol(liveJam.highlightedChord, guide.transposeSemitones)}</strong>}
        {guide.transpositionNote && <span className="block text-xs">{guide.transpositionNote}</span>}
      </span>
      <Palette guide={guide} active={liveJam.highlightedChord} instrument="piano" onHighlight={onHighlight} />
    </div>
  );
}

function LiveFitIn({ jam, instrument, difficulty, onHighlight }: {
  jam?: LiveJam;
  instrument: InstrumentId;
  difficulty: Difficulty;
  onHighlight: Highlight;
}) {
  const [manual, setManual] = useState('');
  const keyName = manual || jam?.detectedKey || 'A Minor';
  const bpm = manual === 'A Minor' ? 68 : jam?.estimatedBpm ?? (keyName === 'A Minor' ? 68 : 96);
  const guide = buildChimeInGuide({ keyName, bpm, instrument, difficulty });
  const [localChord, setLocalChord] = useState<string | null>(null);
  const active = jam?.highlightedChord ?? localChord;
  const chord = active && guide.recommendedChords.includes(active) ? active : guide.recommendedChords[0];
  return (
    <div className="grid gap-2 sm:gap-3" data-testid="live-fit-in">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-indigo-950 p-3 sm:p-5">
        <div>
          <div className={caption}>Detected Key</div>
          <h1 className="text-xl font-black text-white sm:text-3xl" data-testid="detected-key">
            {jam?.detectedKey ?? 'No key yet'} {jam?.estimatedBpm && <span className="text-sky-200">· ~{jam.estimatedBpm} BPM</span>}
          </h1>
          {jam?.matchedSongTitle && <p className="font-bold text-amber-200">{jam.matchedSongTitle}</p>}
        </div>
        <div className="max-w-full text-sm text-indigo-100">
          <div className={caption}>Recent Notes</div>
          {jam?.recentNotesText || 'Play a few notes or choose a key below.'}
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col justify-center gap-2 sm:gap-3 sm:p-4">
          <label className="flex items-center gap-3 text-sm font-bold">Quick key
            <select className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-600 bg-slate-900 px-2"
              value={manual} onChange={event => { setManual(event.target.value); setLocalChord(null); }}>
              <option value="">Auto · {jam?.detectedKey ?? 'A Minor preview'}</option>
              <option value="A Minor">A Minor · Slow Cinematic</option>
              {['C Major', 'G Major', 'D Major'].map(key => <option key={key}>{key}</option>)}
            </select>
          </label>
          <h2 className="text-lg font-bold">4 Chords That Fit Right In</h2>
          <Palette guide={guide} active={chord} instrument={instrument} onHighlight={symbol => {
            setLocalChord(symbol);
            onHighlight(symbol);
          }} />
          <p className="text-sm font-semibold text-sky-200">{guide.feelLabel} · {manual === 'A Minor' || !jam?.estimatedBpm ? 'Try ' : '~'}{bpm} BPM
            {guide.transpositionNote && ' · ' + guide.transpositionNote}</p>
        </div>
        <ChordCue symbol={chord} instrument={instrument} shift={guide.transposeSemitones} live />
      </div>
      <Rhythm pattern={guide} live />
    </div>
  );
}

// Animate the progress line each frame. Only whole-beat changes need React renders.
function useSongBeat(song: Song, snapshot: RoomSharedState | null) {
  const progress = useRef<HTMLDivElement>(null);
  const clock = useRef({ songId: '', beat: 0, playing: false });
  const [whole, setWhole] = useState(0);
  useEffect(() => {
    const target = snapshot?.currentBeat ?? 0;
    const previous = clock.current;
    const playing = snapshot?.isPlaying ?? false;
    const difference = previous.beat - target;
    const correction = playing && previous.playing && previous.songId === song.id && Math.abs(difference) < 0.75
      ? difference : 0;
    const start = performance.now();
    const speed = playing ? song.bpm * (snapshot?.tempoMultiplier ?? 1) / 60000 : 0;
    const loop = song.sections.find(section => section.id === snapshot?.loopSectionId);
    let frame = 0;
    function tick(now: number) {
      const elapsed = Math.max(0, now - start);
      let beat = Math.min(song.durationBeats, target + elapsed * speed + correction * Math.exp(-elapsed / 130));
      if (loop && playing && beat >= loop.endBeat) {
        beat = loop.startBeat + (beat - loop.startBeat) % (loop.endBeat - loop.startBeat);
      }
      if (progress.current) progress.current.style.transform = `scaleX(${beat / song.durationBeats})`;
      if (Math.floor(beat) !== Math.floor(clock.current.beat)) setWhole(Math.floor(beat));
      clock.current = { songId: song.id, beat, playing };
      if (playing) frame = requestAnimationFrame(tick);
    }
    tick(start);
    return () => cancelAnimationFrame(frame);
  }, [snapshot, song]);
  return { beat: Math.min(whole, song.durationBeats - 1), progress };
}

function FollowSong({ snapshot, instrument, difficulty, send }: {
  snapshot: RoomSharedState | null;
  instrument: InstrumentId;
  difficulty: Difficulty;
  send: (command: RemoteCommand) => void;
}) {
  const song = getSongById(snapshot?.songId ?? 'starlight-orbit');
  const { beat, progress } = useSongBeat(song, snapshot);
  const bar = song.timeSignature[0];
  const found = song.chords.findIndex(c => beat < c.startBeat + c.durationBeats);
  const index = found === -1 ? song.chords.length - 1 : found;
  const current = song.chords[index];
  const loop = song.sections.find(s => s.id === snapshot?.loopSectionId);
  const next = loop && current.startBeat + current.durationBeats >= loop.endBeat
    ? song.chords.find(c => c.startBeat === loop.startBeat) : song.chords[index + 1];
  const lyric = song.lyrics.findIndex(line => beat < line.endBeat);
  const playing = snapshot?.isPlaying;
  return (
    <div className="grid gap-3">
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-indigo-950 via-indigo-900 to-slate-900">
        <Orbit aria-hidden className="absolute -top-20 right-1/3 h-72 w-72 rotate-12 text-indigo-300/15" strokeWidth={0.6} />
        <div className="relative flex flex-wrap items-center justify-between gap-3 p-4 sm:p-6">
          <div>
            <h1 className="text-2xl font-black tracking-tight sm:text-4xl">{song.title}</h1>
            <p className="mt-1 text-sm font-semibold text-indigo-100">{song.keySignature} · {song.timeSignature.join('/')} · {Math.round(song.bpm * (snapshot?.tempoMultiplier ?? 1))} BPM</p>
          </div>
          <div className="flex items-center gap-2" data-testid="beat-pulse">
            {Array.from({ length: bar }, (_, i) => (
              <span key={i} aria-current={beat % bar === i ? 'step' : undefined}
                className="grid size-11 place-items-center rounded-full bg-slate-950/60 text-xl font-black text-indigo-100 aria-[current=step]:bg-amber-300 aria-[current=step]:text-slate-950 sm:size-14">{i + 1}</span>
            ))}
            {snapshot && <button aria-label={playing ? 'Pause lead song' : 'Play lead song'}
              className={control + ' ml-1 grid min-w-11 place-items-center bg-slate-800'}
              onClick={() => send({ action: playing ? 'pause' : 'play' })}>
              {playing ? <Pause /> : <Play />}
            </button>}
          </div>
        </div>
        <div className="h-1 bg-slate-800"><div ref={progress} className="h-full origin-left bg-amber-300" /></div>
      </section>
      <div className={next ? 'grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-[3fr_2fr]' : ''}>
        <ChordCue symbol={current.symbol} instrument={instrument} lyric={song.lyrics[lyric]?.text} />
        {next && <ChordCue symbol={next.symbol} instrument={instrument} lyric={song.lyrics[lyric + 1]?.text} next />}
      </div>
      <Rhythm pattern={getDifficultyPatternForSong(song, instrument, difficulty)} pulse={beat % bar} />
    </div>
  );
}

export function ChimeInView({ roomCode, snapshot, send, solo, localJam }: {
  roomCode: string;
  snapshot: RoomSharedState | null;
  send: (command: RemoteCommand) => void;
  solo: boolean;
  localJam: LiveJam;
}) {
  const [instrument, setInstrument] = useState<InstrumentId>(() =>
    instruments.find(id => id === new URLSearchParams(location.search).get('instrument')) ?? 'ukulele');
  const [difficulty, setDifficulty] = useState<Difficulty>('easy');
  const jam = snapshot ? snapshot.liveJam : localJam;
  const [tab, setTab] = useState<'song' | 'live' | null>(null);
  const live = tab ? tab === 'live' : !snapshot?.isPlaying && Boolean(jam?.recentNotesText || jam?.highlightedChord || !snapshot);
  return (
    <div className="mx-auto grid max-w-6xl gap-2 sm:gap-3" data-testid="chime-in-view">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="status" data-testid="chime-sync" className="flex items-center gap-2 text-sm font-bold text-emerald-200">
          <Radio className="size-5 shrink-0" />
          {snapshot ? `Synced with Lead Screen (Room ${roomCode})` : solo ? 'Solo Preview' :
            `Waiting for Lead Screen — open Room ${roomCode} on the piano device`}
        </div>
        <div className="flex w-full gap-1 rounded-xl bg-slate-900 p-1 sm:w-auto">
          <button aria-pressed={!live} className={control + ' flex flex-1 items-center justify-center gap-2 whitespace-nowrap sm:px-4'} onClick={() => setTab('song')}>
            <Music2 className="hidden size-4 sm:block" /> Follow Lead Song
          </button>
          <button aria-pressed={live} className={control + ' flex flex-1 items-center justify-center gap-2 whitespace-nowrap sm:px-4'} onClick={() => setTab('live')}>
            <AudioLines className="hidden size-4 sm:block" /> Live Fit-In (Freestyle)
          </button>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-[4fr_3fr] sm:gap-5">
        <Selector label="My Instrument" options={instruments} value={instrument} onChange={setInstrument} />
        <Selector label="My Level" options={levels} value={difficulty} onChange={setDifficulty} />
      </div>
      {live ? <LiveFitIn jam={jam} instrument={instrument} difficulty={difficulty}
        onHighlight={chord => { if (snapshot) send({ action: 'highlightChord', chord }); }} />
        : <FollowSong snapshot={snapshot} instrument={instrument} difficulty={difficulty} send={send} />}
    </div>
  );
}
