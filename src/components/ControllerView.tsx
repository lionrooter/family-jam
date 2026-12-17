import React, { useEffect, useState } from 'react';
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
import { isValidRoomCode, type SyncTransport } from '../sync/roomSync';

interface ControllerViewProps {
  songs: Song[];
  roomCode: string;
  syncTransport: SyncTransport;
  peerCount: number;
  displayCount: number;
  displayConfirmed: boolean;
  remoteState: RoomSharedState;
  onChangeRoomCode: (code: string) => void;
  onSendCommand: (cmd: RemoteCommand) => void;
}

export const ControllerView: React.FC<ControllerViewProps> = ({
  songs,
  roomCode,
  syncTransport,
  peerCount,
  displayCount,
  displayConfirmed,
  remoteState,
  onChangeRoomCode,
  onSendCommand,
}) => {
  const [draftCode, setDraftCode] = useState(roomCode);
  const [codeError, setCodeError] = useState<string | null>(null);

  useEffect(() => {
    setDraftCode(roomCode);
    setCodeError(null);
  }, [roomCode]);

  const currentSong = songs.find((s) => s.id === remoteState.songId) ?? songs[0];
  const tempoPct = Math.round(remoteState.tempoMultiplier * 100);
  const effectiveBpm = Math.round(currentSong.bpm * remoteState.tempoMultiplier);
  const isPairedWithDisplay =
    (syncTransport === 'websocket' && (displayCount > 0 || (peerCount > 1 && displayConfirmed))) ||
    (syncTransport === 'broadcast' && displayConfirmed);

  const adjustTempo = (deltaPct: number) => {
    const nextPct = Math.max(50, Math.min(125, tempoPct + deltaPct));
    onSendCommand({ action: 'setTempo', tempoMultiplier: nextPct / 100 });
  };

  let statusLabel = 'Disconnected';
  let statusClass = 'bg-rose-500/20 text-rose-200';
  if (syncTransport === 'connecting') {
    statusLabel = 'Connecting…';
    statusClass = 'bg-slate-800 text-slate-300';
  } else if (isPairedWithDisplay) {
    statusLabel =
      syncTransport === 'websocket' ? `Synced (${peerCount})` : 'Local Tab Synced';
    statusClass = 'bg-emerald-400/20 text-emerald-300';
  } else if (syncTransport === 'websocket') {
    statusLabel = 'Waiting for Display…';
    statusClass = 'bg-amber-400/20 text-amber-200';
  } else if (syncTransport === 'broadcast') {
    statusLabel = 'Waiting for Local Tab…';
    statusClass = 'bg-sky-400/20 text-sky-200';
  }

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
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold ${statusClass}`}
            data-testid="controller-sync-status"
          >
            <Radio className="h-3.5 w-3.5" />
            {statusLabel}
          </span>
        </div>

        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!isValidRoomCode(draftCode)) {
              setCodeError('Enter a 3–12 character room code (letters & numbers).');
              return;
            }
            setCodeError(null);
            onChangeRoomCode(draftCode.trim().toUpperCase());
          }}
        >
          <input
            type="text"
            value={draftCode}
            onChange={(e) => {
              setDraftCode(e.target.value.toUpperCase());
              setCodeError(null);
            }}
            maxLength={12}
            aria-label="Room pairing code"
            data-testid="controller-room-input"
            placeholder="Room code (e.g. SYNC9)"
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
        {codeError && (
          <p className="mt-1.5 text-xs font-semibold text-rose-300" role="alert">
            {codeError}
          </p>
        )}
        {!isPairedWithDisplay && (
          <p className="mt-2 text-xs text-slate-400" data-testid="controller-unpaired-hint">
            Open Family Jam or Kiosk with room <strong className="text-amber-300">{roomCode}</strong> on
            your display screen to pair live controls.
          </p>
        )}
      </section>

      {/* Now Playing & Big Transport Buttons */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/95 p-4 shadow-xl">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase text-slate-400">
              {isPairedWithDisplay ? 'Display Status' : 'Not Yet Paired'}
            </div>
            <div
              className="truncate text-lg font-black text-white"
              data-testid="controller-active-song"
            >
              {currentSong.title}
            </div>
          </div>
          <span className="shrink-0 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-extrabold text-amber-300">
            {!isPairedWithDisplay ? 'Standby' : remoteState.isPlaying ? 'Playing' : 'Paused'}
          </span>
        </div>

        <div className="mt-3.5 grid grid-cols-3 gap-2.5">
          <button
            type="button"
            data-testid="controller-play-pause"
            disabled={!isPairedWithDisplay}
            onClick={() =>
              onSendCommand({ action: remoteState.isPlaying ? 'pause' : 'play' })
            }
            className={`col-span-2 flex min-h-[58px] items-center justify-center gap-2 rounded-2xl text-base font-black shadow-lg disabled:opacity-45 ${
              remoteState.isPlaying && isPairedWithDisplay
                ? 'bg-amber-400 text-slate-950 active:scale-[0.98]'
                : 'bg-emerald-400 text-slate-950 active:scale-[0.98]'
            }`}
          >
            {remoteState.isPlaying && isPairedWithDisplay ? (
              <Pause className="h-5 w-5" />
            ) : (
              <Play className="h-5 w-5" />
            )}
            {remoteState.isPlaying && isPairedWithDisplay ? 'Pause' : 'Play'}
          </button>

          <button
            type="button"
            data-testid="controller-restart"
            disabled={!isPairedWithDisplay}
            onClick={() => onSendCommand({ action: 'restart' })}
            className="flex min-h-[58px] flex-col items-center justify-center rounded-2xl border border-slate-700 bg-slate-800 text-xs font-bold text-slate-200 active:scale-[0.98] disabled:opacity-45"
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
            disabled={!isPairedWithDisplay}
            onClick={() => adjustTempo(-10)}
            aria-label="Decrease tempo"
            className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-800 text-white hover:bg-slate-700 disabled:opacity-45"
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
            disabled={!isPairedWithDisplay}
            onClick={() => adjustTempo(10)}
            aria-label="Increase tempo"
            className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-800 text-white hover:bg-slate-700 disabled:opacity-45"
          >
            <Plus className="h-5 w-5" />
          </button>
        </div>

        {/* Audio & Display Mode Toggles (explicit boolean commands) */}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!isPairedWithDisplay}
            onClick={() =>
              onSendCommand({ action: 'setBacking', enabled: !remoteState.backingTrackEnabled })
            }
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border text-xs font-bold disabled:opacity-45 ${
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
            disabled={!isPairedWithDisplay}
            onClick={() =>
              onSendCommand({ action: 'setMetronome', enabled: !remoteState.metronomeEnabled })
            }
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border text-xs font-bold disabled:opacity-45 ${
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
                disabled={!isPairedWithDisplay}
                data-testid={`controller-mode-${mode}`}
                onClick={() => onSendCommand({ action: 'setMode', mode })}
                className={`min-h-[44px] rounded-xl px-2 py-2 text-xs font-extrabold disabled:opacity-45 ${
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
                disabled={!isPairedWithDisplay}
                data-testid={`controller-song-${song.id}`}
                onClick={() => onSendCommand({ action: 'selectSong', songId: song.id })}
                className={`flex min-h-[50px] w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition disabled:opacity-45 ${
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
