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
  it('recognizes Ode to Joy transposed to D Major, reports D Major key, and predicts next notes in D Major', () => {
    // Ode to Joy transposed +2 semitones: F#4 F#4 G4 A4 A4 G4 F#4 E4
    const played = toMidis(['F#4', 'F#4', 'G4', 'A4', 'A4', 'G4', 'F#4', 'E4']);
    const matches = matchPlayedMelody(played);
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0].fingerprint.id).toBe('ode-to-joy');
    expect(matches[0].transpositionSemitones).toBe(2);
    expect(matches[0].playerKeyName).toBe('D Major');
    expect(matches[0].nextNotesInPlayerKey.slice(0, 4)).toEqual(['D4', 'D4', 'E4', 'F#4']);

    const events: PlayedNoteEvent[] = played.map((midi, i) => ({
      midi,
      timestampMs: 1000 + i * 350,
      source: 'midi',
    }));
    const analysis = analyzePracticeNotes(events);
    expect(analysis.detectedKey?.keyName).toBe('D Major');
    expect(analysis.detectedKey?.isEstimate).toBe(false);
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

  it('rejects false positives on 5 identical notes and short 5-note scalar warmups', () => {
    // 5 identical C4s should NOT falsely match Jingle Bells
    expect(matchPlayedMelody(toMidis(['C4', 'C4', 'C4', 'C4', 'C4']))).toEqual([]);
    // 5-note ascending C-D-E-F-G scale should NOT falsely match Minuet in C
    expect(matchPlayedMelody(toMidis(['C4', 'D4', 'E4', 'F4', 'G4']))).toEqual([]);
  });

  it('handles 5-note input safely and matches across an octave jump', () => {
    // Exactly 5 notes does not crash
    const five = matchPlayedMelody(toMidis(['E5', 'D#5', 'E5', 'D#5', 'E5']));
    expect(Array.isArray(five)).toBe(true);

    // Ode to Joy with a mid-phrase octave jump up on the last two notes
    const octaveJump = toMidis(['E4', 'E4', 'F4', 'G4', 'G4', 'F4', 'E5', 'D5', 'C5']);
    const matches = matchPlayedMelody(octaveJump);
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0].fingerprint.id).toBe('ode-to-joy');
  });

  it('detects musical key for major and minor passages', () => {
    const cMaj = detectMusicalKey(toMidis(['C4', 'E4', 'G4', 'C5', 'F4', 'A4', 'G4', 'D4', 'B3', 'C4']));
    expect(cMaj).not.toBeNull();
    expect(cMaj!.keyName).toBe('C Major');

    const aMin = detectMusicalKey(toMidis(['A4', 'C5', 'E5', 'A4', 'D5', 'F5', 'E5', 'B4', 'A4']));
    expect(aMin).not.toBeNull();
    expect(aMin!.keyName).toBe('A Minor');
  });

  it('detects repeated trouble-spot phrases and wide hesitation jumps, while ignoring native song repeats', () => {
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

    // When playing "When the Saints" (which intentionally repeats C-E-F-G 3x), do not flag as trouble spot
    const saintsNotes = toMidis(['C4', 'E4', 'F4', 'G4', 'C4', 'E4', 'F4', 'G4', 'C4', 'E4', 'F4', 'G4']);
    const saintsEvents: PlayedNoteEvent[] = saintsNotes.map((midi, i) => ({
      midi,
      timestampMs: base + i * 320,
      source: 'midi',
    }));
    const saintsSpots = detectTroubleSpots(saintsEvents, 'when-the-saints');
    expect(saintsSpots.some((s) => s.kind === 'repeated-phrase')).toBe(false);

    const analysis = analyzePracticeNotes(events);
    const assignment = buildAssignmentFromCoach(analysis, 'student-1');
    expect(assignment.studentId).toBe('student-1');
    expect(assignment.coachingNotes.length).toBeGreaterThan(0);
    expect(assignment.checklist.length).toBeGreaterThan(0);
  });
});

describe('AutoRecordStateMachine (Sound-Triggered Piano Capture)', () => {
  it('ignores single-pitch hum and non-physical sources, triggering only on mic/midi notes with >=2 pitches', () => {
    const sm = new AutoRecordStateMachine({
      minNotesToTrigger: 3,
      triggerWindowMs: 4000,
      silenceTimeoutMs: 20_000,
    });
    expect(sm.getState()).toBe('disarmed');
    expect(sm.onMusicalNote(60, 1000, 'mic').type).toBe('none');

    sm.arm();
    expect(sm.getState()).toBe('armed');

    // Touch / keyboard notes should NOT trigger ambient mic auto-recording by default
    expect(sm.onMusicalNote(60, 1000, 'touch').type).toBe('none');
    expect(sm.onMusicalNote(64, 1200, 'touch').type).toBe('none');
    expect(sm.onMusicalNote(67, 1400, 'keyboard').type).toBe('none');
    expect(sm.getState()).toBe('armed');

    // Same repeated pitch (hum/beep) should NOT trigger
    expect(sm.onMusicalNote(60, 2000, 'mic').type).toBe('none');
    expect(sm.onMusicalNote(60, 2500, 'mic').type).toBe('none');
    expect(sm.onMusicalNote(60, 3000, 'mic').type).toBe('none');
    expect(sm.getState()).toBe('armed');

    // Distinct melody note completes trigger!
    const act = sm.onMusicalNote(64, 3400, 'mic');
    expect(act.type).toBe('start-recording');
    expect(sm.getState()).toBe('recording');
  });

  it('drops stale trigger notes outside triggerWindowMs', () => {
    const sm = new AutoRecordStateMachine({
      minNotesToTrigger: 3,
      triggerWindowMs: 4000,
      silenceTimeoutMs: 20_000,
    });
    sm.arm();
    expect(sm.onMusicalNote(60, 1000, 'midi').type).toBe('none');
    expect(sm.onMusicalNote(64, 1500, 'midi').type).toBe('none');
    // 6 seconds later: earlier 2 notes expired, so a 3rd note alone must NOT trigger
    expect(sm.onMusicalNote(67, 7500, 'midi').type).toBe('none');
    expect(sm.getState()).toBe('armed');
  });

  it('auto-stops after silence timeout and immediately re-arms for next session', () => {
    const sm = new AutoRecordStateMachine({
      minNotesToTrigger: 3,
      triggerWindowMs: 4000,
      silenceTimeoutMs: 20_000,
    });
    sm.arm();
    sm.onMusicalNote(60, 1000, 'mic');
    sm.onMusicalNote(62, 1300, 'mic');
    const start = sm.onMusicalNote(64, 1600, 'mic');
    expect(start.type).toBe('start-recording');

    // Activity at 10s resets silence timer
    expect(sm.onMusicalNote(67, 10_000, 'mic').type).toBe('none');
    expect(sm.onTick(25_000).type).toBe('none');
    expect(sm.getSilenceCountdownSec(25_000)).toBe(5);

    // At 30.1s (20.1s after last note), auto-stops and returns to armed
    const stop = sm.onTick(30_100);
    expect(stop.type).toBe('stop-recording');
    expect(sm.getState()).toBe('armed');
  });

  it('disarms cleanly while recording and reports stop-recording reason disarmed', () => {
    const sm = new AutoRecordStateMachine({
      minNotesToTrigger: 3,
      triggerWindowMs: 4000,
      silenceTimeoutMs: 20_000,
    });
    sm.arm();
    sm.onMusicalNote(60, 1000, 'midi');
    sm.onMusicalNote(64, 1200, 'midi');
    expect(sm.onMusicalNote(67, 1400, 'midi').type).toBe('start-recording');
    expect(sm.getState()).toBe('recording');

    const disarmAction = sm.disarm();
    expect(disarmAction).toEqual({ type: 'stop-recording', reason: 'disarmed' });
    expect(sm.getState()).toBe('disarmed');
    // Disarming again while already disarmed is a no-op
    expect(sm.disarm().type).toBe('none');
  });
});
