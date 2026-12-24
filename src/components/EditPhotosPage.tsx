import {ArrowLeft, ArrowRight, Check, Loader2} from 'lucide-react';
import {
  BORDER_COLORS,
  FILTERS,
  getLayoutById,
  type BoothSettings,
  type BorderColorId,
  type FilterId,
  type LayoutId,
} from '../shared/types.ts';
import type {CapturedShot} from './CapturePage.tsx';
import {PhotoStripPreview} from './PhotoStripPreview.tsx';

interface EditPhotosPageProps {
  settings: BoothSettings;
  layoutId: LayoutId;
  shots: CapturedShot[];
  selectedIndices: number[];
  filterId: FilterId;
  borderColorId: BorderColorId;
  isExporting: boolean;
  exportError: string;
  onSelectFilter: (filterId: FilterId) => void;
  onSelectBorderColor: (colorId: BorderColorId) => void;
  onBack: () => void;
  onProceed: () => void;
}

export function EditPhotosPage({
  settings,
  layoutId,
  shots,
  selectedIndices,
  filterId,
  borderColorId,
  isExporting,
  exportError,
  onSelectFilter,
  onSelectBorderColor,
  onBack,
  onProceed,
}: EditPhotosPageProps) {
  const layout = getLayoutById(layoutId);
  const selectedImages = selectedIndices.map(
    (shotIdx) => shots.find((s) => s.index === shotIdx)?.photoUrl
  );
  const sampleThumb = selectedImages[0] || shots[0]?.photoUrl;

  return (
    <div className="flex min-h-screen flex-col bg-[var(--theme-canvas)] text-[var(--theme-ink)] md:h-screen md:overflow-hidden">
      <header className="mx-auto flex w-full max-w-6xl shrink-0 items-center justify-between gap-6 border-b border-[var(--theme-hairline)] px-6 py-3 md:px-10">
        <button
          type="button"
          onClick={onBack}
          disabled={isExporting}
          className="inline-flex min-h-[40px] items-center gap-2 text-sm font-medium text-[var(--theme-ink-muted)] transition-colors hover:text-[var(--theme-ink)] disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Selection</span>
        </button>
        <span className="text-sm font-medium text-[var(--theme-ink-muted)] whitespace-nowrap shrink-0 tabular-nums">
          Step 4 of 5
        </span>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-6 py-4 md:min-h-0 md:px-10">
        <div className="shrink-0">
          <h1 className="font-display text-[clamp(1.6rem,2.8vw,2.25rem)] font-semibold leading-tight tracking-tight text-[var(--theme-ink)]">
            Edit your photos
          </h1>
          <p className="mt-0.5 text-sm text-[var(--theme-ink-muted)]">
            Apply a filter across all {layout.photoCount} photos and choose your border color.
          </p>
        </div>

        <div className="grid flex-1 gap-6 md:min-h-0 lg:grid-cols-12">
          {/* Live finished strip preview */}
          <aside className="flex flex-col items-center justify-center overflow-hidden rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] p-4 md:min-h-0 lg:col-span-5">
            <p className="mb-2.5 shrink-0 text-xs font-medium text-[var(--theme-ink-muted)]">
              Final layout preview
            </p>
            <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden">
              <PhotoStripPreview
                layoutId={layoutId}
                filterId={filterId}
                borderColorId={borderColorId}
                images={selectedImages}
                eventTitle={settings.eventTitle}
                footerText={settings.layoutFooterText}
              />
            </div>
          </aside>

          {/* Filter & Border controls sized cleanly to fit on screen */}
          <section className="flex flex-col justify-center gap-6 md:min-h-0 lg:col-span-7">
            {/* A. Photo Filters */}
            <div>
              <div className="flex items-baseline justify-between gap-4 border-b border-[var(--theme-hairline)] pb-2">
                <h2 className="font-display text-xl font-semibold text-[var(--theme-ink)]">
                  Photo Filters
                </h2>
                <span className="text-xs font-medium text-[var(--theme-ink-muted)]">
                  {FILTERS.find((f) => f.id === filterId)?.name}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                {FILTERS.map((filter) => {
                  const active = filter.id === filterId;
                  return (
                    <button
                      key={filter.id}
                      type="button"
                      onClick={() => onSelectFilter(filter.id)}
                      aria-pressed={active}
                      className={`flex flex-col overflow-hidden rounded-lg bg-[var(--theme-surface)] text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-accent)] ${
                        active
                          ? 'ring-2 ring-[var(--theme-accent)] shadow-sm'
                          : 'border border-[var(--theme-hairline)] hover:border-[var(--theme-ink)]'
                      }`}
                    >
                      <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#1D1D1B]">
                        {sampleThumb && (
                          <img
                            src={sampleThumb}
                            alt={`${filter.name} filter preview`}
                            className="h-full w-full object-cover"
                            style={{filter: filter.cssFilter}}
                          />
                        )}
                        {active && (
                          <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--theme-accent)] text-[var(--theme-accent-text)]">
                            <Check className="h-3 w-3" />
                          </span>
                        )}
                      </div>
                      <span className="truncate px-2 py-1.5 text-xs font-semibold text-[var(--theme-ink)]">
                        {filter.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* B. Border Colors */}
            <div>
              <div className="flex items-baseline justify-between gap-4 border-b border-[var(--theme-hairline)] pb-2">
                <h2 className="font-display text-xl font-semibold text-[var(--theme-ink)]">
                  Border Colors
                </h2>
                <span className="text-xs font-medium text-[var(--theme-ink-muted)]">
                  {BORDER_COLORS.find((c) => c.id === borderColorId)?.name}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                {BORDER_COLORS.map((color) => {
                  const active = color.id === borderColorId;
                  return (
                    <button
                      key={color.id}
                      type="button"
                      onClick={() => onSelectBorderColor(color.id)}
                      aria-pressed={active}
                      className={`flex min-h-[46px] items-center gap-2.5 rounded-lg bg-[var(--theme-surface)] px-3 py-2 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-accent)] ${
                        active
                          ? 'ring-2 ring-[var(--theme-accent)] shadow-sm'
                          : 'border border-[var(--theme-hairline)] hover:border-[var(--theme-ink)]'
                      }`}
                    >
                      <span
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border"
                        style={{
                          backgroundColor: color.hex,
                          borderColor: color.swatchBorder,
                        }}
                      >
                        {active && (
                          <Check
                            className="h-3 w-3"
                            style={{color: color.textColor}}
                          />
                        )}
                      </span>
                      <span className="truncate text-xs font-semibold text-[var(--theme-ink)]">
                        {color.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {exportError && (
              <div
                role="alert"
                className="rounded-lg border border-red-400/40 bg-red-500/10 px-4 py-2.5 text-sm text-red-700"
              >
                {exportError}
              </div>
            )}
          </section>
        </div>
      </main>

      <footer className="shrink-0 border-t border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-6 py-3.5 md:px-10">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <span className="truncate text-sm text-[var(--theme-ink-muted)]">
            {FILTERS.find((f) => f.id === filterId)?.name} ·{' '}
            {BORDER_COLORS.find((c) => c.id === borderColorId)?.name} border
          </span>
          <button
            type="button"
            onClick={onProceed}
            disabled={isExporting}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg bg-[var(--theme-accent)] px-8 py-2.5 text-sm font-semibold text-[var(--theme-accent-text)] transition-colors hover:bg-[var(--theme-accent-hover)] disabled:opacity-70 whitespace-nowrap shrink-0"
          >
            {isExporting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Preparing print...</span>
              </>
            ) : (
              <>
                <span>Finish &amp; Save</span>
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </div>
      </footer>
    </div>
  );
}
