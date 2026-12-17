import type { Difficulty, HitRating, NoteEvent } from '../types/music';

const DIFFICULTY_RANK: Record<Difficulty, number> = {
  easy: 0,
  standard: 1,
  full: 2,
};

export interface CooperativeScoreState {
  points: number;
  streak: number;
  bestStreak: number;
  hits: number;
  perfectHits: number;
  greatHits: number;
  goodHits: number;
  totalEncountered: number;
  harmonyPercent: number;
  encouragement: string;
}

export function createInitialScore(): CooperativeScoreState {
  return {
    points: 0,
    streak: 0,
    bestStreak: 0,
    hits: 0,
    perfectHits: 0,
    greatHits: 0,
    goodHits: 0,
    totalEncountered: 0,
    harmonyPercent: 100,
    encouragement: 'Ready to jam together!',
  };
}

export function filterNotesByDifficulty(notes: NoteEvent[], difficulty: Difficulty): NoteEvent[] {
  const rank = DIFFICULTY_RANK[difficulty];
  return notes.filter((note) => DIFFICULTY_RANK[note.minDifficulty ?? 'easy'] <= rank);
}

export function getGoodWindowMs(difficulty: Difficulty): number {
  const scale = difficulty === 'easy' ? 1.25 : difficulty === 'standard' ? 1.05 : 0.9;
  return 320 * scale;
}

export function getMissThresholdBeats(
  bpm: number,
  tempoMultiplier: number,
  difficulty: Difficulty
): number {
  const effectiveBpm = Math.max(30, bpm * tempoMultiplier);
  const msPerBeat = 60_000 / effectiveBpm;
  return getGoodWindowMs(difficulty) / msPerBeat + 0.08;
}

/**
 * Evaluates a played MIDI note against upcoming/active chart notes.
 * Cooperative no-fail design: never penalizes extra exploration notes or eliminates players.
 */
export function evaluateNoteHit(
  playedMidi: number,
  currentBeat: number,
  bpm: number,
  tempoMultiplier: number,
  notes: NoteEvent[],
  matchedIds: Set<string>,
  difficulty: Difficulty,
  passedIds?: Set<string>
): { note: NoteEvent; rating: HitRating; deltaMs: number } | null {
  const effectiveBpm = Math.max(30, bpm * tempoMultiplier);
  const msPerBeat = 60_000 / effectiveBpm;

  // Forgiving windows on easy mode so beginners feel rewarded immediately.
  const scale = difficulty === 'easy' ? 1.25 : difficulty === 'standard' ? 1.05 : 0.9;
  const perfectWindow = 95 * scale;
  const greatWindow = 185 * scale;
  const goodWindow = getGoodWindowMs(difficulty);

  let bestMatch: { note: NoteEvent; absDeltaMs: number; deltaMs: number } | null = null;

  for (const note of notes) {
    if (matchedIds.has(note.id) || passedIds?.has(note.id)) continue;
    if (note.midi !== playedMidi) continue;

    const deltaMs = (currentBeat - note.startBeat) * msPerBeat;
    const absDeltaMs = Math.abs(deltaMs);
    if (absDeltaMs > goodWindow) continue;

    if (!bestMatch || absDeltaMs < bestMatch.absDeltaMs) {
      bestMatch = { note, absDeltaMs, deltaMs };
    }
  }

  if (!bestMatch) return null;

  const rating: HitRating =
    bestMatch.absDeltaMs <= perfectWindow
      ? 'perfect'
      : bestMatch.absDeltaMs <= greatWindow
      ? 'great'
      : 'good';

  return {
    note: bestMatch.note,
    rating,
    deltaMs: Math.round(bestMatch.deltaMs),
  };
}

export function applyCooperativeHit(
  state: CooperativeScoreState,
  rating: HitRating
): CooperativeScoreState {
  const basePoints = rating === 'perfect' ? 120 : rating === 'great' ? 90 : 60;
  const nextStreak = state.streak + 1;
  const streakBonus = Math.min(80, Math.floor(nextStreak / 4) * 15);
  const nextHits = state.hits + 1;
  const nextEncountered = Math.max(state.totalEncountered + 1, nextHits);

  // Cooperative harmony floor stays encouraging (minimum 45% once playing, trends smoothly toward 100%).
  const rawRatio = nextHits / Math.max(1, nextEncountered);
  const harmonyPercent = Math.round(Math.min(100, Math.max(45, 45 + rawRatio * 55)));

  const encouragement =
    nextStreak >= 12
      ? 'Unstoppable family groove!'
      : rating === 'perfect'
      ? 'Spot on! Rich harmony!'
      : rating === 'great'
      ? 'Awesome rhythm!'
      : 'Nice catch — keep flowing!';

  return {
    points: state.points + basePoints + streakBonus,
    streak: nextStreak,
    bestStreak: Math.max(state.bestStreak, nextStreak),
    hits: nextHits,
    perfectHits: state.perfectHits + (rating === 'perfect' ? 1 : 0),
    greatHits: state.greatHits + (rating === 'great' ? 1 : 0),
    goodHits: state.goodHits + (rating === 'good' ? 1 : 0),
    totalEncountered: nextEncountered,
    harmonyPercent,
    encouragement,
  };
}

/**
 * Cooperative pass-through for notes that scrolled past without being hit:
 * resets streak gently without subtracting points or ending the song.
 */
export function applyCooperativePass(state: CooperativeScoreState): CooperativeScoreState {
  const nextEncountered = state.totalEncountered + 1;
  const rawRatio = state.hits / Math.max(1, nextEncountered);
  const harmonyPercent = Math.round(Math.min(100, Math.max(45, 45 + rawRatio * 55)));

  return {
    ...state,
    streak: 0,
    totalEncountered: nextEncountered,
    harmonyPercent,
    encouragement: 'No worries — jump right back in on the next beat!',
  };
}

/**
 * Groups simultaneous notes (within 0.05 beats) for Wait-for-Note Learn mode.
 */
export interface LearnStep {
  beat: number;
  notes: NoteEvent[];
}

export function buildLearnSteps(notes: NoteEvent[]): LearnStep[] {
  const sorted = [...notes].sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi);
  const steps: LearnStep[] = [];
  for (const note of sorted) {
    const prev = steps[steps.length - 1];
    if (prev && Math.abs(prev.beat - note.startBeat) < 0.05) {
      prev.notes.push(note);
    } else {
      steps.push({ beat: note.startBeat, notes: [note] });
    }
  }
  return steps;
}
