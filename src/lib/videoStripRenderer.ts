import {
  getBorderColorById,
  getFilterById,
  getLayoutById,
  type BorderColorId,
  type FilterId,
  type LayoutId,
} from '../shared/types.ts';

export interface VideoStripSlot {
  photoUrl?: string;
  videoBlob?: Blob | null;
  durationMs?: number;
}

export interface RenderVideoStripOptions {
  layoutId: LayoutId;
  filterId: FilterId;
  borderColorId: BorderColorId;
  slots: VideoStripSlot[];
  eventTitle: string;
  footerText: string;
  fontDisplay?: string;
}

export interface RenderedVideoStrip {
  blob: Blob;
  mimeType: string;
  extension: 'webm' | 'mp4';
  durationMs: number;
}

function drawCoverSource(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  if (!sourceWidth || !sourceHeight) return;
  const imgRatio = sourceWidth / sourceHeight;
  const boxRatio = w / h;
  let sx = 0;
  let sy = 0;
  let sw = sourceWidth;
  let sh = sourceHeight;

  if (imgRatio > boxRatio) {
    sw = sourceHeight * boxRatio;
    sx = (sourceWidth - sw) / 2;
  } else {
    sh = sourceWidth / boxRatio;
    sy = (sourceHeight - sh) / 2;
  }
  ctx.drawImage(source, sx, sy, sw, sh, x, y, w, h);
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

function pickRecorderMimeType(): {mimeType: string; extension: 'webm' | 'mp4'} {
  if (typeof MediaRecorder === 'undefined') {
    return {mimeType: 'video/webm', extension: 'webm'};
  }
  const candidates: Array<{mimeType: string; extension: 'webm' | 'mp4'}> = [
    {mimeType: 'video/webm;codecs=vp9', extension: 'webm'},
    {mimeType: 'video/webm;codecs=vp8', extension: 'webm'},
    {mimeType: 'video/webm', extension: 'webm'},
    {mimeType: 'video/mp4;codecs=avc1', extension: 'mp4'},
    {mimeType: 'video/mp4', extension: 'mp4'},
  ];
  for (const candidate of candidates) {
    if (MediaRecorder.isTypeSupported(candidate.mimeType)) {
      return candidate;
    }
  }
  return {mimeType: 'video/webm', extension: 'webm'};
}

function loadFallbackImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function loadHiddenVideo(
  blob: Blob
): Promise<{video: HTMLVideoElement; objectUrl: string} | null> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(blob);
    const video = document.createElement('video');
    video.src = objectUrl;
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'auto';

    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      if (ok) {
        resolve({video, objectUrl});
      } else {
        video.removeAttribute('src');
        video.load();
        URL.revokeObjectURL(objectUrl);
        resolve(null);
      }
    };

    const timeout = window.setTimeout(() => finish(video.readyState >= 2), 3500);
    video.onloadeddata = () => finish(true);
    video.onerror = () => finish(false);
    video.load();
  });
}

/**
 * Composites the selected shots' countdown video clips into a single downloadable
 * moving photo strip matching the chosen layout, filter, border color, and title.
 */
export async function renderVideoStrip(
  options: RenderVideoStripOptions
): Promise<RenderedVideoStrip> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Video export is not supported in this browser.');
  }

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

  // Use a balanced even-dimension resolution for smooth encoding & compact sharing
  const scale = layout.cols === 1 ? 0.5 : 0.44;
  const width = Math.round((layout.canvasWidth * scale) / 2) * 2;
  const height = Math.round((layout.canvasHeight * scale) / 2) * 2;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas for video strip.');
  }

  const padX = (layout.cols === 1 ? 64 : 60) * scale;
  const padTop = 64 * scale;
  const gap = (layout.cols === 1 ? 34 : 30) * scale;
  const footerHeight = (layout.cols === 1 ? 240 : 210) * scale;
  const gridWidth = width - padX * 2;
  const gridHeight = height - padTop - footerHeight;
  const cellW = (gridWidth - gap * (layout.cols - 1)) / layout.cols;
  const cellH = (gridHeight - gap * (layout.rows - 1)) / layout.rows;
  const cornerRadius = 10 * scale;

  const chosenSlots = options.slots.slice(0, layout.photoCount);
  const createdUrls: string[] = [];
  const videosToClean: HTMLVideoElement[] = [];

  const prepared = await Promise.all(
    chosenSlots.map(async (slot) => {
      const [vidResult, fallbackImg] = await Promise.all([
        slot.videoBlob ? loadHiddenVideo(slot.videoBlob) : Promise.resolve(null),
        slot.photoUrl ? loadFallbackImage(slot.photoUrl) : Promise.resolve(null),
      ]);
      if (vidResult) {
        createdUrls.push(vidResult.objectUrl);
        videosToClean.push(vidResult.video);
      }
      return {
        video: vidResult?.video || null,
        image: fallbackImg,
        durationMs: slot.durationMs || 0,
      };
    })
  );

  // Pick a snappy, loop-friendly clip duration that fits easily inside Firestore for Vercel QR scans
  const maxClipMs = prepared.reduce((acc, p) => {
    const vidDur = p.video && Number.isFinite(p.video.duration) ? p.video.duration * 1000 : 0;
    return Math.max(acc, vidDur, p.durationMs);
  }, 0);
  const targetDurationMs = Math.min(4500, Math.max(2800, maxClipMs || 4000));

  const drawFrame = () => {
    // Outer border mat
    ctx.fillStyle = border.hex;
    ctx.fillRect(0, 0, width, height);

    if (border.id === 'white') {
      ctx.strokeStyle = '#E5E2DA';
      ctx.lineWidth = Math.max(1.5, 4 * scale);
      ctx.strokeRect(1, 1, width - 2, height - 2);
    }

    for (let i = 0; i < layout.photoCount; i++) {
      const col = i % layout.cols;
      const row = Math.floor(i / layout.cols);
      const x = padX + col * (cellW + gap);
      const y = padTop + row * (cellH + gap);

      ctx.save();
      drawRoundedRect(ctx, x, y, cellW, cellH, cornerRadius);
      ctx.clip();

      const item = prepared[i];
      if (item?.video && item.video.readyState >= 2 && item.video.videoWidth > 0) {
        ctx.filter = filter.cssFilter;
        drawCoverSource(
          ctx,
          item.video,
          item.video.videoWidth,
          item.video.videoHeight,
          x,
          y,
          cellW,
          cellH
        );
        ctx.filter = 'none';
      } else if (item?.image && item.image.width > 0) {
        ctx.filter = filter.cssFilter;
        drawCoverSource(
          ctx,
          item.image,
          item.image.width,
          item.image.height,
          x,
          y,
          cellW,
          cellH
        );
        ctx.filter = 'none';
      } else {
        ctx.fillStyle = '#2A2926';
        ctx.fillRect(x, y, cellW, cellH);
      }
      ctx.restore();
    }

    // Divider line + Event title + Footer caption
    const centerX = width / 2;
    const titleY = height - footerHeight + (layout.cols === 1 ? 105 : 94) * scale;
    const maxTextWidth = width - padX * 2;

    ctx.strokeStyle = border.subTextColor;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = Math.max(1, 2 * scale);
    ctx.beginPath();
    ctx.moveTo(centerX - 64 * scale, height - footerHeight + 36 * scale);
    ctx.lineTo(centerX + 64 * scale, height - footerHeight + 36 * scale);
    ctx.stroke();
    ctx.globalAlpha = 1;

    const fontFamily = options.fontDisplay || 'Fraunces';
    const titleFontSize = Math.round((layout.cols === 1 ? 58 : 64) * scale);
    ctx.fillStyle = border.textColor;
    ctx.font = `600 ${titleFontSize}px "${fontFamily}", Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const trimmedTitle = options.eventTitle.trim() || 'Event Photo Booth';
    ctx.fillText(trimmedTitle, centerX, titleY, maxTextWidth);

    const trimmedFooter = options.footerText.trim();
    if (trimmedFooter) {
      const subFontSize = Math.round((layout.cols === 1 ? 26 : 28) * scale);
      ctx.fillStyle = border.subTextColor;
      ctx.font = `500 ${subFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillText(trimmedFooter, centerX, titleY + 62 * scale, maxTextWidth);
    }
  };

  // Start all chosen videos together from t = 0
  await Promise.allSettled(
    videosToClean.map(async (v) => {
      try {
        v.currentTime = 0;
        await v.play();
      } catch {
        // Fallback still image remains visible if autoplay fails
      }
    })
  );

  // Paint initial frame before starting recorder
  drawFrame();

  const {mimeType, extension} = pickRecorderMimeType();
  const baseMime = mimeType.split(';')[0] || 'video/webm';
  const stream = canvas.captureStream(24);
  const chunks: Blob[] = [];

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 850_000,
    });
  } catch {
    recorder = new MediaRecorder(stream, {
      videoBitsPerSecond: 850_000,
    });
  }

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  const cleanup = () => {
    for (const track of stream.getTracks()) {
      track.stop();
    }
    for (const v of videosToClean) {
      v.pause();
      v.removeAttribute('src');
      v.load();
    }
    for (const url of createdUrls) {
      URL.revokeObjectURL(url);
    }
  };

  try {
    const blob = await new Promise<Blob>((resolve, reject) => {
      let stopped = false;
      let rafId = 0;

      const stopRecording = () => {
        if (stopped) return;
        stopped = true;
        if (rafId) cancelAnimationFrame(rafId);
        window.clearTimeout(hardStopTimer);
        window.clearInterval(intervalId);
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            reject(new Error('Could not finalize moving photo strip video.'));
          }
        }
      };

      recorder.onstop = () => {
        const finalBlob = new Blob(chunks, {type: baseMime});
        if (finalBlob.size === 0) {
          reject(new Error('Recorded moving photo strip was empty.'));
        } else {
          resolve(finalBlob);
        }
      };
      recorder.onerror = () => {
        reject(new Error('Error encoding moving photo strip video.'));
      };

      const startTime = performance.now();
      recorder.start(250);

      const tick = () => {
        if (stopped) return;
        drawFrame();
        if (performance.now() - startTime >= targetDurationMs) {
          stopRecording();
          return;
        }
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);

      // Interval fallback ensures frames keep updating even if rAF is throttled
      const intervalId = window.setInterval(() => {
        if (!stopped) {
          drawFrame();
          if (performance.now() - startTime >= targetDurationMs) {
            stopRecording();
          }
        }
      }, 60);

      const hardStopTimer = window.setTimeout(stopRecording, targetDurationMs + 1000);
    });

    return {
      blob,
      mimeType: baseMime,
      extension,
      durationMs: Math.round(targetDurationMs),
    };
  } finally {
    cleanup();
  }
}
