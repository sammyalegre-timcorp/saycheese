import {
  getBorderColorById,
  getFilterById,
  getFontSizeMultiplier,
  getFontStack,
  getLayoutById,
  getStripMetrics,
  splitFooterLines,
  type BorderColorId,
  type FaceFilterId,
  type FilterId,
  type FontSizeScale,
  type LayoutId,
  type ThemeFontDisplay,
} from '../shared/types.ts';
import {combineCssFilters, getFaceFilterById} from '../lib/faceFilters.ts';

interface PhotoStripPreviewProps {
  layoutId: LayoutId;
  filterId?: FilterId;
  faceFilterId?: FaceFilterId;
  borderColorId?: BorderColorId;
  images?: (string | undefined)[];
  eventTitle?: string;
  footerText?: string;
  fontDisplay?: ThemeFontDisplay | string;
  fontSizeScale?: FontSizeScale;
  compact?: boolean;
  onRemoveSlot?: (slotIndex: number) => void;
}

/**
 * Renders an exact aspect-ratio preview of the final printable photo strip.
 * Uses the exact same strip metrics (4:5 grid cells + generous lower mat)
 * as the exported PNG and moving video strip.
 */
export function PhotoStripPreview({
  layoutId,
  filterId = 'original',
  faceFilterId = 'none',
  borderColorId = 'white',
  images = [],
  eventTitle = 'Event Photo Booth',
  footerText = '',
  fontDisplay,
  fontSizeScale = 'md',
  compact = false,
  onRemoveSlot,
}: PhotoStripPreviewProps) {
  const layout = getLayoutById(layoutId);
  const filter = getFilterById(filterId);
  const faceFilter = getFaceFilterById(faceFilterId);
  const combinedFilter = combineCssFilters(filter.cssFilter, faceFilterId);
  const border = getBorderColorById(borderColorId);
  const metrics = getStripMetrics(layout.id);
  const footerLines = splitFooterLines(footerText);
  const fontScale = getFontSizeMultiplier(fontSizeScale);
  const titleFontStack = getFontStack(fontDisplay);

  const ratioWH = layout.canvasWidth / layout.canvasHeight;
  const ratioHW = layout.canvasHeight / layout.canvasWidth;
  const gridWidth = layout.canvasWidth - metrics.padX * 2;
  const gridHeight = layout.canvasHeight - metrics.padTop - metrics.footerHeight;

  const gridLeftPct = `${(metrics.padX / layout.canvasWidth) * 100}%`;
  const gridTopPct = `${(metrics.padTop / layout.canvasHeight) * 100}%`;
  const gridWidthPct = `${(gridWidth / layout.canvasWidth) * 100}%`;
  const gridHeightPct = `${(gridHeight / layout.canvasHeight) * 100}%`;
  const footerTopPct = `${((metrics.padTop + gridHeight) / layout.canvasHeight) * 100}%`;
  const footerHeightPct = `${(metrics.footerHeight / layout.canvasHeight) * 100}%`;
  const colGapPct = `${(metrics.gap / gridWidth) * 100}%`;
  const rowGapPct = `${(metrics.gap / gridHeight) * 100}%`;

  const outlineColor =
    border.id === 'white' ? 'var(--theme-hairline)' : border.swatchBorder;

  return (
    <div
      className={`flex h-full w-full items-center justify-center ${
        compact ? 'min-h-[140px]' : 'min-h-[260px] md:min-h-0'
      }`}
      style={{containerType: 'size'}}
    >
      <div
        className="relative overflow-hidden transition-colors duration-200"
        style={{
          width: `min(100cqw, calc(100cqh * ${ratioWH}))`,
          height: `min(100cqh, calc(100cqw * ${ratioHW}))`,
          backgroundColor: border.hex,
          boxShadow: `0 0 0 1px ${outlineColor}, 0 12px 30px -14px rgba(0, 0, 0, 0.28)`,
          borderRadius: compact ? '4px' : '6px',
        }}
      >
      {/* Photo cell grid placed at exact canvas coordinates (true 4:5 on 2x2 & 2x3) */}
      <div
        className="absolute grid"
        style={{
          left: gridLeftPct,
          top: gridTopPct,
          width: gridWidthPct,
          height: gridHeightPct,
          gridTemplateColumns: `repeat(${layout.cols}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${layout.rows}, minmax(0, 1fr))`,
          columnGap: colGapPct,
          rowGap: rowGapPct,
        }}
      >
        {Array.from({length: layout.photoCount}).map((_, slotIdx) => {
          const src = images[slotIdx];
          return (
            <div
              key={slotIdx}
              className="relative min-h-0 min-w-0 overflow-hidden rounded-[2px]"
              style={{
                backgroundColor: src
                  ? '#1A1A18'
                  : border.id === 'white' || border.id === 'yellow' || border.id === 'pink'
                    ? 'rgba(17, 17, 16, 0.09)'
                    : 'rgba(255, 255, 255, 0.16)',
              }}
            >
              {src ? (
                <>
                  <img
                    src={src}
                    alt={`Layout slot ${slotIdx + 1}`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-[filter] duration-200"
                    style={{filter: combinedFilter}}
                  />
                  {faceFilter.id !== 'none' && faceFilter.tintColor && (faceFilter.tintAlpha ?? 0) > 0 && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{
                        backgroundColor: faceFilter.tintColor,
                        opacity: faceFilter.tintAlpha,
                        mixBlendMode:
                          faceFilter.tintBlendMode === 'multiply'
                            ? 'multiply'
                            : faceFilter.tintBlendMode === 'screen'
                              ? 'screen'
                              : 'soft-light',
                      }}
                    />
                  )}
                  {faceFilter.id !== 'none' && faceFilter.contourAlpha > 0 && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background: `radial-gradient(ellipse at 50% 45%, rgba(255,248,240,0.08) 28%, rgba(28,16,12,${faceFilter.contourAlpha}) 100%)`,
                      }}
                    />
                  )}
                  {onRemoveSlot && !compact && (
                    <button
                      type="button"
                      onClick={() => onRemoveSlot(slotIdx)}
                      aria-label={`Remove photo from slot ${slotIdx + 1}`}
                      className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/75 text-[11px] font-semibold leading-none text-white transition-opacity hover:bg-black focus-visible:outline-2 focus-visible:outline-white"
                    >
                      ×
                    </button>
                  )}
                </>
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <span
                    className={`font-mono tabular-nums ${
                      compact ? 'text-[9px] leading-none' : 'text-xs'
                    }`}
                    style={{color: border.subTextColor}}
                  >
                    {slotIdx + 1}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Generous bottom mat caption matching rendered PNG & video */}
      <div
        className="absolute flex flex-col items-center justify-center text-center"
        style={{
          left: gridLeftPct,
          width: gridWidthPct,
          top: footerTopPct,
          height: footerHeightPct,
        }}
      >
        <div
          className={compact ? 'mb-1 h-[1px] w-4 opacity-35' : 'mb-2 h-[1px] w-8 opacity-35'}
          style={{backgroundColor: border.subTextColor}}
        />
        <p
          className="w-full truncate font-semibold leading-tight tracking-tight"
          style={{
            color: border.textColor,
            fontFamily: titleFontStack,
            fontSize: compact
              ? `${(7 * fontScale).toFixed(1)}px`
              : `${((layout.cols === 1 ? 13 : 15) * fontScale).toFixed(1)}px`,
          }}
        >
          {eventTitle || 'Event Photo Booth'}
        </p>
        {!compact && footerLines.length > 0 && (
          <div className="mt-1 flex w-full flex-col items-center gap-0.5">
            {footerLines.map((line, idx) => (
              <p
                key={idx}
                className="w-full truncate font-medium leading-tight tracking-wide"
                style={{
                  color: border.subTextColor,
                  fontSize: `${(9 * fontScale).toFixed(1)}px`,
                }}
              >
                {line}
              </p>
            ))}
          </div>
        )}
      </div>
      </div>
    </div>
  );
}
