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
import {applyFaceRetouchToCanvasCell, combineCssFilters} from './faceFilters.ts';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image for strip rendering'));
    img.src = src;
  });
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const imgRatio = img.width / img.height;
  const boxRatio = w / h;
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;

  if (imgRatio > boxRatio) {
    sw = img.height * boxRatio;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / boxRatio;
    sy = (img.height - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export interface RenderStripOptions {
  layoutId: LayoutId;
  filterId: FilterId;
  faceFilterId?: FaceFilterId;
  borderColorId: BorderColorId;
  imageSources: string[];
  eventTitle: string;
  footerText: string;
  fontDisplay?: ThemeFontDisplay | string;
  fontSizeScale?: FontSizeScale;
  fontBold?: boolean;
  fontItalic?: boolean;
  fontUnderline?: boolean;
}

/**
 * Print-grade PNG export multipliers applied on top of each layout's logical canvas.
 * Keeps UI previews and layout proportions identical while exporting sharp high-res files
 * (all safely under iOS Safari's 16.7M px canvas area limit):
 * - strip-3 (900x2350) * 1.85 = 1665x4348 px (7.24M px)
 * - strip-4 (900x2890) * 1.85 = 1665x5347 px (8.90M px)
 * - grid-4 (1460x2070) * 1.4  = 2044x2898 px (5.92M px)
 * - grid-6 (1460x2940) * 1.4  = 2044x4116 px (8.41M px)
 */
const PHOTO_EXPORT_SCALE: Record<LayoutId, number> = {
  'strip-3': 1.85,
  'strip-4': 1.85,
  'grid-4': 1.4,
  'grid-6': 1.4,
};

export async function renderFinalStrip(
  options: RenderStripOptions
): Promise<{blob: Blob; dataUrl: string}> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed with fallback fonts
    }
  }

  const layout = getLayoutById(options.layoutId);
  const filter = getFilterById(options.filterId);
  const border = getBorderColorById(options.borderColorId);

  const exportScale = PHOTO_EXPORT_SCALE[layout.id] ?? 1.5;
  const logicalW = layout.canvasWidth;
  const logicalH = layout.canvasHeight;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(logicalW * exportScale);
  canvas.height = Math.round(logicalH * exportScale);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context');
  }

  ctx.save();
  ctx.scale(exportScale, exportScale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Outer strip background (chosen border color)
  ctx.fillStyle = border.hex;
  ctx.fillRect(0, 0, logicalW, logicalH);

  // Subtle inner edge frame for pure white borders
  if (border.id === 'white') {
    ctx.strokeStyle = '#E5E2DA';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, logicalW - 4, logicalH - 4);
  }

  const metrics = getStripMetrics(layout.id);
  const {padX, padTop, gap, footerHeight, cornerRadius} = metrics;

  const gridWidth = logicalW - padX * 2;
  const gridHeight = logicalH - padTop - footerHeight;

  const cellW = (gridWidth - gap * (layout.cols - 1)) / layout.cols;
  const cellH = (gridHeight - gap * (layout.rows - 1)) / layout.rows;

  const loadedImages = await Promise.all(
    options.imageSources.slice(0, layout.photoCount).map((src) => loadImage(src))
  );

  for (let i = 0; i < layout.photoCount; i++) {
    const col = i % layout.cols;
    const row = Math.floor(i / layout.cols);
    const x = padX + col * (cellW + gap);
    const y = padTop + row * (cellH + gap);

    ctx.save();
    drawRoundedRect(ctx, x, y, cellW, cellH, cornerRadius);
    ctx.clip();

    const img = loadedImages[i];
    if (img) {
      const combinedFilter = combineCssFilters(filter.cssFilter, options.faceFilterId);
      ctx.filter = combinedFilter;
      drawCoverImage(ctx, img, x, y, cellW, cellH);
      ctx.filter = 'none';
      applyFaceRetouchToCanvasCell(
        ctx,
        img,
        () => drawCoverImage(ctx, img, x, y, cellW, cellH),
        x,
        y,
        cellW,
        cellH,
        options.faceFilterId,
        false
      );
    } else {
      ctx.fillStyle = '#2A2926';
      ctx.fillRect(x, y, cellW, cellH);
    }
    ctx.restore();
  }

  // Event title & multi-line footer text centered comfortably inside the generous lower mat
  const fontScale = getFontSizeMultiplier(options.fontSizeScale);
  const titlePx = Math.round(metrics.titleFontSize * fontScale);
  const subPx = Math.round(metrics.subtitleFontSize * fontScale);
  const centerX = logicalW / 2;
  const footerTopY = logicalH - footerHeight;
  const footerLines = splitFooterLines(options.footerText);
  const extraLines = Math.max(0, footerLines.length - 1);
  const lineStepY = Math.round(subPx * 1.48);
  const blockLiftY = Math.min(54, Math.round(extraLines * lineStepY * 0.48));
  const titleY = footerTopY + metrics.titleOffsetY - blockLiftY;
  const dividerY = Math.max(footerTopY + 34, footerTopY + metrics.dividerOffsetY - blockLiftY);

  // Subtle divider line above title
  ctx.strokeStyle = border.subTextColor;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(centerX - 72, dividerY);
  ctx.lineTo(centerX + 72, dividerY);
  ctx.stroke();
  ctx.globalAlpha = 1;

  const drawStyledText = (
    text: string,
    x: number,
    y: number,
    maxWidth: number,
    fontPx: number,
    underline: boolean,
    color: string
  ) => {
    ctx.fillText(text, x, y, maxWidth);
    if (!underline) return;
    const measured = Math.min(ctx.measureText(text).width, maxWidth);
    const thickness = Math.max(2, Math.round(fontPx * 0.07));
    const lineY = Math.round(y + fontPx * 0.42);
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x - measured / 2), lineY, Math.round(measured), thickness);
  };

  // Event Title
  const fontStack = getFontStack(options.fontDisplay);
  const titleStyle = options.fontItalic ? 'italic ' : '';
  const titleWeight = options.fontBold ? '700' : '400';
  const subStyle = options.fontItalic ? 'italic ' : '';
  const subWeight = options.fontBold ? '700' : '500';
  const underline = Boolean(options.fontUnderline);

  ctx.fillStyle = border.textColor;
  ctx.font = `${titleStyle}${titleWeight} ${titlePx}px ${fontStack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const maxTextWidth = logicalW - padX * 2;
  const trimmedTitle = options.eventTitle.trim() || 'Event Photo Booth';
  drawStyledText(trimmedTitle, centerX, titleY, maxTextWidth, titlePx, underline, border.textColor);

  // Footer lines
  if (footerLines.length > 0) {
    ctx.fillStyle = border.subTextColor;
    ctx.font = `${subStyle}${subWeight} ${subPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const subStartOffset = Math.max(metrics.subtitleGapY, Math.round(titlePx * 0.92));
    footerLines.forEach((line, idx) => {
      drawStyledText(
        line,
        centerX,
        titleY + subStartOffset + idx * lineStepY,
        maxTextWidth,
        subPx,
        underline,
        border.subTextColor
      );
    });
  }

  ctx.restore();

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Could not export final PNG blob'))),
      'image/png'
    );
  });

  return {blob, dataUrl};
}
