import React, { useEffect, useMemo, useRef } from 'react';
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
  heightClass?: string;
  timeSignatureTop?: number;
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
  heightClass = 'h-56 sm:h-64 lg:h-72',
  timeSignatureTop = 4,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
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
    const height = Math.max(140, Math.round(rect.height));

    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // Rich studio stage backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, '#070c18');
    bgGrad.addColorStop(1, '#111c33');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    const hitLineY = height - 18;
    const pxPerBeat = (hitLineY - 10) / lookaheadBeats;

    // Subtle vertical lane guides for C keys (octave landmarks)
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

    // Falling note pills
    for (const note of notes) {
      const geom = keyMap.get(note.midi);
      if (!geom) continue;
      const beatsUntilStart = note.startBeat - currentBeat;
      const beatsUntilEnd = note.startBeat + note.durationBeats - currentBeat;
      if (beatsUntilEnd < -0.5 || beatsUntilStart > lookaheadBeats + 0.5) continue;

      const bottomY = hitLineY - beatsUntilStart * pxPerBeat;
      const topY = hitLineY - beatsUntilEnd * pxPerBeat;
      const barHeight = Math.max(18, bottomY - topY);
      const drawY = bottomY - barHeight;

      const pad = geom.isBlack ? 1 : 2.5;
      const x = (geom.leftPct / 100) * width + pad;
      const w = Math.max(10, (geom.widthPct / 100) * width - pad * 2);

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

      const radius = Math.min(8, w / 2, barHeight / 2);
      ctx.beginPath();
      ctx.roundRect(x, drawY, w, barHeight, radius);
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();

      // Label inside falling bar
      if (barHeight >= 20 && w >= 18) {
        ctx.fillStyle = '#090f1d';
        ctx.font = '700 11px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const noteText = showNoteLabels ? midiToNoteName(note.midi).replace(/\d$/, '') : '';
        const fingerText = showFingerNumbers ? `${note.finger}` : '';
        const label =
          noteText && fingerText && w >= 28
            ? `${noteText}·${fingerText}`
            : fingerText || noteText;
        if (label) {
          ctx.fillText(label, x + w / 2, drawY + barHeight - Math.min(12, barHeight / 2));
        }
      }
    }

    // Luminous Hit Line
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
    timeSignatureTop,
  ]);

  return (
    <div
      className={`relative w-full overflow-hidden rounded-t-2xl border border-b-0 border-slate-700/80 bg-slate-950 ${heightClass}`}
      data-testid="falling-notes-stage"
    >
      <canvas ref={canvasRef} className="h-full w-full block" />
      <div className="pointer-events-none absolute top-2.5 left-3 flex items-center gap-2 text-[11px] font-semibold">
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-900/85 px-2.5 py-0.5 text-amber-300 ring-1 ring-amber-400/30">
          <span className="h-2 w-2 rounded-full bg-amber-400" />
          Right Hand
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-900/85 px-2.5 py-0.5 text-sky-300 ring-1 ring-sky-400/30">
          <span className="h-2 w-2 rounded-full bg-sky-400" />
          Left Hand
        </span>
      </div>
    </div>
  );
};
