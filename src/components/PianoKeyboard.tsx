import React, { useMemo, useRef } from 'react';
import { midiToNoteName } from '../audio/pitchEngine';
import type { Hand } from '../types/music';

export interface KeyCue {
  midi: number;
  hand: Hand;
  finger?: 1 | 2 | 3 | 4 | 5;
}

export interface PianoKeyGeometry {
  midi: number;
  isBlack: boolean;
  /** Left position as percentage [0..100] */
  leftPct: number;
  /** Width as percentage [0..100] */
  widthPct: number;
  label: string;
}

const BLACK_SEMITONES = new Set([1, 3, 6, 8, 10]);

export function isBlackKey(midi: number): boolean {
  return BLACK_SEMITONES.has(((midi % 12) + 12) % 12);
}

export function buildKeyboardLayout(startMidi: number, endMidi: number): PianoKeyGeometry[] {
  const whiteNotes: number[] = [];
  for (let m = startMidi; m <= endMidi; m++) {
    if (!isBlackKey(m)) whiteNotes.push(m);
  }
  const whiteCount = whiteNotes.length;
  const whiteWidth = 100 / Math.max(1, whiteCount);
  const blackWidth = whiteWidth * 0.62;

  const layout: PianoKeyGeometry[] = [];
  let whiteIdx = 0;

  for (let m = startMidi; m <= endMidi; m++) {
    if (!isBlackKey(m)) {
      layout.push({
        midi: m,
        isBlack: false,
        leftPct: whiteIdx * whiteWidth,
        widthPct: whiteWidth,
        label: midiToNoteName(m),
      });
      whiteIdx++;
    } else {
      const leftPct = whiteIdx * whiteWidth - blackWidth / 2;
      layout.push({
        midi: m,
        isBlack: true,
        leftPct,
        widthPct: blackWidth,
        label: midiToNoteName(m),
      });
    }
  }

  return layout;
}

interface PianoKeyboardProps {
  startMidi?: number;
  endMidi?: number;
  activeNotes: Set<number>;
  cues?: KeyCue[];
  showNoteLabels?: boolean;
  showFingerNumbers?: boolean;
  compact?: boolean;
  largeLabels?: boolean;
  onNoteDown: (midi: number, source: 'touch') => void;
  onNoteUp: (midi: number, source: 'touch') => void;
}

export const PianoKeyboard: React.FC<PianoKeyboardProps> = ({
  startMidi = 48,
  endMidi = 79,
  activeNotes,
  cues = [],
  showNoteLabels = true,
  showFingerNumbers = true,
  compact = false,
  largeLabels = false,
  onNoteDown,
  onNoteUp,
}) => {
  const pointerToMidi = useRef<Map<number, number>>(new Map());
  const layout = useMemo(() => buildKeyboardLayout(startMidi, endMidi), [startMidi, endMidi]);
  const whiteKeys = useMemo(() => layout.filter((k) => !k.isBlack), [layout]);
  const blackKeys = useMemo(() => layout.filter((k) => k.isBlack), [layout]);

  const cueMap = useMemo(() => {
    const map = new Map<number, KeyCue>();
    for (const cue of cues) {
      map.set(cue.midi, cue);
    }
    return map;
  }, [cues]);

  const handlePointerDown = (midi: number) => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Synthetic or already-ended pointers cannot be captured
    }
    const prev = pointerToMidi.current.get(e.pointerId);
    if (prev !== undefined && prev !== midi) {
      onNoteUp(prev, 'touch');
    }
    pointerToMidi.current.set(e.pointerId, midi);
    onNoteDown(midi, 'touch');
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const prev = pointerToMidi.current.get(e.pointerId);
    if (prev !== undefined) {
      pointerToMidi.current.delete(e.pointerId);
      onNoteUp(prev, 'touch');
    }
  };

  return (
    <div
      className={`piano-surface relative w-full select-none overflow-hidden rounded-b-2xl border border-slate-700/80 bg-slate-950 shadow-2xl ${
        compact ? 'h-32 sm:h-36' : 'h-40 sm:h-48 lg:h-52'
      }`}
      role="group"
      aria-label="Interactive multi-touch piano keyboard"
      data-testid="piano-keyboard"
    >
      {/* White keys */}
      {whiteKeys.map((key) => {
        const isPressed = activeNotes.has(key.midi);
        const cue = cueMap.get(key.midi);
        const isRightCue = cue?.hand === 'right';
        const isLeftCue = cue?.hand === 'left';

        let bgClass = 'bg-gradient-to-b from-slate-50 to-slate-200 text-slate-700 hover:from-white';
        if (isPressed) {
          bgClass =
            'bg-gradient-to-b from-emerald-300 to-emerald-400 text-slate-950 translate-y-[2px] shadow-inner';
        } else if (isRightCue) {
          bgClass =
            'bg-gradient-to-b from-amber-200 to-amber-400 text-slate-950 ring-2 ring-inset ring-amber-500';
        } else if (isLeftCue) {
          bgClass =
            'bg-gradient-to-b from-sky-200 to-sky-400 text-slate-950 ring-2 ring-inset ring-sky-500';
        }

        return (
          <button
            key={key.midi}
            type="button"
            data-testid={`piano-key-${key.midi}`}
            data-note={key.label}
            data-pressed={isPressed ? 'true' : 'false'}
            aria-label={`Piano key ${key.label}`}
            onPointerDown={handlePointerDown(key.midi)}
            onPointerUp={handlePointerUpOrCancel}
            onPointerCancel={handlePointerUpOrCancel}
            onLostPointerCapture={handlePointerUpOrCancel}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
                e.preventDefault();
                onNoteDown(key.midi, 'touch');
              }
            }}
            onKeyUp={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onNoteUp(key.midi, 'touch');
              }
            }}
            style={{
              left: `${key.leftPct}%`,
              width: `${key.widthPct}%`,
            }}
            className={`absolute top-0 bottom-0 flex flex-col items-center justify-end border-r border-slate-400/70 pb-2 transition-colors duration-75 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${bgClass}`}
          >
            {showFingerNumbers && cue?.finger && (
              <span
                className={`mb-1 flex items-center justify-center rounded-full font-black shadow ${
                  largeLabels ? 'h-8 w-8 text-base max-sm:h-4 max-sm:w-4 max-sm:text-[10px]' : 'h-6 w-6 text-xs'
                } ${
                  cue.hand === 'right'
                    ? 'bg-amber-950 text-amber-100 ring-1 ring-amber-300/60'
                    : 'bg-sky-950 text-sky-100 ring-1 ring-sky-300/60'
                }`}
              >
                {cue.finger}
              </span>
            )}
            {showNoteLabels && (
              <span
                className={`font-bold tracking-tight ${
                  largeLabels
                    ? `text-xs sm:text-base ${key.label.startsWith('C') ? '' : 'max-sm:hidden'}`
                    : 'text-[10px] sm:text-xs'
                } ${
                  key.label.startsWith('C') ? 'text-slate-950 font-black' : 'text-slate-800'
                }`}
              >
                {key.label}
              </span>
            )}
          </button>
        );
      })}

      {/* Black keys */}
      {blackKeys.map((key) => {
        const isPressed = activeNotes.has(key.midi);
        const cue = cueMap.get(key.midi);
        const isRightCue = cue?.hand === 'right';
        const isLeftCue = cue?.hand === 'left';

        let bgClass =
          'bg-gradient-to-b from-slate-800 to-slate-950 text-slate-200 border-slate-700';
        if (isPressed) {
          bgClass =
            'bg-gradient-to-b from-emerald-400 to-emerald-600 text-slate-950 translate-y-[2px] border-emerald-300';
        } else if (isRightCue) {
          bgClass =
            'bg-gradient-to-b from-amber-400 to-amber-600 text-slate-950 border-amber-200';
        } else if (isLeftCue) {
          bgClass = 'bg-gradient-to-b from-sky-400 to-sky-600 text-slate-950 border-sky-200';
        }

        return (
          <button
            key={key.midi}
            type="button"
            data-testid={`piano-key-${key.midi}`}
            data-note={key.label}
            data-pressed={isPressed ? 'true' : 'false'}
            aria-label={`Piano key ${key.label}`}
            onPointerDown={handlePointerDown(key.midi)}
            onPointerUp={handlePointerUpOrCancel}
            onPointerCancel={handlePointerUpOrCancel}
            onLostPointerCapture={handlePointerUpOrCancel}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
                e.preventDefault();
                onNoteDown(key.midi, 'touch');
              }
            }}
            onKeyUp={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onNoteUp(key.midi, 'touch');
              }
            }}
            style={{
              left: `${key.leftPct}%`,
              width: `${key.widthPct}%`,
            }}
            className={`absolute top-0 z-10 flex h-[61%] flex-col items-center justify-end rounded-b-lg border pb-1.5 shadow-lg transition-colors duration-75 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${bgClass}`}
          >
            {showFingerNumbers && cue?.finger && (
              <span
                className={`mb-0.5 flex items-center justify-center rounded-full bg-slate-950 font-black text-white ring-1 ring-white/50 ${
                  largeLabels ? 'h-7 w-7 text-sm max-sm:h-3 max-sm:w-3 max-sm:text-[8px]' : 'h-5 w-5 text-[10px]'
                }`}
              >
                {cue.finger}
              </span>
            )}
            {showNoteLabels && !compact && (
              <span className={largeLabels ? 'text-xs font-bold text-slate-100 max-sm:hidden' : 'text-[9px] font-semibold opacity-90'}>
                {key.label.replace(/\d+$/, '')}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
