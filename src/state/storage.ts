import type { Difficulty, InstrumentId, SongProgress, UserSettings } from '../types/music';

const SETTINGS_KEY = 'family-jam:settings:v1';
const PROGRESS_KEY = 'family-jam:progress:v1';

const VALID_DIFFICULTIES = new Set<Difficulty>(['easy', 'standard', 'full']);

function clampFinite(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : fallback;
}

function sanitizeDifficulty(value: unknown, fallback: Difficulty): Difficulty {
  return typeof value === 'string' && VALID_DIFFICULTIES.has(value as Difficulty)
    ? (value as Difficulty)
    : fallback;
}

function sanitizeLabel(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().slice(0, 24);
  return trimmed.length > 0 ? trimmed : fallback;
}

export const DEFAULT_SETTINGS: UserSettings = {
  latencyOffsetMs: 0,
  tempoMultiplier: 1.0,
  showNoteLabels: true,
  showFingerNumbers: true,
  backingTrackEnabled: true,
  metronomeEnabled: false,
  waitForNote: true,
  kioskAutoStart: true,
  playerLabels: {
    piano: 'Piano',
    guitar: 'Guitar',
    ukulele: 'Ukulele',
    vocals: 'Vocals',
  },
  playerDifficulties: {
    piano: 'standard',
    guitar: 'standard',
    ukulele: 'easy',
    vocals: 'easy',
  },
  activeInstruments: {
    piano: true,
    guitar: true,
    ukulele: true,
    vocals: true,
  },
};

export function loadSettings(): UserSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<UserSettings>;
    const instruments: InstrumentId[] = ['piano', 'guitar', 'ukulele', 'vocals'];

    const playerLabels = { ...DEFAULT_SETTINGS.playerLabels };
    const playerDifficulties = { ...DEFAULT_SETTINGS.playerDifficulties };
    const activeInstruments = { ...DEFAULT_SETTINGS.activeInstruments };

    for (const inst of instruments) {
      playerLabels[inst] = sanitizeLabel(parsed.playerLabels?.[inst], DEFAULT_SETTINGS.playerLabels[inst]);
      playerDifficulties[inst] = sanitizeDifficulty(
        parsed.playerDifficulties?.[inst],
        DEFAULT_SETTINGS.playerDifficulties[inst]
      );
      if (typeof parsed.activeInstruments?.[inst] === 'boolean') {
        activeInstruments[inst] = parsed.activeInstruments[inst];
      }
    }

    return {
      latencyOffsetMs: clampFinite(parsed.latencyOffsetMs, -150, 150, DEFAULT_SETTINGS.latencyOffsetMs),
      tempoMultiplier: clampFinite(parsed.tempoMultiplier, 0.5, 1.25, DEFAULT_SETTINGS.tempoMultiplier),
      showNoteLabels:
        typeof parsed.showNoteLabels === 'boolean'
          ? parsed.showNoteLabels
          : DEFAULT_SETTINGS.showNoteLabels,
      showFingerNumbers:
        typeof parsed.showFingerNumbers === 'boolean'
          ? parsed.showFingerNumbers
          : DEFAULT_SETTINGS.showFingerNumbers,
      backingTrackEnabled:
        typeof parsed.backingTrackEnabled === 'boolean'
          ? parsed.backingTrackEnabled
          : DEFAULT_SETTINGS.backingTrackEnabled,
      metronomeEnabled:
        typeof parsed.metronomeEnabled === 'boolean'
          ? parsed.metronomeEnabled
          : DEFAULT_SETTINGS.metronomeEnabled,
      waitForNote:
        typeof parsed.waitForNote === 'boolean'
          ? parsed.waitForNote
          : DEFAULT_SETTINGS.waitForNote,
      kioskAutoStart:
        typeof parsed.kioskAutoStart === 'boolean'
          ? parsed.kioskAutoStart
          : DEFAULT_SETTINGS.kioskAutoStart,
      playerLabels,
      playerDifficulties,
      activeInstruments,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: UserSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors in private browsing
  }
}

export function loadProgress(): Record<string, SongProgress> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PROGRESS_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, SongProgress>;
  } catch {
    return {};
  }
}

export function recordSongProgress(
  existing: Record<string, SongProgress>,
  songId: string,
  harmonyPercent: number
): Record<string, SongProgress> {
  const safeHarmony = clampFinite(harmonyPercent, 0, 100, 0);
  const prev = existing[songId];
  const updated: Record<string, SongProgress> = {
    ...existing,
    [songId]: {
      songId,
      sessions: (prev?.sessions ?? 0) + 1,
      bestHarmony: Math.max(prev?.bestHarmony ?? 0, Math.round(safeHarmony)),
      lastPlayedAt: new Date().toISOString(),
    },
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(updated));
    } catch {
      // Ignore storage quota errors
    }
  }
  return updated;
}
