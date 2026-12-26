import {ArrayBufferTarget, Muxer} from 'mp4-muxer';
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

export interface VideoStripSlot {
  photoUrl?: string;
  videoBlob?: Blob | null;
  durationMs?: number;
}

export interface RenderVideoStripOptions {
  layoutId: LayoutId;
  filterId: FilterId;
  faceFilterId?: FaceFilterId;
  borderColorId: BorderColorId;
  slots: VideoStripSlot[];
  eventTitle: string;
  footerText: string;
  fontDisplay?: ThemeFontDisplay | string;
  fontSizeScale?: FontSizeScale;
  fontBold?: boolean;
  fontItalic?: boolean;
  fontUnderline?: boolean;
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
    // Prefer universal H.264 MP4 first so exported videos send cleanly in Messenger, iMessage, WhatsApp, etc.
    const preferred: Array<{mimeType: string; extension: 'webm' | 'mp4'}> = [
      {mimeType: 'video/mp4;codecs=avc1.42001f', extension: 'mp4'},
      {mimeType: 'video/mp4;codecs=avc1', extension: 'mp4'},
      {mimeType: 'video/mp4', extension: 'mp4'},
      {mimeType: 'video/webm;codecs=vp8', extension: 'webm'},
      {mimeType: 'video/webm', extension: 'webm'},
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
    mimeType: 'video/mp4',
    extension: 'mp4',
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
    video.loop = false;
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
      stream = canvas.captureStream(30);
    } catch {
      reject(new Error('Could not capture canvas stream for video export.'));
      return;
    }

    const videoTrack = stream.getVideoTracks()[0] as CaptureTrack | undefined;
    const chunks: Blob[] = [];
    // Preserve crisp 1080p-class HD quality with no artificial file-size cap
    const targetBitrate = 4_500_000;

    let recorder: MediaRecorder;
    try {
      recorder = candidate.useExplicitMime
        ? new MediaRecorder(stream, {
            mimeType: candidate.mimeType,
            videoBitsPerSecond: targetBitrate,
          })
        : new MediaRecorder(stream, {
            videoBitsPerSecond: targetBitrate,
          });
    } catch {
      try {
        recorder = new MediaRecorder(stream);
      } catch {
        for (const track of stream.getTracks()) track.stop();
        reject(new Error('MediaRecorder initialization failed for codec.'));
        return;
      }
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
    intervalId = window.setInterval(pumpFrame, 33);
    hardStopTimer = window.setTimeout(stopRecording, targetDurationMs + 900);
  });
}

async function pickSupportedAvcConfig(
  width: number,
  height: number,
  fps: number,
  bitrate: number
): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoEncoder.isConfigSupported !== 'function') {
    return null;
  }

  // Prefer widely compatible H.264 levels up to 5.0 (4.0/4.2 cover 1080p-class HD across iOS, Android, Messenger, WhatsApp)
  const codecs = [
    'avc1.420028',
    'avc1.4d0028',
    'avc1.640028',
    'avc1.4d002a',
    'avc1.64002a',
    'avc1.4d0032',
    'avc1.640032',
    'avc1.42001f',
  ];
  const candidateBitrates =
    bitrate > 2_500_000 ? [bitrate, 2_500_000] : [bitrate];

  for (const targetRate of candidateBitrates) {
    for (const codec of codecs) {
      const config: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate: targetRate,
        framerate: fps,
        avc: {format: 'avc'},
      };
      try {
        const support = await VideoEncoder.isConfigSupported(config);
        if (support.supported) {
          return support.config || config;
        }
      } catch {
        // Try next H.264 profile/level
      }
    }
  }
  return null;
}

function waitMs(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(createAbortError());
    };
    signal?.addEventListener('abort', onAbort, {once: true});
  });
}

async function encodeWithWebCodecsMp4(params: {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  drawFrame: (elapsedMs: number) => void;
  videos: HTMLVideoElement[];
  clipDurationMs: number;
  freezeShotMs: number;
  signal?: AbortSignal;
}): Promise<{blob: Blob; mimeType: string; extension: 'mp4'} | null> {
  const {canvas, width, height, drawFrame, videos, clipDurationMs, freezeShotMs, signal} = params;
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }

  const fps = 30;
  const frameIntervalMs = 1000 / fps;
  const frameDurationUs = Math.round(frameIntervalMs * 1000);
  // Crisp 1080p-class H.264 bitrate (stored directly in R2 with no compression downgrade)
  const targetBitrate = 4_500_000;
  const config = await pickSupportedAvcConfig(width, height, fps, targetBitrate);
  if (!config) {
    return null;
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
    },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  let encoderError: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error('H.264 video encoding failed.');
    },
  });

  const encodeCurrentCanvasFrame = (frameIndex: number) => {
    if (encoderError) throw encoderError;
    if (signal?.aborted) throw createAbortError();
    const frame = new VideoFrame(canvas, {
      timestamp: frameIndex * frameDurationUs,
      duration: frameDurationUs,
    });
    try {
      const isKeyFrame = frameIndex === 0 || frameIndex % fps === 0;
      encoder.encode(frame, {keyFrame: isKeyFrame});
    } finally {
      frame.close();
    }
  };

  try {
    encoder.configure(config);

    // Start all source countdown clips in sync from the beginning
    for (const v of videos) {
      try {
        v.currentTime = 0;
        void v.play().catch(() => {});
      } catch {
        // Ignore seek errors on unready clips
      }
    }

    const clipFrames = Math.max(1, Math.round(clipDurationMs / frameIntervalMs));
    const freezeFrames = Math.max(1, Math.round(freezeShotMs / frameIntervalMs));
    let frameIndex = 0;

    // 1. Sample live motion frames while countdown clips play naturally
    for (let i = 0; i < clipFrames; i++) {
      if (encoderError) throw encoderError;
      if (signal?.aborted) throw createAbortError();
      drawFrame(i * frameIntervalMs);
      encodeCurrentCanvasFrame(frameIndex++);
      if (i < clipFrames - 1) {
        await waitMs(frameIntervalMs, signal);
      }
    }

    // 2. Immediately append the frozen actual shot hold (no flash!) without extra wall-clock delay
    for (let j = 0; j < freezeFrames; j++) {
      if (encoderError) throw encoderError;
      if (signal?.aborted) throw createAbortError();
      drawFrame(clipDurationMs + j * frameIntervalMs);
      encodeCurrentCanvasFrame(frameIndex++);
    }

    await encoder.flush();
    if (encoderError) throw encoderError;
    muxer.finalize();

    const buffer = target.buffer;
    if (!buffer || buffer.byteLength === 0) {
      return null;
    }

    return {
      blob: new Blob([buffer], {type: 'video/mp4'}),
      mimeType: 'video/mp4',
      extension: 'mp4',
    };
  } finally {
    try {
      if (encoder.state !== 'closed') {
        encoder.close();
      }
    } catch {
      // Ignore close errors
    }
  }
}

/**
 * Composites the selected shots' countdown video clips into a single downloadable
 * moving photo strip matching the chosen layout, filter, border color, and title.
 *
 * Primarily exports a universal fast-start H.264 MP4 via WebCodecs + mp4-muxer
 * (sendable on Messenger, iMessage, WhatsApp, Instagram, SMS, iOS & Android),
 * with an automatic MP4-first MediaRecorder fallback for older browsers.
 */
export async function renderVideoStrip(
  options: RenderVideoStripOptions
): Promise<RenderedVideoStrip> {
  if (typeof VideoEncoder === 'undefined' && typeof MediaRecorder === 'undefined') {
    throw new Error('Video export is not supported in this browser.');
  }
  if (options.signal?.aborted) {
    throw createAbortError();
  }

  const layout = getLayoutById(options.layoutId);
  const filter = getFilterById(options.filterId);
  const border = getBorderColorById(options.borderColorId);
  const combinedFilter = combineCssFilters(filter.cssFilter, options.faceFilterId);
  const needsFilter = combinedFilter !== 'none';
  const hasFaceRetouch = Boolean(options.faceFilterId && options.faceFilterId !== 'none');

  // Universal 1080p-class HD scaling: cap long edge at 1920 px and total pixels at 1920x1080 (2.07M px)
  // so every layout fits H.264 Level 4.0 hardware decoders across iOS, Android, Messenger, and WhatsApp.
  const maxLongEdge = 1920;
  const maxPixels = 1920 * 1080;
  const scaleByEdge = maxLongEdge / Math.max(layout.canvasWidth, layout.canvasHeight, 1);
  const scaleByArea = Math.sqrt(maxPixels / Math.max(layout.canvasWidth * layout.canvasHeight, 1));
  const scale = Math.min(1, scaleByEdge, scaleByArea);
  const width = Math.max(2, Math.round((layout.canvasWidth * scale) / 2) * 2);
  const height = Math.max(2, Math.round((layout.canvasHeight * scale) / 2) * 2);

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
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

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

    const fontScale = getFontSizeMultiplier(options.fontSizeScale);
    const titleFontSize = Math.round(metrics.titleFontSize * fontScale * scale);
    const subFontSize = Math.round(metrics.subtitleFontSize * fontScale * scale);
    const centerX = width / 2;
    const footerTopY = height - footerHeight;
    const footerLines = splitFooterLines(options.footerText);
    const extraLines = Math.max(0, footerLines.length - 1);
    const lineStepY = subFontSize * 1.48;
    const blockLiftY = Math.min(54 * scale, extraLines * lineStepY * 0.48);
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

    const drawBgStyledText = (
      text: string,
      x: number,
      y: number,
      maxWidth: number,
      fontPx: number,
      underline: boolean,
      color: string
    ) => {
      bgCtx.fillText(text, x, y, maxWidth);
      if (!underline) return;
      const measured = Math.min(bgCtx.measureText(text).width, maxWidth);
      const thickness = Math.max(1, Math.round(fontPx * 0.07));
      const lineY = Math.round(y + fontPx * 0.42);
      bgCtx.fillStyle = color;
      bgCtx.fillRect(Math.round(x - measured / 2), lineY, Math.round(measured), thickness);
    };

    const fontStack = getFontStack(options.fontDisplay);
    const titleStyle = options.fontItalic ? 'italic ' : '';
    const titleWeight = options.fontBold ? '700' : '400';
    const subStyle = options.fontItalic ? 'italic ' : '';
    const subWeight = options.fontBold ? '700' : '500';
    const underline = Boolean(options.fontUnderline);

    bgCtx.fillStyle = border.textColor;
    bgCtx.font = `${titleStyle}${titleWeight} ${titleFontSize}px ${fontStack}`;
    bgCtx.textAlign = 'center';
    bgCtx.textBaseline = 'middle';
    const trimmedTitle = options.eventTitle.trim() || 'Event Photo Booth';
    drawBgStyledText(trimmedTitle, centerX, titleY, maxTextWidth, titleFontSize, underline, border.textColor);

    if (footerLines.length > 0) {
      bgCtx.fillStyle = border.subTextColor;
      bgCtx.font = `${subStyle}${subWeight} ${subFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const subStartOffset = Math.max(
        metrics.subtitleGapY * scale,
        Math.round(titleFontSize * 0.92)
      );
      footerLines.forEach((line, idx) => {
        drawBgStyledText(
          line,
          centerX,
          titleY + subStartOffset + idx * lineStepY,
          maxTextWidth,
          subFontSize,
          underline,
          border.subTextColor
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

    // Countdown motion clip followed by a clean freeze on the exact actual photo taken (NO flash!)
    const FREEZE_SHOT_MS = 1100;
    const explicitMotionMs = prepared.reduce((acc, p) => Math.max(acc, p.durationMs || 0), 0);
    const maxVidDurMs = prepared.reduce((acc, p) => {
      const vidDur = p.video && Number.isFinite(p.video.duration) ? p.video.duration * 1000 : 0;
      return Math.max(acc, vidDur);
    }, 0);
    const resolvedMotionMs =
      explicitMotionMs > 0
        ? explicitMotionMs
        : maxVidDurMs > FREEZE_SHOT_MS + 1000
          ? maxVidDurMs - FREEZE_SHOT_MS
          : maxVidDurMs || 2800;
    const clipDurationMs = Math.min(4000, Math.max(1500, resolvedMotionMs));
    const targetDurationMs = clipDurationMs + FREEZE_SHOT_MS;

    const drawFrame = (elapsedMs = 0) => {
      const showFinalShot = elapsedMs >= clipDurationMs;

      // Single fast stamp of the pre-rendered frame & typography
      ctx.drawImage(bgCanvas, 0, 0);

      for (let i = 0; i < cellRects.length; i++) {
        const rect = cellRects[i];
        const item = prepared[i];

        ctx.save();
        drawRoundedRect(ctx, rect.x, rect.y, rect.w, rect.h, cornerRadius);
        ctx.clip();

        if (needsFilter) {
          ctx.filter = combinedFilter;
        }

        let drawnSource: CanvasImageSource | null = null;
        let redrawCell: (() => void) | null = null;

        if (showFinalShot && item?.image && item.image.width > 0) {
          const img = item.image;
          drawnSource = img;
          redrawCell = () => drawCoverSource(ctx, img, img.width, img.height, rect.x, rect.y, rect.w, rect.h);
          redrawCell();
        } else if (item?.video && item.video.readyState >= 2 && item.video.videoWidth > 0) {
          const vid = item.video;
          drawnSource = vid;
          redrawCell = () =>
            drawCoverSource(ctx, vid, vid.videoWidth, vid.videoHeight, rect.x, rect.y, rect.w, rect.h);
          redrawCell();
        } else if (item?.image && item.image.width > 0) {
          const img = item.image;
          drawnSource = img;
          redrawCell = () => drawCoverSource(ctx, img, img.width, img.height, rect.x, rect.y, rect.w, rect.h);
          redrawCell();
        } else {
          ctx.filter = 'none';
          ctx.fillStyle = '#2A2926';
          ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        }

        if (needsFilter) {
          ctx.filter = 'none';
        }

        if (hasFaceRetouch && drawnSource && redrawCell) {
          applyFaceRetouchToCanvasCell(
            ctx,
            drawnSource,
            redrawCell,
            rect.x,
            rect.y,
            rect.w,
            rect.h,
            options.faceFilterId,
            true
          );
        }

        ctx.restore();
      }
    };

    // 1. Primary path: Universal fast-start H.264 MP4 (works on Messenger, iMessage, WhatsApp, iOS, Android)
    try {
      const mp4Result = await encodeWithWebCodecsMp4({
        canvas,
        width,
        height,
        drawFrame,
        videos: videosToClean,
        clipDurationMs,
        freezeShotMs: FREEZE_SHOT_MS,
        signal: options.signal,
      });
      if (mp4Result) {
        return {
          blob: mp4Result.blob,
          mimeType: mp4Result.mimeType,
          extension: mp4Result.extension,
          durationMs: Math.round(targetDurationMs),
        };
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw err;
      }
      // Fall back to MediaRecorder if WebCodecs fails in this browser/GPU environment
    }

    // 2. Fallback path: MediaRecorder (prefers MP4/H.264 before WebM)
    if (typeof MediaRecorder === 'undefined') {
      throw new Error('Could not encode moving photo strip video in this browser.');
    }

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

/**
 * Transcodes any existing WebM (or non-fast-start) video blob into a universal
 * fast-start H.264 MP4 so previously saved sessions can be sent cleanly on
 * Messenger, iMessage, WhatsApp, Instagram, iOS, and Android.
 */
export async function transcodeVideoBlobToMp4(
  sourceBlob: Blob,
  options?: {signal?: AbortSignal; maxDimension?: number; bitrate?: number; fps?: number}
): Promise<RenderedVideoStrip> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    throw new Error('MP4 conversion requires a modern browser with WebCodecs support (Chrome, Edge, Safari 16.4+).');
  }
  if (!sourceBlob || sourceBlob.size === 0) {
    throw new Error('Source video is empty.');
  }

  const loaded = await loadHiddenVideo(sourceBlob);
  if (!loaded) {
    throw new Error('Could not decode existing video clip.');
  }

  const {video, objectUrl} = loaded;
  video.loop = false;
  const maxDim = options?.maxDimension || 1920;
  const srcW = video.videoWidth || 480;
  const srcH = video.videoHeight || 640;
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH, 1));
  // H.264 requires even width/height dimensions
  const width = Math.max(2, Math.round((srcW * scale) / 2) * 2);
  const height = Math.max(2, Math.round((srcH * scale) / 2) * 2);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', {alpha: false});
  if (!ctx) {
    URL.revokeObjectURL(objectUrl);
    throw new Error('Could not initialize canvas for MP4 conversion.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const fps = options?.fps || 30;
  const frameIntervalSec = 1 / fps;
  const frameDurationUs = Math.round(frameIntervalSec * 1_000_000);
  const rawDurationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 2.8;
  const durationSec = Math.min(12, Math.max(0.5, rawDurationSec));
  const totalFrames = Math.max(1, Math.round(durationSec * fps));
  const resolvedBitrate = options?.bitrate || 4_500_000;

  const config = await pickSupportedAvcConfig(width, height, fps, resolvedBitrate);
  if (!config) {
    URL.revokeObjectURL(objectUrl);
    throw new Error('H.264 MP4 encoding is not supported on this device.');
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {codec: 'avc', width, height},
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  let encoderError: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error('H.264 conversion failed.');
    },
  });

  const seekTo = (timeSec: number) =>
    new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        video.removeEventListener('seeked', finish);
        resolve();
      };
      const timer = window.setTimeout(finish, 180);
      video.addEventListener('seeked', finish, {once: true});
      try {
        video.currentTime = Math.min(Math.max(0, timeSec), Math.max(0, durationSec - 0.01));
      } catch {
        finish();
      }
    });

  try {
    encoder.configure(config);
    for (let i = 0; i < totalFrames; i++) {
      if (encoderError) throw encoderError;
      if (options?.signal?.aborted) throw createAbortError();
      await seekTo(i * frameIntervalSec);
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(video, 0, 0, width, height);
      const frame = new VideoFrame(canvas, {
        timestamp: i * frameDurationUs,
        duration: frameDurationUs,
      });
      try {
        encoder.encode(frame, {keyFrame: i === 0 || i % fps === 0});
      } finally {
        frame.close();
      }
    }

    await encoder.flush();
    if (encoderError) throw encoderError;
    muxer.finalize();

    const buffer = target.buffer;
    if (!buffer || buffer.byteLength === 0) {
      throw new Error('Converted MP4 output was empty.');
    }

    return {
      blob: new Blob([buffer], {type: 'video/mp4'}),
      mimeType: 'video/mp4',
      extension: 'mp4',
      durationMs: Math.round(durationSec * 1000),
    };
  } finally {
    try {
      if (encoder.state !== 'closed') encoder.close();
    } catch {
      // Ignore close errors
    }
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
    } catch {
      // Ignore cleanup errors
    }
    URL.revokeObjectURL(objectUrl);
  }
}

export async function transcodeVideoUrlToMp4(
  videoUrl: string,
  options?: {signal?: AbortSignal; maxDimension?: number; bitrate?: number; fps?: number}
): Promise<RenderedVideoStrip> {
  const res = await fetch(videoUrl);
  if (!res.ok) {
    throw new Error('Could not fetch existing video for conversion.');
  }
  const blob = await res.blob();
  return transcodeVideoBlobToMp4(blob, options);
}
