export type RecorderStatus = 'idle' | 'starting' | 'recording' | 'stopped' | 'error';

export interface RecordedAudioClip {
  blob: Blob;
  url: string;
  mimeType: string;
  extension: string;
  durationSec: number;
  createdAt: string;
}

export interface LessonRecorderCallbacks {
  onStatusChange: (status: RecorderStatus, message: string) => void;
  onLevel: (level: number) => void;
  onElapsed: (seconds: number) => void;
  onClipReady: (clip: RecordedAudioClip) => void;
}

function pickSupportedMimeType(): { mimeType: string; extension: string } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: '', extension: 'webm' };
  }
  const candidates = [
    { mimeType: 'audio/mp4', extension: 'm4a' },
    { mimeType: 'audio/webm;codecs=opus', extension: 'webm' },
    { mimeType: 'audio/webm', extension: 'webm' },
    { mimeType: 'audio/ogg;codecs=opus', extension: 'ogg' },
  ];
  for (const c of candidates) {
    if (
      typeof MediaRecorder.isTypeSupported === 'function' &&
      MediaRecorder.isTypeSupported(c.mimeType)
    ) {
      return c;
    }
  }
  return { mimeType: '', extension: 'webm' };
}

export class LocalLessonRecorder {
  private callbacks: LessonRecorderCallbacks;
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private meterTimer: number | null = null;
  private elapsedTimer: number | null = null;
  private startedAtMs = 0;
  private chosen = { mimeType: '', extension: 'webm' };
  private status: RecorderStatus = 'idle';
  private startGeneration = 0;
  private ownsStream = true;
  private streamCleanups: Array<() => void> = [];

  constructor(callbacks: LessonRecorderCallbacks) {
    this.callbacks = callbacks;
  }

  getStatus(): RecorderStatus {
    return this.status;
  }

  private setStatus(status: RecorderStatus, message: string): void {
    this.status = status;
    this.callbacks.onStatusChange(status, message);
  }

  async start(existingStream?: MediaStream | null): Promise<boolean> {
    if (this.status === 'starting' || this.status === 'recording') return false;
    if (typeof window === 'undefined') return false;

    if (!window.isSecureContext) {
      this.setStatus(
        'error',
        'Lesson recording requires HTTPS (or localhost). Open Family Jam over HTTPS to record locally.'
      );
      return false;
    }
    if (typeof MediaRecorder === 'undefined') {
      this.setStatus(
        'error',
        'This browser does not support MediaRecorder audio capture. Try iPad Safari 16+ or Chromium.'
      );
      return false;
    }

    const gen = ++this.startGeneration;
    let stream: MediaStream;

    // Transition immediately to 'starting' on BOTH paths so concurrent calls cannot race.
    if (existingStream && existingStream.active && existingStream.getAudioTracks().some((t) => t.readyState === 'live')) {
      stream = existingStream;
      this.ownsStream = false;
      this.setStatus('starting', 'Starting local recording on active microphone…');
    } else {
      if (!navigator.mediaDevices?.getUserMedia) {
        this.setStatus(
          'error',
          'This browser does not expose getUserMedia microphone access. Try iPad Safari 16+ or Chromium.'
        );
        return false;
      }
      this.ownsStream = true;
      this.setStatus('starting', 'Requesting microphone permission for local recording…');
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: true,
          },
          video: false,
        });
      } catch (err) {
        if (gen !== this.startGeneration) return false;
        const name = err instanceof Error ? err.name : '';
        const msg =
          name === 'NotAllowedError' || name === 'PermissionDeniedError'
            ? 'Microphone permission was denied. Allow Microphone access in browser settings and tap Record again.'
            : `Could not access microphone (${err instanceof Error ? err.message : 'unknown error'}).`;
        this.setStatus('error', msg);
        return false;
      }
    }

    if (gen !== this.startGeneration) {
      if (this.ownsStream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      return false;
    }

    this.stream = stream;
    this.chosen = pickSupportedMimeType();
    this.chunks = [];

    try {
      const options: MediaRecorderOptions = this.chosen.mimeType
        ? { mimeType: this.chosen.mimeType }
        : {};
      const rec = new MediaRecorder(this.stream, options);
      this.recorder = rec;

      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          this.chunks.push(e.data);
        }
      };

      rec.onstop = () => {
        const mimeType = rec.mimeType || this.chosen.mimeType || 'audio/webm';
        const blob = new Blob(this.chunks, { type: mimeType });
        this.chunks = [];
        const durationSec = Math.max(1, Math.round((Date.now() - this.startedAtMs) / 1000));
        this.cleanupStreams();
        if (gen !== this.startGeneration) {
          // Disposed while stopping; do not emit or leak an unrevoked URL.
          return;
        }
        const url = URL.createObjectURL(blob);
        this.callbacks.onClipReady({
          blob,
          url,
          mimeType,
          extension: mimeType.includes('mp4') ? 'm4a' : this.chosen.extension,
          durationSec,
          createdAt: new Date().toISOString(),
        });
        this.setStatus(
          'stopped',
          'Recording finished on this device. Review below, download, or send to your local analyzer.'
        );
      };

      // Always monitor track-end & stream-inactive (even on borrowed streams) so stopping the mic
      // or an OS interruption never leaves the recorder silently recording dead air.
      const onExternalTrackEnd = () => {
        if (this.recorder && this.recorder.state === 'recording') {
          this.recorder.stop();
        }
      };
      for (const track of this.stream.getAudioTracks()) {
        track.addEventListener('ended', onExternalTrackEnd);
        this.streamCleanups.push(() => track.removeEventListener('ended', onExternalTrackEnd));
      }
      if (typeof this.stream.addEventListener === 'function') {
        this.stream.addEventListener('inactive', onExternalTrackEnd);
        this.streamCleanups.push(() =>
          this.stream?.removeEventListener('inactive', onExternalTrackEnd)
        );
      }

      // Live level meter (best-effort AudioContext; never block MediaRecorder startup if Safari suspends non-gesture resume)
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        if (this.ctx) {
          void this.ctx.close().catch(() => undefined);
          this.ctx = null;
        }
        const meterCtx = new AudioCtx();
        this.ctx = meterCtx;
        if (meterCtx.state !== 'running') {
          // Non-blocking resume with short timeout guard so auto-start without tap never hangs on iOS Safari
          void Promise.race([
            meterCtx.resume().catch(() => undefined),
            new Promise((r) => window.setTimeout(r, 250)),
          ]);
        }
        if (gen !== this.startGeneration || !this.stream || !this.ctx) {
          this.cleanupStreams();
          return false;
        }
        const src = this.ctx.createMediaStreamSource(this.stream);
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 512;
        src.connect(this.analyser);
        const data = new Float32Array(this.analyser.fftSize);
        this.meterTimer = window.setInterval(() => {
          if (!this.analyser) return;
          this.analyser.getFloatTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
          const rms = Math.sqrt(sum / data.length);
          this.callbacks.onLevel(Math.min(1, rms * 4.2));
        }, 80);
      }

      this.startedAtMs = Date.now();
      this.callbacks.onElapsed(0);
      this.elapsedTimer = window.setInterval(() => {
        this.callbacks.onElapsed(Math.floor((Date.now() - this.startedAtMs) / 1000));
      }, 500);

      rec.start(1000);
      this.setStatus(
        'recording',
        'Recording locally on this device — tap "Student 2" when students switch seats.'
      );
      return true;
    } catch (err) {
      this.chunks = [];
      this.cleanupStreams();
      this.setStatus(
        'error',
        `Recorder failed to start (${err instanceof Error ? err.message : 'unknown error'}).`
      );
      return false;
    }
  }

  stop(): void {
    if (this.recorder && this.recorder.state === 'recording') {
      this.recorder.stop();
    } else if (this.status === 'starting') {
      this.startGeneration++;
      this.chunks = [];
      this.cleanupStreams();
      this.setStatus('idle', 'Recorder ready.');
    }
  }

  dispose(): void {
    this.startGeneration++;
    if (this.recorder && this.recorder.state === 'recording') {
      try {
        this.recorder.onstop = null;
        this.recorder.ondataavailable = null;
        this.recorder.stop();
      } catch {
        // Ignore stop errors during teardown
      }
    }
    this.chunks = [];
    this.cleanupStreams();
    this.status = 'idle';
  }

  private cleanupStreams(): void {
    if (this.meterTimer !== null) {
      window.clearInterval(this.meterTimer);
      this.meterTimer = null;
    }
    if (this.elapsedTimer !== null) {
      window.clearInterval(this.elapsedTimer);
      this.elapsedTimer = null;
    }
    for (const detach of this.streamCleanups) {
      try {
        detach();
      } catch {
        // Ignore listener removal errors
      }
    }
    this.streamCleanups = [];
    if (this.stream) {
      if (this.ownsStream) {
        this.stream.getTracks().forEach((t) => t.stop());
      }
      this.stream = null;
    }
    this.ownsStream = true;
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.analyser = null;
    this.recorder = null;
    this.callbacks.onLevel(0);
  }
}
