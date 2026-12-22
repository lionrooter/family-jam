import { midiToNoteName, noteNameToMidi } from '../audio/pitchEngine';
import { CHORD_LIBRARY } from '../data/chords';
import type { Difficulty, InstrumentId, Song } from '../types/music';

const palettes = {
  Major: [
    ['C', 'G', 'Am', 'F'],
    ['D', 'G', 'Em', 'A7'],
    ['F', 'Dm', 'Am', 'C'],
    ['G', 'D', 'Em', 'C'],
  ],
  Minor: [
    ['Dm', 'F', 'C', 'Am'],
    ['Em', 'C', 'G', 'D'],
    ['Am', 'F', 'C', 'G'],
  ],
};

export function transposeChordSymbol(symbol: string, semitones: number): string {
  if (!semitones) return symbol;
  return symbol.replace(/^[A-G][#b]?/, root =>
    midiToNoteName(noteNameToMidi(root + '4') + semitones).replace(/-?\d+$/, ''));
}

function shapesForKey(keyName: string) {
  const match = /^([A-G][#b]?) (Major|Minor)$/.exec(keyName.replace('♭', 'b').replace('♯', '#'));
  const root = noteNameToMidi((match?.[1] ?? 'A') + '4');
  const choices = palettes[match?.[2] === 'Major' ? 'Major' : 'Minor'];
  // Prefer open chords, then the lowest capo position with a playable tonic.
  const distance = (chords: string[]) => (root - CHORD_LIBRARY[chords[0]].bassMidi + 12) % 12;
  const shapes = choices.reduce((a, b) => distance(a) <= distance(b) ? a : b);
  return { recommendedChords: [...shapes], transposeSemitones: distance(shapes) };
}

function pattern(instrument: InstrumentId, difficulty: Difficulty, beats: number, bpm: number) {
  const cue = (patternLabel: string, steps: string[], tip: string) => ({
    patternLabel, beatPattern: steps.slice(0, beats), howToFitInTips: [tip],
  });
  if (instrument === 'vocals') {
    if (difficulty === 'easy') return cue('Soft hum', ['Hum', 'hold', 'hold', 'hold'], 'Hum the first note and let it float.');
    if (difficulty === 'standard') return cue('Echo', ['Listen', 'echo', 'hold', 'hold'], 'Echo the singer one beat later.');
    return cue('Harmony', ['Root', 'third', 'fifth', 'third'], 'Sing up the first three chord notes with a light “la”.');
  }
  if (instrument === 'piano') {
    if (difficulty === 'easy') return cue('Bass pulse', ['Root', 'hold', 'hold', 'hold'], 'Hold the first note low and soft for the whole bar.');
    if (difficulty === 'standard') return cue('Broken chord', ['Root', 'third', 'fifth', 'third'], 'Play one note at a time, moving up the chord.');
    return cue('Two hands', ['Bass', 'chord', 'chord', 'chord'], 'Left hand plays the low root. Answer with soft right-hand chords.');
  }
  if (difficulty === 'easy') {
    return cue('Beat 1 brush', ['STRUM', 'rest', 'rest', 'rest'], bpm < 82
      ? 'Brush down softly with your thumb on beat 1. Let it ring while the piano moves.'
      : 'Strum once on beat 1. Count the other beats as you get the next shape ready.');
  }
  if (difficulty === 'standard') {
    if (bpm >= 110) return cue('Steady strum', ['Down', 'Down', 'Down', 'Down'], 'Play a light downstroke on each beat.');
    return cue('Gentle arpeggio', instrument === 'ukulele' ? ['G', 'C', 'E', 'A'] : ['Bass', 'G', 'B', 'e'],
      'Hold the shape and pluck one string per beat. Let the notes ring together.');
  }
  return cue('Rolling strum', beats === 3 ? ['Down', 'Down', 'Up'] : ['Down', 'Down-up', 'Up', 'Down-up'],
    'Lean on the first downstroke. Keep the upstrokes light and quick.');
}

export function getDifficultyPatternForSong(song: Song, instrument: InstrumentId, difficulty: Difficulty) {
  return pattern(instrument, difficulty, song.timeSignature[0], song.bpm);
}

export function buildChimeInGuide({ keyName, bpm, instrument, difficulty }: {
  keyName: string;
  bpm: number;
  instrument: InstrumentId;
  difficulty: Difficulty;
}) {
  const feel = bpm < 82 ? { feelId: 'slow-cinematic', feelLabel: 'Slow Cinematic' } as const
    : bpm < 110 ? { feelId: 'steady-groove', feelLabel: 'Gentle Groove' } as const
    : { feelId: 'upbeat', feelLabel: 'Upbeat Jam' } as const;
  const shapes = shapesForKey(keyName);
  const shift = shapes.transposeSemitones;
  return {
    ...feel,
    ...shapes,
    transpositionNote: !shift ? null : instrument === 'guitar' || instrument === 'ukulele'
      ? `Capo on fret ${shift}. Play these shapes to sound in ${keyName}.`
      : `Shapes transposed up ${shift} semitone${shift === 1 ? '' : 's'}. Follow the notes shown.`,
    ...pattern(instrument, difficulty, bpm < 82 ? 3 : 4, bpm),
  };
}
