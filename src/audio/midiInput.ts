export type MidiStatus = 'idle' | 'connected' | 'no-devices' | 'unsupported' | 'denied';

export interface MidiStateSnapshot {
  status: MidiStatus;
  devices: string[];
  message: string;
}

export interface MidiNoteHandlers {
  onNoteOn: (midi: number, velocity: number) => void;
  onNoteOff: (midi: number) => void;
  onStateChange: (snapshot: MidiStateSnapshot) => void;
}

export class WebMidiInput {
  private access: MIDIAccess | null = null;
  private handlers: MidiNoteHandlers;
  private sustainDown = false;
  private sustainedNotes = new Set<number>();
  private activeNotes = new Set<number>();
  private disposed = false;

  constructor(handlers: MidiNoteHandlers) {
    this.handlers = handlers;
  }

  async connect(): Promise<boolean> {
    if (typeof navigator === 'undefined' || typeof navigator.requestMIDIAccess !== 'function') {
      this.handlers.onStateChange({
        status: 'unsupported',
        devices: [],
        message:
          'Web MIDI is unavailable in this browser (e.g. iPad Safari). Use the multi-touch piano or acoustic microphone instead.',
      });
      return false;
    }

    try {
      const access = await navigator.requestMIDIAccess({ sysex: false });
      if (this.disposed) return false;
      this.access = access;
      this.bindInputs();
      this.access.onstatechange = () => this.bindInputs();
      return true;
    } catch {
      if (this.disposed) return false;
      this.handlers.onStateChange({
        status: 'denied',
        devices: [],
        message:
          'Web MIDI permission was denied. Check browser site permissions or use Touch Piano / Acoustic Mic.',
      });
      return false;
    }
  }

  private releaseAllActiveNotes(): void {
    const toRelease = new Set([...this.activeNotes, ...this.sustainedNotes]);
    this.activeNotes.clear();
    this.sustainedNotes.clear();
    this.sustainDown = false;
    for (const note of toRelease) {
      this.handlers.onNoteOff(note);
    }
  }

  private bindInputs(): void {
    if (!this.access || this.disposed) return;
    const names: string[] = [];

    for (const input of this.access.inputs.values()) {
      if (input.state === 'connected') {
        names.push(input.name || 'USB MIDI Keyboard');
        input.onmidimessage = (event) => this.handleMessage(event);
      } else {
        input.onmidimessage = null;
      }
    }

    if (names.length === 0 && (this.activeNotes.size > 0 || this.sustainedNotes.size > 0)) {
      this.releaseAllActiveNotes();
    }

    if (names.length > 0) {
      this.handlers.onStateChange({
        status: 'connected',
        devices: names,
        message: `Connected: ${names.join(', ')}`,
      });
    } else {
      this.handlers.onStateChange({
        status: 'no-devices',
        devices: [],
        message: 'Web MIDI ready — plug in a USB MIDI keyboard to play automatically.',
      });
    }
  }

  private handleMessage(event: MIDIMessageEvent): void {
    const data = event.data;
    if (!data || data.length < 2) return;
    const status = data[0] & 0xf0;
    const data1 = data[1];
    const data2 = data.length > 2 ? data[2] : 0;

    if (status === 0x90 && data2 > 0) {
      this.sustainedNotes.delete(data1);
      this.activeNotes.add(data1);
      this.handlers.onNoteOn(data1, data2 / 127);
    } else if (status === 0x80 || (status === 0x90 && data2 === 0)) {
      if (this.sustainDown) {
        this.sustainedNotes.add(data1);
      } else {
        this.activeNotes.delete(data1);
        this.handlers.onNoteOff(data1);
      }
    } else if (status === 0xb0 && data1 === 64) {
      const nextDown = data2 >= 64;
      if (this.sustainDown && !nextDown) {
        for (const note of this.sustainedNotes) {
          this.activeNotes.delete(note);
          this.handlers.onNoteOff(note);
        }
        this.sustainedNotes.clear();
      }
      this.sustainDown = nextDown;
    } else if (status === 0xb0 && (data1 === 120 || data1 === 123)) {
      // All Sound Off / All Notes Off
      this.releaseAllActiveNotes();
    }
  }

  disconnect(): void {
    this.disposed = true;
    this.releaseAllActiveNotes();
    if (!this.access) return;
    for (const input of this.access.inputs.values()) {
      input.onmidimessage = null;
    }
    this.access.onstatechange = null;
    this.access = null;
  }
}
