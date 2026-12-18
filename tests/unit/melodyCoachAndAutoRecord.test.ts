import { describe, expect, it } from 'vitest';
import {
  analyzePracticeNotes,
  buildAssignmentFromCoach,
  detectMusicalKey,
  detectTroubleSpots,
  matchPlayedMelody,
  type PlayedNoteEvent,
} from '../../src/engine/melodyCoach';
import { noteNameToMidi } from '../../src/audio/pitchEngine';
import { AutoRecordStateMachine } from '../../src/audio/autoRecordEngine';

function toMidis(notes: string[]): number[] {
  return notes.map(noteNameToMidi);
}

describe('Live Melody Finder & Key-Invariant Subsequence Matcher', () => {
  it('recognizes Ode to Joy transposed to D Major and predicts next notes in D Major', () => {
    // Ode to Joy transposed +2 semitones: F#4 F#4 G4 A4 A4 G4 F#4 E4
    const played = toMidis(['F#4', 'F#4', 'G4', 'A4', 'A4', 'G4', 'F#4', 'E4']);
    const matches = matchPlayedMelody(played);
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0].fingerprint.id).toBe('ode-to-joy');
    expect(matches[0].transpositionSemitones).toBe(2);
    expect(matches[0].nextNotesInPlayerKey.slice(0, 4)).toEqual(['D4', 'D4', 'E4', 'F#4']);
  });

  it('recognizes Für Elise opening motif cleanly', () => {
    const played = toMidis(['E5', 'D#5', 'E5', 'D#5', 'E5', 'B4', 'D5', 'C5', 'A4']);
    const matches = matchPlayedMelody(played);
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0].fingerprint.id).toBe('fur-elise');
    expect(matches[0].confidence).toBeGreaterThanOrEqual(75);
  });

  it('recognizes Twinkle Star played an octave lower and tolerates a hunting mistake', () => {
    // C3 C3 G3 G3 A3 A3 G3 (with a brief wrong F#3 fumble)
    const played = toMidis(['C3', 'C3', 'G3', 'G3', 'F#3', 'A3', 'A3', 'G3', 'F3', 'F3', 'E3']);
    const matches = matchPlayedMelody(played);
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0].fingerprint.id).toBe('twinkle-little-star');
  });

  it('detects musical key for major and minor passages', () => {
    const cMaj = detectMusicalKey(toMidis(['C4', 'E4', 'G4', 'C5', 'F4', 'A4', 'G4', 'D4', 'B3', 'C4']));
    expect(cMaj).not.toBeNull();
    expect(cMaj!.keyName).toBe('C Major');

    const aMin = detectMusicalKey(toMidis(['A4', 'C5', 'E5', 'A4', 'D5', 'F5', 'E5', 'B4', 'A4']));
    expect(aMin).not.toBeNull();
    expect(aMin!.keyName).toBe('A Minor');
  });

  it('detects repeated trouble-spot phrases and wide hesitation jumps', () => {
    const base = 10_000;
    const events: PlayedNoteEvent[] = [
      // Repeat E4-F4-G4-E4 twice cleanly at 350ms steps
      { midi: 64, timestampMs: base + 0, source: 'midi' },
      { midi: 65, timestampMs: base + 350, source: 'midi' },
      { midi: 67, timestampMs: base + 700, source: 'midi' },
      { midi: 64, timestampMs: base + 1050, source: 'midi' },
      { midi: 64, timestampMs: base + 1400, source: 'midi' },
      { midi: 65, timestampMs: base + 1750, source: 'midi' },
      { midi: 67, timestampMs: base + 2100, source: 'midi' },
      { midi: 64, timestampMs: base + 2450, source: 'midi' },
      // Hesitate 1.8s before jumping E4 -> C5 (8 semitones)
      { midi: 72, timestampMs: base + 4250, source: 'midi' },
    ];

    const spots = detectTroubleSpots(events);
    expect(spots.some((s) => s.kind === 'repeated-phrase')).toBe(true);
    expect(spots.some((s) => s.kind === 'hesitation-jump')).toBe(true);

    const analysis = analyzePracticeNotes(events);
    const assignment = buildAssignmentFromCoach(analysis, 'student-1');
    expect(assignment.studentId).toBe('student-1');
    expect(assignment.coachingNotes.length).toBeGreaterThan(0);
    expect(assignment.checklist.length).toBeGreaterThan(0);
  });
});

describe('AutoRecordStateMachine (Sound-Triggered Piano Capture)', () => {
  it('ignores single-pitch hum and triggers only after 3+ musical notes with >=2 pitches', () => {
    const sm = new AutoRecordStateMachine({
      minNotesToTrigger: 3,
      triggerWindowMs: 4000,
      silenceTimeoutMs: 20_000,
    });
    expect(sm.getState()).toBe('disarmed');
    expect(sm.onMusicalNote(60, 1000).type).toBe('none');

    sm.arm();
    expect(sm.getState()).toBe('armed');

    // Same repeated pitch (hum/beep) should NOT trigger
    expect(sm.onMusicalNote(60, 1000).type).toBe('none');
    expect(sm.onMusicalNote(60, 1500).type).toBe('none');
    expect(sm.onMusicalNote(60, 2000).type).toBe('none');
    expect(sm.getState()).toBe('armed');

    // Distinct melody note completes trigger!
    const act = sm.onMusicalNote(64, 2400);
    expect(act.type).toBe('start-recording');
    expect(sm.getState()).toBe('recording');
  });

  it('auto-stops after silence timeout and immediately re-arms for next session', () => {
    const sm = new AutoRecordStateMachine({
      minNotesToTrigger: 3,
      triggerWindowMs: 4000,
      silenceTimeoutMs: 20_000,
    });
    sm.arm();
    sm.onMusicalNote(60, 1000);
    sm.onMusicalNote(62, 1300);
    const start = sm.onMusicalNote(64, 1600);
    expect(start.type).toBe('start-recording');

    // Activity at 10s resets silence timer
    expect(sm.onMusicalNote(67, 10_000).type).toBe('none');
    expect(sm.onTick(25_000).type).toBe('none');
    expect(sm.getSilenceCountdownSec(25_000)).toBe(5);

    // At 30.1s (20.1s after last note), auto-stops and returns to armed
    const stop = sm.onTick(30_100);
    expect(stop.type).toBe('stop-recording');
    expect(sm.getState()).toBe('armed');
  });
});
