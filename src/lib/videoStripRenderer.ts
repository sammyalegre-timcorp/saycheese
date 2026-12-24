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
  signal?: AbortSignal;
}

export interface RenderedVideoStrip {
  blob: Blob;
  mimeType: string;
  extension: 'webm' | 'mp4';
  durationMs: number;
}

interface CaptureTrack extends MediaStreamTrack {
  requestFrame?: () => void;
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

function getRecorderCandidates(): Array<{
  mimeType: string;
  extension: 'webm' | 'mp4';
  useExplicitMime: boolean;
}> {
  const candidates: Array<{
    mimeType: string;
    extension: 'webm' | 'mp4';
    useExplicitMime: boolean;
  }> = [];

  if (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function') {
    // Prefer VP8 / H.264 before VP9 — far faster software encoding and far fewer 0-byte drops
    const preferred: Array<{mimeType: string; extension: 'webm' | 'mp4'}> = [
      {mimeType: 'video/webm;codecs=vp8', extension: 'webm'},
      {mimeType: 'video/webm', extension: 'webm'},
      {mimeType: 'video/mp4;codecs=avc1', extension: 'mp4'},
      {mimeType: 'video/mp4', extension: 'mp4'},
      {mimeType: 'video/webm;codecs=vp9', extension: 'webm'},
    ];
    for (const c of preferred) {
      if (MediaRecorder.isTypeSupported(c.mimeType)) {
        candidates.push({...c, useExplicitMime: true});
      }
    }
  }

  // Always end with a plain default MediaRecorder fallback (no explicit mimeType)
  candidates.push({
    mimeType: 'video/webm',
    extension: 'webm',
    useExplicitMime: false,
  });

  return candidates;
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
    if (!blob || blob.size === 0) {
      resolve(null);
      return;
    }
    const objectUrl = URL.createObjectURL(blob);
    const video = document.createElement('video');
    video.src = objectUrl;
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');

    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      if (ok && video.videoWidth > 0) {
        resolve({video, objectUrl});
      } else {
        video.removeAttribute('src');
        video.load();
        URL.revokeObjectURL(objectUrl);
        resolve(null);
      }
    };

    // Fast timeout so one slow clip never holds up the entire strip
    const timeout = window.setTimeout(() => finish(video.readyState >= 2), 1400);
    video.onloadeddata = () => finish(true);
    video.oncanplay = () => finish(true);
    video.onerror = () => finish(false);
    video.load();
  });
}

function createAbortError(): Error {
  const err = new Error('Video strip render cancelled.');
  err.name = 'AbortError';
  return err;
}

function attemptEncode(params: {
  canvas: HTMLCanvasElement;
  drawFrame: (elapsedMs: number) => void;
  videos: HTMLVideoElement[];
  targetDurationMs: number;
  candidate: {mimeType: string; extension: 'webm' | 'mp4'; useExplicitMime: boolean};
  signal?: AbortSignal;
}): Promise<{blob: Blob; mimeType: string; extension: 'webm' | 'mp4'}> {
  const {canvas, drawFrame, videos, targetDurationMs, candidate, signal} = params;

  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }

    let stream: MediaStream;
    try {
      stream = canvas.captureStream(15);
    } catch {
      reject(new Error('Could not capture canvas stream for video export.'));
      return;
    }

    const videoTrack = stream.getVideoTracks()[0] as CaptureTrack | undefined;
    const chunks: Blob[] = [];

    let recorder: MediaRecorder;
    try {
      recorder = candidate.useExplicitMime
        ? new MediaRecorder(stream, {
            mimeType: candidate.mimeType,
            videoBitsPerSecond: 750_000,
          })
        : new MediaRecorder(stream);
    } catch {
      for (const track of stream.getTracks()) track.stop();
      reject(new Error('MediaRecorder initialization failed for codec.'));
      return;
    }

    const resolvedMime =
      (recorder.mimeType || candidate.mimeType || 'video/webm').split(';')[0] || 'video/webm';
    const resolvedExt: 'webm' | 'mp4' = resolvedMime.includes('mp4') ? 'mp4' : 'webm';

    let stopped = false;
    let rafId = 0;
    let intervalId = 0;
    let hardStopTimer = 0;
    let settleTimer = 0;
    let aborted = false;

    const cleanupStream = () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (intervalId) window.clearInterval(intervalId);
      if (hardStopTimer) window.clearTimeout(hardStopTimer);
      if (settleTimer) window.clearTimeout(settleTimer);
      signal?.removeEventListener('abort', onAbort);
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
    };

    const stopRecording = () => {
      if (stopped) return;
      stopped = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (intervalId) window.clearInterval(intervalId);
      if (hardStopTimer) window.clearTimeout(hardStopTimer);

      if (recorder.state === 'recording') {
        try {
          recorder.requestData();
        } catch {
          // requestData is optional in some browsers
        }
        try {
          recorder.stop();
        } catch {
          cleanupStream();
          reject(new Error('Could not finalize moving photo strip video.'));
        }
      } else {
        cleanupStream();
        if (aborted) {
          reject(createAbortError());
        } else {
          reject(new Error('Recorded moving photo strip was empty.'));
        }
      }
    };

    const onAbort = () => {
      aborted = true;
      stopRecording();
    };
    signal?.addEventListener('abort', onAbort, {once: true});

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    recorder.onerror = () => {
      cleanupStream();
      reject(new Error('Error encoding moving photo strip video.'));
    };

    recorder.onstop = () => {
      if (aborted) {
        cleanupStream();
        reject(createAbortError());
        return;
      }
      // Small flush delay ensures late ondataavailable chunks are collected
      settleTimer = window.setTimeout(() => {
        cleanupStream();
        const finalBlob = new Blob(chunks, {type: resolvedMime});
        if (finalBlob.size === 0) {
          reject(new Error('Recorded moving photo strip was empty.'));
        } else {
          resolve({blob: finalBlob, mimeType: resolvedMime, extension: resolvedExt});
        }
      }, 60);
    };

    // Reset clips to start and paint the very first frame before starting recorder
    for (const v of videos) {
      try {
        v.currentTime = 0;
        void v.play().catch(() => {});
      } catch {
        // Ignore playback seek failures
      }
    }

    drawFrame(0);
    try {
      videoTrack?.requestFrame?.();
    } catch {
      // Ignore if unsupported
    }

    const startTime = performance.now();
    try {
      // Use a small timeslice so browsers emit chunks continuously instead of waiting until stop()
      recorder.start(150);
    } catch {
      cleanupStream();
      reject(new Error('Could not start moving photo strip recorder.'));
      return;
    }

    const pumpFrame = () => {
      if (stopped) return;
      const elapsed = performance.now() - startTime;
      drawFrame(elapsed);
      try {
        videoTrack?.requestFrame?.();
      } catch {
        // Ignore if unsupported
      }
      if (elapsed >= targetDurationMs) {
        stopRecording();
      }
    };

    const tick = () => {
      if (stopped) return;
      pumpFrame();
      if (!stopped) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);

    // Reliable timer backup when rAF is throttled in background tabs or headless frames
    intervalId = window.setInterval(pumpFrame, 66);
    hardStopTimer = window.setTimeout(stopRecording, targetDurationMs + 900);
  });
}

/**
 * Composites the selected shots' countdown video clips into a single downloadable
 * moving photo strip matching the chosen layout, filter, border color, and title.
 *
 * Uses an offscreen cached static border canvas, VP8/MP4 fast encoding, an
 * in-DOM hidden canvas (prevents 0-byte captureStream bugs), and a 1-second
 * hold on the actual captured still photo at the end.
 */
export async function renderVideoStrip(
  options: RenderVideoStripOptions
): Promise<RenderedVideoStrip> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Video export is not supported in this browser.');
  }
  if (options.signal?.aborted) {
    throw createAbortError();
  }

  const layout = getLayoutById(options.layoutId);
  const filter = getFilterById(options.filterId);
  const border = getBorderColorById(options.borderColorId);
  const needsFilter = filter.id !== 'original' && filter.cssFilter !== 'none';

  // Balanced resolution: crisp for phone/social sharing, super fast to encode & small for Firestore
  const scale = layout.cols === 1 ? 0.44 : 0.36;
  const width = Math.round((layout.canvasWidth * scale) / 2) * 2;
  const height = Math.round((layout.canvasHeight * scale) / 2) * 2;

  // Mount the encoding canvas invisibly inside document.body so captureStream() always flushes frames
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.position = 'fixed';
  canvas.style.left = '-9999px';
  canvas.style.top = '0px';
  canvas.style.width = `${Math.max(1, Math.round(width / 8))}px`;
  canvas.style.height = `${Math.max(1, Math.round(height / 8))}px`;
  canvas.style.opacity = '0.01';
  canvas.style.pointerEvents = 'none';
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d', {alpha: false});
  if (!ctx) {
    canvas.remove();
    throw new Error('Could not initialize 2D canvas for video strip.');
  }

  const metrics = getStripMetrics(layout.id);
  const padX = metrics.padX * scale;
  const padTop = metrics.padTop * scale;
  const gap = metrics.gap * scale;
  const footerHeight = metrics.footerHeight * scale;
  const gridWidth = width - padX * 2;
  const gridHeight = height - padTop - footerHeight;
  const cellW = (gridWidth - gap * (layout.cols - 1)) / layout.cols;
  const cellH = (gridHeight - gap * (layout.rows - 1)) / layout.rows;
  const cornerRadius = metrics.cornerRadius * scale;

  // Pre-render the static mat, divider line, event title, and footer once
  const bgCanvas = document.createElement('canvas');
  bgCanvas.width = width;
  bgCanvas.height = height;
  const bgCtx = bgCanvas.getContext('2d', {alpha: false});
  if (bgCtx) {
    bgCtx.fillStyle = border.hex;
    bgCtx.fillRect(0, 0, width, height);

    if (border.id === 'white') {
      bgCtx.strokeStyle = '#E5E2DA';
      bgCtx.lineWidth = Math.max(1.5, 4 * scale);
      bgCtx.strokeRect(1, 1, width - 2, height - 2);
    }

    const centerX = width / 2;
    const footerTopY = height - footerHeight;
    const footerLines = splitFooterLines(options.footerText);
    const extraLines = Math.max(0, footerLines.length - 1);
    const lineStepY = metrics.subtitleFontSize * 1.48 * scale;
    const blockLiftY = Math.min(48 * scale, extraLines * lineStepY * 0.48);
    const titleY = footerTopY + metrics.titleOffsetY * scale - blockLiftY;
    const dividerY = Math.max(
      footerTopY + 34 * scale,
      footerTopY + metrics.dividerOffsetY * scale - blockLiftY
    );
    const maxTextWidth = width - padX * 2;

    bgCtx.strokeStyle = border.subTextColor;
    bgCtx.globalAlpha = 0.35;
    bgCtx.lineWidth = Math.max(1, 2 * scale);
    bgCtx.beginPath();
    bgCtx.moveTo(centerX - 72 * scale, dividerY);
    bgCtx.lineTo(centerX + 72 * scale, dividerY);
    bgCtx.stroke();
    bgCtx.globalAlpha = 1;

    const fontFamily = options.fontDisplay || 'Fraunces';
    const titleFontSize = Math.round(metrics.titleFontSize * scale);
    bgCtx.fillStyle = border.textColor;
    bgCtx.font = `600 ${titleFontSize}px "${fontFamily}", Georgia, serif`;
    bgCtx.textAlign = 'center';
    bgCtx.textBaseline = 'middle';
    const trimmedTitle = options.eventTitle.trim() || 'Event Photo Booth';
    bgCtx.fillText(trimmedTitle, centerX, titleY, maxTextWidth);

    if (footerLines.length > 0) {
      const subFontSize = Math.round(metrics.subtitleFontSize * scale);
      bgCtx.fillStyle = border.subTextColor;
      bgCtx.font = `500 ${subFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
      footerLines.forEach((line, idx) => {
        bgCtx.fillText(
          line,
          centerX,
          titleY + metrics.subtitleGapY * scale + idx * lineStepY,
          maxTextWidth
        );
      });
    }
  }

  // Precompute slot coordinates once
  const cellRects = Array.from({length: layout.photoCount}, (_, i) => {
    const col = i % layout.cols;
    const row = Math.floor(i / layout.cols);
    return {
      x: padX + col * (cellW + gap),
      y: padTop + row * (cellH + gap),
      w: cellW,
      h: cellH,
    };
  });

  const chosenSlots = options.slots.slice(0, layout.photoCount);
  const createdUrls: string[] = [];
  const videosToClean: HTMLVideoElement[] = [];

  try {
    // Load fonts briefly (never hang more than 250ms) alongside clips and images
    const fontWait =
      typeof document !== 'undefined' && document.fonts?.ready
        ? Promise.race([
            document.fonts.ready.catch(() => undefined),
            new Promise<void>((r) => window.setTimeout(r, 250)),
          ])
        : Promise.resolve();

    const [, prepared] = await Promise.all([
      fontWait,
      Promise.all(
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
      ),
    ]);

    if (options.signal?.aborted) {
      throw createAbortError();
    }

    // Brisk, punchy moving strip: ~1.8s prep motion + crisp flash + 1.0s hold on the actual shot taken (~2.8s total)
    const FREEZE_SHOT_MS = 1000;
    const maxClipMs = prepared.reduce((acc, p) => {
      const vidDur = p.video && Number.isFinite(p.video.duration) ? p.video.duration * 1000 : 0;
      return Math.max(acc, vidDur, p.durationMs);
    }, 0);
    const clipDurationMs = Math.min(1850, Math.max(1300, maxClipMs || 1800));
    const targetDurationMs = clipDurationMs + FREEZE_SHOT_MS;

    const drawFrame = (elapsedMs = 0) => {
      const showFinalShot = elapsedMs >= clipDurationMs;
      const flashElapsed = showFinalShot ? elapsedMs - clipDurationMs : -1;
      const flashAlpha =
        showFinalShot && flashElapsed >= 0 && flashElapsed < 160
          ? (1 - flashElapsed / 160) * 0.68
          : 0;

      // Single fast stamp of the pre-rendered frame & typography
      ctx.drawImage(bgCanvas, 0, 0);

      for (let i = 0; i < cellRects.length; i++) {
        const rect = cellRects[i];
        const item = prepared[i];

        ctx.save();
        drawRoundedRect(ctx, rect.x, rect.y, rect.w, rect.h, cornerRadius);
        ctx.clip();

        if (needsFilter) {
          ctx.filter = filter.cssFilter;
        }

        if (showFinalShot && item?.image && item.image.width > 0) {
          drawCoverSource(
            ctx,
            item.image,
            item.image.width,
            item.image.height,
            rect.x,
            rect.y,
            rect.w,
            rect.h
          );
        } else if (item?.video && item.video.readyState >= 2 && item.video.videoWidth > 0) {
          drawCoverSource(
            ctx,
            item.video,
            item.video.videoWidth,
            item.video.videoHeight,
            rect.x,
            rect.y,
            rect.w,
            rect.h
          );
        } else if (item?.image && item.image.width > 0) {
          drawCoverSource(
            ctx,
            item.image,
            item.image.width,
            item.image.height,
            rect.x,
            rect.y,
            rect.w,
            rect.h
          );
        } else {
          ctx.filter = 'none';
          ctx.fillStyle = '#2A2926';
          ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        }

        if (needsFilter) {
          ctx.filter = 'none';
        }

        if (flashAlpha > 0) {
          ctx.fillStyle = `rgba(255, 255, 255, ${flashAlpha.toFixed(3)})`;
          ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        }
        ctx.restore();
      }
    };

    const candidates = getRecorderCandidates();
    let lastError: Error | null = null;

    for (const candidate of candidates) {
      if (options.signal?.aborted) {
        throw createAbortError();
      }
      try {
        const result = await attemptEncode({
          canvas,
          drawFrame,
          videos: videosToClean,
          targetDurationMs,
          candidate,
          signal: options.signal,
        });
        return {
          blob: result.blob,
          mimeType: result.mimeType,
          extension: result.extension,
          durationMs: Math.round(targetDurationMs),
        };
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          throw err;
        }
        lastError =
          err instanceof Error
            ? err
            : new Error('Could not encode moving photo strip video.');
      }
    }

    throw lastError || new Error('Could not encode moving photo strip video.');
  } finally {
    canvas.remove();
    for (const v of videosToClean) {
      try {
        v.pause();
        v.removeAttribute('src');
        v.load();
      } catch {
        // Ignore cleanup errors
      }
    }
    for (const url of createdUrls) {
      URL.revokeObjectURL(url);
    }
  }
}
