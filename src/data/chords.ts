import type { ChordDefinition } from '../types/music';

export const CHORD_LIBRARY: Record<string, ChordDefinition> = {
  C: {
    symbol: 'C',
    name: 'C Major',
    bassMidi: 48,
    guitar: {
      symbol: 'C',
      frets: [-1, 3, 2, 0, 1, 0],
      fingers: [0, 3, 2, 0, 1, 0],
      midiVoicing: [48, 52, 55, 60, 64],
    },
    ukulele: {
      symbol: 'C',
      frets: [0, 0, 0, 3],
      fingers: [0, 0, 0, 3],
      midiVoicing: [67, 60, 64, 72],
    },
  },
  G: {
    symbol: 'G',
    name: 'G Major',
    bassMidi: 43,
    guitar: {
      symbol: 'G',
      frets: [3, 2, 0, 0, 0, 3],
      fingers: [2, 1, 0, 0, 0, 3],
      midiVoicing: [43, 47, 50, 55, 59, 67],
    },
    ukulele: {
      symbol: 'G',
      frets: [0, 2, 3, 2],
      fingers: [0, 1, 3, 2],
      midiVoicing: [67, 62, 67, 71],
    },
  },
  G7: {
    symbol: 'G7',
    name: 'G Dominant 7',
    bassMidi: 43,
    guitar: {
      symbol: 'G7',
      frets: [3, 2, 0, 0, 0, 1],
      fingers: [3, 2, 0, 0, 0, 1],
      midiVoicing: [43, 47, 50, 55, 59, 65],
    },
    ukulele: {
      symbol: 'G7',
      frets: [0, 2, 1, 2],
      fingers: [0, 2, 1, 3],
      midiVoicing: [67, 62, 65, 71],
    },
  },
  F: {
    symbol: 'F',
    name: 'F Major',
    bassMidi: 41,
    guitar: {
      symbol: 'F',
      frets: [-1, -1, 3, 2, 1, 1],
      fingers: [0, 0, 3, 2, 1, 1],
      midiVoicing: [53, 57, 60, 65],
    },
    ukulele: {
      symbol: 'F',
      frets: [2, 0, 1, 0],
      fingers: [2, 0, 1, 0],
      midiVoicing: [69, 60, 65, 69],
    },
  },
  Am: {
    symbol: 'Am',
    name: 'A Minor',
    bassMidi: 45,
    guitar: {
      symbol: 'Am',
      frets: [-1, 0, 2, 2, 1, 0],
      fingers: [0, 0, 2, 3, 1, 0],
      midiVoicing: [45, 52, 57, 60, 64],
    },
    ukulele: {
      symbol: 'Am',
      frets: [2, 0, 0, 0],
      fingers: [2, 0, 0, 0],
      midiVoicing: [69, 60, 64, 69],
    },
  },
  Dm: {
    symbol: 'Dm',
    name: 'D Minor',
    bassMidi: 50,
    guitar: {
      symbol: 'Dm',
      frets: [-1, -1, 0, 2, 3, 1],
      fingers: [0, 0, 0, 2, 3, 1],
      midiVoicing: [50, 57, 62, 65],
    },
    ukulele: {
      symbol: 'Dm',
      frets: [2, 2, 1, 0],
      fingers: [2, 3, 1, 0],
      midiVoicing: [69, 62, 65, 69],
    },
  },
  Em7: {
    symbol: 'Em7',
    name: 'E Minor 7',
    bassMidi: 40,
    guitar: {
      symbol: 'Em7',
      frets: [0, 2, 2, 0, 3, 0],
      fingers: [0, 1, 2, 0, 3, 0],
      midiVoicing: [40, 47, 52, 55, 62, 64],
    },
    ukulele: {
      symbol: 'Em7',
      frets: [0, 2, 0, 2],
      fingers: [0, 1, 0, 2],
      midiVoicing: [67, 62, 64, 71],
    },
  },
  Em: {
    symbol: 'Em',
    name: 'E Minor',
    bassMidi: 40,
    guitar: {
      symbol: 'Em',
      frets: [0, 2, 2, 0, 0, 0],
      fingers: [0, 2, 3, 0, 0, 0],
      midiVoicing: [40, 47, 52, 55, 59, 64],
    },
    ukulele: {
      symbol: 'Em',
      frets: [0, 4, 3, 2],
      fingers: [0, 3, 2, 1],
      midiVoicing: [67, 64, 67, 71],
    },
  },
  D: {
    symbol: 'D',
    name: 'D Major',
    bassMidi: 50,
    guitar: {
      symbol: 'D',
      frets: [-1, -1, 0, 2, 3, 2],
      fingers: [0, 0, 0, 1, 3, 2],
      midiVoicing: [50, 57, 62, 66],
    },
    ukulele: {
      symbol: 'D',
      frets: [2, 2, 2, 0],
      fingers: [1, 2, 3, 0],
      midiVoicing: [69, 62, 66, 69],
    },
  },
  D7: {
    symbol: 'D7',
    name: 'D Dominant 7',
    bassMidi: 50,
    guitar: {
      symbol: 'D7',
      frets: [-1, -1, 0, 2, 1, 2],
      fingers: [0, 0, 0, 2, 1, 3],
      midiVoicing: [50, 57, 60, 66],
    },
    ukulele: {
      symbol: 'D7',
      frets: [2, 2, 2, 3],
      fingers: [1, 1, 1, 2],
      midiVoicing: [69, 62, 66, 72],
    },
  },
  C7: {
    symbol: 'C7',
    name: 'C Dominant 7',
    bassMidi: 48,
    guitar: {
      symbol: 'C7',
      frets: [-1, 3, 2, 3, 1, 0],
      fingers: [0, 3, 2, 4, 1, 0],
      midiVoicing: [48, 52, 58, 60, 64],
    },
    ukulele: {
      symbol: 'C7',
      frets: [0, 0, 0, 1],
      fingers: [0, 0, 0, 1],
      midiVoicing: [67, 60, 64, 70],
    },
  },
  A7: {
    symbol: 'A7',
    name: 'A Dominant 7',
    bassMidi: 45,
    guitar: {
      symbol: 'A7',
      frets: [-1, 0, 2, 0, 2, 0],
      fingers: [0, 0, 2, 0, 3, 0],
      midiVoicing: [45, 52, 55, 61, 64],
    },
    ukulele: {
      symbol: 'A7',
      frets: [0, 1, 0, 0],
      fingers: [0, 1, 0, 0],
      midiVoicing: [67, 61, 64, 69],
    },
  },
};

export function getChordDefinition(symbol: string): ChordDefinition {
  return CHORD_LIBRARY[symbol] ?? CHORD_LIBRARY.C;
}
