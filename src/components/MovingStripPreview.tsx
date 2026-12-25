import {useEffect, useRef, useState} from 'react';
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

interface MovingStripSlot {
  photoUrl?: string;
  videoUrl?: string | null;
  durationMs?: number;
}

interface MovingStripPreviewProps {
  layoutId: LayoutId;
  filterId: FilterId;
  faceFilterId?: FaceFilterId;
  borderColorId: BorderColorId;
  slots: MovingStripSlot[];
  eventTitle: string;
  footerText: string;
  fontDisplay?: ThemeFontDisplay | string;
  fontSizeScale?: FontSizeScale;
  className?: string;
}

const DEFAULT_CLIP_MS = 2800;
const PREVIEW_FREEZE_MS = 1100;

export function MovingStripPreview({
  layoutId,
  filterId,
  faceFilterId = 'none',
  borderColorId,
  slots,
  eventTitle,
  footerText,
  fontDisplay,
  fontSizeScale = 'md',
  className = '',
}: MovingStripPreviewProps) {
  const layout = getLayoutById(layoutId);
  const filter = getFilterById(filterId);
  const faceFilter = getFaceFilterById(faceFilterId);
  const combinedFilter = combineCssFilters(filter.cssFilter, faceFilterId);
  const border = getBorderColorById(borderColorId);
  const metrics = getStripMetrics(layout.id);
  const footerLines = splitFooterLines(footerText);
  const fontScale = getFontSizeMultiplier(fontSizeScale);
  const titleFontStack = getFontStack(fontDisplay);

  const [showShotFreeze, setShowShotFreeze] = useState(false);
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);

  // Mirror the exported video: play countdown clips smoothly -> freeze cleanly on the actual photo (no flash!) -> loop
  useEffect(() => {
    let freezeTimer = 0;
    let loopTimer = 0;

    const maxMotionMs = slots.reduce((acc, s) => Math.max(acc, s.durationMs || 0), 0);
    const clipMs = Math.min(4000, Math.max(1500, maxMotionMs || DEFAULT_CLIP_MS));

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

        loopTimer = window.setTimeout(() => {
          startCycle();
        }, PREVIEW_FREEZE_MS);
      }, clipMs);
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
                    muted
                    playsInline
                    className="h-full w-full object-cover"
                    style={{filter: combinedFilter}}
                  />
                )}
                {slot?.photoUrl && (
                  <img
                    src={slot.photoUrl}
                    alt={`Selected shot ${i + 1}`}
                    className={`absolute inset-0 h-full w-full object-cover ${
                      showShotFreeze || !slot.videoUrl ? 'opacity-100' : 'opacity-0'
                    }`}
                    style={{filter: combinedFilter}}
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
                {faceFilter.id !== 'none' && faceFilter.contourAlpha > 0 && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background: `radial-gradient(ellipse at 50% 45%, rgba(255,248,240,0.08) 28%, rgba(28,16,12,${faceFilter.contourAlpha}) 100%)`,
                    }}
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
            className="w-full truncate font-semibold leading-tight"
            style={{
              color: border.textColor,
              fontFamily: titleFontStack,
              fontSize: `${((isVertical ? 12 : 14) * fontScale).toFixed(1)}px`,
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
                    fontSize: `${((isVertical ? 7.5 : 9) * fontScale).toFixed(1)}px`,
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
