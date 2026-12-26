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
  fontBold?: boolean;
  fontItalic?: boolean;
  fontUnderline?: boolean;
  compact?: boolean;
  onRemoveSlot?: (slotIndex: number) => void;
}

/**
 * Renders an exact aspect-ratio preview of the final printable photo strip.
 * Uses the exact same strip metrics (4:5 grid cells + generous lower mat)
 * as the exported PNG and moving video strip, with proportional cqw sizing
 * so title and all footer lines stay completely visible at any viewport size.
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
  fontBold = false,
  fontItalic = false,
  fontUnderline = false,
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

  // Exact proportional sizes relative to footer box width (gridWidth)
  const titleCqw = ((metrics.titleFontSize / gridWidth) * 100 * fontScale).toFixed(2);
  const subCqw = ((metrics.subtitleFontSize / gridWidth) * 100 * fontScale).toFixed(2);

  const outlineColor =
    border.id === 'white' ? 'var(--theme-hairline)' : border.swatchBorder;

  const blurPx =
    faceFilter.id !== 'none' && faceFilter.smoothAlpha > 0
      ? Math.max(2, Math.round(faceFilter.smoothBlurRatio * 340))
      : 0;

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
                    {blurPx > 0 && (
                      <img
                        src={src}
                        alt=""
                        aria-hidden="true"
                        referrerPolicy="no-referrer"
                        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                        style={{
                          filter: `${combinedFilter === 'none' ? '' : `${combinedFilter} `}blur(${blurPx}px) brightness(1.06)`,
                          opacity: faceFilter.smoothAlpha * 0.68,
                        }}
                      />
                    )}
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
                    {faceFilter.id === 'rosy' && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0"
                        style={{
                          background:
                            'radial-gradient(circle at 34% 54%, rgba(255,78,136,0.48) 0%, transparent 32%), radial-gradient(circle at 66% 54%, rgba(255,78,136,0.48) 0%, transparent 32%)',
                          mixBlendMode: 'soft-light',
                        }}
                      />
                    )}
                    {faceFilter.id !== 'none' && faceFilter.contourAlpha > 0 && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0"
                        style={{
                          background: `radial-gradient(ellipse at 50% 45%, rgba(255,248,240,0.16) 24%, rgba(24,12,8,${faceFilter.contourAlpha}) 100%)`,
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

        {/* Generous bottom mat caption matching rendered PNG & video — scales cleanly via container query units */}
        <div
          className="absolute flex flex-col items-center justify-center overflow-hidden px-1 text-center"
          style={{
            left: gridLeftPct,
            width: gridWidthPct,
            top: footerTopPct,
            height: footerHeightPct,
            containerType: 'size',
          }}
        >
          <div
            className="shrink-0 opacity-35"
            style={{
              backgroundColor: border.subTextColor,
              height: '1px',
              width: '18%',
              marginBottom: 'min(4cqw, 8cqh)',
            }}
          />
          <p
            className="w-full break-words leading-[1.12] tracking-tight"
            style={{
              color: border.textColor,
              fontFamily: titleFontStack,
              fontWeight: fontBold ? 700 : 400,
              fontStyle: fontItalic ? 'italic' : 'normal',
              textDecoration: fontUnderline ? 'underline' : 'none',
              textUnderlineOffset: '0.14em',
              fontSize: compact
                ? `min(${titleCqw}cqw, 28cqh)`
                : `min(${titleCqw}cqw, ${footerLines.length > 0 ? '26cqh' : '38cqh'})`,
            }}
          >
            {eventTitle || 'Event Photo Booth'}
          </p>
          {!compact && footerLines.length > 0 && (
            <div
              className="flex w-full flex-col items-center"
              style={{
                marginTop: 'min(2.2cqw, 5cqh)',
                gap: 'min(0.8cqw, 2cqh)',
              }}
            >
              {footerLines.map((line, idx) => (
                <p
                  key={idx}
                  className="w-full break-words leading-[1.22] tracking-wide"
                  style={{
                    color: border.subTextColor,
                    fontWeight: fontBold ? 700 : 500,
                    fontStyle: fontItalic ? 'italic' : 'normal',
                    textDecoration: fontUnderline ? 'underline' : 'none',
                    textUnderlineOffset: '0.16em',
                    fontSize: `min(${subCqw}cqw, ${Math.max(8, Math.floor(42 / footerLines.length))}cqh)`,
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
