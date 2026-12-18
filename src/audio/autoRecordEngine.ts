export type AutoRecordState = 'disarmed' | 'armed' | 'recording';

export interface AutoRecordOptions {
  /** Number of distinct musical note onsets within the trigger window required to auto-start. */
  minNotesToTrigger?: number;
  /** Time window (ms) in which trigger notes must occur. */
  triggerWindowMs?: number;
  /** Silence duration (ms) after the last musical note before auto-stopping and saving. */
  silenceTimeoutMs?: number;
}

export type AutoRecordAction =
  | { type: 'none' }
  | { type: 'start-recording'; triggerMidi: number }
  | { type: 'stop-recording'; reason: 'silence-timeout' };

/**
 * Deterministic state machine for sound-triggered Auto-Record on Piano Activity.
 * Rejects stray room noises/speech by requiring multiple clear musical note onsets
 * within a short window, then auto-stops after prolonged silence and re-arms.
 */
export class AutoRecordStateMachine {
  private state: AutoRecordState = 'disarmed';
  private recentTriggerNotes: Array<{ midi: number; timestampMs: number }> = [];
  private lastActivityMs = 0;

  private readonly minNotesToTrigger: number;
  private readonly triggerWindowMs: number;
  private readonly silenceTimeoutMs: number;

  constructor(options: AutoRecordOptions = {}) {
    this.minNotesToTrigger = options.minNotesToTrigger ?? 3;
    this.triggerWindowMs = options.triggerWindowMs ?? 4500;
    this.silenceTimeoutMs = options.silenceTimeoutMs ?? 20_000;
  }

  getState(): AutoRecordState {
    return this.state;
  }

  getSilenceCountdownSec(nowMs: number): number | null {
    if (this.state !== 'recording' || this.lastActivityMs === 0) return null;
    const remainingMs = Math.max(0, this.silenceTimeoutMs - (nowMs - this.lastActivityMs));
    return Math.ceil(remainingMs / 1000);
  }

  arm(): void {
    this.state = 'armed';
    this.recentTriggerNotes = [];
    this.lastActivityMs = 0;
  }

  disarm(): void {
    this.state = 'disarmed';
    this.recentTriggerNotes = [];
    this.lastActivityMs = 0;
  }

  /** Called when a confirmed musical note onset arrives (from MPM mic pitch or MIDI or touch). */
  onMusicalNote(midi: number, nowMs: number): AutoRecordAction {
    if (this.state === 'disarmed') return { type: 'none' };

    if (this.state === 'recording') {
      this.lastActivityMs = nowMs;
      return { type: 'none' };
    }

    // Armed state: prune stale trigger notes outside triggerWindowMs
    this.recentTriggerNotes = this.recentTriggerNotes.filter(
      (n) => nowMs - n.timestampMs <= this.triggerWindowMs
    );
    this.recentTriggerNotes.push({ midi, timestampMs: nowMs });

    // Require minNotesToTrigger notes AND at least 2 distinct pitches (filters single-tone hum/beeps)
    const distinctPitches = new Set(this.recentTriggerNotes.map((n) => n.midi));
    if (
      this.recentTriggerNotes.length >= this.minNotesToTrigger &&
      distinctPitches.size >= 2
    ) {
      this.state = 'recording';
      this.lastActivityMs = nowMs;
      this.recentTriggerNotes = [];
      return { type: 'start-recording', triggerMidi: midi };
    }

    return { type: 'none' };
  }

  /** Periodic tick (e.g. every 1s) to detect end-of-practice silence timeout. */
  onTick(nowMs: number): AutoRecordAction {
    if (this.state !== 'recording') return { type: 'none' };
    if (this.lastActivityMs > 0 && nowMs - this.lastActivityMs >= this.silenceTimeoutMs) {
      this.state = 'armed';
      this.recentTriggerNotes = [];
      this.lastActivityMs = 0;
      return { type: 'stop-recording', reason: 'silence-timeout' };
    }
    return { type: 'none' };
  }
}
