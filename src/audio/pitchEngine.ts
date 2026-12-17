import type { PitchReading } from '../types/music';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export interface PitchDetectOptions {
  minFrequency?: number;
  maxFrequency?: number;
  minRms?: number;
  minClarity?: number;
  peakThresholdRatio?: number;
}

export interface TunerStringTarget {
  label: string;
  stringNumber: number;
  midi: number;
  frequency: number;
}

export interface TunerPreset {
  id: 'chromatic' | 'guitar' | 'ukulele';
  name: string;
  description: string;
  strings: TunerStringTarget[];
}

export function midiToFrequency(midi: number, a4Hz = 440): number {
  return a4Hz * Math.pow(2, (midi - 69) / 12);
}

export function frequencyToMidi(frequency: number, a4Hz = 440): number {
  return 69 + 12 * Math.log2(frequency / a4Hz);
}

export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi);
  const noteIndex = ((rounded % 12) + 12) % 12;
  const octave = Math.floor(rounded / 12) - 1;
  return `${NOTE_NAMES[noteIndex]}${octave}`;
}

export function noteNameToMidi(name: string): number {
  const match = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(name.trim());
  if (!match) {
    throw new Error(`Invalid note name: ${name}`);
  }
  const baseMap: Record<string, number> = {
    C: 0,
    D: 2,
    E: 4,
    F: 5,
    G: 7,
    A: 9,
    B: 11,
  };
  let semitone = baseMap[match[1].toUpperCase()];
  if (match[2] === '#') semitone += 1;
  if (match[2] === 'b') semitone -= 1;
  const octave = Number(match[3]);
  return (octave + 1) * 12 + semitone;
}

export function computeCentsOff(frequency: number, targetMidi: number, a4Hz = 440): number {
  const targetFreq = midiToFrequency(targetMidi, a4Hz);
  return 1200 * Math.log2(frequency / targetFreq);
}

export const TUNER_PRESETS: Record<TunerPreset['id'], TunerPreset> = {
  guitar: {
    id: 'guitar',
    name: 'Guitar (Standard)',
    description: 'E2 · A2 · D3 · G3 · B3 · E4',
    strings: [
      { label: 'E2', stringNumber: 6, midi: 40, frequency: midiToFrequency(40) },
      { label: 'A2', stringNumber: 5, midi: 45, frequency: midiToFrequency(45) },
      { label: 'D3', stringNumber: 4, midi: 50, frequency: midiToFrequency(50) },
      { label: 'G3', stringNumber: 3, midi: 55, frequency: midiToFrequency(55) },
      { label: 'B3', stringNumber: 2, midi: 59, frequency: midiToFrequency(59) },
      { label: 'E4', stringNumber: 1, midi: 64, frequency: midiToFrequency(64) },
    ],
  },
  ukulele: {
    id: 'ukulele',
    name: 'Ukulele (Standard)',
    description: 'G4 · C4 · E4 · A4',
    strings: [
      { label: 'G4', stringNumber: 4, midi: 67, frequency: midiToFrequency(67) },
      { label: 'C4', stringNumber: 3, midi: 60, frequency: midiToFrequency(60) },
      { label: 'E4', stringNumber: 2, midi: 64, frequency: midiToFrequency(64) },
      { label: 'A4', stringNumber: 1, midi: 69, frequency: midiToFrequency(69) },
    ],
  },
  chromatic: {
    id: 'chromatic',
    name: 'Chromatic / Piano',
    description: 'Auto-tracks any note C2 – F6',
    strings: [],
  },
};

/**
 * Deterministic McLeod Pitch Method (MPM) pitch detector on raw Float32 PCM frames.
 * Uses Normalized Square Difference Function (NSDF) with key-maxima peak selection
 * (for octave-error suppression) and parabolic peak interpolation.
 */
export function detectPitchMPM(
  samples: Float32Array,
  sampleRate: number,
  options: PitchDetectOptions = {}
): PitchReading | null {
  const n = samples.length;
  if (n < 256 || sampleRate <= 0) return null;

  const minFrequency = options.minFrequency ?? 65; // ~C2 (below Guitar E2 = 82.41Hz)
  const maxFrequency = options.maxFrequency ?? 1400; // ~F6 (above Piano C6 = 1046.5Hz)
  const minRms = options.minRms ?? 0.008;
  const minClarity = options.minClarity ?? 0.78;
  const peakThresholdRatio = options.peakThresholdRatio ?? 0.9;

  // Remove DC offset and measure RMS energy.
  let mean = 0;
  for (let i = 0; i < n; i++) {
    mean += samples[i];
  }
  mean /= n;

  const centered = new Float32Array(n);
  let sumSquares = 0;
  for (let i = 0; i < n; i++) {
    const v = samples[i] - mean;
    centered[i] = v;
    sumSquares += v * v;
  }

  const rms = Math.sqrt(sumSquares / n);
  if (!Number.isFinite(rms) || rms < minRms) {
    return null;
  }

  const minTau = Math.max(2, Math.floor(sampleRate / maxFrequency));
  const maxTau = Math.min(Math.floor(n / 2), Math.ceil(sampleRate / minFrequency));
  if (maxTau <= minTau + 2) return null;

  // Compute NSDF for tau in [0..maxTau + 1] so parabolic interpolation always has neighbors.
  const nsdfLen = Math.min(n - 1, maxTau + 2);
  const nsdf = new Float32Array(nsdfLen);
  nsdf[0] = 1;

  // Running energy m(tau) = sum_{j=0}^{n-1-tau} (x[j]^2 + x[j+tau]^2)
  let energy = 2 * sumSquares;
  for (let tau = 1; tau < nsdfLen; tau++) {
    const leftDropped = centered[tau - 1];
    const rightDropped = centered[n - tau];
    energy -= leftDropped * leftDropped + rightDropped * rightDropped;
    if (energy <= 1e-12) {
      nsdf[tau] = 0;
      continue;
    }

    let acf = 0;
    const limit = n - tau;
    for (let j = 0; j < limit; j++) {
      acf += centered[j] * centered[j + tau];
    }
    nsdf[tau] = (2 * acf) / energy;
  }

  // Locate first negative-going zero crossing so we skip the lag=0 main lobe.
  let tau = 1;
  while (tau < nsdfLen && nsdf[tau] > 0) {
    tau++;
  }
  while (tau < nsdfLen && nsdf[tau] <= 0) {
    tau++;
  }

  // Collect key maxima: highest positive peak in each complete positive lobe.
  const keyMaxima: Array<{ tau: number; value: number }> = [];
  while (tau < nsdfLen - 1) {
    let bestTau = tau;
    let bestVal = nsdf[tau];
    while (tau < nsdfLen - 1 && nsdf[tau] > 0) {
      if (nsdf[tau] > bestVal) {
        bestVal = nsdf[tau];
        bestTau = tau;
      }
      tau++;
    }
    const lobeClosed = nsdf[tau] <= 0;
    if (lobeClosed && bestTau >= minTau && bestTau <= maxTau && bestVal > 0) {
      keyMaxima.push({ tau: bestTau, value: bestVal });
    }
    while (tau < nsdfLen - 1 && nsdf[tau] <= 0) {
      tau++;
    }
  }

  if (keyMaxima.length === 0) return null;

  let globalMax = 0;
  for (const peak of keyMaxima) {
    if (peak.value > globalMax) globalMax = peak.value;
  }
  if (globalMax < minClarity) return null;

  const threshold = globalMax * peakThresholdRatio;
  const selected = keyMaxima.find((peak) => peak.value >= threshold) ?? keyMaxima[0];

  // Parabolic interpolation around selected.tau for sub-sample lag accuracy.
  let refinedTau = selected.tau;
  let refinedClarity = selected.value;
  if (selected.tau > 0 && selected.tau + 1 < nsdfLen) {
    const y0 = nsdf[selected.tau - 1];
    const y1 = nsdf[selected.tau];
    const y2 = nsdf[selected.tau + 1];
    const denom = 2 * (2 * y1 - y0 - y2);
    if (Math.abs(denom) > 1e-12) {
      const delta = (y2 - y0) / denom;
      if (Math.abs(delta) < 1) {
        refinedTau = selected.tau + delta;
        refinedClarity = Math.min(1, y1 + 0.25 * (y2 - y0) * delta);
      }
    }
  }

  const frequency = sampleRate / refinedTau;
  if (!Number.isFinite(frequency) || frequency < minFrequency || frequency > maxFrequency) {
    return null;
  }

  const midi = frequencyToMidi(frequency);
  const nearestMidi = Math.round(midi);
  const cents = (midi - nearestMidi) * 100;

  return {
    frequency,
    midi,
    nearestMidi,
    noteName: midiToNoteName(nearestMidi),
    cents,
    clarity: refinedClarity,
    rms,
    timestamp: Date.now(),
  };
}

/**
 * Temporal onset/hysteresis smoother that rejects single-frame octave glitches
 * and plucked attack transients while keeping tuner needle motion responsive.
 */
export class PitchSmoother {
  private history: PitchReading[] = [];
  private lastStable: PitchReading | null = null;
  private missCount = 0;
  private readonly maxHistory: number;
  private readonly holdMissFrames: number;

  constructor(maxHistory = 3, holdMissFrames = 3) {
    this.maxHistory = maxHistory;
    this.holdMissFrames = holdMissFrames;
  }

  reset(): void {
    this.history = [];
    this.lastStable = null;
    this.missCount = 0;
  }

  push(reading: PitchReading | null): PitchReading | null {
    if (!reading) {
      this.missCount++;
      if (this.missCount > this.holdMissFrames) {
        this.history = [];
        this.lastStable = null;
        return null;
      }
      return this.lastStable;
    }

    this.missCount = 0;

    // Suppress isolated octave jumps during note decay unless clarity is very high or repeated.
    if (this.lastStable) {
      const semitoneJump = Math.abs(reading.midi - this.lastStable.midi);
      const isOctaveFlip = Math.abs(semitoneJump - 12) < 0.65;
      if (isOctaveFlip && reading.clarity < 0.95) {
        const recentSame = this.history.filter(
          (item) => Math.abs(item.midi - reading.midi) < 0.6
        ).length;
        if (recentSame === 0) {
          this.history.push(reading);
          if (this.history.length > this.maxHistory) this.history.shift();
          return this.lastStable;
        }
      }
    }

    this.history.push(reading);
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }

    // Wait for 2 consistent frames on fresh note attack unless clarity is very high.
    if (!this.lastStable && this.history.length < 2 && reading.clarity < 0.93) {
      return null;
    }

    const freqs = this.history.map((h) => h.frequency).sort((a, b) => a - b);
    const medianFreq = freqs[Math.floor(freqs.length / 2)];
    const midi = frequencyToMidi(medianFreq);
    const nearestMidi = Math.round(midi);
    const cents = (midi - nearestMidi) * 100;

    this.lastStable = {
      ...reading,
      frequency: medianFreq,
      midi,
      nearestMidi,
      noteName: midiToNoteName(nearestMidi),
      cents,
    };
    return this.lastStable;
  }
}

export function findNearestTunerTarget(
  frequency: number,
  presetId: TunerPreset['id']
): { targetMidi: number; label: string; cents: number; stringNumber?: number } {
  const preset = TUNER_PRESETS[presetId];
  if (!preset || preset.strings.length === 0) {
    const midi = frequencyToMidi(frequency);
    const nearestMidi = Math.round(midi);
    return {
      targetMidi: nearestMidi,
      label: midiToNoteName(nearestMidi),
      cents: (midi - nearestMidi) * 100,
    };
  }

  let best = preset.strings[0];
  let bestAbsCents = Math.abs(computeCentsOff(frequency, best.midi));
  for (let i = 1; i < preset.strings.length; i++) {
    const candidate = preset.strings[i];
    const absCents = Math.abs(computeCentsOff(frequency, candidate.midi));
    if (absCents < bestAbsCents) {
      best = candidate;
      bestAbsCents = absCents;
    }
  }

  return {
    targetMidi: best.midi,
    label: best.label,
    cents: computeCentsOff(frequency, best.midi),
    stringNumber: best.stringNumber,
  };
}
