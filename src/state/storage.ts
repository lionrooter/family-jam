import type { SongProgress, UserSettings } from '../types/music';

const SETTINGS_KEY = 'family-jam:settings:v1';
const PROGRESS_KEY = 'family-jam:progress:v1';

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
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      playerLabels: {
        ...DEFAULT_SETTINGS.playerLabels,
        ...(parsed.playerLabels ?? {}),
      },
      playerDifficulties: {
        ...DEFAULT_SETTINGS.playerDifficulties,
        ...(parsed.playerDifficulties ?? {}),
      },
      activeInstruments: {
        ...DEFAULT_SETTINGS.activeInstruments,
        ...(parsed.activeInstruments ?? {}),
      },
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
  const prev = existing[songId];
  const updated: Record<string, SongProgress> = {
    ...existing,
    [songId]: {
      songId,
      sessions: (prev?.sessions ?? 0) + 1,
      bestHarmony: Math.max(prev?.bestHarmony ?? 0, Math.round(harmonyPercent)),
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
