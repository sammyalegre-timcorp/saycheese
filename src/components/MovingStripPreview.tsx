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
  fontBold?: boolean;
  fontItalic?: boolean;
  fontUnderline?: boolean;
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
  fontBold = false,
  fontItalic = false,
  fontUnderline = false,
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
  const titleCqw = ((metrics.titleFontSize / gridWidth) * 100 * fontScale).toFixed(2);
  const subCqw = ((metrics.subtitleFontSize / gridWidth) * 100 * fontScale).toFixed(2);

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
              </div>
            );
          })}
        </div>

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
            className="w-full break-words leading-[1.12]"
            style={{
              color: border.textColor,
              fontFamily: titleFontStack,
              fontWeight: fontBold ? 700 : 400,
              fontStyle: fontItalic ? 'italic' : 'normal',
              textDecoration: fontUnderline ? 'underline' : 'none',
              textUnderlineOffset: '0.14em',
              fontSize: `min(${titleCqw}cqw, ${footerLines.length > 0 ? '26cqh' : '38cqh'})`,
            }}
          >
            {eventTitle.trim() || 'Event Photo Booth'}
          </p>
          {footerLines.length > 0 && (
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
                  className="w-full break-words font-sans leading-[1.22]"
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
