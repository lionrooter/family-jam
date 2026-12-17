import { computeCentsOff, midiToFrequency, midiToNoteName } from './pitchEngine';
import type { PitchReading } from '../types/music';

export interface PianoCheckKey {
  midi: number;
  label: string;
  register: 'bass' | 'mid' | 'treble';
}

export interface PianoKeyMeasurement {
  midi: number;
  label: string;
  register: 'bass' | 'mid' | 'treble';
  measuredFrequency: number;
  targetFrequency: number;
  /** Cents deviation from strict A440 equal temperament. */
  rawCentsOff: number;
  /** Cents deviation from chosen reference (Railsback stretch or strict ET). */
  adjustedCentsOff: number;
  /** Standard deviation of cents during steady sustain (detects unison beating / instability). */
  centsJitter: number;
  /** Normalized RMS amplitude modulation depth during sustain [0..1] (unison beat wobble). */
  unisonBeatDepth: number;
  unisonStatus: 'clean' | 'slight-beat' | 'sour';
  status: 'in-tune' | 'drift' | 'out-of-tune';
  sampleCount: number;
}

export type PianoHealthVerdict = 'preliminary' | 'in-tune' | 'minor-drift' | 'needs-tuning';

export interface PianoHealthReport {
  verdict: PianoHealthVerdict;
  isPreliminary: boolean;
  isCompleteSweep: boolean;
  headline: string;
  recommendation: string;
  keysMeasured: number;
  totalSweepKeys: number;
  meanOffsetCents: number;
  meanAbsErrorCents: number;
  maxAbsErrorCents: number;
  octaveSpreadCents: number;
  uniformPitchSag: boolean;
  sourUnisonLabels: string[];
  worstKeyLabel: string | null;
  measurements: PianoKeyMeasurement[];
}

/**
 * Representative 9-key diagnostic sweep across bass, middle, and treble registers
 * covering three full octaves of A (A2–A5) and C (C3–C5) plus fifths (F3, F4).
 */
export const PIANO_CHECK_SWEEP: PianoCheckKey[] = [
  { midi: 45, label: 'A2', register: 'bass' },
  { midi: 48, label: 'C3', register: 'bass' },
  { midi: 53, label: 'F3', register: 'bass' },
  { midi: 57, label: 'A3', register: 'mid' },
  { midi: 60, label: 'C4', register: 'mid' },
  { midi: 65, label: 'F4', register: 'mid' },
  { midi: 69, label: 'A4', register: 'mid' },
  { midi: 72, label: 'C5', register: 'treble' },
  { midi: 81, label: 'A5', register: 'treble' },
];

export const MIN_KEYS_FOR_VERDICT = 4;

/**
 * Approximates a standard acoustic piano Railsback stretch curve in cents relative to A440 ET.
 * Bass keys stretch gently flat and treble keys gently sharp to match string stiffness harmonics.
 */
export function getRailsbackStretchCents(midi: number): number {
  if (midi < 60) {
    const octavesBelowC4 = (60 - midi) / 12;
    return -Math.min(25, 2.2 * octavesBelowC4 * octavesBelowC4);
  }
  if (midi > 69) {
    const octavesAboveA4 = (midi - 69) / 12;
    return Math.min(28, 4.5 * octavesAboveA4 * octavesAboveA4);
  }
  return 0;
}

export function getKeyRegister(midi: number): 'bass' | 'mid' | 'treble' {
  if (midi < 55) return 'bass';
  if (midi <= 71) return 'mid';
  return 'treble';
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function stdDev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((acc, v) => acc + v, 0) / values.length;
  const variance = values.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Estimates amplitude beating (unison wobble) from a sequence of sustain RMS values
 * by detrending exponential natural piano decay and measuring residual ripple.
 */
export function estimateUnisonBeatDepth(rmsSeries: number[]): number {
  if (rmsSeries.length < 6) return 0;
  const n = rmsSeries.length;
  const meanRms = rmsSeries.reduce((a, b) => a + b, 0) / n;
  if (meanRms <= 1e-4) return 0;

  const logs = rmsSeries.map((v) => Math.log(Math.max(1e-5, v)));
  const meanX = (n - 1) / 2;
  const meanY = logs.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - meanX;
    num += dx * (logs[i] - meanY);
    den += dx * dx;
  }
  const slope = den > 0 ? num / den : 0;
  const intercept = meanY - slope * meanX;

  let sumSqRatio = 0;
  for (let i = 0; i < n; i++) {
    const expected = Math.exp(intercept + slope * i);
    const relErr = (rmsSeries[i] - expected) / Math.max(1e-5, expected);
    sumSqRatio += relErr * relErr;
  }
  const rmsRipple = Math.sqrt(sumSqRatio / n);
  return Math.min(1, Math.max(0, rmsRipple));
}

/**
 * Analyzes a sustain capture of PitchReadings for a single piano key.
 * Automatically trims the initial hammer-attack transient frames before measuring.
 */
export function analyzePianoKeyCapture(
  targetMidi: number,
  frames: PitchReading[],
  useRailsbackStretch = true
): PianoKeyMeasurement | null {
  if (frames.length < 4) return null;

  const steady = frames.length >= 8 ? frames.slice(2) : frames;
  const freqs = steady.map((f) => f.frequency);
  const rawCentsList = steady.map((f) => computeCentsOff(f.frequency, targetMidi));
  const rmsList = steady.map((f) => f.rms);

  const measuredFrequency = median(freqs);
  const rawCentsOff = median(rawCentsList);
  const stretch = useRailsbackStretch ? getRailsbackStretchCents(targetMidi) : 0;
  const adjustedCentsOff = rawCentsOff - stretch;
  const centsJitter = stdDev(rawCentsList);
  const unisonBeatDepth = estimateUnisonBeatDepth(rmsList);

  let unisonStatus: PianoKeyMeasurement['unisonStatus'] = 'clean';
  if (unisonBeatDepth >= 0.22 || centsJitter >= 4.2) {
    unisonStatus = 'sour';
  } else if (unisonBeatDepth >= 0.13 || centsJitter >= 2.4) {
    unisonStatus = 'slight-beat';
  }

  const absErr = Math.abs(adjustedCentsOff);
  let status: PianoKeyMeasurement['status'] = 'in-tune';
  if (absErr > 14 || unisonStatus === 'sour') {
    status = 'out-of-tune';
  } else if (absErr > 6 || unisonStatus === 'slight-beat') {
    status = 'drift';
  }

  return {
    midi: targetMidi,
    label: midiToNoteName(targetMidi),
    register: getKeyRegister(targetMidi),
    measuredFrequency,
    targetFrequency: midiToFrequency(targetMidi),
    rawCentsOff: Math.round(rawCentsOff * 10) / 10,
    adjustedCentsOff: Math.round(adjustedCentsOff * 10) / 10,
    centsJitter: Math.round(centsJitter * 10) / 10,
    unisonBeatDepth: Math.round(unisonBeatDepth * 100) / 100,
    unisonStatus,
    status,
    sampleCount: steady.length,
  };
}

/**
 * Evaluates measured piano keys into an overall tuning health verdict.
 * Requires at least 4 keys across >= 2 registers before issuing a pitch-sag or full tuning verdict.
 */
export function evaluatePianoHealth(measurements: PianoKeyMeasurement[]): PianoHealthReport {
  const totalSweepKeys = PIANO_CHECK_SWEEP.length;

  if (measurements.length === 0) {
    return {
      verdict: 'preliminary',
      isPreliminary: true,
      isCompleteSweep: false,
      headline: 'No keys measured yet',
      recommendation:
        'Strike and hold each prompted piano key for about 1.5 seconds to evaluate tuning health.',
      keysMeasured: 0,
      totalSweepKeys,
      meanOffsetCents: 0,
      meanAbsErrorCents: 0,
      maxAbsErrorCents: 0,
      octaveSpreadCents: 0,
      uniformPitchSag: false,
      sourUnisonLabels: [],
      worstKeyLabel: null,
      measurements: [],
    };
  }

  const offsets = measurements.map((m) => m.adjustedCentsOff);
  const absErrors = offsets.map((c) => Math.abs(c));
  const meanOffsetCents =
    Math.round((offsets.reduce((a, b) => a + b, 0) / offsets.length) * 10) / 10;
  const meanAbsErrorCents =
    Math.round((absErrors.reduce((a, b) => a + b, 0) / absErrors.length) * 10) / 10;

  let maxAbsErrorCents = 0;
  let worstKeyLabel: string | null = null;
  for (const m of measurements) {
    const abs = Math.abs(m.adjustedCentsOff);
    if (abs >= maxAbsErrorCents) {
      maxAbsErrorCents = Math.round(abs * 10) / 10;
      worstKeyLabel = m.label;
    }
  }

  const byPitchClass = new Map<number, number[]>();
  const registers = new Set<string>();
  for (const m of measurements) {
    registers.add(m.register);
    const pc = ((m.midi % 12) + 12) % 12;
    const arr = byPitchClass.get(pc) ?? [];
    arr.push(m.adjustedCentsOff);
    byPitchClass.set(pc, arr);
  }
  let octaveSpreadCents = 0;
  for (const group of byPitchClass.values()) {
    if (group.length >= 2) {
      const spread = Math.max(...group) - Math.min(...group);
      if (spread > octaveSpreadCents) octaveSpreadCents = spread;
    }
  }
  octaveSpreadCents = Math.round(octaveSpreadCents * 10) / 10;

  const sourUnisonLabels = measurements
    .filter((m) => m.unisonStatus === 'sour')
    .map((m) => m.label);

  const isCompleteSweep = measurements.length >= totalSweepKeys;
  const hasEnoughForVerdict = measurements.length >= MIN_KEYS_FOR_VERDICT && registers.size >= 2;

  if (!hasEnoughForVerdict) {
    return {
      verdict: 'preliminary',
      isPreliminary: true,
      isCompleteSweep: false,
      headline: `Preliminary reading (${measurements.length} of ${totalSweepKeys} keys measured)`,
      recommendation: `Measure at least ${MIN_KEYS_FOR_VERDICT} keys across bass, middle, and treble registers for a reliable tuning verdict.`,
      keysMeasured: measurements.length,
      totalSweepKeys,
      meanOffsetCents,
      meanAbsErrorCents,
      maxAbsErrorCents,
      octaveSpreadCents,
      uniformPitchSag: false,
      sourUnisonLabels,
      worstKeyLabel,
      measurements,
    };
  }

  const allSameDirection = measurements.every(
    (m) => Math.sign(m.adjustedCentsOff) === Math.sign(meanOffsetCents)
  );
  const uniformPitchSag =
    Math.abs(meanOffsetCents) >= 12 && (allSameDirection || octaveSpreadCents <= 12);

  const prefix = isCompleteSweep
    ? ''
    : `Preliminary (${measurements.length}/${totalSweepKeys} keys) · `;

  let verdict: PianoHealthVerdict = 'in-tune';
  let headline = `${prefix}Piano is in good tune`;
  let recommendation =
    'Pitch center and unisons look healthy. Keep humidity steady (40–45% RH) and check again in 6 months.';

  if (
    meanAbsErrorCents > 14 ||
    maxAbsErrorCents > 20 ||
    uniformPitchSag ||
    sourUnisonLabels.length >= 2 ||
    octaveSpreadCents > 18
  ) {
    verdict = 'needs-tuning';
    if (uniformPitchSag && meanOffsetCents <= -12) {
      headline = `${prefix}Schedule a piano tuner (pitch sagged ${meanOffsetCents}¢ flat)`;
      recommendation =
        'The piano has dropped noticeably below A440 across registers. Ask your piano technician about a pitch raise plus fine tuning.';
    } else if (sourUnisonLabels.length >= 2) {
      headline = `${prefix}Needs tuning — sour unisons on ${sourUnisonLabels.join(', ')}`;
      recommendation =
        'Multiple keys show strong unison beating ("honky-tonk" wobble). A standard technician tuning will restore clean tone.';
    } else {
      headline = `${prefix}Needs tuning (up to ${maxAbsErrorCents}¢ off${worstKeyLabel ? ` on ${worstKeyLabel}` : ''})`;
      recommendation =
        'Key drift exceeds comfortable ear tolerance. Schedule a standard acoustic piano tuning.';
    }
  } else if (
    meanAbsErrorCents > 6 ||
    maxAbsErrorCents > 10 ||
    sourUnisonLabels.length === 1 ||
    octaveSpreadCents > 10
  ) {
    verdict = 'minor-drift';
    headline = `${prefix}Minor tuning drift — playable now, plan a tune soon`;
    recommendation =
      'Still fine for daily practice, though a few keys or unisons are starting to drift. Good time to plan your next seasonal tuning.';
  }

  return {
    verdict,
    isPreliminary: !isCompleteSweep,
    isCompleteSweep,
    headline,
    recommendation,
    keysMeasured: measurements.length,
    totalSweepKeys,
    meanOffsetCents,
    meanAbsErrorCents,
    maxAbsErrorCents,
    octaveSpreadCents,
    uniformPitchSag,
    sourUnisonLabels,
    worstKeyLabel,
    measurements,
  };
}

export function formatTechnicianReport(report: PianoHealthReport, stretchMode: boolean): string {
  const statusTag = report.isCompleteSweep
    ? `Complete Sweep (${report.keysMeasured}/${report.totalSweepKeys} keys)`
    : `Partial Sweep (${report.keysMeasured}/${report.totalSweepKeys} keys — Preliminary)`;
  const lines = [
    `Family Jam — Acoustic Piano Tuning Health Check`,
    `Date: ${new Date().toISOString().slice(0, 10)}`,
    `Coverage: ${statusTag}`,
    `Reference: ${stretchMode ? 'A440 + Railsback Acoustic Stretch' : 'Strict A440 Equal Temperament'}`,
    `Verdict: ${report.headline}`,
    `Summary: Avg offset ${report.meanOffsetCents >= 0 ? '+' : ''}${report.meanOffsetCents}¢ | Avg abs error ${report.meanAbsErrorCents}¢ | Max error ${report.maxAbsErrorCents}¢ | Octave spread ${report.octaveSpreadCents}¢`,
    report.sourUnisonLabels.length > 0
      ? `Sour Unisons Detected: ${report.sourUnisonLabels.join(', ')}`
      : `Unisons: Clean`,
    ``,
    `Per-Key Measurements:`,
    ...report.measurements.map(
      (m) =>
        `- ${m.label.padEnd(3)} | ${m.measuredFrequency.toFixed(1)} Hz | ${
          m.adjustedCentsOff >= 0 ? '+' : ''
        }${m.adjustedCentsOff}¢ (raw ${m.rawCentsOff >= 0 ? '+' : ''}${m.rawCentsOff}¢) | unison: ${
          m.unisonStatus
        }`
    ),
  ];
  return lines.join('\n');
}
