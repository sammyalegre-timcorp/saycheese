import {ArrowLeft, ArrowRight, Check} from 'lucide-react';
import {
  getCaptureShotCount,
  LAYOUTS,
  type BoothSettings,
  type FontSizeScale,
  type LayoutId,
  type ThemeFontDisplay,
} from '../shared/types.ts';
import {PhotoStripPreview} from './PhotoStripPreview.tsx';

interface LayoutSelectPageProps {
  settings: BoothSettings;
  stripTitle?: string;
  stripFont?: ThemeFontDisplay;
  stripFontSize?: FontSizeScale;
  selectedLayout: LayoutId | null;
  onSelect: (layoutId: LayoutId) => void;
  onBack: () => void;
  onContinue: () => void;
}

export function LayoutSelectPage({
  settings,
  stripTitle,
  stripFont,
  stripFontSize,
  selectedLayout,
  onSelect,
  onBack,
  onContinue,
}: LayoutSelectPageProps) {
  const availableLayouts = LAYOUTS.filter((layout) =>
    settings.enabledLayouts.includes(layout.id)
  );
  const effectiveTitle = stripTitle || settings.eventTitle;

  return (
    <div className="flex min-h-screen flex-col bg-transparent text-[var(--theme-ink)] md:h-screen md:overflow-hidden">
      {/* Compact top bar */}
      <header className="flex w-full shrink-0 items-center justify-between gap-6 border-b border-[var(--theme-hairline)] px-6 py-3 sm:px-10 md:px-14 lg:px-20 xl:px-24">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[40px] items-center gap-2 text-sm font-medium text-[var(--theme-ink-muted)] transition-colors hover:text-[var(--theme-ink)] whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back</span>
        </button>
        <span className="text-sm font-medium text-[var(--theme-ink-muted)] whitespace-nowrap shrink-0 tabular-nums">
          Step 1 of 5
        </span>
      </header>

      {/* Main content area stretches inside remaining height */}
      <main className="flex w-full flex-1 flex-col gap-5 px-6 py-5 sm:px-10 md:min-h-0 md:px-14 lg:px-20 xl:px-24">
        <div className="shrink-0">
          <h1
            className="font-display text-[clamp(1.75rem,3.2vw,2.5rem)] font-semibold leading-tight tracking-tight text-[var(--theme-ink)]"
            style={{textWrap: 'balance'}}
          >
            Choose your photo layout
          </h1>
          <p className="mt-1 text-sm text-[var(--theme-ink-muted)] md:text-base">
            Select one arrangement below. 3–4 photo layouts capture 6 shots; 6-photo grids capture 9 shots.
          </p>
        </div>

        {/* 4-card grid with guaranteed non-overlapping proportional preview wells */}
        <div
          className={`grid flex-1 gap-5 md:min-h-0 ${
            availableLayouts.length === 1
              ? 'grid-cols-1 max-w-sm mx-auto w-full'
              : availableLayouts.length === 2
                ? 'grid-cols-1 sm:grid-cols-2 max-w-3xl mx-auto w-full'
                : availableLayouts.length === 3
                  ? 'grid-cols-1 sm:grid-cols-3'
                  : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
          }`}
        >
          {availableLayouts.map((layout) => {
            const isSelected = selectedLayout === layout.id;
            return (
              <button
                key={layout.id}
                type="button"
                onClick={() => onSelect(layout.id)}
                aria-pressed={isSelected}
                className={`group flex h-full min-h-[260px] flex-col overflow-hidden rounded-xl bg-[var(--theme-surface)] p-4 text-left transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-accent)] md:min-h-0 ${
                  isSelected
                    ? 'ring-2 ring-[var(--theme-accent)] shadow-[0_12px_28px_-14px_rgba(0,0,0,0.3)]'
                    : 'border border-[var(--theme-hairline)] hover:border-[var(--theme-ink)]'
                }`}
              >
                {/* Constrained preview well — NEVER overlaps caption below */}
                <div className="flex w-full flex-1 items-center justify-center overflow-hidden rounded-lg bg-[var(--theme-surface-alt)] p-3 md:min-h-0">
                  <PhotoStripPreview
                    layoutId={layout.id}
                    borderColorId="white"
                    eventTitle={effectiveTitle}
                    fontDisplay={stripFont}
                    fontSizeScale={stripFontSize}
                    compact
                  />
                </div>

                {/* Card caption cleanly pinned below preview well */}
                <div className="mt-3.5 flex w-full shrink-0 items-start justify-between gap-2.5">
                  <div className="min-w-0">
                    <h2 className="truncate font-sans text-base font-semibold text-[var(--theme-ink)]">
                      {layout.name}
                    </h2>
                    <p className="mt-0.5 truncate text-xs text-[var(--theme-ink-muted)]">
                      {layout.description}
                    </p>
                    <p className="mt-1 font-mono text-[11px] font-medium text-[var(--theme-ink-muted)] tabular-nums">
                      Pick {layout.photoCount} of {getCaptureShotCount(layout.id)} shots
                    </p>
                  </div>
                  <span
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-colors ${
                      isSelected
                        ? 'border-[var(--theme-accent)] bg-[var(--theme-accent)] text-[var(--theme-accent-text)]'
                        : 'border-[var(--theme-hairline)] bg-[var(--theme-surface)] text-transparent'
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </main>

      {/* Non-overlapping docked bottom action bar */}
      <footer className="shrink-0 border-t border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-6 py-3.5 sm:px-10 md:px-14 lg:px-20 xl:px-24">
        <div className="flex w-full items-center justify-between gap-4">
          <span className="truncate text-sm font-medium text-[var(--theme-ink-muted)]">
            {selectedLayout
              ? `Selected: ${availableLayouts.find((l) => l.id === selectedLayout)?.name ?? ''}`
              : 'Select a layout to continue'}
          </span>
          <button
            type="button"
            onClick={onContinue}
            disabled={!selectedLayout}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg bg-[var(--theme-accent)] px-7 py-2.5 text-sm font-semibold text-[var(--theme-accent-text)] transition-colors hover:bg-[var(--theme-accent-hover)] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <span>Continue to Camera</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </footer>
    </div>
  );
}
