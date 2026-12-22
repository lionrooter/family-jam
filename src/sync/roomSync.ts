import { CHORD_LIBRARY } from '../data/chords';
import { MELODY_CATALOG } from '../engine/melodyCoach';
import type { AppMode, LiveJam, RemoteCommand, RoomSharedState } from '../types/music';
import { SONGS } from '../data/songs';

export type SyncTransport = 'websocket' | 'broadcast' | 'connecting' | 'offline';
export type SyncRole = 'display' | 'controller' | 'companion';

export interface RoomSyncStatus {
  transport: SyncTransport;
  peerCount: number;
  displayCount: number;
  companionCount: number;
  roomCode: string;
}

export interface RoomSyncCallbacks {
  onState: (state: RoomSharedState) => void;
  onCommand: (command: RemoteCommand) => void;
  onStatus: (status: RoomSyncStatus) => void;
}

const VALID_MODES = new Set<AppMode>([
  'jam',
  'learn',
  'practice',
  'tuner',
  'lessons',
  'kiosk',
]);
const VALID_SONG_IDS = new Set(SONGS.map((s) => s.id));
const ROOM_CODE_RE = /^[A-Z0-9]{3,12}$/;

export function isValidRoomCode(raw: string): boolean {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return ROOM_CODE_RE.test(cleaned);
}

export function normalizeRoomCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  return ROOM_CODE_RE.test(cleaned) ? cleaned : generateRoomCode();
}

export function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return code;
}

function isChord(value: unknown): value is string {
  return typeof value === 'string' && Object.hasOwn(CHORD_LIBRARY, value);
}

function validateLiveJam(raw: unknown): LiveJam | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const { detectedKey, estimatedBpm, matchedSongId, matchedSongTitle, recentNotesText, highlightedChord } =
    raw as Record<string, unknown>;
  const match = MELODY_CATALOG.find(m => m.title === matchedSongTitle &&
    (matchedSongId === null || m.songId === matchedSongId));
  return {
    detectedKey: typeof detectedKey === 'string' && /^[A-G][#b]? (Major|Minor)$/.test(detectedKey)
      ? detectedKey : null,
    estimatedBpm: typeof estimatedBpm === 'number' && estimatedBpm >= 40 && estimatedBpm <= 180
      ? Math.round(estimatedBpm) : null,
    matchedSongId: match?.songId ?? null,
    matchedSongTitle: match?.title ?? null,
    recentNotesText: typeof recentNotesText === 'string' &&
      /^[A-G]#?-?\d{1,2}( · [A-G]#?-?\d{1,2}){0,11}$/.test(recentNotesText) ? recentNotesText : '',
    highlightedChord: isChord(highlightedChord) ? highlightedChord : null,
  };
}

export function validateCommand(raw: unknown): RemoteCommand | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  switch (c.action) {
    case 'highlightChord':
      return c.chord === null || isChord(c.chord) ? { action: 'highlightChord', chord: c.chord } : null;
    case 'play':
    case 'pause':
    case 'restart':
      return { action: c.action };
    case 'selectSong':
      if (typeof c.songId === 'string' && VALID_SONG_IDS.has(c.songId)) {
        return { action: 'selectSong', songId: c.songId };
      }
      return null;
    case 'setMode':
      if (typeof c.mode === 'string' && VALID_MODES.has(c.mode as AppMode)) {
        return { action: 'setMode', mode: c.mode as AppMode };
      }
      return null;
    case 'setTempo':
      if (typeof c.tempoMultiplier === 'number' && Number.isFinite(c.tempoMultiplier)) {
        return {
          action: 'setTempo',
          tempoMultiplier: Math.max(0.5, Math.min(1.25, c.tempoMultiplier)),
        };
      }
      return null;
    case 'setBacking':
      if (typeof c.enabled === 'boolean') {
        return { action: 'setBacking', enabled: c.enabled };
      }
      return null;
    case 'setMetronome':
      if (typeof c.enabled === 'boolean') {
        return { action: 'setMetronome', enabled: c.enabled };
      }
      return null;
    case 'setLoopSection':
      if (c.sectionId === null || typeof c.sectionId === 'string') {
        return { action: 'setLoopSection', sectionId: c.sectionId };
      }
      return null;
    default:
      return null;
  }
}

export function validateSharedState(raw: unknown): RoomSharedState | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  if (typeof s.mode !== 'string' || !VALID_MODES.has(s.mode as AppMode)) return null;
  if (typeof s.songId !== 'string' || !VALID_SONG_IDS.has(s.songId)) return null;
  if (typeof s.isPlaying !== 'boolean') return null;
  if (typeof s.tempoMultiplier !== 'number' || !Number.isFinite(s.tempoMultiplier)) return null;

  return {
    liveJam: validateLiveJam(s.liveJam),
    mode: s.mode as AppMode,
    songId: s.songId,
    isPlaying: s.isPlaying,
    tempoMultiplier: Math.max(0.5, Math.min(1.25, s.tempoMultiplier)),
    currentBeat:
      typeof s.currentBeat === 'number' && Number.isFinite(s.currentBeat)
        ? Math.max(0, s.currentBeat)
        : 0,
    backingTrackEnabled: typeof s.backingTrackEnabled === 'boolean' ? s.backingTrackEnabled : true,
    metronomeEnabled: typeof s.metronomeEnabled === 'boolean' ? s.metronomeEnabled : false,
    waitForNote: typeof s.waitForNote === 'boolean' ? s.waitForNote : true,
    loopSectionId: typeof s.loopSectionId === 'string' ? s.loopSectionId : null,
    harmonyPercent:
      typeof s.harmonyPercent === 'number' && Number.isFinite(s.harmonyPercent)
        ? Math.max(0, Math.min(100, s.harmonyPercent))
        : 100,
    updatedAt:
      typeof s.updatedAt === 'number' && Number.isFinite(s.updatedAt) ? s.updatedAt : Date.now(),
  };
}

export class RoomSyncClient {
  private roomCode: string;
  private role: SyncRole;
  private callbacks: RoomSyncCallbacks;
  private ws: WebSocket | null = null;
  private channel: BroadcastChannel | null = null;
  private reconnectTimer: number | null = null;
  private destroyed = false;
  private transport: SyncTransport = 'connecting';
  private peerCount = 1;
  private displayCount = 0;
  private companionCount = 0;
  private seenMsgIds: string[] = [];
  private seenSet = new Set<string>();
  private seq = 0;
  private readonly clientId = Math.random().toString(36).slice(2, 10);

  constructor(roomCode: string, role: SyncRole, callbacks: RoomSyncCallbacks) {
    this.roomCode = normalizeRoomCode(roomCode);
    this.role = role;
    this.displayCount = role === 'display' ? 1 : 0;
    this.companionCount = role === 'companion' ? 1 : 0;
    this.callbacks = callbacks;
    this.start();
  }

  private nextMsgId(): string {
    this.seq++;
    return `${this.clientId}-${this.seq}`;
  }

  private rememberMsgId(id: string): boolean {
    if (this.seenSet.has(id)) return false;
    this.seenSet.add(id);
    this.seenMsgIds.push(id);
    if (this.seenMsgIds.length > 200) {
      const oldest = this.seenMsgIds.shift();
      if (oldest) this.seenSet.delete(oldest);
    }
    return true;
  }

  private emitStatus(): void {
    this.callbacks.onStatus({
      transport: this.transport,
      peerCount: this.peerCount,
      displayCount: this.displayCount,
      companionCount: this.companionCount,
      roomCode: this.roomCode,
    });
  }

  private start(): void {
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.channel = new BroadcastChannel(`family-jam-room-${this.roomCode}`);
        this.channel.onmessage = (event) => {
          if (event.data?.type === 'state' && this.transport === 'websocket') return;
          this.handleIncoming(event.data);
        };
      } catch {
        this.channel = null;
      }
    }

    this.connectWebSocket();
  }

  private connectWebSocket(): void {
    if (this.destroyed || typeof window === 'undefined' || typeof WebSocket === 'undefined') {
      this.transport = this.channel ? 'broadcast' : 'offline';
      this.emitStatus();
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws?room=${encodeURIComponent(
      this.roomCode
    )}&role=${encodeURIComponent(this.role)}`;
    this.transport = 'connecting';
    this.emitStatus();

    try {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        if (this.destroyed) {
          ws.close();
          return;
        }
        this.transport = 'websocket';
        this.emitStatus();
      };

      ws.onmessage = (event) => {
        if (typeof event.data !== 'string') return;
        try {
          const parsed = JSON.parse(event.data);
          this.handleIncoming(parsed);
        } catch {
          // Ignore malformed packets
        }
      };

      ws.onclose = () => {
        if (this.destroyed) return;
        this.ws = null;
        this.transport = this.channel ? 'broadcast' : 'offline';
        this.peerCount = 1;
        this.displayCount = this.role === 'display' ? 1 : 0;
        this.companionCount = this.role === 'companion' ? 1 : 0;
        this.emitStatus();
        this.reconnectTimer = window.setTimeout(() => this.connectWebSocket(), 3500);
      };

      ws.onerror = () => {
        // onclose handles fallback & reconnect
      };
    } catch {
      this.transport = this.channel ? 'broadcast' : 'offline';
      this.emitStatus();
    }
  }

  private handleIncoming(msg: unknown): void {
    if (this.destroyed || !msg || typeof msg !== 'object') return;
    const record = msg as Record<string, unknown>;

    if (typeof record.msgId === 'string' && !this.rememberMsgId(record.msgId)) {
      return;
    }

    if (record.type === 'peers' && typeof record.count === 'number') {
      this.peerCount = record.count;
      if (typeof record.companionCount === 'number') this.companionCount = record.companionCount;
      if (typeof record.displayCount === 'number') {
        this.displayCount = record.displayCount;
      }
      this.emitStatus();
    } else if (record.type === 'state' && this.role !== 'display') {
      const valid = validateSharedState(record.payload);
      if (valid) {
        if (this.displayCount === 0 && this.transport === 'broadcast') {
          this.displayCount = 1;
          this.emitStatus();
        }
        this.callbacks.onState(valid);
      }
    } else if (record.type === 'command') {
      const valid = validateCommand(record.payload);
      if (valid) {
        this.callbacks.onCommand(valid);
      }
    }
  }

  publishState(state: RoomSharedState): void {
    if (this.role !== 'display') return;
    const msgId = this.nextMsgId();
    this.rememberMsgId(msgId);
    const packet = { type: 'state', room: this.roomCode, msgId, payload: state };
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(packet));
    }
    this.channel?.postMessage(packet);
  }

  sendCommand(command: RemoteCommand): void {
    const msgId = this.nextMsgId();
    this.rememberMsgId(msgId);
    const packet = { type: 'command', room: this.roomCode, msgId, payload: command };
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(packet));
    }
    this.channel?.postMessage(packet);
  }

  destroy(): void {
    this.destroyed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    if (this.channel) {
      this.channel.close();
      this.channel = null;
    }
  }
}
