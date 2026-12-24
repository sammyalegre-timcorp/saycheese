import {
  getBorderColorById,
  getFilterById,
  getLayoutById,
  getStripMetrics,
  splitFooterLines,
  type BorderColorId,
  type FilterId,
  type LayoutId,
} from '../shared/types.ts';

interface PhotoStripPreviewProps {
  layoutId: LayoutId;
  filterId?: FilterId;
  borderColorId?: BorderColorId;
  images?: (string | undefined)[];
  eventTitle?: string;
  footerText?: string;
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
  borderColorId = 'white',
  images = [],
  eventTitle = 'Event Photo Booth',
  footerText = '',
  compact = false,
  onRemoveSlot,
}: PhotoStripPreviewProps) {
  const layout = getLayoutById(layoutId);
  const filter = getFilterById(filterId);
  const border = getBorderColorById(borderColorId);
  const metrics = getStripMetrics(layout.id);
  const footerLines = splitFooterLines(footerText);

  const aspectRatio = `${layout.canvasWidth} / ${layout.canvasHeight}`;
  const padXPct = `${(metrics.padX / layout.canvasWidth) * 100}%`;
  const padTopPct = `${(metrics.padTop / layout.canvasWidth) * 100}%`;
  const gridHeightPct = `${
    ((layout.canvasHeight - metrics.padTop - metrics.footerHeight) / layout.canvasHeight) * 100
  }%`;
  const footerHeightPct = `${(metrics.footerHeight / layout.canvasHeight) * 100}%`;
  const colGapPct = `${(metrics.gap / (layout.canvasWidth - metrics.padX * 2)) * 100}%`;
  const rowGapPct = `${
    (metrics.gap / (layout.canvasHeight - metrics.padTop - metrics.footerHeight)) * 100
  }%`;

  return (
    <div
      className="mx-auto flex h-full max-h-full max-w-full flex-col overflow-hidden transition-colors duration-200 shadow-[0_12px_30px_-14px_rgba(0,0,0,0.28)]"
      style={{
        aspectRatio,
        width: 'auto',
        backgroundColor: border.hex,
        paddingLeft: padXPct,
        paddingRight: padXPct,
        paddingTop: padTopPct,
        border:
          border.id === 'white'
            ? '1px solid var(--theme-hairline)'
            : `1px solid ${border.swatchBorder}`,
        borderRadius: compact ? '4px' : '6px',
      }}
    >
      {/* Photo cell grid fills exact proportional height (4:5 on 2x2 & 2x3) */}
      <div
        className="grid min-h-0 w-full shrink-0"
        style={{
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
                    style={{filter: filter.cssFilter}}
                  />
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
        className="flex min-h-0 flex-1 flex-col items-center justify-center text-center"
        style={{
          minHeight: footerHeightPct,
          paddingTop: compact ? '2%' : '4%',
          paddingBottom: compact ? '2%' : '5%',
        }}
      >
        <div
          className={compact ? 'mb-1 h-[1px] w-4 opacity-35' : 'mb-2 h-[1px] w-8 opacity-35'}
          style={{backgroundColor: border.subTextColor}}
        />
        <p
          className={`w-full truncate font-display font-semibold leading-tight tracking-tight ${
            compact ? 'text-[7px]' : layout.cols === 1 ? 'text-[13px]' : 'text-[15px]'
          }`}
          style={{color: border.textColor}}
        >
          {eventTitle || 'Event Photo Booth'}
        </p>
        {!compact && footerLines.length > 0 && (
          <div className="mt-1 flex w-full flex-col items-center gap-0.5">
            {footerLines.map((line, idx) => (
              <p
                key={idx}
                className="w-full truncate text-[9px] font-medium leading-tight tracking-wide"
                style={{color: border.subTextColor}}
              >
                {line}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
