export type AutoRecordState = 'disarmed' | 'armed' | 'recording';
export type AutoRecordNoteSource = 'mic' | 'midi' | 'touch' | 'keyboard';

export interface AutoRecordOptions {
  /** Number of musical note onsets within the trigger window required to auto-start. */
  minNotesToTrigger?: number;
  /** Time window (ms) in which trigger notes must occur. */
  triggerWindowMs?: number;
  /** Silence duration (ms) after the last musical note before auto-stopping and saving. */
  silenceTimeoutMs?: number;
  /** Which note sources are allowed to trigger auto-record (defaults to physical piano mic/midi). */
  allowedSources?: ReadonlyArray<AutoRecordNoteSource>;
}

export type AutoRecordAction =
  | { type: 'none' }
  | { type: 'start-recording'; triggerMidi: number }
  | { type: 'stop-recording'; reason: 'silence-timeout' | 'disarmed' };

/**
 * Deterministic state machine for sound-triggered Auto-Record on Piano Activity.
 * Filters single-pitch tones by requiring multiple clear musical note onsets
 * across >=2 distinct pitches within a short window, then auto-stops after
 * prolonged silence and immediately re-arms.
 */
export class AutoRecordStateMachine {
  private state: AutoRecordState = 'disarmed';
  private recentTriggerNotes: Array<{ midi: number; timestampMs: number }> = [];
  private lastActivityMs = 0;

  private readonly minNotesToTrigger: number;
  private readonly triggerWindowMs: number;
  private readonly silenceTimeoutMs: number;
  private readonly allowedSources: Set<AutoRecordNoteSource>;

  constructor(options: AutoRecordOptions = {}) {
    this.minNotesToTrigger = options.minNotesToTrigger ?? 3;
    this.triggerWindowMs = options.triggerWindowMs ?? 4500;
    this.silenceTimeoutMs = options.silenceTimeoutMs ?? 20_000;
    this.allowedSources = new Set(options.allowedSources ?? ['mic', 'midi']);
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

  /** Disarms auto-record. Returns stop-recording if an auto-started recording was active. */
  disarm(): AutoRecordAction {
    const wasRecording = this.state === 'recording';
    this.state = 'disarmed';
    this.recentTriggerNotes = [];
    this.lastActivityMs = 0;
    return wasRecording ? { type: 'stop-recording', reason: 'disarmed' } : { type: 'none' };
  }

  /** Called when a confirmed musical note onset arrives (by default only physical mic/midi sources trigger). */
  onMusicalNote(
    midi: number,
    nowMs: number,
    source: AutoRecordNoteSource = 'mic'
  ): AutoRecordAction {
    if (this.state === 'disarmed') return { type: 'none' };
    if (!this.allowedSources.has(source)) return { type: 'none' };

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
