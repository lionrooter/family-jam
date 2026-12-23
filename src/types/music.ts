export type AppMode = 'jam' | 'learn' | 'practice' | 'tuner' | 'lessons' | 'kiosk' | 'controller' | 'companion';

/** What the piano screen (kiosk) is for right now. Only 'song' may start or score a song. */
export type StationMode = 'book' | 'song' | 'jam';

export type Difficulty = 'easy' | 'standard' | 'full';

export type Hand = 'right' | 'left';

export type InstrumentId = 'piano' | 'guitar' | 'ukulele' | 'vocals';

export type StrumDirection = 'D' | 'U' | 'rest';

export interface NoteEvent {
  id: string;
  midi: number;
  startBeat: number;
  durationBeats: number;
  hand: Hand;
  finger: 1 | 2 | 3 | 4 | 5;
  /** Minimum difficulty level where this note appears. Defaults to 'easy'. */
  minDifficulty?: Difficulty;
}

export interface ChordEvent {
  id: string;
  symbol: string;
  startBeat: number;
  durationBeats: number;
  strumPattern: StrumDirection[];
}

export interface LyricLine {
  id: string;
  startBeat: number;
  endBeat: number;
  text: string;
}

export interface SongSection {
  id: string;
  name: string;
  startBeat: number;
  endBeat: number;
}

export interface Song {
  id: string;
  title: string;
  subtitle: string;
  composer: string;
  bpm: number;
  timeSignature: [number, number];
  keySignature: string;
  level: 'beginner' | 'intermediate' | 'ensemble';
  durationBeats: number;
  tags: string[];
  notes: NoteEvent[];
  chords: ChordEvent[];
  lyrics: LyricLine[];
  sections: SongSection[];
}

export interface GuitarChordShape {
  symbol: string;
  /** Low E (6) to High E (1). -1 = muted, 0 = open, >0 = fret number. */
  frets: [number, number, number, number, number, number];
  /** Suggested fingers 0 (none/open) to 4. */
  fingers: [number, number, number, number, number, number];
  baseFret?: number;
  midiVoicing: number[];
}

export interface UkuleleChordShape {
  symbol: string;
  /** G4, C4, E4, A4. 0 = open, >0 = fret number. */
  frets: [number, number, number, number];
  fingers: [number, number, number, number];
  midiVoicing: number[];
}

export interface ChordDefinition {
  symbol: string;
  name: string;
  bassMidi: number;
  guitar: GuitarChordShape;
  ukulele: UkuleleChordShape;
}

export interface PitchReading {
  frequency: number;
  midi: number;
  nearestMidi: number;
  noteName: string;
  cents: number;
  clarity: number;
  rms: number;
  timestamp: number;
}

export interface PlayerSlot {
  id: InstrumentId;
  label: string;
  active: boolean;
  difficulty: Difficulty;
  accentColor: string;
}

export type HitRating = 'perfect' | 'great' | 'good';

export interface HitFeedback {
  id: string;
  rating: HitRating;
  noteName: string;
  deltaMs: number;
  timestamp: number;
}

export interface SongProgress {
  songId: string;
  sessions: number;
  bestHarmony: number;
  lastPlayedAt: string;
}

export interface UserSettings {
  latencyOffsetMs: number;
  tempoMultiplier: number;
  showNoteLabels: boolean;
  showFingerNumbers: boolean;
  backingTrackEnabled: boolean;
  metronomeEnabled: boolean;
  waitForNote: boolean;
  kioskAutoStart: boolean;
  playerLabels: Record<InstrumentId, string>;
  playerDifficulties: Record<InstrumentId, Difficulty>;
  activeInstruments: Record<InstrumentId, boolean>;
}

export interface LiveJam {
  detectedKey: string | null;
  estimatedBpm: number | null;
  matchedSongTitle: string | null;
  matchedSongId: string | null;
  recentNotesText: string;
  highlightedChord: string | null;
}

export interface RoomSharedState {
  liveJam?: LiveJam;
  mode: AppMode;
  songId: string;
  isPlaying: boolean;
  tempoMultiplier: number;
  currentBeat: number;
  backingTrackEnabled: boolean;
  metronomeEnabled: boolean;
  waitForNote: boolean;
  loopSectionId: string | null;
  harmonyPercent: number;
  updatedAt: number;
}

export type RemoteCommand =
  | { action: 'highlightChord'; chord: string | null }
  | { action: 'selectSong'; songId: string }
  | { action: 'setMode'; mode: AppMode }
  | { action: 'play' }
  | { action: 'pause' }
  | { action: 'restart' }
  | { action: 'setTempo'; tempoMultiplier: number }
  | { action: 'setBacking'; enabled: boolean }
  | { action: 'setMetronome'; enabled: boolean }
  | { action: 'setLoopSection'; sectionId: string | null };
