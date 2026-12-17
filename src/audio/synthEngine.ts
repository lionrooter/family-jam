import { midiToFrequency } from './pitchEngine';
import { getChordDefinition } from '../data/chords';

interface ActiveVoice {
  stop: (releaseSec?: number) => void;
  startedAt: number;
}

const MAX_VOICES = 28;

export class SynthEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private activeVoices = new Map<string, ActiveVoice>();
  private unlocked = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      const ctx = new AudioCtx({ latencyHint: 'interactive' });
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.12;

      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -2;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.06;

      const master = ctx.createGain();
      master.gain.value = 0.78;

      compressor.connect(limiter);
      limiter.connect(master);
      master.connect(ctx.destination);

      this.ctx = ctx;
      this.compressor = compressor;
      this.masterGain = master;
    }
    return this.ctx;
  }

  async unlock(): Promise<boolean> {
    const ctx = this.ensureContext();
    if (!ctx) return false;

    try {
      if (ctx.state !== 'running') {
        await ctx.resume();
      }
      // iOS Safari warm-up silent buffer on first user gesture
      if (!this.unlocked) {
        const buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(ctx.destination);
        src.start(0);
        this.unlocked = true;
      }
      return ctx.state === 'running';
    } catch {
      return false;
    }
  }

  isUnlocked(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  getAudioTime(): number {
    return this.ctx ? this.ctx.currentTime : performance.now() / 1000;
  }

  /**
   * Returns total estimated audio hardware latency (outputLatency + baseLatency) in ms.
   */
  getHardwareLatencyMs(): number {
    if (!this.ctx) return 0;
    const outputLat =
      typeof (this.ctx as AudioContext & { outputLatency?: number }).outputLatency === 'number'
        ? (this.ctx as AudioContext & { outputLatency: number }).outputLatency
        : 0;
    const baseLat = typeof this.ctx.baseLatency === 'number' ? this.ctx.baseLatency : 0;
    return Math.round((outputLat + baseLat) * 1000);
  }

  setMasterVolume(volume: number): void {
    if (this.masterGain && this.ctx) {
      const clamped = Math.max(0, Math.min(1, volume));
      this.masterGain.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.02);
    }
  }

  private evictOldestIfNeeded(): void {
    if (this.activeVoices.size < MAX_VOICES) return;
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    for (const [key, voice] of this.activeVoices.entries()) {
      if (voice.startedAt < oldestTime) {
        oldestTime = voice.startedAt;
        oldestKey = key;
      }
    }
    if (oldestKey) {
      this.activeVoices.get(oldestKey)?.stop(0.05);
      this.activeVoices.delete(oldestKey);
    }
  }

  /**
   * Trigger a warm polyphonic piano voice (fundamental + detuned harmonics + hammer filter).
   */
  noteOn(
    midi: number,
    velocity = 0.85,
    voiceKey = `note-${midi}`,
    scheduledTime?: number
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.compressor) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    // Stop prior voice with same key gently before retriggering.
    const existing = this.activeVoices.get(voiceKey);
    if (existing) {
      existing.stop(0.03);
      this.activeVoices.delete(voiceKey);
    }
    this.evictOldestIfNeeded();

    const now = Math.max(ctx.currentTime, scheduledTime ?? ctx.currentTime);
    const freq = midiToFrequency(midi);
    const vel = Math.max(0.12, Math.min(1, velocity));

    const envGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const brightness = Math.min(8200, freq * (4.2 + vel * 3.5));
    filter.frequency.setValueAtTime(brightness, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(480, freq * 2.1), now + 0.55);
    filter.Q.value = 0.8;

    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2, now);
    osc2.detune.setValueAtTime(2.5, now);

    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(freq * 3, now);
    osc3.detune.setValueAtTime(-3, now);

    const g1 = ctx.createGain();
    const g2 = ctx.createGain();
    const g3 = ctx.createGain();
    g1.gain.value = 0.68;
    g2.gain.value = 0.22;
    g3.gain.value = 0.08;

    osc1.connect(g1);
    osc2.connect(g2);
    osc3.connect(g3);
    g1.connect(filter);
    g2.connect(filter);
    g3.connect(filter);

    // Subtle percussive felt-hammer transient
    const clickOsc = ctx.createOscillator();
    const clickGain = ctx.createGain();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(Math.min(4200, freq * 4), now);
    clickGain.gain.setValueAtTime(0.0001, now);
    clickGain.gain.linearRampToValueAtTime(0.09 * vel, now + 0.003);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
    clickOsc.connect(clickGain);
    clickGain.connect(filter);

    filter.connect(envGain);
    envGain.connect(this.compressor);

    const peakGain = 0.34 * vel;
    envGain.gain.setValueAtTime(0.0001, now);
    envGain.gain.linearRampToValueAtTime(peakGain, now + 0.008);
    envGain.gain.exponentialRampToValueAtTime(peakGain * 0.48, now + 0.24);
    envGain.gain.exponentialRampToValueAtTime(peakGain * 0.12, now + 1.6);
    envGain.gain.exponentialRampToValueAtTime(0.0001, now + 5.5);

    osc1.start(now);
    osc2.start(now);
    osc3.start(now);
    osc1.stop(now + 5.6);
    osc2.stop(now + 5.6);
    osc3.stop(now + 5.6);
    clickOsc.start(now);
    clickOsc.stop(now + 0.04);

    let stopped = false;
    const stop = (releaseSec = 0.24) => {
      if (stopped) return;
      stopped = true;
      const stopAt = Math.max(ctx.currentTime, now);
      try {
        const gainParam = envGain.gain as AudioParam & {
          cancelAndHoldAtTime?: (t: number) => AudioParam;
        };
        if (typeof gainParam.cancelAndHoldAtTime === 'function') {
          gainParam.cancelAndHoldAtTime(stopAt);
        } else {
          gainParam.cancelScheduledValues(stopAt);
          gainParam.setValueAtTime(Math.max(0.0001, gainParam.value), stopAt);
        }
        gainParam.exponentialRampToValueAtTime(0.0001, stopAt + releaseSec);
        osc1.stop(stopAt + releaseSec + 0.03);
        osc2.stop(stopAt + releaseSec + 0.03);
        osc3.stop(stopAt + releaseSec + 0.03);
      } catch {
        // Ignore already-stopped oscillators
      }
    };

    this.activeVoices.set(voiceKey, { stop, startedAt: now });
  }

  noteOff(voiceKey: string, releaseSec = 0.22): void {
    const voice = this.activeVoices.get(voiceKey);
    if (voice) {
      voice.stop(releaseSec);
      this.activeVoices.delete(voiceKey);
    }
  }

  /**
   * Play a timed piano note (used for reference tones & song preview/demo).
   */
  playTimedNote(
    midi: number,
    durationSec: number,
    velocity = 0.72,
    scheduledTime?: number
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const start = Math.max(ctx.currentTime, scheduledTime ?? ctx.currentTime);
    const key = `timed-${midi}-${Math.round(start * 1000)}-${Math.random().toString(36).slice(2, 6)}`;
    this.noteOn(midi, velocity, key, start);
    const delayMs = Math.max(30, (start - ctx.currentTime + durationSec) * 1000);
    window.setTimeout(() => {
      this.noteOff(key, 0.18);
    }, delayMs);
  }

  /**
   * Warm acoustic guitar/ukulele chord strum + soft bass backing.
   */
  playChordStrum(
    chordSymbol: string,
    direction: 'D' | 'U' = 'D',
    scheduledTime?: number,
    volume = 0.22
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.compressor) return;
    if (ctx.state === 'suspended') return;

    const chord = getChordDefinition(chordSymbol);
    const notes =
      direction === 'D'
        ? [...chord.guitar.midiVoicing]
        : [...chord.guitar.midiVoicing].reverse();
    const start = Math.max(ctx.currentTime, scheduledTime ?? ctx.currentTime);

    // Subtle upright bass root on downstrokes
    if (direction === 'D') {
      const bassOsc = ctx.createOscillator();
      const bassGain = ctx.createGain();
      bassOsc.type = 'sine';
      bassOsc.frequency.setValueAtTime(midiToFrequency(chord.bassMidi), start);
      bassGain.gain.setValueAtTime(0.0001, start);
      bassGain.gain.linearRampToValueAtTime(volume * 0.9, start + 0.015);
      bassGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.65);
      bassOsc.connect(bassGain);
      bassGain.connect(this.compressor);
      bassOsc.start(start);
      bassOsc.stop(start + 0.7);
    }

    notes.forEach((midi, idx) => {
      const t = start + idx * 0.014;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(midiToFrequency(midi), t);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2400, t);
      filter.frequency.exponentialRampToValueAtTime(700, t + 0.45);

      const perString = (volume * 0.42) / Math.max(3, notes.length * 0.55);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(perString, t + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.58);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.compressor!);

      osc.start(t);
      osc.stop(t + 0.62);
    });
  }

  /**
   * Gentle wooden metronome tick.
   */
  playMetronomeClick(accent: boolean, scheduledTime?: number): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.compressor || ctx.state === 'suspended') return;
    const t = Math.max(ctx.currentTime, scheduledTime ?? ctx.currentTime);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(accent ? 1180 : 840, t);
    osc.frequency.exponentialRampToValueAtTime(accent ? 760 : 540, t + 0.035);

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(accent ? 0.22 : 0.12, t + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);

    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(t);
    osc.stop(t + 0.055);
  }

  /**
   * Play a clean reference pitch for tuning strings by ear.
   */
  playReferenceTone(midi: number, durationSec = 1.4): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.compressor) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const harmonic = ctx.createOscillator();
    const gain = ctx.createGain();
    const harmGain = ctx.createGain();

    const freq = midiToFrequency(midi);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    harmonic.type = 'triangle';
    harmonic.frequency.setValueAtTime(freq * 2, now);
    harmGain.gain.value = 0.14;

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.26, now + 0.03);
    gain.gain.setValueAtTime(0.24, now + durationSec - 0.18);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    harmonic.connect(harmGain);
    harmGain.connect(gain);
    gain.connect(this.compressor);

    osc.start(now);
    harmonic.start(now);
    osc.stop(now + durationSec + 0.04);
    harmonic.stop(now + durationSec + 0.04);
  }

  stopAll(): void {
    for (const voice of this.activeVoices.values()) {
      voice.stop(0.06);
    }
    this.activeVoices.clear();
  }
}

export const synthEngine = new SynthEngine();
