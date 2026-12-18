import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Compass,
  Lightbulb,
  Mic,
  MicOff,
  Music2,
  PlusCircle,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type { PracticeCoachAnalysis } from '../engine/melodyCoach';

interface PracticeCoachCardProps {
  analysis: PracticeCoachAnalysis;
  studentLabel: string;
  isMicListening: boolean;
  isRecordingActive: boolean;
  onStartListening: () => void;
  onStopListening: () => void;
  onClearNotes: () => void;
  onOpenMatchedSong: (songId: string) => void;
  onSaveAsAssignment: () => void;
}

export const PracticeCoachCard: React.FC<PracticeCoachCardProps> = ({
  analysis,
  studentLabel,
  isMicListening,
  isRecordingActive,
  onStartListening,
  onStopListening,
  onClearNotes,
  onOpenMatchedSong,
  onSaveAsAssignment,
}) => {
  const { topMatch, detectedKey, troubleSpots, coachingBullets, noteCount, recentNotesText } =
    analysis;

  const [savedSignature, setSavedSignature] = useState<string | null>(null);

  const currentSignature = useMemo(() => {
    return `${studentLabel}|${noteCount}|${topMatch?.fingerprint.id ?? ''}|${
      topMatch?.nextNotesInPlayerKey.join(',') ?? ''
    }|${detectedKey?.keyName ?? ''}`;
  }, [studentLabel, noteCount, topMatch, detectedKey]);

  const isCurrentSaved = savedSignature === currentSignature;

  const handleSaveClick = () => {
    if (isCurrentSaved) return;
    onSaveAsAssignment();
    setSavedSignature(currentSignature);
  };

  const liveAnnouncement = useMemo(() => {
    if (isCurrentSaved) return `Saved practice focus to ${studentLabel}'s plan.`;
    if (topMatch) {
      return `Recognized ${topMatch.fingerprint.title} (${topMatch.confidence}% match) in ${topMatch.playerKeyName}.`;
    }
    return '';
  }, [isCurrentSaved, studentLabel, topMatch]);

  return (
    <section
      className="space-y-3 rounded-3xl border border-indigo-400/35 bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950/40 p-4 shadow-xl sm:p-5"
      data-testid="practice-coach-card"
    >
      {/* Polite screen-reader announcements for melody matches and plan saves */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-indigo-300">
            <Compass className="h-3.5 w-3.5" />
            Live Melody Finder & Practice Coach
          </span>
          <h2 className="mt-0.5 text-lg font-black text-white">
            Detect What They’re Working On
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isMicListening ? (
            <button
              type="button"
              disabled={isRecordingActive}
              onClick={onStopListening}
              data-testid="coach-stop-listen-btn"
              title={
                isRecordingActive
                  ? 'Stop recording before turning off the microphone'
                  : 'Stop listening via microphone'
              }
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-emerald-400/50 bg-emerald-500/15 px-3.5 py-2 text-xs font-extrabold text-emerald-200 hover:bg-emerald-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-50"
            >
              <MicOff className="h-3.5 w-3.5" />
              {isRecordingActive ? 'Mic Active (Recording)' : 'Listening · Stop Mic'}
            </button>
          ) : (
            <button
              type="button"
              disabled={isRecordingActive}
              onClick={onStartListening}
              data-testid="coach-listen-btn"
              title={
                isRecordingActive
                  ? 'Stop current recording before starting pitch listening'
                  : 'Listen to acoustic piano notes via microphone'
              }
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-emerald-400 px-3.5 py-2 text-xs font-black text-slate-950 hover:bg-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-50"
            >
              <Mic className="h-3.5 w-3.5" />
              Listen via Mic
            </button>
          )}

          {noteCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setSavedSignature(null);
                onClearNotes();
              }}
              data-testid="coach-clear-btn"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Live Note Stream & Detected Key */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-slate-950/80 px-3.5 py-2.5 text-xs">
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Recent Notes Heard ({noteCount})
          </div>
          <div
            className={`mt-0.5 font-mono text-sm font-bold text-amber-200 ${
              recentNotesText ? 'break-words' : 'whitespace-normal text-slate-300'
            }`}
            data-testid="coach-recent-notes"
          >
            {recentNotesText || 'Play 6+ melody notes on acoustic piano, USB MIDI, or touch keyboard…'}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {detectedKey && (
            <span
              className="rounded-lg bg-sky-500/15 px-2.5 py-1 text-xs font-extrabold text-sky-200"
              data-testid="coach-detected-key"
            >
              {detectedKey.isEstimate ? `Key est.: ${detectedKey.keyName}` : `Key: ${detectedKey.keyName}`}
            </span>
          )}
          {analysis.estimatedBpm && (
            <span className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-bold text-slate-200">
              ~{analysis.estimatedBpm} BPM
            </span>
          )}
        </div>
      </div>

      {/* Top Melody Match */}
      {topMatch && (
        <div
          className="space-y-2.5 rounded-2xl border border-amber-400/45 bg-amber-400/10 p-3.5"
          data-testid="coach-melody-match"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
                <Sparkles className="h-3.5 w-3.5" />
                Melody Recognized · {topMatch.confidence}% Match · {topMatch.playerKeyName}
              </div>
              <div className="mt-0.5 text-lg font-black text-white sm:text-xl">
                {topMatch.fingerprint.title}
                <span className="ml-2 text-xs font-semibold text-amber-200/90">
                  {topMatch.fingerprint.composer}
                </span>
              </div>
            </div>

            {topMatch.fingerprint.songId && (
              <button
                type="button"
                data-testid="coach-open-song-btn"
                onClick={() => onOpenMatchedSong(topMatch.fingerprint.songId!)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-black text-slate-950 hover:bg-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
              >
                <Music2 className="h-4 w-4" />
                Open Guided Lesson
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {topMatch.nextNotesInPlayerKey.length > 0 && (
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 rounded-xl bg-slate-950/80 px-3.5 py-2.5 text-sm">
              <span className="font-bold text-slate-200">Next notes in {topMatch.playerKeyName}:</span>
              <span
                className="font-mono text-base font-black tracking-wide text-emerald-300"
                data-testid="coach-next-notes"
              >
                {topMatch.nextNotesInPlayerKey.join(' → ')}
              </span>
              <span className="text-xs text-slate-300">({topMatch.fingerprint.fingerHint})</span>
            </div>
          )}
        </div>
      )}

      {/* Trouble Spots & Tailored Practice Ideas */}
      {coachingBullets.length > 0 && (
        <div className="space-y-2.5 rounded-2xl border border-slate-800 bg-slate-950/75 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-300">
              <Lightbulb className="h-4 w-4" />
              What to Work On Next
            </span>
            {noteCount >= 4 && (
              <button
                type="button"
                data-testid="coach-save-assignment-btn"
                disabled={isCurrentSaved}
                onClick={handleSaveClick}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-black transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
                  isCurrentSaved
                    ? 'border border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                    : 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
                }`}
              >
                {isCurrentSaved ? (
                  <>
                    <Check className="h-4 w-4" />
                    Saved to {studentLabel}’s Plan
                  </>
                ) : (
                  <>
                    <PlusCircle className="h-4 w-4" />
                    Save to {studentLabel}’s Plan
                  </>
                )}
              </button>
            )}
          </div>

          <ul className="space-y-1.5 text-sm leading-relaxed text-slate-200" data-testid="coach-bullets">
            {coachingBullets.map((tip, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                <span>{tip}</span>
              </li>
            ))}
          </ul>

          {troubleSpots.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {troubleSpots.map((spot) => (
                <span
                  key={spot.id}
                  data-testid={`trouble-spot-${spot.kind}`}
                  className="rounded-xl border border-rose-400/45 bg-rose-500/15 px-3 py-1.5 text-xs font-bold text-rose-100"
                >
                  Trouble spot: {spot.notesLabel} ({spot.detail})
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
