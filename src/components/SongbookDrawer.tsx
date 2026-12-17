import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Music2, Search, Sparkles, X } from 'lucide-react';
import type { Song, SongProgress } from '../types/music';

interface SongbookDrawerProps {
  open: boolean;
  songs: Song[];
  currentSongId: string;
  isPlaying: boolean;
  progress: Record<string, SongProgress>;
  onSelectSong: (songId: string) => void;
  onClose: () => void;
}

export const SongbookDrawer: React.FC<SongbookDrawerProps> = ({
  open,
  songs,
  currentSongId,
  isPlaying,
  progress,
  onSelectSong,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [levelFilter, setLevelFilter] = useState<'all' | Song['level']>('all');
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return songs.filter((song) => {
      if (levelFilter !== 'all' && song.level !== levelFilter) return false;
      if (!q) return true;
      return (
        song.title.toLowerCase().includes(q) ||
        song.subtitle.toLowerCase().includes(q) ||
        song.composer.toLowerCase().includes(q) ||
        song.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [songs, query, levelFilter]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Songbook library"
      data-testid="songbook-drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="flex h-full w-full max-w-xl flex-col border-l border-slate-700/80 bg-slate-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400/15 text-amber-300">
              <Music2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-white">Songbook ({songs.length})</h2>
              <p className="text-xs text-slate-400">
                Public-domain & original Family Jam arrangements
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close songbook"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-slate-800 text-slate-200 hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Search & filters */}
        <div className="space-y-3 border-b border-slate-800 px-5 py-3.5">
          <label className="relative block">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search title, tag, or style (e.g. waltz, classical, kids)…"
              data-testid="songbook-search"
              className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pr-4 pl-10 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
          </label>

          <div className="flex flex-wrap gap-2">
            {(['all', 'beginner', 'intermediate', 'ensemble'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLevelFilter(lvl)}
                className={`min-h-[44px] rounded-full px-4 py-2 text-xs font-bold capitalize transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                  levelFilter === lvl
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {lvl === 'all' ? `All (${songs.length})` : lvl}
              </button>
            ))}
          </div>
        </div>

        {/* Song list */}
        <div className="flex-1 space-y-2.5 overflow-y-auto px-5 py-4">
          {filtered.length === 0 ? (
            <div
              className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-700 bg-slate-950/60 px-6 py-12 text-center"
              data-testid="songbook-empty"
            >
              <Sparkles className="mb-3 h-8 w-8 text-amber-400" />
              <p className="text-base font-bold text-white">No songs match “{query}”</p>
              <p className="mt-1 text-sm text-slate-400">
                Try clearing your search or switching difficulty filters to explore all {songs.length}{' '}
                songs.
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setLevelFilter('all');
                }}
                className="mt-4 min-h-[44px] rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300"
              >
                Reset Songbook Filters
              </button>
            </div>
          ) : (
            filtered.map((song) => {
              const selected = song.id === currentSongId;
              const stat = progress[song.id];
              return (
                <button
                  key={song.id}
                  type="button"
                  data-testid={`songbook-item-${song.id}`}
                  onClick={() => {
                    onSelectSong(song.id);
                    onClose();
                  }}
                  className={`w-full rounded-2xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                    selected
                      ? 'border-amber-400 bg-amber-400/10 shadow-lg shadow-amber-500/10'
                      : 'border-slate-800 bg-slate-950/70 hover:border-slate-600 hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-extrabold text-white">{song.title}</h3>
                        {selected && (
                          <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-black uppercase text-slate-950">
                            {isPlaying ? 'Playing' : 'Selected'}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-400">{song.subtitle}</p>
                    </div>
                    <span className="shrink-0 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-bold text-slate-200">
                      {song.bpm} BPM
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                    <span className="rounded-md bg-slate-800 px-2 py-0.5 text-sky-300">
                      {song.keySignature}
                    </span>
                    <span className="rounded-md bg-slate-800 px-2 py-0.5 text-slate-300">
                      {song.timeSignature[0]}/{song.timeSignature[1]}
                    </span>
                    <span className="rounded-md bg-slate-800 px-2 py-0.5 capitalize text-emerald-300">
                      {song.level}
                    </span>
                    {song.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md bg-slate-800/70 px-2 py-0.5 text-slate-400"
                      >
                        {tag}
                      </span>
                    ))}
                    {stat && (
                      <span className="ml-auto text-amber-300">
                        Best {stat.bestHarmony}% · {stat.sessions}×
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
