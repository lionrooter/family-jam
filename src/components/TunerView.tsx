import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Mic, MicOff, Volume2 } from 'lucide-react';
import type { PitchReading } from '../types/music';
import type { MicStateSnapshot } from '../audio/micInput';
import {
  computeCentsOff,
  findNearestTunerTarget,
  midiToFrequency,
  midiToNoteName,
  TUNER_PRESETS,
  type TunerPreset,
} from '../audio/pitchEngine';
import { PianoTuningCheck } from './PianoTuningCheck';

type TunerModeTab = TunerPreset['id'] | 'piano-check';

interface TunerViewProps {
  pitch: PitchReading | null;
  micState: MicStateSnapshot;
  onStartMic: () => void;
  onStopMic: () => void;
  onPlayReferenceTone: (midi: number) => void;
}

export const TunerView: React.FC<TunerViewProps> = ({
  pitch,
  micState,
  onStartMic,
  onStopMic,
  onPlayReferenceTone,
}) => {
  const [presetId, setPresetId] = useState<TunerModeTab>('guitar');
  const [lockedMidi, setLockedMidi] = useState<number | null>(null);

  const preset = presetId === 'piano-check' ? TUNER_PRESETS.chromatic : TUNER_PRESETS[presetId];

  const evaluation = useMemo(() => {
    if (!pitch || presetId === 'piano-check') return null;
    if (lockedMidi !== null) {
      return {
        label: midiToNoteName(lockedMidi),
        targetMidi: lockedMidi,
        cents: computeCentsOff(pitch.frequency, lockedMidi),
        targetFreq: midiToFrequency(lockedMidi),
      };
    }
    const nearest = findNearestTunerTarget(pitch.frequency, presetId);
    return {
      label: nearest.label,
      targetMidi: nearest.targetMidi,
      cents: nearest.cents,
      targetFreq: midiToFrequency(nearest.targetMidi),
    };
  }, [pitch, lockedMidi, presetId]);

  const clampedCents = evaluation ? Math.max(-50, Math.min(50, evaluation.cents)) : 0;
  const isInTune = evaluation !== null && Math.abs(evaluation.cents) <= 5;
  const isFlat = evaluation !== null && evaluation.cents < -5;
  const isSharp = evaluation !== null && evaluation.cents > 5;

  // Needle angle from -62 deg (-50 cents) to +62 deg (+50 cents)
  const needleAngle = (clampedCents / 50) * 62;

  const isListening = micState.status === 'listening';
  const isStarting = micState.status === 'starting';
  const hasMicError =
    micState.status === 'not-secure-context' ||
    micState.status === 'permission-denied' ||
    micState.status === 'no-microphone' ||
    micState.status === 'unsupported' ||
    micState.status === 'error';

  return (
    <div className="mx-auto max-w-4xl space-y-4" data-testid="tuner-view">
      {/* Header & Instrument Preset Selector */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 shadow-xl sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-widest text-emerald-300">
              Real-Time MPM Pitch Engine
            </span>
            <h1 className="text-2xl font-black text-white">Chromatic & Instrument Tuner</h1>
          </div>

          <button
            type="button"
            disabled={isStarting}
            onClick={isListening ? onStopMic : onStartMic}
            data-testid="tuner-mic-toggle"
            className={`inline-flex min-h-[46px] items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-black shadow-lg transition disabled:opacity-60 ${
              isListening
                ? 'bg-rose-500 text-white hover:bg-rose-400'
                : 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
            }`}
          >
            {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            {isStarting ? 'Starting…' : isListening ? 'Stop Microphone' : 'Enable Microphone'}
          </button>
        </div>

        {/* Preset Tabs */}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(['guitar', 'ukulele', 'chromatic'] as const).map((id) => {
            const p = TUNER_PRESETS[id];
            const active = presetId === id;
            return (
              <button
                key={id}
                type="button"
                data-testid={`tuner-preset-${id}`}
                onClick={() => {
                  setPresetId(id);
                  setLockedMidi(null);
                }}
                className={`min-h-[52px] rounded-xl border p-2.5 text-left transition ${
                  active
                    ? 'border-amber-400 bg-amber-400/15 text-white'
                    : 'border-slate-800 bg-slate-950/75 text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="text-sm font-extrabold">{p.name}</div>
                <div className="mt-0.5 truncate text-[11px] text-slate-400">{p.description}</div>
              </button>
            );
          })}
          <button
            type="button"
            data-testid="tuner-preset-piano-check"
            onClick={() => {
              setPresetId('piano-check');
              setLockedMidi(null);
            }}
            className={`min-h-[52px] rounded-xl border p-2.5 text-left transition ${
              presetId === 'piano-check'
                ? 'border-amber-400 bg-amber-400/15 text-white'
                : 'border-slate-800 bg-slate-950/75 text-slate-300 hover:border-slate-600'
            }`}
          >
            <div className="text-sm font-extrabold">Piano Health Check</div>
            <div className="mt-0.5 truncate text-[11px] text-slate-400">
              Detect drift & sour unisons
            </div>
          </button>
        </div>

        {/* Mic Error / HTTPS Recovery Card */}
        {hasMicError && (
          <div
            className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/50 bg-amber-500/10 p-3.5 text-amber-100"
            role="alert"
            data-testid="tuner-mic-error"
          >
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
              <div className="text-sm">
                <div className="font-extrabold">Microphone Unavailable</div>
                <p className="mt-0.5 text-xs leading-relaxed text-amber-100/90">{micState.message}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onStartMic}
              data-testid="tuner-mic-retry"
              className="min-h-[44px] shrink-0 rounded-xl bg-amber-400 px-4 py-2 text-xs font-black text-slate-950 hover:bg-amber-300"
            >
              Retry Microphone
            </button>
          </div>
        )}
      </section>

      {presetId === 'piano-check' ? (
        <PianoTuningCheck
          pitch={pitch}
          isMicListening={isListening}
          onStartMic={onStartMic}
          onPlayReferenceTone={onPlayReferenceTone}
        />
      ) : (
      <>
      {/* Main Analog Cents Gauge */}
      <section className="rounded-3xl border border-slate-800 bg-gradient-to-b from-slate-900 to-slate-950 p-4 text-center shadow-2xl sm:p-5">
        <div className="mx-auto max-w-md">
          <svg
            viewBox="0 0 320 175"
            className="mx-auto w-full max-w-[280px]"
            role="img"
            aria-label="Chromatic tuner cents meter"
          >
            {/* Outer arc */}
            <path
              d="M 35 155 A 125 125 0 0 1 285 155"
              fill="none"
              stroke="#1e293b"
              strokeWidth="16"
              strokeLinecap="round"
            />
            {/* Sweet spot ±5 cents emerald zone */}
            <path
              d="M 148 31 A 125 125 0 0 1 172 31"
              fill="none"
              stroke="#34d399"
              strokeWidth="18"
              strokeLinecap="round"
            />

            {/* Tick marks */}
            {[-50, -25, -10, 0, 10, 25, 50].map((c) => {
              const rad = (((c / 50) * 62 - 90) * Math.PI) / 180;
              const x1 = 160 + Math.cos(rad) * 108;
              const y1 = 155 + Math.sin(rad) * 108;
              const x2 = 160 + Math.cos(rad) * 134;
              const y2 = 155 + Math.sin(rad) * 134;
              return (
                <line
                  key={c}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={c === 0 ? '#34d399' : '#64748b'}
                  strokeWidth={c === 0 ? 3 : 1.75}
                />
              );
            })}

            <text x="26" y="170" fill="#94a3b8" fontSize="11" fontWeight="700">
              -50¢ FLAT
            </text>
            <text x="160" y="18" textAnchor="middle" fill="#34d399" fontSize="11" fontWeight="800">
              IN TUNE
            </text>
            <text x="294" y="170" textAnchor="end" fill="#94a3b8" fontSize="11" fontWeight="700">
              SHARP +50¢
            </text>

            {/* Needle */}
            <g transform={`rotate(${needleAngle} 160 155)`}>
              <line
                x1="160"
                y1="155"
                x2="160"
                y2="42"
                stroke={
                  !evaluation
                    ? '#475569'
                    : isInTune
                    ? '#34d399'
                    : isFlat
                    ? '#38bdf8'
                    : '#fbbf24'
                }
                strokeWidth="4.5"
                strokeLinecap="round"
              />
              <circle cx="160" cy="155" r="9" fill="#f8fafc" />
            </g>
          </svg>

          {/* Note & Cents Readout */}
          <div className="mt-0.5">
            <div
              className={`text-5xl font-black tracking-tight ${
                !evaluation
                  ? 'text-slate-600'
                  : isInTune
                  ? 'text-emerald-300'
                  : 'text-white'
              }`}
              data-testid="tuner-note-readout"
            >
              {evaluation ? evaluation.label : '—'}
            </div>

            <div className="mt-2 flex items-center justify-center gap-3 text-sm font-bold">
              <span className="rounded-lg bg-slate-800 px-3 py-1 text-slate-200" data-testid="tuner-hz-readout">
                {pitch ? `${pitch.frequency.toFixed(1)} Hz` : 'Waiting for note…'}
              </span>
              {evaluation && (
                <span
                  className={`rounded-lg px-3 py-1 ${
                    isInTune
                      ? 'bg-emerald-400/20 text-emerald-300'
                      : isFlat
                      ? 'bg-sky-400/20 text-sky-300'
                      : 'bg-amber-400/20 text-amber-300'
                  }`}
                  data-testid="tuner-cents-readout"
                >
                  {evaluation.cents >= 0 ? `+${evaluation.cents.toFixed(1)}` : evaluation.cents.toFixed(1)}¢
                </span>
              )}
            </div>

            <div
              className="mt-3 flex min-h-[28px] items-center justify-center gap-1.5 text-sm font-extrabold"
              data-testid="tuner-guidance"
            >
              {isInTune && (
                <span className="inline-flex items-center gap-1.5 text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  In Tune! Great pitch!
                </span>
              )}
              {isFlat && <span className="text-sky-300">Flat — tighten tuning peg slightly ↑</span>}
              {isSharp && <span className="text-amber-300">Sharp — loosen tuning peg slightly ↓</span>}
              {!evaluation && (
                <span className="text-slate-400">
                  Pluck one string or press a piano key clearly near the microphone
                </span>
              )}
            </div>
          </div>

          {/* Live Mic Input Level Bar */}
          <div className="mt-4 flex items-center gap-2.5 text-xs text-slate-400">
            <span>Input</span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-400 transition-all duration-75"
                style={{ width: `${Math.round(micState.rms * 100)}%` }}
              />
            </div>
            <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-300">
              {micState.engine === 'none' ? 'Idle' : micState.engine}
            </span>
          </div>
        </div>
      </section>

      {/* String-by-String Interactive Reference Buttons */}
      {preset.strings.length > 0 && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-white">
                {preset.name} Strings — Tap to Hear Reference & Lock Target
              </h2>
              <p className="text-xs text-slate-400">
                {lockedMidi !== null
                  ? `Locked to ${midiToNoteName(lockedMidi)}. Click Auto-Detect to track any string.`
                  : 'Auto-detecting nearest string automatically.'}
              </p>
            </div>
            {lockedMidi !== null && (
              <button
                type="button"
                onClick={() => setLockedMidi(null)}
                className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-amber-300 hover:bg-slate-700"
              >
                Back to Auto-Detect
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-6">
            {preset.strings.map((str) => {
              const isSelected = lockedMidi === str.midi;
              const isDetected = evaluation?.targetMidi === str.midi;
              return (
                <button
                  key={`${str.stringNumber}-${str.label}`}
                  type="button"
                  data-testid={`tuner-string-${str.label}`}
                  onClick={() => {
                    setLockedMidi(isSelected ? null : str.midi);
                    onPlayReferenceTone(str.midi);
                  }}
                  className={`flex min-h-[72px] flex-col items-center justify-center rounded-2xl border p-2.5 transition ${
                    isSelected
                      ? 'border-amber-400 bg-amber-400/20 text-white shadow-lg'
                      : isDetected
                      ? 'border-emerald-400 bg-emerald-400/15 text-emerald-200'
                      : 'border-slate-800 bg-slate-950/75 text-slate-200 hover:border-slate-600'
                  }`}
                >
                  <span className="text-[10px] font-bold uppercase text-slate-400">
                    String {str.stringNumber}
                  </span>
                  <span className="text-xl font-black">{str.label}</span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400">
                    <Volume2 className="h-3 w-3 text-amber-300" />
                    {str.frequency.toFixed(1)} Hz
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}
      </>
      )}
    </div>
  );
};
