import {useEffect, useRef, useState} from 'react';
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

const PREVIEW_CLIP_MS = 1850;
const PREVIEW_FREEZE_MS = 1000;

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
  const metrics = getStripMetrics(layout.id);
  const footerLines = splitFooterLines(footerText);

  const [showShotFreeze, setShowShotFreeze] = useState(false);
  const [flashTick, setFlashTick] = useState(0);
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);

  // Mirror the exported video: play prep clips -> flash -> hold actual photo for 1 sec -> loop
  useEffect(() => {
    let freezeTimer = 0;
    let loopTimer = 0;

    const startCycle = () => {
      setShowShotFreeze(false);
      for (const v of videoRefs.current) {
        if (!v) continue;
        try {
          v.currentTime = 0;
          void v.play().catch(() => {});
        } catch {
          // Ignore seek errors before metadata is loaded
        }
      }

      freezeTimer = window.setTimeout(() => {
        setShowShotFreeze(true);
        setFlashTick((t) => t + 1);

        loopTimer = window.setTimeout(() => {
          startCycle();
        }, PREVIEW_FREEZE_MS);
      }, PREVIEW_CLIP_MS);
    };

    startCycle();
    return () => {
      window.clearTimeout(freezeTimer);
      window.clearTimeout(loopTimer);
    };
  }, [slots]);

  const isVertical = layout.cols === 1;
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

  const outlineShadow =
    border.id === 'white' ? '0 0 0 1px #E2DFD7, ' : '';

  return (
    <div
      className="flex h-full min-h-[260px] w-full items-center justify-center md:min-h-0"
      style={{containerType: 'size'}}
    >
      <div
        className={`relative overflow-hidden rounded-[4px] ${className}`}
        style={{
          width: `min(100cqw, calc(100cqh * ${ratioWH}))`,
          height: `min(100cqh, calc(100cqw * ${ratioHW}))`,
          backgroundColor: border.hex,
          boxShadow: `${outlineShadow}0 14px 38px -14px rgba(0,0,0,0.34)`,
        }}
      >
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
        {Array.from({length: layout.photoCount}).map((_, i) => {
          const slot = slots[i];
          return (
            <div
              key={i}
              className="relative h-full w-full min-h-0 overflow-hidden rounded-[2px] bg-[#1E1D1B]"
            >
              {slot?.videoUrl && (
                <video
                  ref={(el) => {
                    videoRefs.current[i] = el;
                  }}
                  src={slot.videoUrl}
                  poster={slot.photoUrl}
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="h-full w-full object-cover"
                  style={{filter: filter.cssFilter}}
                />
              )}
              {slot?.photoUrl && (
                <img
                  src={slot.photoUrl}
                  alt={`Selected shot ${i + 1}`}
                  className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-100 ${
                    showShotFreeze || !slot.videoUrl ? 'opacity-100' : 'opacity-0'
                  }`}
                  style={{filter: filter.cssFilter}}
                />
              )}
              {showShotFreeze && (
                <div
                  key={flashTick}
                  aria-hidden="true"
                  className="animate-shutter-flash pointer-events-none absolute inset-0 bg-white"
                />
              )}
            </div>
          );
        })}
      </div>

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
          className="mb-1.5 h-[1px] w-7 opacity-35"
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
        {footerLines.length > 0 && (
          <div className="mt-1 flex w-full flex-col items-center gap-0.5">
            {footerLines.map((line, idx) => (
              <p
                key={idx}
                className="w-full truncate font-sans font-medium leading-tight"
                style={{
                  color: border.subTextColor,
                  fontSize: isVertical
                    ? 'clamp(0.38rem, 0.55vw, 0.52rem)'
                    : 'clamp(0.5rem, 0.72vw, 0.65rem)',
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
