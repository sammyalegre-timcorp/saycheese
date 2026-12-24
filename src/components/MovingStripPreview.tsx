import {
  getBorderColorById,
  getFilterById,
  getLayoutById,
  type BorderColorId,
  type FilterId,
  type LayoutId,
} from '../shared/types.ts';

interface MovingStripSlot {
  photoUrl?: string;
  videoUrl?: string | null;
}

interface MovingStripPreviewProps {
  layoutId: LayoutId;
  filterId: FilterId;
  borderColorId: BorderColorId;
  slots: MovingStripSlot[];
  eventTitle: string;
  footerText: string;
  className?: string;
}

export function MovingStripPreview({
  layoutId,
  filterId,
  borderColorId,
  slots,
  eventTitle,
  footerText,
  className = '',
}: MovingStripPreviewProps) {
  const layout = getLayoutById(layoutId);
  const filter = getFilterById(filterId);
  const border = getBorderColorById(borderColorId);

  const isVertical = layout.cols === 1;
  const paddingPct = isVertical ? '7%' : '4%';
  const footerPadPct = isVertical ? '4.5%' : '3%';

  return (
    <div
      className={`relative flex h-full max-h-full max-w-full flex-col overflow-hidden rounded-[4px] shadow-[0_14px_38px_-14px_rgba(0,0,0,0.34)] ${className}`}
      style={{
        aspectRatio: `${layout.canvasWidth} / ${layout.canvasHeight}`,
        backgroundColor: border.hex,
        border: border.id === 'white' ? '1px solid #E2DFD7' : 'none',
        paddingLeft: paddingPct,
        paddingRight: paddingPct,
        paddingTop: paddingPct,
        paddingBottom: footerPadPct,
      }}
    >
      <div
        className="grid min-h-0 flex-1"
        style={{
          gridTemplateColumns: `repeat(${layout.cols}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${layout.rows}, minmax(0, 1fr))`,
          gap: isVertical ? '2.5%' : '3%',
        }}
      >
        {Array.from({length: layout.photoCount}).map((_, i) => {
          const slot = slots[i];
          return (
            <div
              key={i}
              className="relative h-full w-full min-h-0 overflow-hidden rounded-[2px] bg-[#1E1D1B]"
            >
              {slot?.videoUrl ? (
                <video
                  src={slot.videoUrl}
                  poster={slot.photoUrl}
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="h-full w-full object-cover"
                  style={{filter: filter.cssFilter}}
                />
              ) : slot?.photoUrl ? (
                <img
                  src={slot.photoUrl}
                  alt={`Selected shot ${i + 1}`}
                  className="h-full w-full object-cover"
                  style={{filter: filter.cssFilter}}
                />
              ) : null}
            </div>
          );
        })}
      </div>

      <div
        className="flex shrink-0 flex-col items-center justify-center text-center"
        style={{paddingTop: isVertical ? '7%' : '4%'}}
      >
        <div
          className="mb-1 h-[1px] w-7 opacity-35"
          style={{backgroundColor: border.subTextColor}}
        />
        <p
          className="w-full truncate font-display font-semibold leading-tight"
          style={{
            color: border.textColor,
            fontSize: isVertical ? 'clamp(0.55rem, 1.05vw, 0.85rem)' : 'clamp(0.75rem, 1.3vw, 1.05rem)',
          }}
        >
          {eventTitle.trim() || 'Event Photo Booth'}
        </p>
        {footerText.trim() && (
          <p
            className="mt-0.5 w-full truncate font-sans font-medium"
            style={{
              color: border.subTextColor,
              fontSize: isVertical ? 'clamp(0.38rem, 0.55vw, 0.52rem)' : 'clamp(0.5rem, 0.72vw, 0.65rem)',
            }}
          >
            {footerText}
          </p>
        )}
      </div>
    </div>
  );
}
