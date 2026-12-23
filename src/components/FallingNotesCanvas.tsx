import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { NoteEvent, SongSection } from '../types/music';
import { midiToNoteName } from '../audio/pitchEngine';
import { buildKeyboardLayout } from './PianoKeyboard';

interface FallingNotesCanvasProps {
  notes: NoteEvent[];
  currentBeat: number;
  startMidi?: number;
  endMidi?: number;
  lookaheadBeats?: number;
  matchedNoteIds: Set<string>;
  activeSection?: SongSection | null;
  showNoteLabels?: boolean;
  showFingerNumbers?: boolean;
  kioskMode?: boolean;
  heightClass?: string;
  /** Take the height left over in a flex column instead of a fixed height. */
  fill?: boolean;
  timeSignatureTop?: number;
  headerRight?: React.ReactNode;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, radius);
  } else {
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }
}

export const FallingNotesCanvas: React.FC<FallingNotesCanvasProps> = ({
  notes,
  currentBeat,
  startMidi = 48,
  endMidi = 79,
  lookaheadBeats = 6.5,
  matchedNoteIds,
  activeSection = null,
  showNoteLabels = true,
  showFingerNumbers = true,
  kioskMode = false,
  heightClass = 'h-56 sm:h-64 lg:h-72',
  fill = false,
  timeSignatureTop = 4,
  headerRight,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [drawnSize, setDrawnSize] = useState('');

  // Redraw when only the size changed (rotation, or a longer lyric line while paused)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() =>
      setDrawnSize(`${canvas.clientWidth}x${canvas.clientHeight}`)
    );
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  const keyMap = useMemo(() => {
    const layout = buildKeyboardLayout(startMidi, endMidi);
    const map = new Map<number, { leftPct: number; widthPct: number; isBlack: boolean }>();
    for (const k of layout) {
      map.set(k.midi, { leftPct: k.leftPct, widthPct: k.widthPct, isBlack: k.isBlack });
    }
    return map;
  }, [startMidi, endMidi]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(300, Math.round(rect.width));
    const height = Math.max(96, Math.round(rect.height));

    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, '#070c18');
    bgGrad.addColorStop(1, '#111c33');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    const hitLineY = height - 14;
    const pxPerBeat = (hitLineY - 10) / lookaheadBeats;

    // Subtle vertical lane guides for octave landmarks
    for (const [midi, geom] of keyMap.entries()) {
      const x = (geom.leftPct / 100) * width;
      const w = (geom.widthPct / 100) * width;
      if (midi % 12 === 0) {
        ctx.fillStyle = 'rgba(251, 191, 36, 0.045)';
        ctx.fillRect(x, 0, w, hitLineY);
      }
      if (!geom.isBlack) {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, hitLineY);
        ctx.stroke();
      }
    }

    // Horizontal beat & measure lines
    const firstBeat = Math.floor(currentBeat);
    const lastBeat = Math.ceil(currentBeat + lookaheadBeats + 1);
    for (let b = firstBeat; b <= lastBeat; b++) {
      const y = hitLineY - (b - currentBeat) * pxPerBeat;
      if (y < 0 || y > hitLineY) continue;
      const isMeasure = b % timeSignatureTop === 0;
      ctx.strokeStyle = isMeasure ? 'rgba(148, 163, 184, 0.28)' : 'rgba(148, 163, 184, 0.1)';
      ctx.lineWidth = isMeasure ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // Loop section band indicator
    if (activeSection) {
      const startY = hitLineY - (activeSection.startBeat - currentBeat) * pxPerBeat;
      const endY = hitLineY - (activeSection.endBeat - currentBeat) * pxPerBeat;
      const top = Math.max(0, Math.min(startY, endY));
      const bottom = Math.min(hitLineY, Math.max(startY, endY));
      if (bottom > top) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.07)';
        ctx.fillRect(0, top, width, bottom - top);
      }
    }

    // Luminous Hit Line (drawn behind passing note labels so labels remain crisp)
    const lineGrad = ctx.createLinearGradient(0, hitLineY, width, hitLineY);
    lineGrad.addColorStop(0, '#38bdf8');
    lineGrad.addColorStop(0.5, '#fbbf24');
    lineGrad.addColorStop(1, '#34d399');
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, hitLineY);
    ctx.lineTo(width, hitLineY);
    ctx.stroke();

    // Falling note pills
    for (const note of notes) {
      const geom = keyMap.get(note.midi);
      if (!geom) continue;
      const beatsUntilStart = note.startBeat - currentBeat;
      const beatsUntilEnd = note.startBeat + note.durationBeats - currentBeat;
      if (beatsUntilEnd < -0.5 || beatsUntilStart > lookaheadBeats + 0.5) continue;

      const bottomY = hitLineY - beatsUntilStart * pxPerBeat;
      const topY = hitLineY - beatsUntilEnd * pxPerBeat;
      const barHeight = Math.max(kioskMode ? 24 : 20, bottomY - topY);
      const drawY = bottomY - barHeight;

      const pad = geom.isBlack ? 1 : 2.5;
      const x = (geom.leftPct / 100) * width + pad;
      const w = Math.max(12, (geom.widthPct / 100) * width - pad * 2);

      const isMatched = matchedNoteIds.has(note.id);
      const isNearHit = Math.abs(beatsUntilStart) <= 0.35;

      let fillTop = note.hand === 'right' ? '#fbbf24' : '#38bdf8';
      let fillBottom = note.hand === 'right' ? '#ea580c' : '#0284c7';
      if (isMatched) {
        fillTop = '#6ee7b7';
        fillBottom = '#10b981';
      }

      const grad = ctx.createLinearGradient(x, drawY, x, drawY + barHeight);
      grad.addColorStop(0, fillTop);
      grad.addColorStop(1, fillBottom);

      ctx.save();
      if (isNearHit || isMatched) {
        ctx.shadowColor = isMatched ? 'rgba(52, 211, 153, 0.7)' : 'rgba(251, 191, 36, 0.65)';
        ctx.shadowBlur = 12;
      }

      drawRoundedRect(ctx, x, drawY, w, barHeight, 8);
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();

      // Label anchored cleanly inside bar and kept clear of hit-line stroke
      if (barHeight >= 20 && w >= 18) {
        ctx.fillStyle = '#090f1d';
        ctx.font = kioskMode
          ? '800 14px ui-sans-serif, system-ui, sans-serif'
          : '800 11px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const noteText = showNoteLabels ? midiToNoteName(note.midi).replace(/\d$/, '') : '';
        const fingerText = showFingerNumbers ? `${note.finger}` : '';
        const label =
          noteText && fingerText && w >= (kioskMode ? 36 : 28)
            ? `${noteText}·${fingerText}`
            : fingerText || noteText;
        if (label) {
          const idealY = drawY + barHeight - Math.min(13, barHeight / 2);
          const safeY =
            Math.abs(idealY - hitLineY) < 9 && drawY + 10 < hitLineY - 10
              ? hitLineY - 12
              : idealY;
          ctx.fillText(label, x + w / 2, safeY);
        }
      }
    }

    ctx.restore();
  }, [
    notes,
    currentBeat,
    keyMap,
    lookaheadBeats,
    matchedNoteIds,
    activeSection,
    showNoteLabels,
    showFingerNumbers,
    kioskMode,
    timeSignatureTop,
    drawnSize,
  ]);

  return (
    <div
      className={`overflow-hidden rounded-t-2xl border border-b-0 border-slate-700/80 bg-slate-950 ${
        fill ? 'flex flex-1 flex-col' : ''
      }`}
      data-testid="falling-notes-stage"
    >
      {/* Legend placed cleanly outside playable note lanes */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-900/90 px-3 py-1.5 text-[11px] font-bold">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-950 px-2.5 py-0.5 text-amber-300 ring-1 ring-amber-400/35">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            Right Hand
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-950 px-2.5 py-0.5 text-sky-300 ring-1 ring-sky-400/35">
            <span className="h-2 w-2 rounded-full bg-sky-400" />
            Left Hand
          </span>
        </div>
        {headerRight}
      </div>
      <div className={`relative w-full ${fill ? 'min-h-24 flex-1' : heightClass}`}>
        <canvas ref={canvasRef} className="absolute inset-0 block h-full w-full" />
      </div>
    </div>
  );
};
