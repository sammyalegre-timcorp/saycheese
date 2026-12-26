import {ArrowLeft, ArrowRight, Bold, Check, Italic, Loader2, Palette, Plus, Sparkles, Type, Underline} from 'lucide-react';
import {useState} from 'react';
import {
  ALLOWED_DISPLAY_FONTS,
  BORDER_COLORS,
  FILTERS,
  FONT_SIZE_OPTIONS,
  getFontStack,
  getLayoutById,
  type BorderColorId,
  type FaceFilterId,
  type FilterId,
  type FontSizeScale,
  type LayoutId,
  type ThemeFontDisplay,
} from '../shared/types.ts';
import {combineCssFilters, FACE_FILTERS} from '../lib/faceFilters.ts';
import type {CapturedShot} from './CapturePage.tsx';
import {PhotoStripPreview} from './PhotoStripPreview.tsx';

interface EditPhotosPageProps {
  layoutId: LayoutId;
  shots: CapturedShot[];
  selectedIndices: number[];
  filterId: FilterId;
  faceFilterId: FaceFilterId;
  borderColorId: BorderColorId;
  stripTitle: string;
  stripFooterText: string;
  stripFont: ThemeFontDisplay;
  stripFontSize: FontSizeScale;
  stripBold: boolean;
  stripItalic: boolean;
  stripUnderline: boolean;
  defaultTitle: string;
  defaultFooterText: string;
  isExporting: boolean;
  exportError: string;
  onSelectFilter: (filterId: FilterId) => void;
  onSelectFaceFilter: (faceFilterId: FaceFilterId) => void;
  onSelectBorderColor: (colorId: BorderColorId) => void;
  onChangeStripTitle: (title: string) => void;
  onChangeStripFooterText: (footer: string) => void;
  onChangeStripFont: (font: ThemeFontDisplay) => void;
  onChangeStripFontSize: (size: FontSizeScale) => void;
  onChangeStripBold: (bold: boolean) => void;
  onChangeStripItalic: (italic: boolean) => void;
  onChangeStripUnderline: (underline: boolean) => void;
  onBack: () => void;
  onProceed: () => void;
}

type EditTab = 'filters' | 'retouch' | 'text';

export function EditPhotosPage({
  layoutId,
  shots,
  selectedIndices,
  filterId,
  faceFilterId,
  borderColorId,
  stripTitle,
  stripFooterText,
  stripFont,
  stripFontSize,
  stripBold,
  stripItalic,
  stripUnderline,
  defaultTitle,
  defaultFooterText,
  isExporting,
  exportError,
  onSelectFilter,
  onSelectFaceFilter,
  onSelectBorderColor,
  onChangeStripTitle,
  onChangeStripFooterText,
  onChangeStripFont,
  onChangeStripFontSize,
  onChangeStripBold,
  onChangeStripItalic,
  onChangeStripUnderline,
  onBack,
  onProceed,
}: EditPhotosPageProps) {
  const [activeTab, setActiveTab] = useState<EditTab>('filters');
  const layout = getLayoutById(layoutId);
  const selectedImages = selectedIndices.map(
    (shotIdx) => shots.find((s) => s.index === shotIdx)?.photoUrl
  );
  const sampleThumb = selectedImages[0] || shots[0]?.photoUrl;
  const activeFilterName = FILTERS.find((f) => f.id === filterId)?.name || 'Original';
  const activeFaceName = FACE_FILTERS.find((f) => f.id === faceFilterId)?.name || 'Natural';
  const activeBorderName = BORDER_COLORS.find((c) => c.id === borderColorId)?.name || 'White';

  const handleAddFooterLine = () => {
    const next = stripFooterText ? `${stripFooterText}\n` : '';
    onChangeStripFooterText(next);
  };

  return (
    <div className="flex min-h-[100dvh] flex-col bg-transparent text-[var(--theme-ink)] landscape:h-[100dvh] landscape:overflow-hidden md:h-[100dvh] md:overflow-hidden">
      <header className="flex w-full shrink-0 items-center justify-between gap-4 border-b border-[var(--theme-hairline)] px-6 py-2.5 sm:px-10 md:px-14 lg:px-20 xl:px-24 md:py-3">
        <button
          type="button"
          onClick={onBack}
          disabled={isExporting}
          className="inline-flex min-h-[38px] items-center gap-2 text-sm font-medium text-[var(--theme-ink-muted)] transition-colors hover:text-[var(--theme-ink)] disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Selection</span>
        </button>
        <span className="text-sm font-medium text-[var(--theme-ink-muted)] whitespace-nowrap shrink-0 tabular-nums">
          Step 4 of 5
        </span>
      </header>

      <main className="flex w-full flex-1 flex-col gap-3 px-6 py-3 sm:px-10 landscape:min-h-0 landscape:gap-3 md:min-h-0 md:gap-4 md:px-14 lg:px-20 xl:px-24 md:py-4">
        <div className="shrink-0">
          <h1 className="font-display text-[clamp(1.45rem,2.6vw,2.15rem)] font-semibold leading-tight tracking-tight text-[var(--theme-ink)]">
            Edit your photos
          </h1>
          <p className="mt-0.5 text-xs text-[var(--theme-ink-muted)] md:text-sm">
            Style all {layout.photoCount} photos with 9 color filters, face retouch, border frame, title, footer lines, font, style, and size.
          </p>
        </div>

        <div className="grid flex-1 gap-4 landscape:min-h-0 landscape:grid-cols-12 md:min-h-0 md:gap-6 lg:grid-cols-12">
          {/* Live finished strip preview */}
          <aside className="flex min-h-[300px] flex-col items-center justify-center overflow-hidden rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] p-3 landscape:col-span-5 landscape:min-h-0 md:min-h-0 md:p-4 lg:col-span-5">
            <p className="mb-2 shrink-0 text-xs font-medium text-[var(--theme-ink-muted)]">
              Live strip preview
            </p>
            <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden">
              <PhotoStripPreview
                layoutId={layoutId}
                filterId={filterId}
                faceFilterId={faceFilterId}
                borderColorId={borderColorId}
                images={selectedImages}
                eventTitle={stripTitle || defaultTitle}
                footerText={stripFooterText}
                fontDisplay={stripFont}
                fontSizeScale={stripFontSize}
                fontBold={stripBold}
                fontItalic={stripItalic}
                fontUnderline={stripUnderline}
              />
            </div>
          </aside>

          {/* Editing controls panel */}
          <section className="flex flex-col gap-4 md:min-h-0 md:overflow-y-auto md:pr-1 lg:col-span-7 landscape:col-span-7 landscape:min-h-0 landscape:overflow-y-auto">
            {/* Compact segmented tabs */}
            <div
              role="tablist"
              aria-label="Edit photo options"
              className="grid shrink-0 grid-cols-3 gap-1.5 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'filters'}
                onClick={() => setActiveTab('filters')}
                className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-all sm:text-sm ${
                  activeTab === 'filters'
                    ? 'bg-[var(--theme-surface)] text-[var(--theme-ink)] shadow-sm ring-1 ring-[var(--theme-hairline)]'
                    : 'text-[var(--theme-ink-muted)] hover:text-[var(--theme-ink)]'
                }`}
              >
                <Palette className="h-3.5 w-3.5 shrink-0" />
                <span>Filters &amp; Frame</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'retouch'}
                onClick={() => setActiveTab('retouch')}
                className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-all sm:text-sm ${
                  activeTab === 'retouch'
                    ? 'bg-[var(--theme-surface)] text-[var(--theme-ink)] shadow-sm ring-1 ring-[var(--theme-hairline)]'
                    : 'text-[var(--theme-ink-muted)] hover:text-[var(--theme-ink)]'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>Face Retouch</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'text'}
                onClick={() => setActiveTab('text')}
                className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-all sm:text-sm ${
                  activeTab === 'text'
                    ? 'bg-[var(--theme-surface)] text-[var(--theme-ink)] shadow-sm ring-1 ring-[var(--theme-hairline)]'
                    : 'text-[var(--theme-ink-muted)] hover:text-[var(--theme-ink)]'
                }`}
              >
                <Type className="h-3.5 w-3.5 shrink-0" />
                <span>Title &amp; Font</span>
              </button>
            </div>

            {activeTab === 'filters' && (
              <div className="flex flex-col gap-5">
                {/* Photo Filters */}
                <div>
                  <div className="flex items-baseline justify-between gap-4 border-b border-[var(--theme-hairline)] pb-1.5">
                    <h2 className="font-display text-lg font-semibold text-[var(--theme-ink)]">
                      Photo Filters
                    </h2>
                    <span className="text-xs font-medium text-[var(--theme-ink-muted)]">
                      {activeFilterName}
                    </span>
                  </div>

                  <div className="mt-2.5 grid grid-cols-3 gap-2">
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
                                style={{filter: combineCssFilters(filter.cssFilter, faceFilterId)}}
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

                {/* Border Colors */}
                <div>
                  <div className="flex items-baseline justify-between gap-4 border-b border-[var(--theme-hairline)] pb-1.5">
                    <h2 className="font-display text-lg font-semibold text-[var(--theme-ink)]">
                      Border Colors
                    </h2>
                    <span className="text-xs font-medium text-[var(--theme-ink-muted)]">
                      {activeBorderName}
                    </span>
                  </div>

                  <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-5">
                    {BORDER_COLORS.map((color) => {
                      const active = color.id === borderColorId;
                      return (
                        <button
                          key={color.id}
                          type="button"
                          onClick={() => onSelectBorderColor(color.id)}
                          aria-pressed={active}
                          className={`flex min-h-[44px] items-center gap-2 rounded-lg bg-[var(--theme-surface)] px-2.5 py-2 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-accent)] ${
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
                              <Check className="h-3 w-3" style={{color: color.textColor}} />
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
              </div>
            )}

            {activeTab === 'retouch' && (
              <div className="flex flex-col gap-3">
                <div className="flex items-baseline justify-between gap-4 border-b border-[var(--theme-hairline)] pb-1.5">
                  <h2 className="font-display text-lg font-semibold text-[var(--theme-ink)]">
                    Face Filter Presets
                  </h2>
                  <span className="text-xs font-medium text-[var(--theme-ink-muted)]">
                    {activeFaceName}
                  </span>
                </div>
                <p className="text-xs text-[var(--theme-ink-muted)]">
                  Subtle studio skin smoothing, blemish softening, contour, glow, and blush applied to both your photo strip and moving video.
                </p>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {FACE_FILTERS.map((face) => {
                    const active = face.id === faceFilterId;
                    const baseFilter = FILTERS.find((f) => f.id === filterId)?.cssFilter || 'none';
                    return (
                      <button
                        key={face.id}
                        type="button"
                        onClick={() => onSelectFaceFilter(face.id)}
                        aria-pressed={active}
                        className={`flex flex-col overflow-hidden rounded-lg bg-[var(--theme-surface)] text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-accent)] ${
                          active
                            ? 'ring-2 ring-[var(--theme-accent)] shadow-sm'
                            : 'border border-[var(--theme-hairline)] hover:border-[var(--theme-ink)]'
                        }`}
                      >
                        <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#1D1D1B]">
                          {sampleThumb && (
                            <img
                              src={sampleThumb}
                              alt={`${face.name} face filter preview`}
                              className="h-full w-full object-cover"
                              style={{filter: combineCssFilters(baseFilter, face.id)}}
                            />
                          )}
                          {sampleThumb && face.smoothAlpha > 0 && face.smoothBlurRatio > 0 && (
                            <img
                              src={sampleThumb}
                              alt=""
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                              style={{
                                opacity: face.smoothAlpha,
                                filter: `${combineCssFilters(baseFilter, face.id)} blur(${Math.max(2, Math.round(face.smoothBlurRatio * 220))}px) brightness(1.08)`,
                              }}
                            />
                          )}
                          {face.tintColor && (face.tintAlpha ?? 0) > 0 && (
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0"
                              style={{
                                backgroundColor: face.tintColor,
                                opacity: face.tintAlpha,
                                mixBlendMode:
                                  face.tintBlendMode === 'multiply'
                                    ? 'multiply'
                                    : face.tintBlendMode === 'screen'
                                      ? 'screen'
                                      : 'soft-light',
                              }}
                            />
                          )}
                          {face.id === 'rosy' && (
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0"
                              style={{
                                mixBlendMode: 'soft-light',
                                background:
                                  'radial-gradient(circle at 34% 54%, rgba(255,78,136,0.58) 0%, rgba(255,78,136,0) 28%), radial-gradient(circle at 66% 54%, rgba(255,78,136,0.58) 0%, rgba(255,78,136,0) 28%)',
                              }}
                            />
                          )}
                          {face.contourAlpha > 0 && (
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0"
                              style={{
                                background: `radial-gradient(ellipse at 50% 45%, rgba(255,248,240,0.16) 24%, rgba(24,12,8,${face.contourAlpha}) 100%)`,
                              }}
                            />
                          )}
                          {active && (
                            <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--theme-accent)] text-[var(--theme-accent-text)]">
                              <Check className="h-3 w-3" />
                            </span>
                          )}
                        </div>
                        <div className="px-2.5 py-2">
                          <span className="block truncate text-xs font-semibold text-[var(--theme-ink)]">
                            {face.name}
                          </span>
                          <span className="block truncate text-[11px] text-[var(--theme-ink-muted)]">
                            {face.description}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {activeTab === 'text' && (
              <div className="flex flex-col gap-4 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="edit-strip-title"
                      className="text-xs font-semibold text-[var(--theme-ink)]"
                    >
                      Strip Title / Booth Name
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        onChangeStripTitle(defaultTitle);
                        onChangeStripFooterText(defaultFooterText);
                      }}
                      className="text-[11px] font-medium text-[var(--theme-ink-muted)] underline-offset-2 hover:text-[var(--theme-ink)] hover:underline"
                    >
                      Reset to default
                    </button>
                  </div>
                  <input
                    id="edit-strip-title"
                    type="text"
                    maxLength={80}
                    value={stripTitle}
                    onChange={(e) => onChangeStripTitle(e.target.value)}
                    placeholder={defaultTitle}
                    className="mt-1.5 min-h-[42px] w-full rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-3 text-sm text-[var(--theme-ink)] focus:border-[var(--theme-accent)] focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="edit-strip-footer"
                      className="text-xs font-semibold text-[var(--theme-ink)]"
                    >
                      Footer Lines (one per line)
                    </label>
                    <button
                      type="button"
                      onClick={handleAddFooterLine}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-2 py-1 text-[11px] font-medium text-[var(--theme-ink)] hover:border-[var(--theme-ink)]"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Add Line</span>
                    </button>
                  </div>
                  <textarea
                    id="edit-strip-footer"
                    rows={3}
                    maxLength={240}
                    value={stripFooterText}
                    onChange={(e) => onChangeStripFooterText(e.target.value)}
                    placeholder="December 2026&#10;Captured at Sammy's"
                    className="mt-1.5 w-full rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-3 py-2 text-sm text-[var(--theme-ink)] focus:border-[var(--theme-accent)] focus:outline-none"
                  />
                </div>

                {/* 8 Font choices */}
                <div>
                  <p className="text-xs font-semibold text-[var(--theme-ink)]">
                    Font Style (8 options)
                  </p>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {ALLOWED_DISPLAY_FONTS.map((font) => {
                      const active = stripFont === font;
                      return (
                        <button
                          key={font}
                          type="button"
                          onClick={() => onChangeStripFont(font)}
                          aria-pressed={active}
                          className={`flex min-h-[42px] items-center justify-center rounded-lg px-2.5 py-2 text-center text-sm transition-all ${
                            active
                              ? 'bg-[var(--theme-accent)] text-[var(--theme-accent-text)] shadow-sm'
                              : 'border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] text-[var(--theme-ink)] hover:border-[var(--theme-ink)]'
                          }`}
                          style={{fontFamily: getFontStack(font)}}
                        >
                          <span className="truncate">{font}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Text Style: Bold, Italic, Underline */}
                <div>
                  <p className="text-xs font-semibold text-[var(--theme-ink)]">
                    Text Formatting
                  </p>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => onChangeStripBold(!stripBold)}
                      aria-pressed={stripBold}
                      className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-all ${
                        stripBold
                          ? 'bg-[var(--theme-accent)] text-[var(--theme-accent-text)] shadow-sm'
                          : 'border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] text-[var(--theme-ink)] hover:border-[var(--theme-ink)]'
                      }`}
                    >
                      <Bold className="h-4 w-4" />
                      <span>Bold</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeStripItalic(!stripItalic)}
                      aria-pressed={stripItalic}
                      className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-all ${
                        stripItalic
                          ? 'bg-[var(--theme-accent)] text-[var(--theme-accent-text)] shadow-sm'
                          : 'border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] text-[var(--theme-ink)] hover:border-[var(--theme-ink)]'
                      }`}
                    >
                      <Italic className="h-4 w-4" />
                      <span>Italic</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeStripUnderline(!stripUnderline)}
                      aria-pressed={stripUnderline}
                      className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-all ${
                        stripUnderline
                          ? 'bg-[var(--theme-accent)] text-[var(--theme-accent-text)] shadow-sm'
                          : 'border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] text-[var(--theme-ink)] hover:border-[var(--theme-ink)]'
                      }`}
                    >
                      <Underline className="h-4 w-4" />
                      <span>Underline</span>
                    </button>
                  </div>
                </div>

                {/* Font Size */}
                <div>
                  <p className="text-xs font-semibold text-[var(--theme-ink)]">
                    Text Size
                  </p>
                  <div className="mt-2 grid grid-cols-4 gap-2">
                    {FONT_SIZE_OPTIONS.map((opt) => {
                      const active = stripFontSize === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onChangeStripFontSize(opt.id)}
                          aria-pressed={active}
                          className={`flex min-h-[38px] items-center justify-center rounded-lg px-2 text-xs font-semibold transition-all ${
                            active
                              ? 'bg-[var(--theme-ink)] text-[var(--theme-surface)]'
                              : 'border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] text-[var(--theme-ink)] hover:border-[var(--theme-ink)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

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

      <footer className="shrink-0 border-t border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-6 py-3 sm:px-10 md:px-14 lg:px-20 xl:px-24 md:py-3.5">
        <div className="flex w-full items-center justify-between gap-4">
          <span className="truncate text-xs text-[var(--theme-ink-muted)] sm:text-sm">
            {activeFilterName} · {activeFaceName} · {activeBorderName}
          </span>
          <button
            type="button"
            onClick={onProceed}
            disabled={isExporting}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[var(--theme-accent)] px-7 py-2.5 text-sm font-semibold text-[var(--theme-accent-text)] transition-colors hover:bg-[var(--theme-accent-hover)] disabled:opacity-70 whitespace-nowrap shrink-0 md:min-h-[46px] md:px-8"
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
