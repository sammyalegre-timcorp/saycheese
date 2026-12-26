export const DAILY_READ_LIMIT = 50_000;
export const DAILY_WRITE_LIMIT = 40_000;

const STORAGE_KEY = 'sammys-firestore-usage-v1';
export const USAGE_UPDATED_EVENT = 'sammys-firestore-usage-updated';

export interface FirestoreUsageSnapshot {
  dateKey: string;
  readUnits: number;
  writeUnits: number;
  readLimit: number;
  writeLimit: number;
  quotaHit: boolean;
  lastUpdatedAt: string;
}

/**
 * Returns the current date string (YYYY-MM-DD) in America/Los_Angeles
 * so the daily estimate resets at midnight Pacific matching Firestore.
 */
export function getPacificDateKey(now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())}`;
  }
}

export function estimateReadUnits(bytes: number): number {
  return Math.max(1, Math.ceil(Math.max(0, bytes) / 4096));
}

export function estimateWriteUnits(bytes: number): number {
  return Math.max(1, Math.ceil(Math.max(0, bytes) / 1024));
}

function emptySnapshot(dateKey: string): FirestoreUsageSnapshot {
  return {
    dateKey,
    readUnits: 0,
    writeUnits: 0,
    readLimit: DAILY_READ_LIMIT,
    writeLimit: DAILY_WRITE_LIMIT,
    quotaHit: false,
    lastUpdatedAt: new Date().toISOString(),
  };
}

export function getFirestoreUsageSnapshot(): FirestoreUsageSnapshot {
  const today = getPacificDateKey();
  if (typeof window === 'undefined') return emptySnapshot(today);
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptySnapshot(today);
    const parsed = JSON.parse(raw) as Partial<FirestoreUsageSnapshot>;
    if (!parsed || parsed.dateKey !== today) {
      return emptySnapshot(today);
    }
    return {
      dateKey: today,
      readUnits: Math.max(0, Math.round(Number(parsed.readUnits) || 0)),
      writeUnits: Math.max(0, Math.round(Number(parsed.writeUnits) || 0)),
      readLimit: DAILY_READ_LIMIT,
      writeLimit: DAILY_WRITE_LIMIT,
      quotaHit: Boolean(parsed.quotaHit),
      lastUpdatedAt: typeof parsed.lastUpdatedAt === 'string' ? parsed.lastUpdatedAt : new Date().toISOString(),
    };
  } catch {
    return emptySnapshot(today);
  }
}

function persistSnapshot(next: FirestoreUsageSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(USAGE_UPDATED_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

export function recordFirestoreUsage(delta: {reads?: number; writes?: number}): void {
  const addReads = Math.max(0, Math.round(delta.reads || 0));
  const addWrites = Math.max(0, Math.round(delta.writes || 0));
  if (addReads === 0 && addWrites === 0) return;
  const current = getFirestoreUsageSnapshot();
  persistSnapshot({
    ...current,
    readUnits: current.readUnits + addReads,
    writeUnits: current.writeUnits + addWrites,
    lastUpdatedAt: new Date().toISOString(),
  });
}

export function markFirestoreQuotaHit(kind: 'reads' | 'writes' = 'reads'): void {
  const current = getFirestoreUsageSnapshot();
  persistSnapshot({
    ...current,
    readUnits: kind === 'reads' ? Math.max(current.readUnits, DAILY_READ_LIMIT) : current.readUnits,
    writeUnits: kind === 'writes' ? Math.max(current.writeUnits, DAILY_WRITE_LIMIT) : current.writeUnits,
    quotaHit: true,
    lastUpdatedAt: new Date().toISOString(),
  });
}

export function resetFirestoreUsageEstimate(): void {
  persistSnapshot(emptySnapshot(getPacificDateKey()));
}
