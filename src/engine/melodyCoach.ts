import { midiToNoteName, noteNameToMidi } from '../audio/pitchEngine';
import { orbitMelody } from '../data/songs';
import type { PracticeAssignment } from './practicePlan';

export interface PlayedNoteEvent {
  midi: number;
  timestampMs: number;
  source: 'touch' | 'midi' | 'keyboard' | 'mic';
}

export interface MelodyFingerprint {
  id: string;
  title: string;
  composer: string;
  /** Optional link to an interactive chart in Family Jam's Songbook */
  songId?: string;
  /** Canonical key root (0=C..11=B) and mode for accurate transposed key reporting */
  canonicalKey: { root: number; mode: 'Major' | 'Minor' };
  /** Canonical melody note names (used to derive key-invariant interval signatures + next-note hints) */
  notes: string[];
  /** Suggested starting fingerings (1-5) for the opening motif */
  fingerHint: string;
  practiceTip: string;
}

export interface MelodyMatchResult {
  fingerprint: MelodyFingerprint;
  confidence: number; // 0..100
  matchedNotesCount: number;
  /** Semitone shift relative to canonical melody (0 = original key) */
  transpositionSemitones: number;
  /** Next 4 upcoming notes transposed into the exact key the player is currently using */
  nextNotesInPlayerKey: string[];
  /** Player's transposed key for this melody (e.g. "D Major") */
  playerKeyName: string;
  canonicalKeyLabel: string;
}

export interface TroubleSpot {
  id: string;
  kind: 'repeated-phrase' | 'hesitation-jump';
  notesLabel: string;
  detail: string;
  suggestion: string;
}

export interface DetectedKeyResult {
  keyName: string;
  confidence: number; // 0..100
  /** True when derived heuristically from a short note window rather than a confirmed melody match */
  isEstimate?: boolean;
}

export interface PracticeCoachAnalysis {
  noteCount: number;
  durationSec: number;
  detectedKey: DetectedKeyResult | null;
  topMatch: MelodyMatchResult | null;
  runnerUpMatches: MelodyMatchResult[];
  troubleSpots: TroubleSpot[];
  estimatedBpm: number | null;
  coachingBullets: string[];
  recentNotesText: string;
}

const NOTE_CLASS_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

// Krumhansl-Kessler perceptual key profiles (major and minor)
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/**
 * Curated public-domain & original fingerprint catalog covering
 * Family Jam's full songbook + the most common pieces piano learners hunt for by ear.
 */
export const MELODY_CATALOG: MelodyFingerprint[] = [
  {
    id: 'when-the-saints',
    title: 'When the Saints Go Marching In',
    composer: 'Traditional',
    songId: 'when-the-saints',
    canonicalKey: { root: 0, mode: 'Major' },
    notes: ['C4', 'E4', 'F4', 'G4', 'C4', 'E4', 'F4', 'G4', 'C4', 'E4', 'F4', 'G4', 'E4', 'C4', 'E4', 'D4'],
    fingerHint: 'RH 1-3-4-5 across the 5-finger position',
    practiceTip: 'Hold the top note for 3 full beats before returning smoothly to your thumb.',
  },
  {
    id: 'twinkle-little-star',
    title: 'Twinkle, Twinkle, Little Star',
    composer: 'Traditional / Mozart',
    songId: 'twinkle-little-star',
    canonicalKey: { root: 0, mode: 'Major' },
    notes: ['C4', 'C4', 'G4', 'G4', 'A4', 'A4', 'G4', 'F4', 'F4', 'E4', 'E4', 'D4', 'D4', 'C4'],
    fingerHint: 'RH 1-1-5-5-5-5-4 then walk down 4-3-2-1',
    practiceTip: 'Reach smoothly up to the sixth degree and walk cleanly back down step-by-step without rushing.',
  },
  {
    id: 'ode-to-joy',
    title: 'Ode to Joy',
    composer: 'Beethoven',
    songId: 'ode-to-joy',
    canonicalKey: { root: 0, mode: 'Major' },
    notes: ['E4', 'E4', 'F4', 'G4', 'G4', 'F4', 'E4', 'D4', 'C4', 'C4', 'D4', 'E4', 'E4', 'D4', 'D4'],
    fingerHint: '5-finger position: RH 3-3-4-5-5-4-3-2-1',
    practiceTip: 'Keep all five right-hand fingers resting over one 5-note hand position for smooth legato steps.',
  },
  {
    id: 'amazing-grace',
    title: 'Amazing Grace',
    composer: 'Traditional',
    songId: 'amazing-grace',
    canonicalKey: { root: 0, mode: 'Major' },
    notes: ['G3', 'C4', 'E4', 'C4', 'E4', 'D4', 'C4', 'A3', 'G3', 'G3', 'C4', 'E4', 'C4', 'E4', 'D4', 'G4'],
    fingerHint: 'RH 1 on pickup, 2 on tonic, 4 on mediant in 3/4 waltz pulse',
    practiceTip: 'Count a gentle 1-2-3 waltz feel and lift slightly before the upbeat pickup note.',
  },
  {
    id: 'row-your-boat',
    title: 'Row, Row, Row Your Boat',
    composer: 'Traditional',
    songId: 'row-your-boat',
    canonicalKey: { root: 0, mode: 'Major' },
    notes: ['C4', 'C4', 'C4', 'D4', 'E4', 'E4', 'D4', 'E4', 'F4', 'G4', 'C5', 'G4', 'E4', 'C4'],
    fingerHint: 'RH 1-1-1-2-3 then 3-2-3-4-5',
    practiceTip: 'Practice the joyful octave jump cleanly before walking down the triad.',
  },
  {
    id: 'minuet-in-c',
    title: 'Minuet in C (Petzold / Bach Notebook)',
    composer: 'Christian Petzold',
    songId: 'minuet-in-c',
    canonicalKey: { root: 0, mode: 'Major' },
    notes: ['G4', 'C4', 'D4', 'E4', 'F4', 'G4', 'C4', 'C4', 'A4', 'F4', 'G4', 'A4', 'G4', 'F4', 'E4', 'D4'],
    fingerHint: 'RH 5 on fifth, 1-2-3-4 up the scale in 3/4 time',
    practiceTip: 'Keep the running eighth-note scales even and light while holding left-hand bass notes.',
  },
  {
    id: 'scarborough-fair',
    title: 'Scarborough Fair',
    composer: 'Traditional English Folk',
    songId: 'scarborough-fair',
    canonicalKey: { root: 9, mode: 'Minor' },
    notes: ['A4', 'A4', 'E5', 'E5', 'B4', 'C5', 'B4', 'A4', 'C5', 'E5', 'D5', 'C5', 'B4', 'G4', 'A4'],
    fingerHint: 'RH 2 on tonic, reach finger 5 smoothly up a fifth',
    practiceTip: 'Shape the fifth leap softly without accenting the top note too harshly.',
  },
  {
    id: 'jingle-bells',
    title: 'Jingle Bells (Chorus)',
    composer: 'James Lord Pierpont',
    songId: 'jingle-bells',
    canonicalKey: { root: 0, mode: 'Major' },
    notes: ['E4', 'E4', 'E4', 'E4', 'E4', 'E4', 'E4', 'G4', 'C4', 'D4', 'E4', 'F4', 'F4', 'F4', 'F4', 'F4', 'E4', 'E4', 'E4'],
    fingerHint: 'RH 3 on repeated notes, 5 on top, 1-2-3 walk up',
    practiceTip: 'Keep the repeated notes bouncy and crisp; prepare finger 1 on the tonic early.',
  },
  {
    id: 'home-on-the-range',
    title: 'Home on the Range',
    composer: 'Daniel E. Kelley',
    songId: 'home-on-the-range',
    canonicalKey: { root: 0, mode: 'Major' },
    notes: ['G3', 'G3', 'C4', 'D4', 'E4', 'C4', 'B3', 'A3', 'F4', 'F4', 'E4', 'F4', 'G4', 'C4'],
    fingerHint: 'RH 1-1-2-3-4 then reach 5 for the rising leap',
    practiceTip: 'Practice the wide sixth leap slowly 5 times so it lands effortlessly.',
  },
  {
    id: 'sunny-porch-jam',
    title: 'Sunny Porch Jam',
    composer: 'Family Jam Originals',
    songId: 'sunny-porch-jam',
    canonicalKey: { root: 0, mode: 'Major' },
    notes: ['E4', 'G4', 'E4', 'C4', 'D4', 'G4', 'F4', 'D4', 'E4', 'A4', 'G4', 'E4', 'F4', 'E4', 'D4', 'C4'],
    fingerHint: 'RH 3-5-3-1 over the 4-chord groove',
    practiceTip: 'Lock your right hand into the steady 4-chord pop groove before adding left-hand bass.',
  },
  {
    id: 'starlight-orbit',
    title: 'Starlight Orbit',
    composer: 'Family Jam Originals',
    songId: 'starlight-orbit',
    canonicalKey: { root: 9, mode: 'Minor' },
    notes: orbitMelody,
    fingerHint: 'RH 1–5, 2–5, 3–5, then 4–5–3–2',
    practiceTip: 'Count two bars of three for each bass note. Let the high E float above it.',
  },
  {
    id: 'fur-elise',
    title: 'Für Elise (Opening Motif)',
    composer: 'Beethoven',
    canonicalKey: { root: 9, mode: 'Minor' },
    notes: ['E5', 'D#5', 'E5', 'D#5', 'E5', 'B4', 'D5', 'C5', 'A4', 'C4', 'E4', 'A4', 'B4', 'E4', 'G#4', 'B4', 'C5'],
    fingerHint: 'RH 5-4-5-4-5-2-4-3-1',
    practiceTip: 'Keep the half-step alternation feather-light with a relaxed wrist; count 1-2-3 in 3/8 time.',
  },
  {
    id: 'mary-had-a-little-lamb',
    title: 'Mary Had a Little Lamb',
    composer: 'Traditional',
    canonicalKey: { root: 0, mode: 'Major' },
    notes: ['E4', 'D4', 'C4', 'D4', 'E4', 'E4', 'E4', 'D4', 'D4', 'D4', 'E4', 'G4', 'G4', 'E4', 'D4', 'C4'],
    fingerHint: 'RH 3-2-1-2-3-3-3 in 5-finger position',
    practiceTip: 'Keep curved fingers and avoid collapsing your thumb on the bottom note.',
  },
  {
    id: 'happy-birthday',
    title: 'Happy Birthday to You',
    composer: 'Traditional (Public Domain)',
    canonicalKey: { root: 0, mode: 'Major' },
    notes: ['G4', 'G4', 'A4', 'G4', 'C5', 'B4', 'G4', 'G4', 'A4', 'G4', 'D5', 'C5', 'G4', 'G4', 'G5', 'E5', 'C5', 'B4', 'A4'],
    fingerHint: 'RH 1-1-2-1-4-3 then stretch to 5 on the second phrase',
    practiceTip: 'Count 3/4 time and practice the big octave jump on the third line slowly.',
  },
  {
    id: 'frere-jacques',
    title: 'Frère Jacques (Are You Sleeping)',
    composer: 'Traditional French Round',
    canonicalKey: { root: 0, mode: 'Major' },
    notes: ['C4', 'D4', 'E4', 'C4', 'C4', 'D4', 'E4', 'C4', 'E4', 'F4', 'G4', 'E4', 'F4', 'G4', 'G4', 'A4', 'G4', 'F4', 'E4', 'C4'],
    fingerHint: 'RH 1-2-3-1 then 3-4-5',
    practiceTip: 'Great first round! Once right hand is smooth, try playing the same tune 2 bars later in the left hand.',
  },
  {
    id: 'canon-in-d',
    title: 'Canon in D (Melody Theme)',
    composer: 'Johann Pachelbel',
    canonicalKey: { root: 2, mode: 'Major' },
    notes: ['F#5', 'E5', 'D5', 'C#5', 'B4', 'A4', 'B4', 'C#5', 'D5', 'C#5', 'B4', 'A4', 'G4', 'F#4', 'G4', 'E4'],
    fingerHint: 'RH slow descending scale starting on finger 5',
    practiceTip: 'Master the steady 8-note bass progression first at 70% tempo.',
  },
  {
    id: 'greensleeves',
    title: 'Greensleeves',
    composer: 'Traditional English',
    canonicalKey: { root: 9, mode: 'Minor' },
    notes: ['A4', 'C5', 'D5', 'E5', 'F5', 'E5', 'D5', 'B4', 'G4', 'A4', 'B4', 'C5', 'A4', 'A4', 'G#4', 'A4', 'B4', 'G#4', 'E4'],
    fingerHint: 'RH 1 on tonic, cross thumb smoothly into the ascending third',
    practiceTip: 'Feel the swaying 6/8 pulse (1-2-3, 4-5-6) and watch the raised leading tone on the cadence.',
  },
  {
    id: 'heart-and-soul',
    title: 'Heart and Soul (Classic Duet Motif)',
    composer: 'Classic Piano Progression Pattern',
    canonicalKey: { root: 0, mode: 'Major' },
    notes: ['C4', 'C4', 'C4', 'C4', 'B3', 'A3', 'B3', 'C4', 'D4', 'E4', 'E4', 'E4', 'E4', 'D4', 'C4', 'D4', 'E4', 'F4', 'G4'],
    fingerHint: 'RH 3 on tonic over the I–vi–IV–V swing rhythm',
    practiceTip: 'Keep the swing bounce relaxed (long-short, long-short) while the duet partner plays the 4-chord bass.',
  },
  {
    id: 'brahms-lullaby',
    title: 'Brahms’ Lullaby (Cradle Song)',
    composer: 'Johannes Brahms',
    canonicalKey: { root: 0, mode: 'Major' },
    notes: ['E4', 'E4', 'G4', 'E4', 'E4', 'G4', 'E4', 'G4', 'C5', 'B4', 'A4', 'A4', 'G4', 'D4', 'E4', 'F4', 'D4'],
    fingerHint: 'RH 1-1-3 then open up to 5 on the high tonic',
    practiceTip: 'Play gently with singing legato phrasing in 3/4 time.',
  },
  {
    id: 'moonlight-sonata',
    title: 'Moonlight Sonata (Opening Triplets)',
    composer: 'Beethoven',
    canonicalKey: { root: 1, mode: 'Minor' },
    notes: ['G#3', 'C#4', 'E4', 'G#3', 'C#4', 'E4', 'G#3', 'C#4', 'E4', 'G#3', 'C#4', 'E4', 'A3', 'C#4', 'E4', 'A3', 'D4', 'F#4'],
    fingerHint: 'RH 1-2-4 rolling gently in slow triplets',
    practiceTip: 'Keep every triplet quiet and even—let the pedal blend each harmony without rushing.',
  },
  {
    id: 'the-entertainer',
    title: 'The Entertainer (Intro Hook)',
    composer: 'Scott Joplin',
    canonicalKey: { root: 0, mode: 'Major' },
    notes: ['D4', 'D#4', 'E4', 'C5', 'E4', 'C5', 'E4', 'C5', 'C5', 'D5', 'D#5', 'E5', 'C5', 'D5', 'E5', 'B4', 'D5', 'C5'],
    fingerHint: 'RH 1-2-3 on the chromatic pickup, then stretch 5 to the sixth',
    practiceTip: 'Practice the syncopated sixth jump slowly before bringing it up to ragtime speed.',
  },
  {
    id: 'london-bridge',
    title: 'London Bridge Is Falling Down',
    composer: 'Traditional',
    canonicalKey: { root: 0, mode: 'Major' },
    notes: ['G4', 'A4', 'G4', 'F4', 'E4', 'F4', 'G4', 'D4', 'E4', 'F4', 'E4', 'F4', 'G4', 'G4', 'A4', 'G4', 'F4', 'E4', 'F4', 'G4'],
    fingerHint: 'RH 4-5-4-3-2-3-4',
    practiceTip: 'Keep steady beats on the descending steps and clean transitions down to the second degree.',
  },
  {
    id: 'yankee-doodle',
    title: 'Yankee Doodle',
    composer: 'Traditional',
    canonicalKey: { root: 0, mode: 'Major' },
    notes: ['C4', 'C4', 'D4', 'E4', 'C4', 'E4', 'D4', 'G3', 'C4', 'C4', 'D4', 'E4', 'C4', 'B3'],
    fingerHint: 'RH 1-1-2-3-1-3-2',
    practiceTip: 'Keep a crisp marching pulse and watch the quick dip down below the tonic.',
  },
];

interface PrecomputedCatalogEntry {
  fingerprint: MelodyFingerprint;
  midis: number[];
  intervals: number[];
  /** Interval signatures of 3- and 4-note phrases that naturally repeat inside this melody */
  nativeRepeatedSignatures: Set<string>;
}

function buildNativeRepeatedSignatures(midis: number[]): Set<string> {
  const counts = new Map<string, number>();
  for (let len = 4; len >= 3; len--) {
    for (let i = 0; i <= midis.length - len; i++) {
      const ivs: number[] = [];
      for (let k = 1; k < len; k++) {
        ivs.push(midis[i + k] - midis[i + k - 1]);
      }
      const key = ivs.join(',');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const repeated = new Set<string>();
  for (const [key, count] of counts.entries()) {
    if (count >= 2) repeated.add(key);
  }
  return repeated;
}

const PRECOMPUTED_CATALOG: PrecomputedCatalogEntry[] = MELODY_CATALOG.map((fp) => {
  const midis = fp.notes.map(noteNameToMidi);
  const intervals: number[] = [];
  for (let i = 1; i < midis.length; i++) {
    intervals.push(midis[i] - midis[i - 1]);
  }
  return {
    fingerprint: fp,
    midis,
    intervals,
    nativeRepeatedSignatures: buildNativeRepeatedSignatures(midis),
  };
});

/**
 * Local subsequence interval alignment (Smith-Waterman style) so melodies match
 * even when played in a different key, different octave, or with 1-2 hunting mistakes.
 */
function alignIntervalSubsequence(
  playedIntervals: number[],
  targetIntervals: number[]
): { score: number; matchedLen: number; targetEndIdx: number; playedEndIdx: number } {
  const m = playedIntervals.length;
  const n = targetIntervals.length;
  if (m === 0 || n === 0) {
    return { score: 0, matchedLen: 0, targetEndIdx: 0, playedEndIdx: 0 };
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  const len: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));

  let bestScore = 0;
  let bestLen = 0;
  let bestI = 0;
  let bestJ = 0;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const diff = Math.abs(playedIntervals[i - 1] - targetIntervals[j - 1]);
      // Treat exact semitone match (+3) and octave-wrapped interval match (+2) favorably
      const subScore = diff === 0 ? 3.0 : diff === 12 ? 2.0 : diff === 1 ? 0.25 : -2.2;

      const diag = dp[i - 1][j - 1] + subScore;
      const up = dp[i - 1][j] - 1.6;
      const left = dp[i][j - 1] - 1.6;

      let val = 0;
      let nextLen = 0;
      if (diag >= up && diag >= left && diag > 0) {
        val = diag;
        nextLen = len[i - 1][j - 1] + (diff === 0 || diff === 12 ? 1 : 0);
      } else if (up >= left && up > 0) {
        val = up;
        nextLen = len[i - 1][j];
      } else if (left > 0) {
        val = left;
        nextLen = len[i][j - 1];
      }

      dp[i][j] = val;
      len[i][j] = nextLen;

      if (val > bestScore) {
        bestScore = val;
        bestLen = nextLen;
        bestI = i;
        bestJ = j;
      }
    }
  }

  return {
    score: bestScore,
    matchedLen: bestLen,
    targetEndIdx: bestJ, // index in target midis corresponding to last matched note
    playedEndIdx: bestI,
  };
}

/**
 * Matches a stream of played MIDI notes against the melody catalog (key-invariant & octave-invariant).
 * Guarded against false positives on repeated single pitches (e.g. C4×5) and short scalar warmups.
 */
export function matchPlayedMelody(midis: number[]): MelodyMatchResult[] {
  if (midis.length < 5) return [];

  // Use the most recent 24 notes so long practice sessions stay focused on what's played now
  const recent = midis.slice(-24);
  const playedIntervals: number[] = [];
  for (let i = 1; i < recent.length; i++) {
    playedIntervals.push(recent[i] - recent[i - 1]);
  }

  // Reject monotone / trivial inputs (e.g. repeating one key 5+ times)
  const nonZeroIntervals = playedIntervals.filter((iv) => iv !== 0);
  if (nonZeroIntervals.length < 2) return [];
  const distinctSignedIntervals = new Set(playedIntervals);
  if (distinctSignedIntervals.size < 2) return [];

  const results: MelodyMatchResult[] = [];

  for (const entry of PRECOMPUTED_CATALOG) {
    const alignment = alignIntervalSubsequence(playedIntervals, entry.intervals);
    const minNeededIntervals = Math.min(4, entry.intervals.length);
    if (alignment.matchedLen < minNeededIntervals || alignment.score < 12.0) continue;

    // Require at least 7 intervals in the denominator so 5-note fragments/scales cannot falsely hit 100%
    const denomIntervals = Math.max(
      7,
      Math.min(playedIntervals.length, entry.intervals.length, 10)
    );
    const maxPossible = denomIntervals * 3.0;
    const rawConf = Math.min(1, alignment.score / Math.max(18, maxPossible));
    const confidence = Math.round(rawConf * 100);
    if (confidence < 60) continue;

    // Infer semitone transposition from the aligned endpoint
    const targetNoteIdx = Math.min(entry.midis.length - 1, alignment.targetEndIdx);
    const playedNoteIdx = Math.min(recent.length - 1, alignment.playedEndIdx);
    const transposition = recent[playedNoteIdx] - entry.midis[targetNoteIdx];

    // Next 4 upcoming notes transposed into the player's current key
    const nextNotesInPlayerKey: string[] = [];
    for (let k = targetNoteIdx + 1; k < Math.min(entry.midis.length, targetNoteIdx + 5); k++) {
      nextNotesInPlayerKey.push(midiToNoteName(entry.midis[k] + transposition));
    }

    const transposedRoot = (((entry.fingerprint.canonicalKey.root + transposition) % 12) + 12) % 12;
    const playerKeyName = `${NOTE_CLASS_NAMES[transposedRoot]} ${entry.fingerprint.canonicalKey.mode}`;
    const canonicalKeyLabel = `${NOTE_CLASS_NAMES[entry.fingerprint.canonicalKey.root]} ${entry.fingerprint.canonicalKey.mode}`;

    results.push({
      fingerprint: entry.fingerprint,
      confidence,
      matchedNotesCount: alignment.matchedLen + 1,
      transpositionSemitones: transposition,
      nextNotesInPlayerKey,
      playerKeyName,
      canonicalKeyLabel,
    });
  }

  const sorted = results.sort(
    (a, b) => b.confidence - a.confidence || b.matchedNotesCount - a.matchedNotesCount
  );

  // On very short inputs (< 7 played notes), require a clear gap over runner-up to avoid ambiguous ties
  if (
    sorted.length >= 2 &&
    recent.length < 7 &&
    sorted[0].confidence - sorted[1].confidence < 8
  ) {
    return [];
  }

  return sorted.slice(0, 3);
}

/**
 * Estimates musical key & scale (Krumhansl-Schmuckler profile correlation) from played MIDI notes.
 */
export function detectMusicalKey(midis: number[]): DetectedKeyResult | null {
  if (midis.length < 5) return null;

  const counts = new Array<number>(12).fill(0);
  for (const m of midis) {
    counts[((m % 12) + 12) % 12] += 1;
  }

  const correlate = (profile: number[], shift: number): number => {
    let meanX = 0;
    let meanY = 0;
    for (let i = 0; i < 12; i++) {
      meanX += counts[(i + shift) % 12];
      meanY += profile[i];
    }
    meanX /= 12;
    meanY /= 12;

    let num = 0;
    let denX = 0;
    let denY = 0;
    for (let i = 0; i < 12; i++) {
      const dx = counts[(i + shift) % 12] - meanX;
      const dy = profile[i] - meanY;
      num += dx * dy;
      denX += dx * dx;
      denY += dy * dy;
    }
    if (denX <= 1e-9 || denY <= 1e-9) return 0;
    return num / Math.sqrt(denX * denY);
  };

  let bestName = 'C Major';
  let bestCorr = -Infinity;

  for (let root = 0; root < 12; root++) {
    const maj = correlate(MAJOR_PROFILE, root);
    if (maj > bestCorr) {
      bestCorr = maj;
      bestName = `${NOTE_CLASS_NAMES[root]} Major`;
    }
    const min = correlate(MINOR_PROFILE, root);
    if (min > bestCorr) {
      bestCorr = min;
      bestName = `${NOTE_CLASS_NAMES[root]} Minor`;
    }
  }

  if (bestCorr < 0.25) return null;
  return {
    keyName: bestName,
    confidence: Math.round(Math.min(99, Math.max(40, ((bestCorr + 1) / 2) * 100))),
    isEstimate: true,
  };
}

/**
 * Detects repeated trouble-spot phrases and wide hesitation jumps from timestamped notes.
 * Ignores motifs that are naturally repeated inside the matched song itself.
 */
export function detectTroubleSpots(
  events: PlayedNoteEvent[],
  matchedSongId?: string
): TroubleSpot[] {
  if (events.length < 5) return [];
  const spots: TroubleSpot[] = [];

  const matchedEntry = matchedSongId
    ? PRECOMPUTED_CATALOG.find((c) => c.fingerprint.id === matchedSongId)
    : undefined;

  // 1. Repeated 3- or 4-note phrase detector (kids re-trying the exact bar they're stuck on)
  const phraseCounts = new Map<string, { midis: number[]; count: number }>();
  for (let len = 4; len >= 3; len--) {
    for (let i = 0; i <= events.length - len; i++) {
      const slice = events.slice(i, i + len).map((e) => e.midi);
      // Skip trivial single-note repetition like C-C-C-C
      if (new Set(slice).size < 2) continue;

      // Skip phrases that are written as intentional repeats inside the matched song
      if (matchedEntry) {
        const ivs: number[] = [];
        for (let k = 1; k < slice.length; k++) {
          ivs.push(slice[k] - slice[k - 1]);
        }
        if (matchedEntry.nativeRepeatedSignatures.has(ivs.join(','))) {
          continue;
        }
      }

      const key = slice.join(',');
      const prev = phraseCounts.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        phraseCounts.set(key, { midis: slice, count: 1 });
      }
    }
  }

  const repeated = [...phraseCounts.values()]
    .filter((entry) => entry.count >= 2)
    .sort((a, b) => b.count - a.count || b.midis.length - a.midis.length)[0];

  if (repeated) {
    const label = repeated.midis.map(midiToNoteName).join(' → ');
    spots.push({
      id: `repeat-${repeated.midis.join('-')}`,
      kind: 'repeated-phrase',
      notesLabel: label,
      detail: `Repeated ${repeated.count}× during practice`,
      suggestion: `You worked on ${label} ${repeated.count} times — slow down to 70% tempo and loop those ${repeated.midis.length} notes smoothly 3× in a row.`,
    });
  }

  // 2. Hesitation / wide-jump pause detector
  const iois: number[] = [];
  for (let i = 1; i < events.length; i++) {
    const dt = events[i].timestampMs - events[i - 1].timestampMs;
    if (dt >= 80 && dt <= 6000) {
      iois.push(dt);
    }
  }
  if (iois.length >= 4) {
    const sorted = [...iois].sort((a, b) => a - b);
    const medianIoi = sorted[Math.floor(sorted.length / 2)];
    let worstJump: { from: number; to: number; dt: number; semitones: number } | null = null;

    for (let i = 1; i < events.length; i++) {
      const dt = events[i].timestampMs - events[i - 1].timestampMs;
      const semitones = Math.abs(events[i].midi - events[i - 1].midi);
      if (dt >= Math.max(950, medianIoi * 2.15) && dt <= 5500 && semitones >= 3) {
        if (!worstJump || dt > worstJump.dt) {
          worstJump = {
            from: events[i - 1].midi,
            to: events[i].midi,
            dt,
            semitones,
          };
        }
      }
    }

    if (worstJump) {
      const fromName = midiToNoteName(worstJump.from);
      const toName = midiToNoteName(worstJump.to);
      spots.push({
        id: `jump-${worstJump.from}-${worstJump.to}`,
        kind: 'hesitation-jump',
        notesLabel: `${fromName} → ${toName}`,
        detail: `${(worstJump.dt / 1000).toFixed(1)}s pause across ${worstJump.semitones} semitones`,
        suggestion: `Pause spotted before jumping ${fromName} → ${toName}. Practice moving your hand silently between those two keys 5× before connecting the phrase.`,
      });
    }
  }

  return spots;
}

/**
 * Produces a complete real-time Practice Coach analysis from a sequence of played notes.
 */
export function analyzePracticeNotes(events: PlayedNoteEvent[]): PracticeCoachAnalysis {
  const midis = events.map((e) => e.midi);
  const durationSec =
    events.length >= 2
      ? Math.max(1, Math.round((events[events.length - 1].timestampMs - events[0].timestampMs) / 1000))
      : 0;

  const matches = matchPlayedMelody(midis);
  const topMatch = matches[0] ?? null;

  // Prefer the matched melody's transposed key when confident so key & melody guidance never contradict
  const detectedKey: DetectedKeyResult | null =
    topMatch && topMatch.confidence >= 65
      ? {
          keyName: topMatch.playerKeyName,
          confidence: topMatch.confidence,
          isEstimate: false,
        }
      : detectMusicalKey(midis);

  const troubleSpots = detectTroubleSpots(events, topMatch?.fingerprint.id);

  // Estimate playing tempo from median inter-onset interval
  let estimatedBpm: number | null = null;
  if (events.length >= 4) {
    const iois: number[] = [];
    for (let i = 1; i < events.length; i++) {
      const dt = events[i].timestampMs - events[i - 1].timestampMs;
      if (dt >= 180 && dt <= 1600) iois.push(dt);
    }
    if (iois.length >= 3) {
      const sorted = [...iois].sort((a, b) => a - b);
      const med = sorted[Math.floor(sorted.length / 2)];
      estimatedBpm = Math.max(40, Math.min(180, Math.round(60_000 / med)));
    }
  }

  // Keep coachingBullets concise & non-duplicative (PracticeCoachCard already shows the match + next notes banner)
  const coachingBullets: string[] = [];
  if (topMatch) {
    coachingBullets.push(topMatch.fingerprint.practiceTip);
  } else if (detectedKey) {
    coachingBullets.push(
      `Exploring around ${detectedKey.keyName} — try playing a slow 5-finger warmup in ${detectedKey.keyName} to lock in finger positions.`
    );
  }

  for (const spot of troubleSpots) {
    coachingBullets.push(spot.suggestion);
  }

  if (coachingBullets.length === 0 && events.length > 0) {
    coachingBullets.push(
      'Keep playing a few more notes (6+ melody notes) so Melody Finder can recognize the tune and suggest next steps.'
    );
  }

  const recentNotesText = midis.slice(-12).map(midiToNoteName).join(' · ');

  return {
    noteCount: events.length,
    durationSec,
    detectedKey,
    topMatch,
    runnerUpMatches: matches.slice(1),
    troubleSpots,
    estimatedBpm,
    coachingBullets,
    recentNotesText,
  };
}

/**
 * Converts a live PracticeCoachAnalysis into a structured PracticeAssignment for Lessons Studio.
 */
export function buildAssignmentFromCoach(
  analysis: PracticeCoachAnalysis,
  studentId: string
): PracticeAssignment {
  const id = `coach-${Date.now()}`;
  const pieceTitle = analysis.topMatch
    ? analysis.topMatch.fingerprint.title
    : analysis.detectedKey
    ? `Ear Practice in ${analysis.detectedKey.keyName}`
    : 'Piano Practice Session';

  const sectionLabel =
    analysis.troubleSpots[0]?.notesLabel
      ? `Focus: ${analysis.troubleSpots[0].notesLabel}`
      : analysis.topMatch?.nextNotesInPlayerKey.length
      ? `Continue: ${analysis.topMatch.nextNotesInPlayerKey.join('–')}`
      : 'Melody Exploration';

  const coachingNotes = [
    ...(analysis.topMatch?.nextNotesInPlayerKey.length
      ? [
          `Next notes in ${analysis.topMatch.playerKeyName}: ${analysis.topMatch.nextNotesInPlayerKey.join(' → ')} (${analysis.topMatch.fingerprint.fingerHint}).`,
        ]
      : []),
    ...analysis.coachingBullets,
  ].slice(0, 4);

  const checklist = [
    ...(analysis.topMatch?.nextNotesInPlayerKey.length
      ? [
          {
            id: `${id}-c1`,
            text: `Connect next notes cleanly: ${analysis.topMatch.nextNotesInPlayerKey.join(' → ')}`,
            done: false,
          },
        ]
      : []),
    ...(analysis.troubleSpots[0]
      ? [
          {
            id: `${id}-c2`,
            text: `Loop ${analysis.troubleSpots[0].notesLabel} slowly 3 times without pausing`,
            done: false,
          },
        ]
      : []),
    {
      id: `${id}-c3`,
      text: 'Play the full phrase once slowly with steady rhythm',
      done: false,
    },
  ];

  return {
    id,
    studentId,
    pieceTitle,
    sectionLabel,
    coachingNotes,
    targetTempoPct: 75,
    songId: analysis.topMatch?.fingerprint.songId,
    checklist,
    createdAt: new Date().toISOString(),
  };
}
