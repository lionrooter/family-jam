import { describe, expect, it } from 'vitest';
import {
  computeCentsOff,
  detectPitchMPM,
  findNearestTunerTarget,
  midiToFrequency,
  midiToNoteName,
  PitchSmoother,
  TUNER_PRESETS,
} from '../../src/audio/pitchEngine';

function synthTone(
  frequency: number,
  sampleRate: number,
  length: number,
  options: { harmonics?: number[]; dcOffset?: number; noiseAmp?: number; seed?: number } = {}
): Float32Array {
  const { harmonics = [1], dcOffset = 0, noiseAmp = 0, seed = 1337 } = options;
  const buf = new Float32Array(length);
  let state = seed >>> 0;
  const nextRand = () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return (state / 0xffffffff) * 2 - 1;
  };

  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    let val = dcOffset;
    for (let h = 0; h < harmonics.length; h++) {
      val += harmonics[h] * Math.sin(2 * Math.PI * frequency * (h + 1) * t);
    }
    if (noiseAmp > 0) {
      val += nextRand() * noiseAmp;
    }
    buf[i] = val * 0.4;
  }
  return buf;
}

describe('MPM DSP pitch engine accuracy', () => {
  const sampleRate = 48000;
  const frameSize = 2048;

  it('detects every piano note C3–C6 (MIDI 48–84) within ±5 cents with harmonic-rich timbre', () => {
    // Realistic piano harmonic spectrum (strong 2nd & 3rd partials + mild DC offset + low room noise)
    const pianoHarmonics = [1.0, 0.65, 0.38, 0.2, 0.1];

    for (let midi = 48; midi <= 84; midi++) {
      const targetFreq = midiToFrequency(midi);
      const samples = synthTone(targetFreq, sampleRate, frameSize, {
        harmonics: pianoHarmonics,
        dcOffset: 0.04,
        noiseAmp: 0.015,
        seed: 100 + midi,
      });

      const result = detectPitchMPM(samples, sampleRate);
      expect(result, `Expected pitch for ${midiToNoteName(midi)} (${targetFreq.toFixed(2)} Hz)`).not.toBeNull();
      expect(result!.nearestMidi).toBe(midi);
      const centsError = Math.abs(computeCentsOff(result!.frequency, midi));
      expect(centsError, `${midiToNoteName(midi)} error ${centsError.toFixed(2)} cents`).toBeLessThanOrEqual(5);
    }
  });

  it('detects all standard Guitar strings (E2–E4) within ±5 cents without octave errors', () => {
    // Guitar plucked strings often have strong 2nd harmonic relative to fundamental on low E2
    const guitarHarmonics = [0.75, 1.0, 0.55, 0.3];

    for (const str of TUNER_PRESETS.guitar.strings) {
      const samples = synthTone(str.frequency, sampleRate, frameSize, {
        harmonics: guitarHarmonics,
        noiseAmp: 0.01,
        seed: 400 + str.midi,
      });
      const result = detectPitchMPM(samples, sampleRate);
      expect(result, `Expected pitch for guitar ${str.label}`).not.toBeNull();
      expect(result!.nearestMidi).toBe(str.midi);
      const centsError = Math.abs(computeCentsOff(result!.frequency, str.midi));
      expect(centsError, `Guitar ${str.label} error ${centsError.toFixed(2)} cents`).toBeLessThanOrEqual(5);
    }
  });

  it('detects all standard Ukulele strings (G4, C4, E4, A4) within ±5 cents', () => {
    const ukeHarmonics = [1.0, 0.45, 0.22];

    for (const str of TUNER_PRESETS.ukulele.strings) {
      const samples = synthTone(str.frequency, 44100, frameSize, {
        harmonics: ukeHarmonics,
        seed: 700 + str.midi,
      });
      const result = detectPitchMPM(samples, 44100);
      expect(result, `Expected pitch for ukulele ${str.label}`).not.toBeNull();
      expect(result!.nearestMidi).toBe(str.midi);
      const centsError = Math.abs(computeCentsOff(result!.frequency, str.midi));
      expect(centsError).toBeLessThanOrEqual(5);
    }
  });

  it('accurately measures deliberate sharp and flat detuning', () => {
    // A4 = 440 Hz; +25 cents sharp ≈ 446.40 Hz; -30 cents flat ≈ 432.44 Hz
    const sharpFreq = 440 * Math.pow(2, 25 / 1200);
    const flatFreq = 440 * Math.pow(2, -30 / 1200);

    const sharp = detectPitchMPM(synthTone(sharpFreq, sampleRate, frameSize), sampleRate);
    const flat = detectPitchMPM(synthTone(flatFreq, sampleRate, frameSize), sampleRate);

    expect(sharp).not.toBeNull();
    expect(Math.abs(sharp!.cents - 25)).toBeLessThan(2.5);
    expect(flat).not.toBeNull();
    expect(Math.abs(flat!.cents - -30)).toBeLessThan(2.5);
  });

  it('rejects silence, very quiet room hum, and white noise cleanly', () => {
    const silence = new Float32Array(frameSize);
    expect(detectPitchMPM(silence, sampleRate)).toBeNull();

    const quietHum = synthTone(440, sampleRate, frameSize);
    for (let i = 0; i < quietHum.length; i++) quietHum[i] *= 0.005;
    expect(detectPitchMPM(quietHum, sampleRate)).toBeNull();

    // Deterministic white noise
    const noise = new Float32Array(frameSize);
    let s = 42;
    for (let i = 0; i < frameSize; i++) {
      s = (1664525 * s + 1013904223) >>> 0;
      noise[i] = ((s / 0xffffffff) * 2 - 1) * 0.4;
    }
    expect(detectPitchMPM(noise, sampleRate)).toBeNull();
  });

  it('suppresses single-frame octave glitches via PitchSmoother', () => {
    const smoother = new PitchSmoother(3, 2);
    const a4 = detectPitchMPM(synthTone(440, sampleRate, frameSize), sampleRate)!;
    const a5Glitch = {
      ...detectPitchMPM(synthTone(880, sampleRate, frameSize), sampleRate)!,
      clarity: 0.86,
    };

    const r1 = smoother.push(a4);
    const r2 = smoother.push(a4);
    expect(r1 ?? r2).not.toBeNull();
    expect((r2 ?? r1)!.nearestMidi).toBe(69);

    // Single isolated octave glitch should hold A4 instead of jumping to A5
    const afterGlitch = smoother.push(a5Glitch);
    expect(afterGlitch).not.toBeNull();
    expect(afterGlitch!.nearestMidi).toBe(69);
  });

  it('maps frequencies to nearest guitar & ukulele tuner targets', () => {
    const nearA2 = findNearestTunerTarget(110.5, 'guitar');
    expect(nearA2.label).toBe('A2');
    expect(nearA2.stringNumber).toBe(5);
    expect(Math.abs(nearA2.cents)).toBeLessThan(10);

    const nearG4 = findNearestTunerTarget(391.0, 'ukulele');
    expect(nearG4.label).toBe('G4');
    expect(nearG4.stringNumber).toBe(4);
  });
});
