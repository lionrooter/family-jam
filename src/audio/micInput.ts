import type { PitchReading } from '../types/music';
import { detectPitchMPM, PitchSmoother } from './pitchEngine';

export type MicStatus =
  | 'idle'
  | 'starting'
  | 'listening'
  | 'not-secure-context'
  | 'permission-denied'
  | 'no-microphone'
  | 'unsupported'
  | 'error';

export interface MicStateSnapshot {
  status: MicStatus;
  engine: 'worklet' | 'script-fallback' | 'none';
  message: string;
  rms: number;
  sampleRate: number;
}

const UI_EMIT_INTERVAL_MS = 48; // ~20 Hz UI updates to keep iPad main thread crisp

export class MicrophonePitchInput {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;
  private smoother = new PitchSmoother(3, 3);
  private status: MicStatus = 'idle';
  private engine: MicStateSnapshot['engine'] = 'none';
  private message = 'Microphone off. Tap Enable Microphone to tune or detect acoustic instruments.';
  private rms = 0;
  private startGeneration = 0;
  private lastUiEmitAt = 0;
  private lastEmittedMidi: number | null = null;

  private onPitch: (reading: PitchReading | null) => void;
  private onStateChange: (state: MicStateSnapshot) => void;

  constructor(
    onPitch: (reading: PitchReading | null) => void,
    onStateChange: (state: MicStateSnapshot) => void
  ) {
    this.onPitch = onPitch;
    this.onStateChange = onStateChange;
  }

  private emitState(): void {
    this.onStateChange({
      status: this.status,
      engine: this.engine,
      message: this.message,
      rms: this.rms,
      sampleRate: this.ctx?.sampleRate ?? 48000,
    });
  }

  private handleFrame(samples: Float32Array, sampleRate: number): void {
    let sumSq = 0;
    for (let i = 0; i < samples.length; i++) {
      sumSq += samples[i] * samples[i];
    }
    this.rms = Math.min(1, Math.sqrt(sumSq / samples.length) * 3.5);
    const raw = detectPitchMPM(samples, sampleRate);
    const smoothed = this.smoother.push(raw);

    const nextMidi = smoothed ? smoothed.nearestMidi : null;
    const transitionChanged = nextMidi !== this.lastEmittedMidi;
    const now = performance.now();

    // Always emit note onset/release/pitch-change transitions immediately; throttle steady-state meter updates to ~20 Hz.
    if (transitionChanged || now - this.lastUiEmitAt >= UI_EMIT_INTERVAL_MS) {
      this.lastUiEmitAt = now;
      this.lastEmittedMidi = nextMidi;
      this.emitState();
      this.onPitch(smoothed);
    }
  }

  getStream(): MediaStream | null {
    return this.stream;
  }

  async resumeIfNeeded(): Promise<void> {
    if (!this.ctx || this.status !== 'listening') return;
    if (this.ctx.state !== 'running') {
      try {
        await this.ctx.resume();
      } catch {
        this.cleanupResources();
        this.status = 'error';
        this.engine = 'none';
        this.message = 'Microphone audio was interrupted. Tap Retry to resume.';
        this.onPitch(null);
        this.emitState();
      }
    }
  }

  async start(): Promise<boolean> {
    if (this.status === 'listening' || this.status === 'starting') return true;

    if (typeof window === 'undefined') return false;

    if (!window.isSecureContext) {
      this.status = 'not-secure-context';
      this.engine = 'none';
      this.message =
        'Microphone access requires HTTPS (or localhost). On iPad Safari, open Family Jam over HTTPS and allow Microphone in Safari settings.';
      this.emitState();
      return false;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.status = 'unsupported';
      this.engine = 'none';
      this.message =
        'This browser does not expose getUserMedia microphone access. Try Safari on iPadOS 16+ or Chromium over HTTPS.';
      this.emitState();
      return false;
    }

    const gen = ++this.startGeneration;
    this.status = 'starting';
    this.message = 'Requesting microphone permission…';
    this.emitState();

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        video: false,
      });
    } catch (err) {
      if (gen !== this.startGeneration) return false;
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        this.status = 'permission-denied';
        this.message =
          'Microphone permission was denied. In iPad Safari tap "AA" -> Website Settings -> Microphone -> Allow, then tap Retry.';
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        this.status = 'no-microphone';
        this.message =
          'No microphone input was detected on this device. Connect a microphone or use the built-in touch piano / USB MIDI keyboard.';
      } else {
        this.status = 'error';
        this.message = `Could not start microphone (${err instanceof Error ? err.message : 'unknown error'}).`;
      }
      this.engine = 'none';
      this.emitState();
      return false;
    }

    // If stop() was called while getUserMedia was pending, release tracks immediately.
    if (gen !== this.startGeneration) {
      stream.getTracks().forEach((t) => t.stop());
      return false;
    }

    this.stream = stream;
    for (const track of stream.getAudioTracks()) {
      track.onended = () => {
        if (gen !== this.startGeneration) return;
        this.cleanupResources();
        this.status = 'error';
        this.engine = 'none';
        this.message = 'Microphone input ended (device disconnected or tab backgrounded). Tap Retry to reconnect.';
        this.onPitch(null);
        this.emitState();
      };
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      if (this.ctx.state !== 'running') {
        await this.ctx.resume();
      }
      if (gen !== this.startGeneration) {
        this.cleanupResources();
        return false;
      }

      this.sourceNode = this.ctx.createMediaStreamSource(this.stream);
      this.silentGain = this.ctx.createGain();
      this.silentGain.gain.value = 0;
      this.silentGain.connect(this.ctx.destination);
      this.smoother.reset();

      if (this.ctx.audioWorklet) {
        try {
          await this.ctx.audioWorklet.addModule('/worklets/pitch-processor.js');
          if (gen !== this.startGeneration || !this.ctx || !this.sourceNode || !this.silentGain) {
            this.cleanupResources();
            return false;
          }
          const node = new AudioWorkletNode(this.ctx, 'pitch-frame-processor', {
            processorOptions: { frameSize: 2048, hopSize: 1024 },
          });
          node.port.onmessage = (event) => {
            const payload = event.data;
            if (payload && payload.type === 'pcm' && payload.samples instanceof Float32Array) {
              this.handleFrame(payload.samples, payload.sampleRate || this.ctx?.sampleRate || 48000);
            }
          };
          this.sourceNode.connect(node);
          node.connect(this.silentGain);
          this.workletNode = node;
          this.engine = 'worklet';
        } catch {
          this.setupScriptProcessorFallback();
        }
      } else {
        this.setupScriptProcessorFallback();
      }

      this.status = 'listening';
      this.message =
        this.engine === 'worklet'
          ? 'Listening via AudioWorklet MPM DSP (raw PCM, noise-gated).'
          : 'Listening via ScriptProcessor MPM DSP fallback.';
      this.emitState();
      return true;
    } catch (err) {
      this.cleanupResources();
      this.status = 'error';
      this.engine = 'none';
      this.message = `Audio pipeline failed to initialize: ${err instanceof Error ? err.message : 'unknown error'}`;
      this.emitState();
      return false;
    }
  }

  private setupScriptProcessorFallback(): void {
    if (!this.ctx || !this.sourceNode || !this.silentGain) return;
    const processor = this.ctx.createScriptProcessor(2048, 1, 1);
    processor.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0);
      const copy = new Float32Array(input.length);
      copy.set(input);
      this.handleFrame(copy, this.ctx?.sampleRate ?? 48000);
    };
    this.sourceNode.connect(processor);
    processor.connect(this.silentGain);
    this.scriptNode = processor;
    this.engine = 'script-fallback';
  }

  private cleanupResources(): void {
    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      this.workletNode.disconnect();
      this.workletNode = null;
    }
    if (this.scriptNode) {
      this.scriptNode.onaudioprocess = null;
      this.scriptNode.disconnect();
      this.scriptNode = null;
    }
    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
    if (this.silentGain) {
      this.silentGain.disconnect();
      this.silentGain = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      this.stream = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.smoother.reset();
    this.rms = 0;
    this.lastEmittedMidi = null;
  }

  stop(): void {
    this.startGeneration++;
    this.cleanupResources();
    this.engine = 'none';
    this.status = 'idle';
    this.message = 'Microphone stopped.';
    this.emitState();
  }
}
