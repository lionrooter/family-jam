import React, { useState } from 'react';
import {
  Minus,
  Music2,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Timer,
  Volume2,
  Waves,
} from 'lucide-react';
import type { AppMode, RemoteCommand, RoomSharedState, Song } from '../types/music';
import type { SyncTransport } from '../sync/roomSync';

interface ControllerViewProps {
  songs: Song[];
  roomCode: string;
  syncTransport: SyncTransport;
  peerCount: number;
  remoteState: RoomSharedState;
  onChangeRoomCode: (code: string) => void;
  onSendCommand: (cmd: RemoteCommand) => void;
}

export const ControllerView: React.FC<ControllerViewProps> = ({
  songs,
  roomCode,
  syncTransport,
  peerCount,
  remoteState,
  onChangeRoomCode,
  onSendCommand,
}) => {
  const [draftCode, setDraftCode] = useState(roomCode);
  const currentSong = songs.find((s) => s.id === remoteState.songId) ?? songs[0];
  const tempoPct = Math.round(remoteState.tempoMultiplier * 100);
  const effectiveBpm = Math.round(currentSong.bpm * remoteState.tempoMultiplier);

  const adjustTempo = (deltaPct: number) => {
    const nextPct = Math.max(50, Math.min(125, tempoPct + deltaPct));
    onSendCommand({ action: 'setTempo', tempoMultiplier: nextPct / 100 });
  };

  return (
    <div className="mx-auto max-w-md space-y-3.5 pb-6" data-testid="controller-view">
      {/* Room Pairing Header */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/95 p-4 shadow-xl">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-widest text-sky-300">
              Remote Controller
            </span>
            <h1 className="text-lg font-black text-white">Piano Bench Remote</h1>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold ${
              syncTransport === 'websocket'
                ? 'bg-emerald-400/20 text-emerald-300'
                : syncTransport === 'broadcast'
                ? 'bg-sky-400/20 text-sky-300'
                : 'bg-slate-800 text-slate-400'
            }`}
            data-testid="controller-sync-status"
          >
            <Radio className="h-3.5 w-3.5" />
            {syncTransport === 'websocket'
              ? `Synced (${peerCount})`
              : syncTransport === 'broadcast'
              ? 'Local Tab Sync'
              : 'Connecting…'}
          </span>
        </div>

        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onChangeRoomCode(draftCode);
          }}
        >
          <input
            type="text"
            value={draftCode}
            onChange={(e) => setDraftCode(e.target.value.toUpperCase())}
            maxLength={12}
            aria-label="Room pairing code"
            data-testid="controller-room-input"
            placeholder="Room code (e.g. JAM4)"
            className="min-h-[44px] flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 text-sm font-black tracking-widest text-white uppercase focus:border-amber-400 focus:outline-none"
          />
          <button
            type="submit"
            data-testid="controller-join-btn"
            className="min-h-[44px] rounded-xl bg-sky-400 px-4 text-sm font-black text-slate-950 hover:bg-sky-300"
          >
            Join
          </button>
        </form>
      </section>

      {/* Now Playing & Big Transport Buttons */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/95 p-4 shadow-xl">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase text-slate-400">Now Selected</div>
            <div
              className="truncate text-lg font-black text-white"
              data-testid="controller-active-song"
            >
              {currentSong.title}
            </div>
          </div>
          <span className="shrink-0 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-extrabold text-amber-300">
            {remoteState.isPlaying ? 'Playing' : 'Paused'}
          </span>
        </div>

        <div className="mt-3.5 grid grid-cols-3 gap-2.5">
          <button
            type="button"
            data-testid="controller-play-pause"
            onClick={() =>
              onSendCommand({ action: remoteState.isPlaying ? 'pause' : 'play' })
            }
            className={`col-span-2 flex min-h-[58px] items-center justify-center gap-2 rounded-2xl text-base font-black shadow-lg ${
              remoteState.isPlaying
                ? 'bg-amber-400 text-slate-950 active:scale-[0.98]'
                : 'bg-emerald-400 text-slate-950 active:scale-[0.98]'
            }`}
          >
            {remoteState.isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
            {remoteState.isPlaying ? 'Pause' : 'Play'}
          </button>

          <button
            type="button"
            data-testid="controller-restart"
            onClick={() => onSendCommand({ action: 'restart' })}
            className="flex min-h-[58px] flex-col items-center justify-center rounded-2xl border border-slate-700 bg-slate-800 text-xs font-bold text-slate-200 active:scale-[0.98]"
          >
            <RotateCcw className="mb-0.5 h-5 w-5" />
            Restart
          </button>
        </div>

        {/* Tempo Controls */}
        <div className="mt-3.5 flex items-center justify-between gap-2 rounded-xl bg-slate-950/80 p-3">
          <button
            type="button"
            data-testid="controller-tempo-down"
            onClick={() => adjustTempo(-10)}
            aria-label="Decrease tempo"
            className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-800 text-white hover:bg-slate-700"
          >
            <Minus className="h-5 w-5" />
          </button>
          <div className="text-center">
            <div className="text-xs font-bold text-slate-400">Tempo</div>
            <div className="text-lg font-black text-amber-300" data-testid="controller-tempo-value">
              {tempoPct}% · {effectiveBpm} BPM
            </div>
          </div>
          <button
            type="button"
            data-testid="controller-tempo-up"
            onClick={() => adjustTempo(10)}
            aria-label="Increase tempo"
            className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-800 text-white hover:bg-slate-700"
          >
            <Plus className="h-5 w-5" />
          </button>
        </div>

        {/* Audio & Display Mode Toggles */}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onSendCommand({ action: 'toggleBacking' })}
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border text-xs font-bold ${
              remoteState.backingTrackEnabled
                ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                : 'border-slate-700 bg-slate-800 text-slate-400'
            }`}
          >
            <Volume2 className="h-4 w-4" />
            Backing {remoteState.backingTrackEnabled ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={() => onSendCommand({ action: 'toggleMetronome' })}
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border text-xs font-bold ${
              remoteState.metronomeEnabled
                ? 'border-amber-400/50 bg-amber-400/15 text-amber-200'
                : 'border-slate-700 bg-slate-800 text-slate-400'
            }`}
          >
            <Timer className="h-4 w-4" />
            Click {remoteState.metronomeEnabled ? 'ON' : 'OFF'}
          </button>
        </div>

        {/* Switch Display Screen Mode */}
        <div className="mt-3">
          <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Switch Display Mode
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                ['jam', 'Family Jam'],
                ['learn', 'Learn'],
                ['practice', 'Practice'],
                ['tuner', 'Open Tuner'],
                ['kiosk', 'Kiosk'],
              ] as Array<[AppMode, string]>
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                data-testid={`controller-mode-${mode}`}
                onClick={() => onSendCommand({ action: 'setMode', mode })}
                className={`min-h-[42px] rounded-xl px-2 py-2 text-xs font-extrabold ${
                  remoteState.mode === mode
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {mode === 'tuner' ? (
                  <span className="inline-flex items-center gap-1">
                    <Waves className="h-3.5 w-3.5" />
                    {label}
                  </span>
                ) : (
                  label
                )}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Quick Song Picker */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/95 p-4 shadow-xl">
        <div className="mb-2.5 flex items-center gap-2 text-sm font-extrabold text-white">
          <Music2 className="h-4 w-4 text-amber-300" />
          Pick a Song ({songs.length})
        </div>
        <div className="space-y-2">
          {songs.map((song) => {
            const active = song.id === remoteState.songId;
            return (
              <button
                key={song.id}
                type="button"
                data-testid={`controller-song-${song.id}`}
                onClick={() => onSendCommand({ action: 'selectSong', songId: song.id })}
                className={`flex min-h-[50px] w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition ${
                  active
                    ? 'border-amber-400 bg-amber-400/15 text-white'
                    : 'border-slate-800 bg-slate-950/75 text-slate-200 hover:border-slate-600'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold">{song.title}</div>
                  <div className="text-[11px] text-slate-400">
                    {song.keySignature} · {song.bpm} BPM
                  </div>
                </div>
                {active && (
                  <span className="shrink-0 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-black uppercase text-slate-950">
                    Active
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
