import {ArrowLeft, ArrowRight, RotateCcw} from 'lucide-react';
import {
  getLayoutById,
  getSlotAspectRatio,
  type BoothSettings,
  type FontSizeScale,
  type LayoutId,
  type ThemeFontDisplay,
} from '../shared/types.ts';
import type {CapturedShot} from './CapturePage.tsx';
import {PhotoStripPreview} from './PhotoStripPreview.tsx';

interface SelectPhotosPageProps {
  settings: BoothSettings;
  stripTitle?: string;
  stripFooterText?: string;
  stripFont?: ThemeFontDisplay;
  stripFontSize?: FontSizeScale;
  layoutId: LayoutId;
  shots: CapturedShot[];
  selectedIndices: number[];
  onToggleShot: (shotIndex: number) => void;
  onRemoveSlot: (slotIndex: number) => void;
  onClearSelection: () => void;
  onBack: () => void;
  onNext: () => void;
}

export function SelectPhotosPage({
  settings,
  stripTitle,
  stripFooterText,
  stripFont,
  stripFontSize,
  layoutId,
  shots,
  selectedIndices,
  onToggleShot,
  onRemoveSlot,
  onClearSelection,
  onBack,
  onNext,
}: SelectPhotosPageProps) {
  const layout = getLayoutById(layoutId);
  const isComplete = selectedIndices.length === layout.photoCount;
  const slotRatio = getSlotAspectRatio(layoutId);
  const isPortrait4x5 = layoutId === 'grid-4' || layoutId === 'grid-6';
  const rowClass = shots.length <= 6 ? 'md:grid-rows-2' : 'md:grid-rows-3';
  const previewImages = selectedIndices.map(
    (shotIdx) => shots.find((s) => s.index === shotIdx)?.photoUrl
  );

  return (
    <div className="flex min-h-screen flex-col bg-transparent text-[var(--theme-ink)] md:h-screen md:overflow-hidden">
      <header className="flex w-full shrink-0 items-center justify-between gap-6 border-b border-[var(--theme-hairline)] px-6 py-3 sm:px-10 md:px-14 lg:px-20 xl:px-24">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[40px] items-center gap-2 text-sm font-medium text-[var(--theme-ink-muted)] transition-colors hover:text-[var(--theme-ink)] whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Retake Photos</span>
        </button>
        <span className="text-sm font-medium text-[var(--theme-ink-muted)] whitespace-nowrap shrink-0 tabular-nums">
          Step 3 of 5
        </span>
      </header>

      <main className="flex w-full flex-1 flex-col gap-4 px-6 py-4 sm:px-10 md:min-h-0 md:px-14 lg:px-20 xl:px-24">
        <div className="flex shrink-0 flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-[clamp(1.6rem,2.8vw,2.25rem)] font-semibold leading-tight tracking-tight text-[var(--theme-ink)]">
              Choose your favorite shots
            </h1>
            <p className="mt-0.5 text-sm text-[var(--theme-ink-muted)]">
              Tap {layout.photoCount} pictures from your {shots.length} captures to fill your {layout.name}.
            </p>
          </div>
          <div className="flex items-center gap-4">
            <span className="font-mono text-sm font-semibold text-[var(--theme-ink)] tabular-nums">
              {selectedIndices.length} / {layout.photoCount} selected
            </span>
            {selectedIndices.length > 0 && (
              <button
                type="button"
                onClick={onClearSelection}
                className="inline-flex min-h-[36px] items-center gap-1.5 text-sm font-medium text-[var(--theme-ink-muted)] underline-offset-4 hover:text-[var(--theme-ink)] hover:underline whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid flex-1 gap-6 md:min-h-0 lg:grid-cols-12">
          {/* Captured photo gallery (3x2 for 6 shots or 3x3 for 9 shots) */}
          <section
            className={`grid grid-cols-3 gap-2.5 md:min-h-0 ${rowClass} lg:col-span-7`}
            aria-label="Captured photos"
          >
            {shots.map((shot) => {
              const orderIdx = selectedIndices.indexOf(shot.index);
              const isSelected = orderIdx !== -1;
              const isFull = selectedIndices.length >= layout.photoCount && !isSelected;

              return (
                <div
                  key={shot.index}
                  className="flex min-h-[96px] items-center justify-center md:min-h-0 md:h-full md:w-full md:[container-type:size]"
                >
                  <button
                    type="button"
                    onClick={() => onToggleShot(shot.index)}
                    aria-pressed={isSelected}
                    style={
                      !isPortrait4x5
                        ? {aspectRatio: `${slotRatio}`}
                        : undefined
                    }
                    className={`group relative overflow-hidden rounded-lg bg-[#1C1B19] text-left transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-accent)] ${
                      isPortrait4x5
                        ? 'aspect-[4/5] w-full md:aspect-auto md:h-[min(100cqh,calc(100cqw*1.25))] md:w-[min(100cqw,calc(100cqh*0.8))]'
                        : 'w-full md:h-full md:w-auto md:max-w-full'
                    } ${
                      isSelected
                        ? 'ring-3 ring-[var(--theme-accent)]'
                        : isFull
                          ? 'opacity-55 hover:opacity-85'
                          : 'border border-[var(--theme-hairline)] hover:border-[var(--theme-ink)]'
                    }`}
                  >
                    <img
                      src={shot.photoUrl}
                      alt={`Captured shot ${shot.index + 1}`}
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/70 to-transparent px-2 pb-1.5 pt-4">
                      <span className="font-mono text-xs font-medium text-white tabular-nums">
                        #{shot.index + 1}
                      </span>
                    </div>
                    {isSelected && (
                      <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--theme-accent)] font-mono text-xs font-bold text-[var(--theme-accent-text)] shadow">
                        {orderIdx + 1}
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
          </section>

          {/* Live layout preview fitting exact available height */}
          <aside className="flex flex-col items-center justify-center overflow-hidden rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] p-4 md:min-h-0 lg:col-span-5">
            <p className="mb-2.5 shrink-0 text-xs font-medium text-[var(--theme-ink-muted)]">
              Live layout preview · {layout.name}
            </p>
            <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden">
              <PhotoStripPreview
                layoutId={layoutId}
                borderColorId={settings.theme?.defaultBorderColor || 'white'}
                images={previewImages}
                eventTitle={stripTitle || settings.eventTitle}
                footerText={stripFooterText ?? settings.layoutFooterText}
                fontDisplay={stripFont}
                fontSizeScale={stripFontSize}
                onRemoveSlot={onRemoveSlot}
              />
            </div>
          </aside>
        </div>
      </main>

      <footer className="shrink-0 border-t border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-6 py-3.5 sm:px-10 md:px-14 lg:px-20 xl:px-24">
        <div className="flex w-full items-center justify-between gap-4">
          <span className="truncate text-sm font-medium text-[var(--theme-ink-muted)] tabular-nums">
            {isComplete
              ? `All ${layout.photoCount} slots filled`
              : `Select ${layout.photoCount - selectedIndices.length} more photo${
                  layout.photoCount - selectedIndices.length === 1 ? '' : 's'
                }`}
          </span>
          <button
            type="button"
            onClick={onNext}
            disabled={!isComplete}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg bg-[var(--theme-accent)] px-8 py-2.5 text-sm font-semibold text-[var(--theme-accent-text)] transition-colors hover:bg-[var(--theme-accent-hover)] disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <span>NEXT</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </footer>
    </div>
  );
}
