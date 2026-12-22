import { describe, expect, it } from 'vitest';
import { noteNameToMidi } from '../../src/audio/pitchEngine';
import { CHORD_LIBRARY } from '../../src/data/chords';
import { SONGS } from '../../src/data/songs';
import { buildChimeInGuide, getDifficultyPatternForSong, transposeChordSymbol } from '../../src/engine/chimeInAdvisor';
import { analyzePracticeNotes, matchPlayedMelody } from '../../src/engine/melodyCoach';
import { filterNotesByDifficulty } from '../../src/engine/scoring';
import { validateCommand, validateSharedState } from '../../src/sync/roomSync';

const orbit = SONGS.find(song => song.id === 'starlight-orbit')!;
const options = { keyName: 'A Minor', instrument: 'ukulele', bpm: 68, difficulty: 'easy' } as const;

describe('Chime In', () => {
  it('transposes sounding roots while preserving chord quality', () => {
    expect(transposeChordSymbol('Am', 4)).toBe('C#m');
    expect(transposeChordSymbol('D', 2)).toBe('E');
    expect(transposeChordSymbol('A7', 2)).toBe('B7');
    expect(transposeChordSymbol('Em7', 0)).toBe('Em7');
  });

  it('covers every song from start to finish with known chords', () => {
    for (const song of SONGS) {
      let beat = 0;
      for (const chord of song.chords) {
        expect(Object.hasOwn(CHORD_LIBRARY, chord.symbol), song.id).toBe(true);
        expect(chord.startBeat, song.id).toBe(beat);
        expect(chord.durationBeats).toBeGreaterThan(0);
        beat += chord.durationBeats;
      }
      expect(beat, song.id).toBe(song.durationBeats);
    }
  });

  it('leaves space for a slow A minor piano and gives a brighter upbeat C major groove', () => {
    expect(buildChimeInGuide(options)).toMatchObject({
      feelId: 'slow-cinematic', feelLabel: 'Slow Cinematic',
      recommendedChords: ['Am', 'F', 'C', 'G'], beatPattern: ['STRUM', 'rest', 'rest'],
    });
    expect(buildChimeInGuide({ ...options, keyName: 'C Major', bpm: 132 })).toMatchObject({
      feelId: 'upbeat', feelLabel: 'Upbeat Jam', recommendedChords: ['C', 'G', 'Am', 'F'],
    });
    expect(buildChimeInGuide({ ...options, bpm: 92, difficulty: 'standard' })).toMatchObject({
      feelId: 'steady-groove', beatPattern: ['G', 'C', 'E', 'A'],
    });
  });

  it('sounds the correct tonic in every key with four real, distinct, playable shapes', () => {
    for (const root of ['C','C#','Db','D','Eb','E','F','F#','Gb','G','Ab','A','Bb','B']) {
      for (const mode of ['Major', 'Minor']) {
        const guide = buildChimeInGuide({ ...options, keyName: root + ' ' + mode });
        expect(new Set(guide.recommendedChords).size).toBe(4);
        for (const chord of guide.recommendedChords) expect(Object.hasOwn(CHORD_LIBRARY, chord)).toBe(true);
        const tonic = CHORD_LIBRARY[guide.recommendedChords[0]];
        expect((tonic.bassMidi + guide.transposeSemitones) % 12).toBe(noteNameToMidi(root + '4') % 12);
        expect(tonic.symbol.endsWith('m')).toBe(mode === 'Minor');
        if (root.length > 1) expect(guide.transpositionNote).toContain('Capo');
      }
    }
  });

  it('gives every part three different patterns in the chart meter', () => {
    for (const song of [orbit, SONGS[0]]) {
      for (const instrument of ['ukulele','guitar','piano','vocals'] as const) {
        const patterns = (['easy','standard','full'] as const).map(level =>
          getDifficultyPatternForSong(song, instrument, level).beatPattern);
        expect(new Set(patterns.map(p => p.join())).size).toBe(3);
        for (const p of patterns) expect(p).toHaveLength(song.timeSignature[0]);
      }
    }
  });

  it('checks Em7 frets against standard open string tuning', () => {
    const { guitar, ukulele, bassMidi } = CHORD_LIBRARY.Em7;
    expect(bassMidi).toBe(40);
    expect(guitar.fingers).toEqual([0,1,2,0,3,0]);
    expect(ukulele.fingers).toEqual([0,1,0,2]);
    expect(guitar.midiVoicing).toEqual([40,47,52,55,62,64]);
    expect(ukulele.midiVoicing).toEqual([67,62,64,71]);
    expect(guitar.frets.map((f,i) => f + [40,45,50,55,59,64][i])).toEqual(guitar.midiVoicing);
    expect(ukulele.frets.map((f,i) => f + [67,60,64,69][i])).toEqual(ukulele.midiVoicing);
  });

  it('covers the entire waltz with two complete progressions and progressive piano parts', () => {
    expect(orbit).toMatchObject({ bpm: 68, keySignature: 'A Minor', timeSignature: [3,4], level: 'beginner', durationBeats: 48 });
    expect(orbit.chords.map(c => c.symbol)).toEqual(['F','G','Am','Em7','F','G','Am','Em7']);
    orbit.chords.forEach((c,i) => {
      expect(c).toMatchObject({ startBeat: i * 6, durationBeats: 6 });
      expect(CHORD_LIBRARY[c.symbol]).toBeDefined();
    });
    expect(orbit.sections.map(s => [s.startBeat, s.endBeat])).toEqual([[0,24],[24,48]]);
    expect(new Set(orbit.notes.map(n => n.id)).size).toBe(orbit.notes.length);
    for (const n of orbit.notes) expect(n.startBeat + n.durationBeats).toBeLessThanOrEqual(48);
    const easy = filterNotesByDifficulty(orbit.notes, 'easy');
    expect(easy.every(n => n.hand === 'right')).toBe(true);
    const melody = easy.slice(0,16).map(n => n.midi);
    expect(melody).toEqual([69,76,69,76,71,76,71,76,72,76,72,76,74,76,72,71]);
    expect(matchPlayedMelody(melody)[0].fingerprint.songId).toBe(orbit.id);
    const standard = filterNotesByDifficulty(orbit.notes, 'standard');
    expect(standard.filter(n => n.hand === 'left').map(n => n.midi)).toEqual([53,55,57,52,53,55,57,52]);
    expect(standard.length).toBeLessThan(orbit.notes.length);
  });

  it('recognizes the shortened live phrase as A minor', () => {
    const analysis = analyzePracticeNotes([69,76,69,76,71,76,72,76,74,76].map((midi,i) =>
      ({ midi, source: 'midi', timestampMs: i * 880 })));
    expect(analysis.detectedKey?.keyName).toBe('A Minor');
  });

  it('accepts only known highlights and strips malformed live summaries', () => {
    const packet = { mode: 'jam', songId: orbit.id, tempoMultiplier: 1, isPlaying: false };
    const liveJam = { detectedKey: 'A Minor', estimatedBpm: 68, matchedSongTitle: orbit.title,
      matchedSongId: orbit.id, recentNotesText: 'A4 · E5', highlightedChord: 'Em7' };
    expect(validateSharedState({ ...packet, liveJam })?.liveJam).toEqual(liveJam);
    expect(validateSharedState({ ...packet, liveJam: { detectedKey: 'unknown', estimatedBpm: Infinity,
      matchedSongId: {}, matchedSongTitle: 'unknown', highlightedChord: 'constructor', recentNotesText: 'X'.repeat(200) } })?.liveJam)
      .toEqual({ detectedKey: null, estimatedBpm: null, matchedSongTitle: null, matchedSongId: null,
        recentNotesText: '', highlightedChord: null });
    for (const chord of ['Am', null, 'Em7']) {
      const command = { action: 'highlightChord', chord };
      expect(validateCommand(command)).toEqual(command);
    }
    for (const chord of ['constructor', 'X', 4, {}]) expect(validateCommand({ action: 'highlightChord', chord })).toBeNull();
  });
});
