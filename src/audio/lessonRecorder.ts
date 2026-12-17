export type RecorderStatus = 'idle' | 'recording' | 'stopped' | 'error';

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
    if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(c.mimeType)) {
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

  constructor(callbacks: LessonRecorderCallbacks) {
    this.callbacks = callbacks;
  }

  async start(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    if (!window.isSecureContext) {
      this.callbacks.onStatusChange(
        'error',
        'Lesson recording requires HTTPS (or localhost). Open Family Jam over HTTPS to record locally.'
      );
      return false;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      this.callbacks.onStatusChange(
        'error',
        'This browser does not support MediaRecorder audio capture. Try iPad Safari 16+ or Chromium.'
      );
      return false;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: true,
        },
        video: false,
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      const msg =
        name === 'NotAllowedError' || name === 'PermissionDeniedError'
          ? 'Microphone permission was denied. Allow Microphone access in browser settings and tap Record again.'
          : `Could not access microphone (${err instanceof Error ? err.message : 'unknown error'}).`;
      this.callbacks.onStatusChange('error', msg);
      return false;
    }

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
        const url = URL.createObjectURL(blob);
        const durationSec = Math.max(1, Math.round((Date.now() - this.startedAtMs) / 1000));
        this.cleanupStreams();
        this.callbacks.onClipReady({
          blob,
          url,
          mimeType,
          extension: mimeType.includes('mp4') ? 'm4a' : this.chosen.extension,
          durationSec,
          createdAt: new Date().toISOString(),
        });
        this.callbacks.onStatusChange(
          'stopped',
          'Recording saved locally in browser memory. Download audio & markers or send to your local analyzer.'
        );
      };

      for (const track of this.stream.getAudioTracks()) {
        track.onended = () => {
          if (this.recorder && this.recorder.state === 'recording') {
            this.recorder.stop();
          }
        };
      }

      // Live level meter
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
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
      this.callbacks.onStatusChange(
        'recording',
        'Recording locally on this device — tap "Next Student Turn" when students switch seats.'
      );
      return true;
    } catch (err) {
      this.cleanupStreams();
      this.callbacks.onStatusChange(
        'error',
        `Recorder failed to start (${err instanceof Error ? err.message : 'unknown error'}).`
      );
      return false;
    }
  }

  stop(): void {
    if (this.recorder && this.recorder.state === 'recording') {
      this.recorder.stop();
    } else {
      this.cleanupStreams();
      this.callbacks.onStatusChange('idle', 'Recorder ready.');
    }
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
    if (this.stream) {
      this.stream.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      this.stream = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.analyser = null;
    this.recorder = null;
    this.callbacks.onLevel(0);
  }
}
