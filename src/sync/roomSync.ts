import type { RemoteCommand, RoomSharedState } from '../types/music';

export type SyncTransport = 'websocket' | 'broadcast' | 'connecting' | 'offline';

export interface RoomSyncCallbacks {
  onState: (state: RoomSharedState) => void;
  onCommand: (command: RemoteCommand) => void;
  onStatus: (status: { transport: SyncTransport; peerCount: number; roomCode: string }) => void;
}

export function normalizeRoomCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  return cleaned.length >= 3 ? cleaned : 'JAM4';
}

export function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return code;
}

export class RoomSyncClient {
  private roomCode: string;
  private callbacks: RoomSyncCallbacks;
  private ws: WebSocket | null = null;
  private channel: BroadcastChannel | null = null;
  private reconnectTimer: number | null = null;
  private destroyed = false;
  private transport: SyncTransport = 'connecting';
  private peerCount = 1;

  constructor(roomCode: string, callbacks: RoomSyncCallbacks) {
    this.roomCode = normalizeRoomCode(roomCode);
    this.callbacks = callbacks;
    this.start();
  }

  private emitStatus(): void {
    this.callbacks.onStatus({
      transport: this.transport,
      peerCount: this.peerCount,
      roomCode: this.roomCode,
    });
  }

  private start(): void {
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.channel = new BroadcastChannel(`family-jam-room-${this.roomCode}`);
        this.channel.onmessage = (event) => {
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
    const wsUrl = `${protocol}//${window.location.host}/ws?room=${encodeURIComponent(this.roomCode)}`;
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
    if (!msg || typeof msg !== 'object') return;
    const record = msg as Record<string, unknown>;
    if (record.type === 'peers' && typeof record.count === 'number') {
      this.peerCount = record.count;
      this.emitStatus();
    } else if (record.type === 'state' && record.payload && typeof record.payload === 'object') {
      this.callbacks.onState(record.payload as RoomSharedState);
    } else if (record.type === 'command' && record.payload && typeof record.payload === 'object') {
      this.callbacks.onCommand(record.payload as RemoteCommand);
    }
  }

  publishState(state: RoomSharedState): void {
    const packet = { type: 'state', room: this.roomCode, payload: state };
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(packet));
    }
    this.channel?.postMessage(packet);
  }

  sendCommand(command: RemoteCommand): void {
    const packet = { type: 'command', room: this.roomCode, payload: command };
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
