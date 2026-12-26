// Cloudflare R2 Standard Monthly Free Tier & Pay-As-You-Go Rates (verified Dec 2026)
export const R2_FREE_STORAGE_GB = 10;
export const R2_FREE_CLASS_A_OPS = 1_000_000;
export const R2_FREE_CLASS_B_OPS = 10_000_000;

// Standard storage rate increases from $0.015 to $0.0185 / GB-month (Jan 1, 2027 new / Mar 15, 2027 existing)
export const R2_RATE_STORAGE_PER_GB = 0.0185;
export const R2_RATE_STORAGE_CURRENT_PER_GB = 0.015;
export const R2_RATE_CLASS_A_PER_MILLION = 4.5;
export const R2_RATE_CLASS_B_PER_MILLION = 0.36;

export const BYTES_PER_GB = 1_000_000_000; // Decimal GB matching Cloudflare billing

const STORAGE_KEY = 'sammys-r2-monthly-usage-v1';
export const R2_USAGE_UPDATED_EVENT = 'sammys-r2-usage-updated';

export interface R2MonthlyUsageSnapshot {
  monthKey: string; // YYYY-MM (UTC)
  // Storage (exact from R2 ListObjectsV2 when configured; estimated otherwise)
  storageBytes: number;
  storageSource: 'r2-actual' | 'estimated';
  totalObjects: number;
  totalSessions: number;
  photoCount: number;
  videoCount: number;
  // Monthly operations tracked locally + R2 admin scan counts
  classAOps: number;
  classBOps: number;
  lastSyncedAt: string | null;
}

export interface R2CostBreakdown {
  storageGb: number;
  overStorageGb: number;
  storageCost: number;
  overClassAOps: number;
  classACost: number;
  overClassBOps: number;
  classBCost: number;
  totalCost: number;
  currentRateStorageCost: number;
}

export function getUtcMonthKey(now = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function calculateR2MonthlyCost(input: {
  storageGb: number;
  classAOps: number;
  classBOps: number;
}): R2CostBreakdown {
  const storageGb = Math.max(0, input.storageGb);
  const overStorageGb = Math.max(0, storageGb - R2_FREE_STORAGE_GB);
  const overClassAOps = Math.max(0, input.classAOps - R2_FREE_CLASS_A_OPS);
  const overClassBOps = Math.max(0, input.classBOps - R2_FREE_CLASS_B_OPS);

  const storageCost = overStorageGb * R2_RATE_STORAGE_PER_GB;
  const currentRateStorageCost = overStorageGb * R2_RATE_STORAGE_CURRENT_PER_GB;
  const classACost = (overClassAOps / 1_000_000) * R2_RATE_CLASS_A_PER_MILLION;
  const classBCost = (overClassBOps / 1_000_000) * R2_RATE_CLASS_B_PER_MILLION;
  const totalCost = storageCost + classACost + classBCost;

  return {
    storageGb,
    overStorageGb,
    storageCost,
    overClassAOps,
    classACost,
    overClassBOps,
    classBCost,
    totalCost,
    currentRateStorageCost,
  };
}

function emptyMonthlySnapshot(monthKey: string): R2MonthlyUsageSnapshot {
  return {
    monthKey,
    storageBytes: 0,
    storageSource: 'estimated',
    totalObjects: 0,
    totalSessions: 0,
    photoCount: 0,
    videoCount: 0,
    classAOps: 0,
    classBOps: 0,
    lastSyncedAt: null,
  };
}

export function getR2MonthlyUsageSnapshot(): R2MonthlyUsageSnapshot {
  const monthKey = getUtcMonthKey();
  if (typeof window === 'undefined') return emptyMonthlySnapshot(monthKey);
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyMonthlySnapshot(monthKey);
    const parsed = JSON.parse(raw) as Partial<R2MonthlyUsageSnapshot>;
    if (!parsed || parsed.monthKey !== monthKey) {
      return emptyMonthlySnapshot(monthKey);
    }
    return {
      monthKey,
      storageBytes: Math.max(0, Number(parsed.storageBytes) || 0),
      storageSource: parsed.storageSource === 'r2-actual' ? 'r2-actual' : 'estimated',
      totalObjects: Math.max(0, Math.round(Number(parsed.totalObjects) || 0)),
      totalSessions: Math.max(0, Math.round(Number(parsed.totalSessions) || 0)),
      photoCount: Math.max(0, Math.round(Number(parsed.photoCount) || 0)),
      videoCount: Math.max(0, Math.round(Number(parsed.videoCount) || 0)),
      classAOps: Math.max(0, Math.round(Number(parsed.classAOps) || 0)),
      classBOps: Math.max(0, Math.round(Number(parsed.classBOps) || 0)),
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
    };
  } catch {
    return emptyMonthlySnapshot(monthKey);
  }
}

function persist(next: R2MonthlyUsageSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(R2_USAGE_UPDATED_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

export function recordR2Operation(delta: {
  classA?: number;
  classB?: number;
  addedStorageBytes?: number;
}): void {
  const addA = Math.max(0, Math.round(delta.classA || 0));
  const addB = Math.max(0, Math.round(delta.classB || 0));
  const addBytes = Math.max(0, Math.round(delta.addedStorageBytes || 0));
  if (addA === 0 && addB === 0 && addBytes === 0) return;
  const cur = getR2MonthlyUsageSnapshot();
  persist({
    ...cur,
    classAOps: cur.classAOps + addA,
    classBOps: cur.classBOps + addB,
    storageBytes: cur.storageSource === 'r2-actual' ? cur.storageBytes : cur.storageBytes + addBytes,
  });
}

export function applyActualR2UsageFromBucket(usage: {
  totalBytes: number;
  totalObjects: number;
  totalSessions: number;
  photoCount: number;
  videoCount: number;
  listOpsUsed: number;
  readOpsUsed: number;
  listedAt: string;
}): void {
  const cur = getR2MonthlyUsageSnapshot();
  persist({
    ...cur,
    storageBytes: Math.max(0, Math.round(usage.totalBytes || 0)),
    storageSource: 'r2-actual',
    totalObjects: Math.max(0, Math.round(usage.totalObjects || 0)),
    totalSessions: Math.max(0, Math.round(usage.totalSessions || 0)),
    photoCount: Math.max(0, Math.round(usage.photoCount || 0)),
    videoCount: Math.max(0, Math.round(usage.videoCount || 0)),
    classAOps: cur.classAOps + Math.max(0, Math.round(usage.listOpsUsed || 0)),
    classBOps: cur.classBOps + Math.max(0, Math.round(usage.readOpsUsed || 0)),
    lastSyncedAt: usage.listedAt || new Date().toISOString(),
  });
}

export function resetR2MonthlyOpsEstimate(): void {
  const cur = getR2MonthlyUsageSnapshot();
  persist({
    ...cur,
    classAOps: 0,
    classBOps: 0,
    storageBytes: cur.storageSource === 'r2-actual' ? cur.storageBytes : 0,
  });
}

export function formatStorageGb(bytes: number): string {
  const gb = Math.max(0, bytes) / BYTES_PER_GB;
  if (gb === 0) return '0.00 GB';
  if (gb < 0.01) {
    const mb = Math.max(0, bytes) / 1_000_000;
    return `${mb.toFixed(1)} MB`;
  }
  return `${gb.toFixed(2)} GB`;
}

export function formatUsd(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '$0.00';
  if (amount < 0.01) return `<$0.01`;
  return `$${amount.toFixed(2)}`;
}
