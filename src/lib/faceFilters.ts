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
    description: 'Soft even skin finish',
    cssFilter: 'brightness(1.04) contrast(0.95) saturate(1.02)',
    smoothAlpha: 0.34,
    smoothBlurRatio: 0.0085,
    contourAlpha: 0,
    tintColor: '#FFF7F2',
    tintAlpha: 0.07,
    tintBlendMode: 'screen',
  },
  {
    id: 'blemish',
    name: 'Blemish Soft',
    description: 'Gentle soft-focus blur',
    cssFilter: 'brightness(1.05) contrast(0.94)',
    smoothAlpha: 0.44,
    smoothBlurRatio: 0.012,
    contourAlpha: 0,
    tintColor: '#FFF9F6',
    tintAlpha: 0.08,
    tintBlendMode: 'soft-light',
  },
  {
    id: 'contour',
    name: 'Contour',
    description: 'Sculpted studio depth',
    cssFilter: 'contrast(1.14) saturate(1.06) brightness(0.99)',
    smoothAlpha: 0.16,
    smoothBlurRatio: 0.005,
    contourAlpha: 0.28,
    tintColor: '#8B5E47',
    tintAlpha: 0.09,
    tintBlendMode: 'multiply',
  },
  {
    id: 'glow',
    name: 'Radiant Glow',
    description: 'Luminous bright highlight',
    cssFilter: 'brightness(1.1) contrast(1.02) saturate(1.08)',
    smoothAlpha: 0.26,
    smoothBlurRatio: 0.009,
    contourAlpha: 0,
    tintColor: '#FFEAD2',
    tintAlpha: 0.16,
    tintBlendMode: 'screen',
  },
  {
    id: 'rosy',
    name: 'Rosy Blush',
    description: 'Warm healthy pink tint',
    cssFilter: 'brightness(1.05) contrast(0.98) saturate(1.12)',
    smoothAlpha: 0.24,
    smoothBlurRatio: 0.007,
    contourAlpha: 0,
    tintColor: '#F59BB2',
    tintAlpha: 0.14,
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
    const blurPx = Math.max(1.5, Math.min(12, Math.round(w * face.smoothBlurRatio)));
    ctx.save();
    ctx.globalAlpha = face.smoothAlpha;
    ctx.filter = `blur(${blurPx}px) brightness(1.06)`;
    drawSourceFn();
    ctx.restore();
    void source;
  }

  // Subtle tonal tint (rosy blush / golden glow / warm bronze)
  if (face.tintColor && face.tintAlpha && face.tintAlpha > 0) {
    ctx.save();
    ctx.globalAlpha = face.tintAlpha;
    ctx.globalCompositeOperation = face.tintBlendMode || 'soft-light';
    ctx.fillStyle = face.tintColor;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }

  // Subtle studio contour edge vignette to sculpt cheekbones & frame faces
  if (face.contourAlpha > 0) {
    ctx.save();
    const cx = x + w / 2;
    const cy = y + h * 0.45;
    const outerR = Math.max(w, h) * 0.72;
    const grad = ctx.createRadialGradient(cx, cy, outerR * 0.28, cx, cy, outerR);
    grad.addColorStop(0, 'rgba(255, 248, 240, 0.08)');
    grad.addColorStop(0.65, 'rgba(40, 22, 16, 0.05)');
    grad.addColorStop(1, `rgba(28, 16, 12, ${face.contourAlpha})`);
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }
}
