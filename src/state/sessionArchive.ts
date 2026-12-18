import type { LessonMarker } from '../engine/practicePlan';

export interface SavedPracticeSession {
  id: string;
  createdAt: string;
  durationSec: number;
  studentId: string;
  studentLabel: string;
  triggerMode: 'manual' | 'auto-piano';
  detectedSongTitle: string | null;
  detectedKey: string | null;
  noteCount: number;
  coachingBullets: string[];
  markers: LessonMarker[];
  audioMimeType: string;
  audioExtension: string;
  hasAudio?: boolean;
  audioBlob?: Blob;
}

export interface ArchiveOpResult {
  ok: boolean;
  error?: string;
}

const DB_NAME = 'family-jam-sessions-v1';
const DB_VERSION = 2;
const STORE_NAME = 'sessions';
const CREATED_AT_INDEX = 'by_createdAt';
export const MAX_SAVED_SESSIONS = 25;

let cachedDb: IDBDatabase | null = null;
let openPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (cachedDb) {
    return Promise.resolve(cachedDb);
  }
  if (openPromise) {
    return openPromise;
  }

  openPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        let store: IDBObjectStore;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        } else {
          store = req.transaction!.objectStore(STORE_NAME);
        }
        if (!store.indexNames.contains(CREATED_AT_INDEX)) {
          store.createIndex(CREATED_AT_INDEX, 'createdAt', { unique: false });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          if (cachedDb === db) cachedDb = null;
        };
        db.onclose = () => {
          if (cachedDb === db) cachedDb = null;
        };
        cachedDb = db;
        openPromise = null;
        resolve(db);
      };
      req.onerror = () => {
        openPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        openPromise = null;
        resolve(null);
      };
    } catch {
      openPromise = null;
      resolve(null);
    }
  });

  return openPromise;
}

/**
 * Loads session metadata summaries sorted newest-first without retaining all audio blobs in React RAM.
 * Use `loadSessionAudioBlob(id)` on demand when playing or downloading a specific session.
 */
export async function loadSavedSessions(): Promise<SavedPracticeSession[]> {
  const db = await openDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const source = store.indexNames.contains(CREATED_AT_INDEX)
        ? store.index(CREATED_AT_INDEX)
        : store;
      const items: SavedPracticeSession[] = [];
      const req = source.openCursor(null, 'prev');
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          const val = cursor.value as SavedPracticeSession;
          const { audioBlob, ...meta } = val;
          items.push({
            ...meta,
            hasAudio: Boolean(audioBlob && audioBlob.size > 0),
          });
          cursor.continue();
        } else {
          items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          resolve(items);
        }
      };
      req.onerror = () => resolve([]);
      tx.onabort = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

/** Loads the audio Blob for one archived session on demand (for playback or download). */
export async function loadSessionAudioBlob(id: string): Promise<Blob | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => {
        const row = req.result as SavedPracticeSession | undefined;
        resolve(row?.audioBlob ?? null);
      };
      req.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveSessionToArchive(
  session: SavedPracticeSession
): Promise<ArchiveOpResult> {
  const db = await openDb();
  if (!db) {
    return {
      ok: false,
      error: 'Browser storage (IndexedDB) is unavailable in this browsing mode. Use Download Audio to save this clip.',
    };
  }

  // Request persistent storage best-effort so Safari/iPadOS is less likely to evict practice recordings
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    void navigator.storage.persist().catch(() => false);
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(session);

      // Prune entries older than MAX_SAVED_SESSIONS using key cursor (no blob deserialization!)
      if (store.indexNames.contains(CREATED_AT_INDEX)) {
        const idx = store.index(CREATED_AT_INDEX);
        let seen = 0;
        const cursorReq = idx.openKeyCursor(null, 'prev');
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor) return;
          seen += 1;
          if (seen > MAX_SAVED_SESSIONS) {
            store.delete(cursor.primaryKey);
          }
          cursor.continue();
        };
      }

      tx.oncomplete = () => resolve({ ok: true });
      tx.onerror = () => {
        const msg =
          tx.error?.name === 'QuotaExceededError'
            ? 'Device storage is full. Delete an older saved session or use Download Audio.'
            : 'Could not save session to on-device archive. Use Download Audio so this clip is not lost.';
        resolve({ ok: false, error: msg });
      };
      tx.onabort = () => {
        const msg =
          tx.error?.name === 'QuotaExceededError'
            ? 'Device storage is full. Delete an older saved session or use Download Audio.'
            : 'On-device archive write was aborted. Use Download Audio so this clip is not lost.';
        resolve({ ok: false, error: msg });
      };
    } catch {
      resolve({
        ok: false,
        error: 'Could not open on-device archive for writing. Use Download Audio to keep this clip.',
      });
    }
  });
}

export async function deleteSessionFromArchive(id: string): Promise<ArchiveOpResult> {
  const db = await openDb();
  if (!db) {
    return { ok: false, error: 'Browser storage is unavailable; could not delete session.' };
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve({ ok: true });
      tx.onerror = () => resolve({ ok: false, error: 'Failed to delete session from device storage.' });
      tx.onabort = () => resolve({ ok: false, error: 'Delete was aborted by browser storage.' });
    } catch {
      resolve({ ok: false, error: 'Failed to delete session from device storage.' });
    }
  });
}
