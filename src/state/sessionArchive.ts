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
  audioBlob?: Blob;
}

const DB_NAME = 'family-jam-sessions-v1';
const STORE_NAME = 'sessions';
const MAX_SAVED_SESSIONS = 25;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadSavedSessions(): Promise<SavedPracticeSession[]> {
  const db = await openDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as SavedPracticeSession[]) ?? [];
        items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        resolve(items);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function saveSessionToArchive(session: SavedPracticeSession): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(session);

      // Keep archive bounded to MAX_SAVED_SESSIONS newest entries
      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const all = (getAllReq.result as SavedPracticeSession[]) ?? [];
        if (all.length > MAX_SAVED_SESSIONS) {
          all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          for (const old of all.slice(MAX_SAVED_SESSIONS)) {
            store.delete(old.id);
          }
        }
      };

      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function deleteSessionFromArchive(id: string): Promise<boolean> {
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}
