import type {FaceFilterId} from '../shared/types.ts';

export interface FaceFilterDefinition {
  id: FaceFilterId;
  name: string;
  description: string;
  /** CSS filter layer blended on top of the main color filter */
  cssFilter: string;
  /** Optional subtle soft-focus skin smoothing opacity (0..1) */
  smoothAlpha: number;
  /** Blur radius relative to box width (0..0.02) */
  smoothBlurRatio: number;
  /** Optional radial vignette/contour darkening (0..1) */
  contourAlpha: number;
  /** Optional rosy blush / glow tint color */
  tintColor?: string;
  tintAlpha?: number;
  tintBlendMode?: GlobalCompositeOperation;
}

export const FACE_FILTERS: FaceFilterDefinition[] = [
  {
    id: 'none',
    name: 'Natural',
    description: 'No face retouch',
    cssFilter: 'none',
    smoothAlpha: 0,
    smoothBlurRatio: 0,
    contourAlpha: 0,
  },
  {
    id: 'smooth',
    name: 'Smooth',
    description: 'Airbrushed porcelain skin',
    cssFilter: 'brightness(1.09) contrast(0.88) saturate(1.06)',
    smoothAlpha: 0.62,
    smoothBlurRatio: 0.014,
    contourAlpha: 0,
    tintColor: '#FFF5EE',
    tintAlpha: 0.16,
    tintBlendMode: 'screen',
  },
  {
    id: 'blemish',
    name: 'Blemish Soft',
    description: 'Dreamy soft-focus blur',
    cssFilter: 'brightness(1.11) contrast(0.86) saturate(0.98)',
    smoothAlpha: 0.74,
    smoothBlurRatio: 0.018,
    contourAlpha: 0,
    tintColor: '#FFF8F4',
    tintAlpha: 0.2,
    tintBlendMode: 'soft-light',
  },
  {
    id: 'contour',
    name: 'Contour',
    description: 'Sculpted studio depth',
    cssFilter: 'contrast(1.32) saturate(1.12) brightness(0.97)',
    smoothAlpha: 0.28,
    smoothBlurRatio: 0.008,
    contourAlpha: 0.56,
    tintColor: '#7A4830',
    tintAlpha: 0.22,
    tintBlendMode: 'multiply',
  },
  {
    id: 'glow',
    name: 'Radiant Glow',
    description: 'Golden sunlit highlight',
    cssFilter: 'brightness(1.22) contrast(1.06) saturate(1.18)',
    smoothAlpha: 0.45,
    smoothBlurRatio: 0.013,
    contourAlpha: 0,
    tintColor: '#FFE0B5',
    tintAlpha: 0.34,
    tintBlendMode: 'screen',
  },
  {
    id: 'rosy',
    name: 'Rosy Blush',
    description: 'Warm pink cheek glow',
    cssFilter: 'brightness(1.09) contrast(0.95) saturate(1.26)',
    smoothAlpha: 0.38,
    smoothBlurRatio: 0.011,
    contourAlpha: 0,
    tintColor: '#FF6E9C',
    tintAlpha: 0.28,
    tintBlendMode: 'soft-light',
  },
];

export function getFaceFilterById(id?: FaceFilterId): FaceFilterDefinition {
  return FACE_FILTERS.find((f) => f.id === id) ?? FACE_FILTERS[0];
}

export function combineCssFilters(baseFilter: string, faceFilterId?: FaceFilterId): string {
  const face = getFaceFilterById(faceFilterId);
  const parts: string[] = [];
  if (baseFilter && baseFilter !== 'none') parts.push(baseFilter);
  if (face.cssFilter && face.cssFilter !== 'none') parts.push(face.cssFilter);
  return parts.length > 0 ? parts.join(' ') : 'none';
}

/**
 * Applies the selected face retouch preset onto an already-clipped canvas cell.
 * Works identically for both final PNG strip rendering and MP4 video frames.
 */
export function applyFaceRetouchToCanvasCell(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  drawSourceFn: () => void,
  x: number,
  y: number,
  w: number,
  h: number,
  faceFilterId?: FaceFilterId,
  skipHeavyBlur = false
): void {
  const face = getFaceFilterById(faceFilterId);
  if (face.id === 'none') return;

  // Soft skin smoothing pass (blurred screen/normal veil)
  if (!skipHeavyBlur && face.smoothAlpha > 0 && face.smoothBlurRatio > 0) {
    const blurPx = Math.max(2, Math.min(18, Math.round(w * face.smoothBlurRatio)));
    ctx.save();
    ctx.globalAlpha = face.smoothAlpha;
    ctx.filter = `blur(${blurPx}px) brightness(1.08)`;
    drawSourceFn();
    ctx.restore();
    void source;
  }

  // Distinct tonal tint (rosy blush / golden glow / warm bronze)
  if (face.tintColor && face.tintAlpha && face.tintAlpha > 0) {
    ctx.save();
    ctx.globalAlpha = face.tintAlpha;
    ctx.globalCompositeOperation = face.tintBlendMode || 'soft-light';
    ctx.fillStyle = face.tintColor;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }

  // Extra radial rosy cheek glow so Rosy Blush reads unmistakably
  if (face.id === 'rosy') {
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    const r = Math.min(w, h) * 0.28;
    const cheeks = [
      {cx: x + w * 0.34, cy: y + h * 0.54},
      {cx: x + w * 0.66, cy: y + h * 0.54},
    ];
    for (const c of cheeks) {
      const blush = ctx.createRadialGradient(c.cx, c.cy, 0, c.cx, c.cy, r);
      blush.addColorStop(0, 'rgba(255, 78, 136, 0.52)');
      blush.addColorStop(1, 'rgba(255, 78, 136, 0)');
      ctx.fillStyle = blush;
      ctx.fillRect(x, y, w, h);
    }
    ctx.restore();
  }

  // Studio contour edge vignette to sculpt cheekbones & frame faces
  if (face.contourAlpha > 0) {
    ctx.save();
    const cx = x + w / 2;
    const cy = y + h * 0.45;
    const outerR = Math.max(w, h) * 0.72;
    const grad = ctx.createRadialGradient(cx, cy, outerR * 0.24, cx, cy, outerR);
    grad.addColorStop(0, 'rgba(255, 248, 240, 0.16)');
    grad.addColorStop(0.58, 'rgba(40, 22, 16, 0.08)');
    grad.addColorStop(1, `rgba(24, 12, 8, ${face.contourAlpha})`);
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }
}
