import {
  getBorderColorById,
  getFilterById,
  getLayoutById,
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
 * Scales smoothly to fit inside any flex/grid container without overflowing
 * or overlapping sibling labels.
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

  const isSingleCol = layout.cols === 1;
  const aspectRatio = `${layout.canvasWidth} / ${layout.canvasHeight}`;

  return (
    <div
      className="mx-auto flex h-full max-h-full max-w-full flex-col overflow-hidden transition-colors duration-200 shadow-[0_12px_30px_-14px_rgba(0,0,0,0.28)]"
      style={{
        aspectRatio,
        width: 'auto',
        backgroundColor: border.hex,
        padding: compact ? '5% 6% 4%' : isSingleCol ? '4.5% 5.5% 4%' : '4% 4% 3.5%',
        border:
          border.id === 'white'
            ? '1px solid var(--theme-hairline)'
            : `1px solid ${border.swatchBorder}`,
        borderRadius: compact ? '4px' : '6px',
      }}
    >
      {/* Photo cell grid fills remaining proportional height */}
      <div
        className="grid min-h-0 flex-1"
        style={{
          gridTemplateColumns: `repeat(${layout.cols}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${layout.rows}, minmax(0, 1fr))`,
          gap: compact ? '4px' : '8px',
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

      {/* Bottom mat caption */}
      <div
        className={`flex shrink-0 flex-col items-center justify-center text-center ${
          compact ? 'mt-1.5 pt-1' : 'mt-2.5 pt-2'
        }`}
        style={{
          borderTop: `1px solid color-mix(in srgb, ${border.subTextColor} 35%, transparent)`,
        }}
      >
        <p
          className={`w-full truncate font-display font-semibold leading-tight tracking-tight ${
            compact ? 'text-[8px]' : 'text-[14px]'
          }`}
          style={{color: border.textColor}}
        >
          {eventTitle || 'Event Photo Booth'}
        </p>
        {!compact && footerText && (
          <p
            className="mt-0.5 w-full truncate text-[9px] font-medium tracking-wide"
            style={{color: border.subTextColor}}
          >
            {footerText}
          </p>
        )}
      </div>
    </div>
  );
}
