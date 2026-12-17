import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  RotateCcw,
  Volume2,
  Wrench,
} from 'lucide-react';
import type { PitchReading } from '../types/music';
import {
  analyzePianoKeyCapture,
  evaluatePianoHealth,
  formatTechnicianReport,
  PIANO_CHECK_SWEEP,
  type PianoKeyMeasurement,
} from '../audio/pianoTuning';
import { computeCentsOff } from '../audio/pitchEngine';

interface PianoTuningCheckProps {
  pitch: PitchReading | null;
  isMicListening: boolean;
  onStartMic: () => void;
  onPlayReferenceTone: (midi: number) => void;
}

const TARGET_FRAMES_PER_KEY = 10;

export const PianoTuningCheck: React.FC<PianoTuningCheckProps> = ({
  pitch,
  isMicListening,
  onStartMic,
  onPlayReferenceTone,
}) => {
  const [useRailsback, setUseRailsback] = useState(true);
  const [activeKeyIndex, setActiveKeyIndex] = useState(0);
  const [rawCaptures, setRawCaptures] = useState<Record<number, PitchReading[]>>({});
  const [liveBuffer, setLiveBuffer] = useState<PitchReading[]>([]);
  const [copiedReport, setCopiedReport] = useState(false);

  const liveBufferRef = useRef<PitchReading[]>([]);
  const activeKey = PIANO_CHECK_SWEEP[activeKeyIndex] ?? PIANO_CHECK_SWEEP[0];

  // Collect sustain frames when incoming pitch matches the active prompted piano key (±85 cents catches badly flat pianos)
  useEffect(() => {
    if (!pitch || !activeKey) return;
    const centsFromTarget = computeCentsOff(pitch.frequency, activeKey.midi);
    if (Math.abs(centsFromTarget) > 85 || pitch.clarity < 0.8) {
      return;
    }

    const next = [...liveBufferRef.current, pitch];
    if (next.length >= TARGET_FRAMES_PER_KEY) {
      const captured = next.slice(0, TARGET_FRAMES_PER_KEY);
      liveBufferRef.current = [];
      setLiveBuffer([]);
      setRawCaptures((prev) => ({
        ...prev,
        [activeKey.midi]: captured,
      }));
      // Advance to the next unmeasured key if one exists
      setActiveKeyIndex((curr) => {
        for (let offset = 1; offset < PIANO_CHECK_SWEEP.length; offset++) {
          const candidateIdx = (curr + offset) % PIANO_CHECK_SWEEP.length;
          const candidateMidi = PIANO_CHECK_SWEEP[candidateIdx].midi;
          if (!rawCaptures[candidateMidi] && candidateMidi !== activeKey.midi) {
            return candidateIdx;
          }
        }
        return curr;
      });
    } else {
      liveBufferRef.current = next;
      setLiveBuffer(next);
    }
  }, [pitch, activeKey, rawCaptures]);

  // Reset live capture buffer whenever user manually switches keys
  const selectKey = (idx: number) => {
    liveBufferRef.current = [];
    setLiveBuffer([]);
    setActiveKeyIndex(idx);
  };

  const resetAll = () => {
    liveBufferRef.current = [];
    setLiveBuffer([]);
    setRawCaptures({});
    setActiveKeyIndex(0);
  };

  const measurements: PianoKeyMeasurement[] = useMemo(() => {
    const list: PianoKeyMeasurement[] = [];
    for (const key of PIANO_CHECK_SWEEP) {
      const frames = rawCaptures[key.midi];
      if (!frames) continue;
      const analyzed = analyzePianoKeyCapture(key.midi, frames, useRailsback);
      if (analyzed) list.push(analyzed);
    }
    return list;
  }, [rawCaptures, useRailsback]);

  const report = useMemo(() => evaluatePianoHealth(measurements), [measurements]);

  const copyReport = async () => {
    try {
      await navigator.clipboard.writeText(formatTechnicianReport(report, useRailsback));
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2000);
    } catch {
      // Clipboard may be unavailable in headless contexts
    }
  };

  const capturePct = Math.round((liveBuffer.length / TARGET_FRAMES_PER_KEY) * 100);

  return (
    <div className="space-y-4" data-testid="piano-tuning-check">
      {/* Guided Key Capture Panel */}
      <section className="rounded-3xl border border-slate-800 bg-gradient-to-b from-slate-900 to-slate-950 p-4 shadow-xl sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-amber-300">
              <Wrench className="h-3.5 w-3.5" />
              Acoustic Piano Health Check
            </span>
            <h2 className="mt-0.5 text-lg font-black text-white">
              Strike & Hold Each Highlighted Key (~1.5s)
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setUseRailsback((v) => !v)}
              data-testid="piano-stretch-toggle"
              className="min-h-[44px] rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
            >
              {useRailsback ? 'Acoustic Stretch (Railsback)' : 'Strict A440 Equal'}
            </button>

            <button
              type="button"
              onClick={resetAll}
              data-testid="piano-check-reset"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
            >
              <RotateCcw className="h-4 w-4" />
              Reset
            </button>
          </div>
        </div>

        {/* Active Prompt Card */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4">
          <div className="flex items-center gap-4">
            <div
              className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl bg-amber-400 text-slate-950 shadow-lg"
              data-testid="piano-check-active-key"
            >
              <span className="text-[10px] font-extrabold uppercase">{activeKey.register}</span>
              <span className="text-2xl font-black">{activeKey.label}</span>
            </div>
            <div>
              <div className="text-sm font-black text-white">
                Play <span className="text-amber-300">{activeKey.label}</span> firmly and let it ring
              </div>
              <p className="mt-0.5 text-xs text-slate-300">
                {isMicListening
                  ? liveBuffer.length > 0
                    ? `Measuring sustain & unison stability… (${liveBuffer.length}/${TARGET_FRAMES_PER_KEY})`
                    : 'Listening for a steady acoustic sustain (hammer transient is trimmed automatically).'
                  : 'Enable Microphone above to capture live acoustic piano notes.'}
              </p>
              <div className="mt-2 h-2 w-56 max-w-full overflow-hidden rounded-full bg-slate-900">
                <div
                  className="h-full rounded-full bg-emerald-400"
                  style={{ width: `${capturePct}%` }}
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isMicListening && (
              <button
                type="button"
                onClick={onStartMic}
                className="min-h-[44px] rounded-xl bg-emerald-400 px-4 py-2 text-xs font-black text-slate-950 hover:bg-emerald-300"
              >
                Enable Mic
              </button>
            )}
            <button
              type="button"
              onClick={() => onPlayReferenceTone(activeKey.midi)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-slate-100 hover:bg-slate-800"
            >
              <Volume2 className="h-4 w-4 text-amber-300" />
              Hear {activeKey.label}
            </button>
          </div>
        </div>

        {/* 9-Key Sweep Grid */}
        <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-9">
          {PIANO_CHECK_SWEEP.map((key, idx) => {
            const m = measurements.find((item) => item.midi === key.midi);
            const selected = idx === activeKeyIndex;
            let statusRing = 'border-slate-800 bg-slate-950/75 text-slate-300';
            if (selected) {
              statusRing = 'border-amber-400 bg-amber-400/20 text-white ring-1 ring-amber-400';
            } else if (m?.status === 'in-tune') {
              statusRing = 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200';
            } else if (m?.status === 'drift') {
              statusRing = 'border-amber-500/50 bg-amber-500/15 text-amber-200';
            } else if (m?.status === 'out-of-tune') {
              statusRing = 'border-rose-500/60 bg-rose-500/15 text-rose-200';
            }

            return (
              <button
                key={key.midi}
                type="button"
                data-testid={`piano-sweep-key-${key.label}`}
                onClick={() => selectKey(idx)}
                className={`flex min-h-[68px] flex-col items-center justify-center rounded-xl border p-2 text-center ${statusRing}`}
              >
                <span className="text-[10px] font-bold uppercase opacity-75">{key.register}</span>
                <span className="text-base font-black">{key.label}</span>
                <span className="text-[11px] font-bold">
                  {m ? `${m.adjustedCentsOff >= 0 ? '+' : ''}${m.adjustedCentsOff}¢` : '—'}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Diagnostic Verdict & Per-Key Cents Chart */}
      <section
        className="rounded-3xl border border-slate-800 bg-slate-900/90 p-4 shadow-xl sm:p-5"
        data-testid="piano-health-report"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            {report.keysMeasured === 0 ? (
              <Wrench className="mt-0.5 h-6 w-6 shrink-0 text-slate-400" />
            ) : report.verdict === 'in-tune' ? (
              <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-400" />
            ) : (
              <AlertTriangle
                className={`mt-0.5 h-6 w-6 shrink-0 ${
                  report.verdict === 'needs-tuning' ? 'text-rose-400' : 'text-amber-400'
                }`}
              />
            )}
            <div>
              <div
                className={`text-lg font-black ${
                  report.keysMeasured === 0
                    ? 'text-slate-200'
                    : report.verdict === 'in-tune'
                    ? 'text-emerald-300'
                    : report.verdict === 'minor-drift'
                    ? 'text-amber-300'
                    : 'text-rose-300'
                }`}
                data-testid="piano-health-headline"
              >
                {report.headline}
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-300">
                {report.recommendation}
              </p>
            </div>
          </div>

          {report.keysMeasured > 0 && (
            <button
              type="button"
              onClick={() => void copyReport()}
              data-testid="copy-tuner-report-btn"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-100 hover:bg-slate-700"
            >
              {copiedReport ? <Check className="h-4 w-4 text-emerald-300" /> : <Copy className="h-4 w-4" />}
              {copiedReport ? 'Copied Report' : 'Copy Technician Report'}
            </button>
          )}
        </div>

        {report.keysMeasured > 0 && (
          <>
            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl bg-slate-950/80 p-3">
                <div className="text-[11px] font-bold text-slate-400">Keys Measured</div>
                <div className="text-xl font-black text-white">
                  {report.keysMeasured}/{PIANO_CHECK_SWEEP.length}
                </div>
              </div>
              <div className="rounded-xl bg-slate-950/80 p-3">
                <div className="text-[11px] font-bold text-slate-400">Avg Pitch Offset</div>
                <div className="text-xl font-black text-sky-300">
                  {report.meanOffsetCents >= 0 ? `+${report.meanOffsetCents}` : report.meanOffsetCents}¢
                </div>
              </div>
              <div className="rounded-xl bg-slate-950/80 p-3">
                <div className="text-[11px] font-bold text-slate-400">Max Key Error</div>
                <div className="text-xl font-black text-amber-300">{report.maxAbsErrorCents}¢</div>
              </div>
              <div className="rounded-xl bg-slate-950/80 p-3">
                <div className="text-[11px] font-bold text-slate-400">Sour Unisons</div>
                <div className="text-xl font-black text-rose-300">
                  {report.sourUnisonLabels.length === 0
                    ? 'None'
                    : report.sourUnisonLabels.join(', ')}
                </div>
              </div>
            </div>

            {/* Per-Key Cents Deviation Bars */}
            <div className="mt-4 space-y-2">
              {report.measurements.map((m) => {
                const clamped = Math.max(-40, Math.min(40, m.adjustedCentsOff));
                const leftPct = clamped < 0 ? 50 + (clamped / 40) * 50 : 50;
                const widthPct = Math.max(2, (Math.abs(clamped) / 40) * 50);
                const barColor =
                  m.status === 'in-tune'
                    ? 'bg-emerald-400'
                    : m.status === 'drift'
                    ? 'bg-amber-400'
                    : 'bg-rose-400';

                return (
                  <div
                    key={m.midi}
                    className="grid grid-cols-12 items-center gap-2 rounded-xl bg-slate-950/70 px-3 py-2 text-xs"
                  >
                    <span className="col-span-2 font-black text-white sm:col-span-1">
                      {m.label}
                    </span>
                    <div className="relative col-span-6 h-3 overflow-hidden rounded-full bg-slate-800 sm:col-span-7">
                      <div className="absolute top-0 bottom-0 left-1/2 w-0.5 bg-slate-500" />
                      <div
                        className={`absolute top-0.5 bottom-0.5 rounded-full ${barColor}`}
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      />
                    </div>
                    <span className="col-span-4 text-right font-bold text-slate-200 sm:col-span-4">
                      {m.adjustedCentsOff >= 0 ? `+${m.adjustedCentsOff}` : m.adjustedCentsOff}¢
                      {m.unisonStatus !== 'clean' && (
                        <span className="ml-1.5 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] text-rose-200">
                          {m.unisonStatus === 'sour' ? 'sour unison' : 'beat'}
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
};
