import {ExternalLink} from 'lucide-react';
import {useMemo, useState} from 'react';
import {
  resetFirestoreUsageEstimate,
  type FirestoreUsageSnapshot,
} from '../lib/firestoreUsageMeter.ts';
import {
  BYTES_PER_GB,
  calculateR2MonthlyCost,
  formatStorageGb,
  formatUsd,
  R2_FREE_CLASS_A_OPS,
  R2_FREE_CLASS_B_OPS,
  R2_FREE_STORAGE_GB,
  R2_RATE_CLASS_A_PER_MILLION,
  R2_RATE_CLASS_B_PER_MILLION,
  R2_RATE_STORAGE_CURRENT_PER_GB,
  R2_RATE_STORAGE_PER_GB,
  resetR2MonthlyOpsEstimate,
  type R2MonthlyUsageSnapshot,
} from '../lib/r2UsageMeter.ts';

type ScenarioMode = 'actual' | '100' | '300' | '500';

// Realistic high-res estimates per session:
// ~2.8 MB print-grade PNG + ~5.7 MB 1080p-class moving video strip = ~8.5 MB
const AVG_MB_PER_SESSION = 8.5;
const AVG_CLASS_A_PER_SESSION = 4; // photo + video + meta save/update
const AVG_CLASS_B_PER_SESSION = 12; // QR scan views + admin thumbnail checks + replay

interface MonthlyUsagePanelProps {
  r2Usage: R2MonthlyUsageSnapshot;
  firestoreUsage: FirestoreUsageSnapshot;
  dbSource?: 'r2' | 'firestore' | 'mixed' | 'cache' | null;
  r2Connected?: boolean;
  cachedAt?: string;
}

function getBarColor(pct: number): string {
  if (pct >= 100) return 'bg-red-600';
  if (pct >= 80) return 'bg-amber-500';
  return 'bg-emerald-600';
}

function getTextColor(pct: number): string {
  if (pct >= 100) return 'text-red-700';
  if (pct >= 80) return 'text-amber-700';
  return 'text-emerald-700';
}

function pickCostScale(cost: number): number {
  if (cost <= 1) return 1;
  if (cost <= 5) return 5;
  if (cost <= 10) return 10;
  if (cost <= 25) return 25;
  if (cost <= 50) return 50;
  return Math.ceil(cost / 25) * 25;
}

export function MonthlyUsagePanel({
  r2Usage,
  firestoreUsage,
  dbSource,
  r2Connected,
  cachedAt,
}: MonthlyUsagePanelProps) {
  const [scenario, setScenario] = useState<ScenarioMode>('actual');

  const activeMetrics = useMemo(() => {
    if (scenario === 'actual') {
      return {
        isProjection: false,
        storageBytes: r2Usage.storageBytes,
        storageGb: r2Usage.storageBytes / BYTES_PER_GB,
        classAOps: r2Usage.classAOps,
        classBOps: r2Usage.classBOps,
        label:
          r2Usage.storageSource === 'r2-actual'
            ? `Month ${r2Usage.monthKey} · live bucket storage`
            : `Month ${r2Usage.monthKey} · estimated`,
      };
    }

    const perDay = Number(scenario);
    const sessionsPerMonth = perDay * 30;
    const storageGb = (sessionsPerMonth * AVG_MB_PER_SESSION) / 1000;
    return {
      isProjection: true,
      storageBytes: storageGb * BYTES_PER_GB,
      storageGb,
      classAOps: sessionsPerMonth * AVG_CLASS_A_PER_SESSION,
      classBOps: sessionsPerMonth * AVG_CLASS_B_PER_SESSION,
      label: `30-day projection at ${perDay} sessions/day (${sessionsPerMonth.toLocaleString()} total, ~${AVG_MB_PER_SESSION} MB each)`,
    };
  }, [r2Usage, scenario]);

  const cost = useMemo(
    () =>
      calculateR2MonthlyCost({
        storageGb: activeMetrics.storageGb,
        classAOps: activeMetrics.classAOps,
        classBOps: activeMetrics.classBOps,
      }),
    [activeMetrics.storageGb, activeMetrics.classAOps, activeMetrics.classBOps]
  );

  const storagePct = Math.round((activeMetrics.storageGb / R2_FREE_STORAGE_GB) * 100);
  const classAPct = Math.round((activeMetrics.classAOps / R2_FREE_CLASS_A_OPS) * 100);
  const classBPct = Math.round((activeMetrics.classBOps / R2_FREE_CLASS_B_OPS) * 100);

  const costScale = pickCostScale(cost.totalCost);
  const costBarPct = Math.min(100, Math.round((cost.totalCost / costScale) * 100));

  const fsReadPct = Math.min(
    100,
    Math.round((firestoreUsage.readUnits / firestoreUsage.readLimit) * 100)
  );
  const fsWritePct = Math.min(
    100,
    Math.round((firestoreUsage.writeUnits / firestoreUsage.writeLimit) * 100)
  );

  const sourceNote =
    dbSource === 'r2'
      ? 'Reading live from Cloudflare R2 (0 Firestore reads)'
      : dbSource === 'mixed'
        ? 'Cloudflare R2 + Firestore synced'
        : dbSource === 'cache' && cachedAt
          ? `Showing cached list from ${new Date(cachedAt).toLocaleString()}`
          : r2Connected
            ? 'Cloudflare R2 connected'
            : 'R2 keys not added yet — showing estimate';

  return (
    <div className="space-y-3 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-4 py-3.5">
      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold text-[var(--theme-ink)]">
              Monthly Storage &amp; Operations (Cloudflare R2)
            </p>
            <span className="text-[11px] font-medium text-[var(--theme-ink-muted)]">
              · {sourceNote}
            </span>
          </div>
          <p className="text-[11px] text-[var(--theme-ink-muted)]">
            {activeMetrics.label} · Free tier resets 1st of month (UTC) · Egress is always $0.00
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium">
          <button
            type="button"
            onClick={() => {
              resetR2MonthlyOpsEstimate();
              resetFirestoreUsageEstimate();
            }}
            className="text-[var(--theme-ink-muted)] underline-offset-2 hover:text-[var(--theme-ink)] hover:underline"
          >
            Reset estimates
          </button>
          <a
            href="https://dash.cloudflare.com/?to=/:account/r2/overview"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[var(--theme-accent)] hover:underline"
          >
            <span>R2 Dashboard</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      {/* Scenario switcher */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="mr-1 font-medium text-[var(--theme-ink-muted)]">View:</span>
        {(
          [
            {id: 'actual', label: 'This month'},
            {id: '100', label: '100 / day'},
            {id: '300', label: '300 / day'},
            {id: '500', label: '500 / day'},
          ] as Array<{id: ScenarioMode; label: string}>
        ).map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => setScenario(opt.id)}
            className={`rounded-md border px-2 py-0.5 font-semibold transition-colors ${
              scenario === opt.id
                ? 'border-[var(--theme-accent)] bg-[var(--theme-accent)] text-[var(--theme-accent-text)]'
                : 'border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] text-[var(--theme-ink-muted)] hover:text-[var(--theme-ink)]'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {/* Section 1: Monthly Free-Tier Health Bars */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {/* Storage */}
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
            <span className="font-semibold text-[var(--theme-ink)]">
              Storage {r2Usage.storageSource === 'r2-actual' && !activeMetrics.isProjection ? '(actual)' : ''}
            </span>
            <span className={`font-semibold ${getTextColor(storagePct)}`}>
              {formatStorageGb(activeMetrics.storageBytes)} / {R2_FREE_STORAGE_GB} GB ({storagePct}%)
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--theme-surface-alt)]">
            <div
              className={`h-full rounded-full transition-all duration-300 ${getBarColor(storagePct)}`}
              style={{width: `${Math.min(100, Math.max(0, storagePct))}%`}}
            />
          </div>
        </div>

        {/* Class A Ops */}
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
            <span className="font-semibold text-[var(--theme-ink)]">Class A (writes/lists)</span>
            <span className={`font-semibold ${getTextColor(classAPct)}`}>
              {activeMetrics.classAOps.toLocaleString()} / 1M ({classAPct}%)
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--theme-surface-alt)]">
            <div
              className={`h-full rounded-full transition-all duration-300 ${getBarColor(classAPct)}`}
              style={{width: `${Math.min(100, Math.max(0, classAPct))}%`}}
            />
          </div>
        </div>

        {/* Class B Ops */}
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
            <span className="font-semibold text-[var(--theme-ink)]">Class B (reads/views)</span>
            <span className={`font-semibold ${getTextColor(classBPct)}`}>
              {activeMetrics.classBOps.toLocaleString()} / 10M ({classBPct}%)
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--theme-surface-alt)]">
            <div
              className={`h-full rounded-full transition-all duration-300 ${getBarColor(classBPct)}`}
              style={{width: `${Math.min(100, Math.max(0, classBPct))}%`}}
            />
          </div>
        </div>
      </div>

      {/* Section 2: Exceeded Usage & Payment Conversion Bar */}
      <div className="space-y-2 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)]/55 px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-semibold text-[var(--theme-ink)]">
            {activeMetrics.isProjection
              ? 'Projected Overage & Monthly Cost'
              : 'Exceeded Free Tier & Estimated Cost'}
          </span>
          <span
            className={`font-bold tabular-nums ${
              cost.totalCost > 0 ? 'text-amber-800' : 'text-emerald-700'
            }`}
          >
            {cost.totalCost > 0
              ? `${formatUsd(cost.totalCost)} / mo`
              : '$0.00 / mo (within free tier)'}
          </span>
        </div>

        <div className="space-y-1">
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--theme-surface)]">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                cost.totalCost > 0 ? 'bg-amber-500' : 'bg-emerald-600'
              }`}
              style={{width: `${cost.totalCost > 0 ? Math.max(4, costBarPct) : 0}%`}}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] tabular-nums text-[var(--theme-ink-muted)]">
            <span>$0.00 free</span>
            <span>Scale: ${costScale.toFixed(2)} / mo</span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-1.5 text-[11px] tabular-nums text-[var(--theme-ink-muted)] sm:grid-cols-3">
          <div>
            <span className="font-semibold text-[var(--theme-ink)]">Storage overage:</span>{' '}
            {cost.overStorageGb > 0
              ? `+${cost.overStorageGb.toFixed(2)} GB × $${R2_RATE_STORAGE_PER_GB} = ${formatUsd(cost.storageCost)}`
              : `0.00 GB ($0.00)`}
          </div>
          <div>
            <span className="font-semibold text-[var(--theme-ink)]">Class A overage:</span>{' '}
            {cost.overClassAOps > 0
              ? `+${cost.overClassAOps.toLocaleString()} ($${R2_RATE_CLASS_A_PER_MILLION.toFixed(2)}/M) = ${formatUsd(cost.classACost)}`
              : `0 ops ($0.00)`}
          </div>
          <div>
            <span className="font-semibold text-[var(--theme-ink)]">Class B overage:</span>{' '}
            {cost.overClassBOps > 0
              ? `+${cost.overClassBOps.toLocaleString()} ($${R2_RATE_CLASS_B_PER_MILLION.toFixed(2)}/M) = ${formatUsd(cost.classBCost)}`
              : `0 ops ($0.00)`}
          </div>
        </div>

        <p className="text-[10px] leading-relaxed text-[var(--theme-ink-muted)]">
          Rates use the updated Standard storage price (${R2_RATE_STORAGE_PER_GB}/GB-mo; current rate is $
          {R2_RATE_STORAGE_CURRENT_PER_GB}/GB-mo until Jan 1 / Mar 15, 2027
          {cost.overStorageGb > 0 ? ` — ${formatUsd(cost.currentRateStorageCost)} storage today` : ''}
          ).
          {!activeMetrics.isProjection && r2Usage.storageSource === 'r2-actual' && (
            <>
              {' '}
              Bucket currently holds {r2Usage.totalSessions.toLocaleString()} sessions ({r2Usage.totalObjects.toLocaleString()} files).
            </>
          )}
        </p>
      </div>

      {/* Compact secondary row: Firestore daily index quota */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--theme-hairline)] pt-2 text-[11px] tabular-nums text-[var(--theme-ink-muted)]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="font-medium text-[var(--theme-ink)]">Firestore daily index (resets midnight PT):</span>
          <span className={getTextColor(fsReadPct)}>
            Reads {firestoreUsage.readUnits.toLocaleString()} / {firestoreUsage.readLimit.toLocaleString()} ({fsReadPct}%)
          </span>
          <span className={getTextColor(fsWritePct)}>
            Writes {firestoreUsage.writeUnits.toLocaleString()} / {firestoreUsage.writeLimit.toLocaleString()} ({fsWritePct}%)
          </span>
        </div>
        <a
          href="https://console.firebase.google.com/project/bold-willow-z0z9n/firestore/databases/ai-studio-snapboothexpress-5b297740-7713-49bb-b537-6b1afb81c2cc/usage"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-medium text-[var(--theme-accent)] hover:underline"
        >
          <span>Firebase usage</span>
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>
    </div>
  );
}
