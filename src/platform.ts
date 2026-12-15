import type { SaveRecord } from './types';

const STORAGE_KEY = 'retro_mini_drive_records_v1';

const DEFAULT_RECORD: SaveRecord = {
  bestDistance: 0,
  bestTimeSec: null,
  clears: 0,
};

const memFallback = new Map<string, unknown>();

function readLocalFallback(): SaveRecord {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return sanitizeRecord(JSON.parse(raw));
    }
  } catch {
    // Sandboxed iframe: use memory fallback
  }
  const mem = memFallback.get(STORAGE_KEY);
  return sanitizeRecord(mem);
}

function writeLocalFallback(record: SaveRecord): void {
  memFallback.set(STORAGE_KEY, record);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Sandboxed iframe: memory fallback already updated
  }
}

function sanitizeRecord(raw: unknown): SaveRecord {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_RECORD };
  }
  const obj = raw as Record<string, unknown>;
  const bestDistance =
    typeof obj.bestDistance === 'number' && Number.isFinite(obj.bestDistance) && obj.bestDistance >= 0
      ? Math.floor(obj.bestDistance)
      : 0;
  const bestTimeSec =
    typeof obj.bestTimeSec === 'number' && Number.isFinite(obj.bestTimeSec) && obj.bestTimeSec > 0
      ? Math.round(obj.bestTimeSec * 10) / 10
      : null;
  const clears =
    typeof obj.clears === 'number' && Number.isFinite(obj.clears) && obj.clears >= 0
      ? Math.floor(obj.clears)
      : 0;
  return { bestDistance, bestTimeSec, clears };
}

export async function loadRecords(): Promise<SaveRecord> {
  const storage = window.pillowfort?.storage;
  if (!storage) {
    return readLocalFallback();
  }
  try {
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 500));
    const raw = await Promise.race([storage.get(STORAGE_KEY, null), timeout]);
    if (raw) {
      return sanitizeRecord(raw);
    }
  } catch {
    // Ignore storage errors and return defaults
  }
  return { ...DEFAULT_RECORD };
}

export async function saveRecords(record: SaveRecord): Promise<void> {
  const clean = sanitizeRecord(record);
  const storage = window.pillowfort?.storage;
  if (!storage) {
    writeLocalFallback(clean);
    return;
  }
  try {
    await storage.set(STORAGE_KEY, clean);
  } catch {
    writeLocalFallback(clean);
  }
}
