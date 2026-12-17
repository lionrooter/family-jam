import { describe, expect, it } from 'vitest';
import { SONGS } from '../../src/data/songs';
import { CHORD_LIBRARY } from '../../src/data/chords';
import {
  applyCooperativeHit,
  applyCooperativePass,
  buildLearnSteps,
  createInitialScore,
  evaluateNoteHit,
  filterNotesByDifficulty,
} from '../../src/engine/scoring';

describe('Songbook integrity & chord library', () => {
  it('includes at least 8 curated songs with valid charts, fingerings, chords, lyrics, and sections', () => {
    expect(SONGS.length).toBeGreaterThanOrEqual(8);

    const seenIds = new Set<string>();
    for (const song of SONGS) {
      expect(seenIds.has(song.id)).toBe(false);
      seenIds.add(song.id);

      expect(song.bpm).toBeGreaterThanOrEqual(60);
      expect(song.bpm).toBeLessThanOrEqual(160);
      expect(song.durationBeats).toBeGreaterThanOrEqual(16);
      expect(song.notes.length).toBeGreaterThanOrEqual(12);
      expect(song.chords.length).toBeGreaterThanOrEqual(4);
      expect(song.lyrics.length).toBeGreaterThanOrEqual(2);
      expect(song.sections.length).toBeGreaterThanOrEqual(2);

      for (const note of song.notes) {
        expect(note.midi).toBeGreaterThanOrEqual(48); // C3
        expect(note.midi).toBeLessThanOrEqual(84); // C6
        expect(note.finger).toBeGreaterThanOrEqual(1);
        expect(note.finger).toBeLessThanOrEqual(5);
        expect(note.startBeat).toBeGreaterThanOrEqual(0);
        expect(note.startBeat).toBeLessThan(song.durationBeats);
        expect(note.durationBeats).toBeGreaterThan(0);
      }

      for (const chord of song.chords) {
        expect(CHORD_LIBRARY[chord.symbol], `Missing chord ${chord.symbol} in ${song.id}`).toBeDefined();
        expect(CHORD_LIBRARY[chord.symbol].guitar.frets).toHaveLength(6);
        expect(CHORD_LIBRARY[chord.symbol].ukulele.frets).toHaveLength(4);
        expect(chord.strumPattern.length).toBeGreaterThan(0);
      }

      for (const section of song.sections) {
        expect(section.startBeat).toBeGreaterThanOrEqual(0);
        expect(section.endBeat).toBeGreaterThan(section.startBeat);
        expect(section.endBeat).toBeLessThanOrEqual(song.durationBeats);
      }
    }
  });
});

describe('Cooperative no-fail scoring & learn step grouping', () => {
  const sampleSong = SONGS[0];

  it('filters notes progressively by difficulty', () => {
    const easy = filterNotesByDifficulty(sampleSong.notes, 'easy');
    const standard = filterNotesByDifficulty(sampleSong.notes, 'standard');
    const full = filterNotesByDifficulty(sampleSong.notes, 'full');
    expect(easy.length).toBeGreaterThan(0);
    expect(standard.length).toBeGreaterThanOrEqual(easy.length);
    expect(full.length).toBeGreaterThanOrEqual(standard.length);
  });

  it('evaluates hit timing windows accurately and never deducts points on misses', () => {
    const matched = new Set<string>();
    const firstNote = sampleSong.notes[0];

    const perfectHit = evaluateNoteHit(
      firstNote.midi,
      firstNote.startBeat + 0.02,
      sampleSong.bpm,
      1,
      sampleSong.notes,
      matched,
      'standard'
    );
    expect(perfectHit).not.toBeNull();
    expect(perfectHit!.rating).toBe('perfect');

    let state = createInitialScore();
    state = applyCooperativeHit(state, 'perfect');
    const pointsAfterHit = state.points;
    expect(pointsAfterHit).toBeGreaterThan(0);
    expect(state.streak).toBe(1);

    // Passing missed notes resets streak gently but NEVER subtracts points or drops harmony below 45%
    for (let i = 0; i < 10; i++) {
      state = applyCooperativePass(state);
    }
    expect(state.points).toBe(pointsAfterHit);
    expect(state.streak).toBe(0);
    expect(state.harmonyPercent).toBeGreaterThanOrEqual(45);
    expect(state.harmonyPercent).toBeLessThanOrEqual(100);
  });

  it('groups simultaneous notes into single Wait-for-Note Learn steps', () => {
    const steps = buildLearnSteps([
      { id: 'a', midi: 60, startBeat: 0, durationBeats: 1, hand: 'right', finger: 1 },
      { id: 'b', midi: 48, startBeat: 0, durationBeats: 2, hand: 'left', finger: 5 },
      { id: 'c', midi: 64, startBeat: 1, durationBeats: 1, hand: 'right', finger: 3 },
    ]);
    expect(steps).toHaveLength(2);
    expect(steps[0].notes).toHaveLength(2);
    expect(steps[1].notes).toHaveLength(1);
  });
});
