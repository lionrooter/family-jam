import React from 'react';
import { getChordDefinition } from '../data/chords';
import type { StrumDirection } from '../types/music';

interface ChordDiagramCardProps {
  instrument: 'guitar' | 'ukulele';
  playerLabel: string;
  chordSymbol: string;
  nextChordSymbol?: string | null;
  strumPattern: StrumDirection[];
  activeStrumIndex: number;
  simplified?: boolean;
  accentClass?: string;
  onStrumPreview?: () => void;
}

export const ChordDiagramCard: React.FC<ChordDiagramCardProps> = ({
  instrument,
  playerLabel,
  chordSymbol,
  nextChordSymbol,
  strumPattern,
  activeStrumIndex,
  simplified = false,
  accentClass = 'border-emerald-500/40',
  onStrumPreview,
}) => {
  const def = getChordDefinition(chordSymbol);
  const frets = instrument === 'guitar' ? def.guitar.frets : def.ukulele.frets;
  const fingers = instrument === 'guitar' ? def.guitar.fingers : def.ukulele.fingers;
  const stringLabels = instrument === 'guitar' ? ['E', 'A', 'D', 'G', 'B', 'e'] : ['G', 'C', 'E', 'A'];
  const stringCount = frets.length;

  const svgWidth = 148;
  const svgHeight = 128;
  const padX = 22;
  const padTop = 24;
  const gridWidth = svgWidth - padX * 2;
  const gridHeight = 80;
  const fretCount = 4;
  const stringSpacing = gridWidth / (stringCount - 1);
  const fretSpacing = gridHeight / fretCount;

  const dotColor = instrument === 'guitar' ? '#34d399' : '#c084fc';

  return (
    <div
      className={`flex flex-col justify-between rounded-2xl border bg-slate-900/90 p-3.5 shadow-lg ${accentClass}`}
      data-testid={`chord-card-${instrument}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            {playerLabel}
          </span>
          <div className="flex items-baseline gap-2">
            <h3 className="text-2xl font-black tracking-tight text-white">{def.symbol}</h3>
            <span className="text-xs font-medium text-slate-400">{def.name}</span>
          </div>
        </div>
        {nextChordSymbol && (
          <div className="rounded-lg bg-slate-800/90 px-2 py-1 text-right">
            <div className="text-[10px] font-semibold uppercase text-slate-400">Next</div>
            <div className="text-sm font-bold text-amber-300">{nextChordSymbol}</div>
          </div>
        )}
      </div>

      <div className="my-1.5 flex items-center justify-center">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="h-28 w-36"
          role="img"
          aria-label={`${instrument} chord diagram for ${def.name}`}
        >
          {/* Nut */}
          <rect
            x={padX - 1}
            y={padTop - 3}
            width={gridWidth + 2}
            height={5}
            rx={2}
            fill="#cbd5e1"
          />

          {/* Frets */}
          {Array.from({ length: fretCount + 1 }).map((_, f) => (
            <line
              key={f}
              x1={padX}
              x2={padX + gridWidth}
              y1={padTop + f * fretSpacing}
              y2={padTop + f * fretSpacing}
              stroke="#475569"
              strokeWidth={1.25}
            />
          ))}

          {/* Strings + open/muted + finger dots */}
          {frets.map((fret, idx) => {
            const x = padX + idx * stringSpacing;
            return (
              <g key={idx}>
                <line
                  x1={x}
                  x2={x}
                  y1={padTop}
                  y2={padTop + gridHeight}
                  stroke="#94a3b8"
                  strokeWidth={instrument === 'guitar' ? 1.8 - idx * 0.16 : 1.4}
                />
                {fret === -1 && (
                  <text
                    x={x}
                    y={padTop - 8}
                    textAnchor="middle"
                    fill="#f87171"
                    fontSize="11"
                    fontWeight="700"
                  >
                    ×
                  </text>
                )}
                {fret === 0 && (
                  <circle
                    cx={x}
                    cy={padTop - 11}
                    r={4}
                    fill="none"
                    stroke="#94a3b8"
                    strokeWidth={1.6}
                  />
                )}
                {fret > 0 && fret <= fretCount && (
                  <g>
                    <circle
                      cx={x}
                      cy={padTop + (fret - 0.5) * fretSpacing}
                      r={7.5}
                      fill={dotColor}
                    />
                    {fingers[idx] > 0 && (
                      <text
                        x={x}
                        y={padTop + (fret - 0.5) * fretSpacing + 3.5}
                        textAnchor="middle"
                        fill="#090f1d"
                        fontSize="10"
                        fontWeight="800"
                      >
                        {fingers[idx]}
                      </text>
                    )}
                  </g>
                )}
                <text
                  x={x}
                  y={padTop + gridHeight + 15}
                  textAnchor="middle"
                  fill="#94a3b8"
                  fontSize="10"
                  fontWeight="700"
                >
                  {stringLabels[idx]}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Strum pattern bar */}
      <div className="flex items-center justify-between gap-2">
        {simplified ? (
          <div className="flex items-center gap-2 text-xs font-bold text-amber-200">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-400 text-sm font-black text-slate-950 shadow">
              ↓
            </span>
            <span>1 easy down-strum per bar</span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5" aria-label="Strumming pattern">
            {strumPattern.map((step, i) => {
              const isActive = i === activeStrumIndex % strumPattern.length;
              const symbol = step === 'D' ? '↓' : step === 'U' ? '↑' : '·';
              return (
                <span
                  key={i}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg text-sm font-black transition-transform ${
                    isActive
                      ? 'scale-105 bg-amber-400 text-slate-950 shadow'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {symbol}
                </span>
              );
            })}
          </div>
        )}
        {onStrumPreview && (
          <button
            type="button"
            onClick={onStrumPreview}
            className="min-h-[44px] min-w-[56px] rounded-xl bg-slate-800 px-3 py-2 text-xs font-bold text-slate-100 hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            Hear
          </button>
        )}
      </div>
    </div>
  );
};
