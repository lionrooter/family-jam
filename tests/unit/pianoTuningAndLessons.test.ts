import { describe, expect, it } from 'vitest';
import {
  analyzePianoKeyCapture,
  estimateUnisonBeatDepth,
  evaluatePianoHealth,
  formatTechnicianReport,
  getRailsbackStretchCents,
  PIANO_CHECK_SWEEP,
} from '../../src/audio/pianoTuning';
import { midiToFrequency, midiToNoteName } from '../../src/audio/pitchEngine';
import {
  isValidLocalAnalyzerUrl,
  mergeAssignmentsUnique,
  parsePracticePlanJson,
} from '../../src/engine/practicePlan';
import type { PitchReading } from '../../src/types/music';

function makePianoFrames(
  midi: number,
  centsOffset: number,
  options: { beatAmp?: number; jitterCents?: number; count?: number } = {}
): PitchReading[] {
  const { beatAmp = 0, jitterCents = 0.2, count = 12 } = options;
  const frames: PitchReading[] = [];
  for (let i = 0; i < count; i++) {
    const decay = Math.exp(-i * 0.08);
    const beat = 1 + beatAmp * Math.sin(i * 1.45);
    const cents = centsOffset + (i % 2 === 0 ? jitterCents : -jitterCents);
    const freq = midiToFrequency(midi) * Math.pow(2, cents / 1200);
    frames.push({
      frequency: freq,
      midi: midi + cents / 100,
      nearestMidi: midi,
      noteName: midiToNoteName(midi),
      cents,
      clarity: 0.96,
      rms: Math.max(0.02, 0.45 * decay * beat),
      timestamp: 1000 + i * 50,
    });
  }
  return frames;
}

describe('Acoustic Piano Tuning Health Check DSP', () => {
  it('models Railsback stretch: slightly flat in bass, ~0 in middle, slightly sharp in treble', () => {
    expect(getRailsbackStretchCents(45)).toBeLessThan(-2); // A2
    expect(getRailsbackStretchCents(60)).toBe(0); // C4
    expect(getRailsbackStretchCents(69)).toBe(0); // A4
    expect(getRailsbackStretchCents(81)).toBeGreaterThan(3); // A5
  });

  it('classifies a healthy Railsback-stretched acoustic piano as in-tune', () => {
    const measurements = PIANO_CHECK_SWEEP.map((key) => {
      const stretch = getRailsbackStretchCents(key.midi);
      const frames = makePianoFrames(key.midi, stretch + 0.8, { beatAmp: 0.02, jitterCents: 0.3 });
      return analyzePianoKeyCapture(key.midi, frames, true)!;
    });

    const report = evaluatePianoHealth(measurements);
    expect(report.verdict).toBe('in-tune');
    expect(report.sourUnisonLabels).toEqual([]);
    expect(report.uniformPitchSag).toBe(false);
    expect(report.meanAbsErrorCents).toBeLessThan(3);
  });

  it('detects uniform pitch sag requiring a pitch raise + tuning', () => {
    const measurements = PIANO_CHECK_SWEEP.map((key) => {
      const stretch = getRailsbackStretchCents(key.midi);
      const frames = makePianoFrames(key.midi, stretch - 18.5, { beatAmp: 0.03, jitterCents: 0.4 });
      return analyzePianoKeyCapture(key.midi, frames, true)!;
    });

    const report = evaluatePianoHealth(measurements);
    expect(report.verdict).toBe('needs-tuning');
    expect(report.uniformPitchSag).toBe(true);
    expect(report.meanOffsetCents).toBeLessThan(-15);
    expect(report.headline.toLowerCase()).toContain('pitch');

    const text = formatTechnicianReport(report, true);
    expect(text).toContain('Acoustic Piano Tuning Health Check');
    expect(text).toContain('A4');
  });

  it('detects sour beating unisons even when average pitch is near 0 cents', () => {
    const cleanRms = Array.from({ length: 12 }, (_, i) => 0.5 * Math.exp(-i * 0.08));
    const beatingRms = Array.from(
      { length: 12 },
      (_, i) => 0.5 * Math.exp(-i * 0.08) * (1 + 0.45 * Math.sin(i * 1.5))
    );
    expect(estimateUnisonBeatDepth(cleanRms)).toBeLessThan(0.05);
    expect(estimateUnisonBeatDepth(beatingRms)).toBeGreaterThan(0.22);

    const sourA4 = analyzePianoKeyCapture(
      69,
      makePianoFrames(69, 0.5, { beatAmp: 0.45, jitterCents: 5.0 }),
      true
    )!;
    const sourC5 = analyzePianoKeyCapture(
      72,
      makePianoFrames(72, 1.0, { beatAmp: 0.42, jitterCents: 4.8 }),
      true
    )!;
    const cleanA2 = analyzePianoKeyCapture(45, makePianoFrames(45, -3.5), true)!;
    const cleanC3 = analyzePianoKeyCapture(48, makePianoFrames(48, -2.5), true)!;
    expect(sourA4.unisonStatus).toBe('sour');
    expect(sourA4.status).toBe('out-of-tune');

    // Single flat key must stay preliminary (never falsely trigger uniform pitch sag)
    const singleFlat = analyzePianoKeyCapture(60, makePianoFrames(60, -20), true)!;
    const singleReport = evaluatePianoHealth([singleFlat]);
    expect(singleReport.verdict).toBe('preliminary');
    expect(singleReport.uniformPitchSag).toBe(false);

    const report = evaluatePianoHealth([cleanA2, cleanC3, sourA4, sourC5]);
    expect(report.verdict).toBe('needs-tuning');
    expect(report.sourUnisonLabels).toEqual(['A4', 'C5']);
  });
});

describe('Lesson Practice Plan parser & local URL validation', () => {
  it('validates and sanitizes imported multi-student Practice Plan JSON', () => {
    const raw = JSON.stringify({
      version: 1,
      sessionDate: '2026-12-17',
      summary: 'Two back-to-back lessons focused on rhythm and legato phrasing.',
      students: [
        { id: 'student-1', label: 'Student 1' },
        { id: 'student-2', label: 'Student 2' },
      ],
      assignments: [
        {
          id: 'a1',
          studentId: 'student-1',
          pieceTitle: 'Minuet in C',
          sectionLabel: 'Bars 1–4 Left Hand',
          coachingNotes: ['Keep left-hand bass steady', 'Count 1-2-3'],
          targetTempoPct: 75,
          songId: 'minuet-in-c',
          checklist: ['Hands separate x3', 'Hands together at 75%'],
        },
        {
          id: 'a2',
          studentId: 'student-2',
          pieceTitle: 'Twinkle, Twinkle, Little Star',
          sectionLabel: 'Star Theme A',
          coachingNotes: ['Curved fingers 1 through 5'],
          targetTempoPct: 200, // should clamp to 125
          checklist: [],
        },
      ],
    });

    const { bundle, error } = parsePracticePlanJson(raw);
    expect(error).toBeNull();
    expect(bundle).not.toBeNull();
    expect(bundle!.assignments).toHaveLength(2);
    expect(bundle!.assignments[0].studentId).toBe('student-1');
    expect(bundle!.assignments[1].targetTempoPct).toBe(125);
    expect(bundle!.assignments[1].checklist.length).toBeGreaterThan(0);
  });

  it('rejects invalid JSON, handles malformed student entries safely, and deduplicates IDs', () => {
    expect(parsePracticePlanJson('{bad').error).toBeTruthy();
    expect(parsePracticePlanJson('{"assignments":[]}').error).toBeTruthy();

    const malformedStudents = parsePracticePlanJson(
      JSON.stringify({
        students: [{}],
        assignments: [{ id: 'dup-1', studentId: 'missing', pieceTitle: 'Scale Study', sectionLabel: 'C Major', coachingNotes: [], targetTempoPct: 80, checklist: [] }],
      })
    );
    expect(malformedStudents.error).toBeNull();
    expect(malformedStudents.bundle!.students.length).toBeGreaterThan(0);

    const merged = mergeAssignmentsUnique(
      malformedStudents.bundle!.assignments,
      malformedStudents.bundle!.assignments
    );
    expect(merged).toHaveLength(2);
    expect(merged[0].id).not.toBe(merged[1].id);
  });

  it('restricts optional analyzer endpoint to private/local hosts only', () => {
    expect(isValidLocalAnalyzerUrl('')).toBe(false);
    expect(isValidLocalAnalyzerUrl('http://127.0.0.1:8791/analyze')).toBe(true);
    expect(isValidLocalAnalyzerUrl('http://localhost:8791/analyze')).toBe(true);
    expect(isValidLocalAnalyzerUrl('https://analyzer.local/analyze')).toBe(true);
    expect(isValidLocalAnalyzerUrl('https://192.168.1.50:8791/analyze')).toBe(true);
    expect(isValidLocalAnalyzerUrl('https://public-cloud.example.com/analyze')).toBe(false);
    expect(isValidLocalAnalyzerUrl('http://example.com/analyze')).toBe(false);
    expect(isValidLocalAnalyzerUrl('javascript:alert(1)')).toBe(false);
  });
});
