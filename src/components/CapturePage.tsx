import {AlertCircle, ArrowLeft, Camera, RefreshCw, Video} from 'lucide-react';
import {useCallback, useEffect, useRef, useState} from 'react';
import {
  TOTAL_CAPTURE_SHOTS,
  type BoothSettings,
  type LayoutId,
} from '../shared/types.ts';

export interface CapturedShot {
  index: number;
  photoBlob: Blob;
  photoUrl: string;
  videoBlob: Blob | null;
  videoMimeType: string;
  videoDurationMs: number;
}

interface CapturePageProps {
  settings: BoothSettings;
  layoutId: LayoutId;
  onComplete: (shots: CapturedShot[]) => void;
  onCancel: () => void;
}

type CameraState = 'requesting' | 'ready' | 'error';
type CapturePhase = 'idle' | 'countdown' | 'flash' | 'reviewing' | 'finishing';

function pickSupportedVideoMimeType(): string {
  if (typeof MediaRecorder === 'undefined') {
    return '';
  }
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return '';
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function CapturePage({settings, layoutId, onComplete, onCancel}: CapturePageProps) {
  const isPortrait4x5 = layoutId === 'grid-4' || layoutId === 'grid-6';
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cancelledRef = useRef(false);
  const activeRecorderRef = useRef<MediaRecorder | null>(null);

  const [cameraState, setCameraState] = useState<CameraState>('requesting');
  const [cameraError, setCameraError] = useState<string>('');
  const [phase, setPhase] = useState<CapturePhase>('idle');
  const [currentShotIndex, setCurrentShotIndex] = useState<number>(0);
  const [countdownValue, setCountdownValue] = useState<number>(
    settings.countdownSeconds
  );
  const [capturedShots, setCapturedShots] = useState<CapturedShot[]>([]);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [flashKey, setFlashKey] = useState<number>(0);
  const [lastThumbUrl, setLastThumbUrl] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    if (activeRecorderRef.current && activeRecorderRef.current.state !== 'inactive') {
      try {
        activeRecorderRef.current.stop();
      } catch {
        // Ignore stop errors on unmount
      }
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, []);

  const requestCamera = useCallback(async () => {
    stopCamera();
    setCameraState('requesting');
    setCameraError('');

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraState('error');
      setCameraError(
        'This browser does not support camera access. Please open the booth in Chrome, Safari, or Edge over HTTPS.'
      );
      return;
    }

    try {
      // Video-only request — microphone is never required or turned on
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: {ideal: 1280},
          height: {ideal: 960},
        },
        audio: false,
      });

      if (cancelledRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraState('ready');
    } catch (err) {
      const name = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
      let msg =
        'Unable to access your camera. Please check your device permissions and try again.';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        msg =
          'Camera permission was denied. Allow camera access in your browser address bar, then tap Retry.';
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        msg =
          'No camera was detected on this device. Connect a webcam or switch to a device with a camera.';
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        msg =
          'Your camera is currently in use by another app. Close other video apps and tap Retry.';
      }
      setCameraState('error');
      setCameraError(msg);
    }
  }, [stopCamera]);

  useEffect(() => {
    cancelledRef.current = false;
    void requestCamera();
    return () => {
      cancelledRef.current = true;
      stopCamera();
    };
  }, [requestCamera, stopCamera]);

  const capturePhotoFromVideo = useCallback((): Promise<{blob: Blob; url: string}> => {
    return new Promise((resolve, reject) => {
      const video = videoRef.current;
      if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
        reject(new Error('Camera feed is not ready yet.'));
        return;
      }

      const srcW = video.videoWidth;
      const srcH = video.videoHeight;
      let sx = 0;
      let sy = 0;
      let sw = srcW;
      let sh = srcH;

      // For 2x2 and 2x3 layouts, save the actual captured JPEG at exact 4:5 portrait ratio
      if (isPortrait4x5) {
        const targetRatio = 4 / 5;
        const srcRatio = srcW / srcH;
        if (srcRatio > targetRatio) {
          sw = Math.round(srcH * targetRatio);
          sx = Math.round((srcW - sw) / 2);
        } else {
          sh = Math.round(srcW / targetRatio);
          sy = Math.round((srcH - sh) / 2);
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = sw;
      canvas.height = sh;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable.'));
        return;
      }

      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Could not encode captured photo.'));
            return;
          }
          resolve({blob, url: URL.createObjectURL(blob)});
        },
        'image/jpeg',
        0.92
      );
    });
  }, [isPortrait4x5]);

  const recordClipDuringCountdown = useCallback(
    async (
      durationSeconds: number
    ): Promise<{videoBlob: Blob | null; videoMimeType: string; videoDurationMs: number}> => {
      const stream = streamRef.current;
      const mimeType = pickSupportedVideoMimeType();
      const startedAt = Date.now();

      let recorder: MediaRecorder | null = null;
      const chunks: Blob[] = [];

      if (stream && typeof MediaRecorder !== 'undefined') {
        try {
          recorder = mimeType
            ? new MediaRecorder(stream, {mimeType, videoBitsPerSecond: 1_500_000})
            : new MediaRecorder(stream);
          activeRecorderRef.current = recorder;
          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) {
              chunks.push(ev.data);
            }
          };
          recorder.start(200);
          setIsRecording(true);
        } catch {
          recorder = null;
          setIsRecording(false);
        }
      }

      for (let sec = durationSeconds; sec >= 1; sec--) {
        if (cancelledRef.current) {
          if (recorder && recorder.state !== 'inactive') {
            recorder.stop();
          }
          setIsRecording(false);
          return {videoBlob: null, videoMimeType: mimeType || 'video/webm', videoDurationMs: 0};
        }
        setCountdownValue(sec);
        await sleep(1000);
      }

      const elapsed = Date.now() - startedAt;

      if (!recorder || recorder.state === 'inactive') {
        setIsRecording(false);
        return {videoBlob: null, videoMimeType: mimeType || 'video/webm', videoDurationMs: elapsed};
      }

      const resolvedMime = recorder.mimeType || mimeType || 'video/webm';
      const videoBlob = await new Promise<Blob | null>((resolve) => {
        const timeout = setTimeout(() => {
          resolve(chunks.length > 0 ? new Blob(chunks, {type: resolvedMime}) : null);
        }, 1200);
        recorder!.onstop = () => {
          clearTimeout(timeout);
          resolve(chunks.length > 0 ? new Blob(chunks, {type: resolvedMime}) : null);
        };
        try {
          recorder!.stop();
        } catch {
          clearTimeout(timeout);
          resolve(chunks.length > 0 ? new Blob(chunks, {type: resolvedMime}) : null);
        }
      });

      activeRecorderRef.current = null;
      setIsRecording(false);

      return {
        videoBlob,
        videoMimeType: resolvedMime.split(';')[0] || 'video/webm',
        videoDurationMs: elapsed,
      };
    },
    []
  );

  const runCaptureSequence = useCallback(async () => {
    if (cameraState !== 'ready' || phase !== 'idle') {
      return;
    }

    const collected: CapturedShot[] = [];
    setCapturedShots([]);
    setLastThumbUrl(null);

    for (let i = 0; i < TOTAL_CAPTURE_SHOTS; i++) {
      if (cancelledRef.current) {
        return;
      }

      setCurrentShotIndex(i);
      setPhase('countdown');

      const {videoBlob, videoMimeType, videoDurationMs} =
        await recordClipDuringCountdown(settings.countdownSeconds);

      if (cancelledRef.current) {
        return;
      }

      setPhase('flash');
      setFlashKey((k) => k + 1);

      let photoResult: {blob: Blob; url: string};
      try {
        photoResult = await capturePhotoFromVideo();
      } catch (err) {
        setCameraState('error');
        setCameraError(
          err instanceof Error ? err.message : 'Failed to capture photo from camera.'
        );
        return;
      }

      const shot: CapturedShot = {
        index: i,
        photoBlob: photoResult.blob,
        photoUrl: photoResult.url,
        videoBlob,
        videoMimeType,
        videoDurationMs,
      };
      collected.push(shot);
      setCapturedShots([...collected]);
      setLastThumbUrl(photoResult.url);

      setPhase('reviewing');
      if (i < TOTAL_CAPTURE_SHOTS - 1) {
        await sleep(950);
      } else {
        await sleep(650);
      }
    }

    if (cancelledRef.current) {
      return;
    }

    setPhase('finishing');
    stopCamera();
    onComplete(collected);
  }, [
    cameraState,
    capturePhotoFromVideo,
    onComplete,
    phase,
    recordClipDuringCountdown,
    settings.countdownSeconds,
    stopCamera,
  ]);

  const handleCancel = () => {
    cancelledRef.current = true;
    stopCamera();
    onCancel();
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[var(--theme-darkroom)] text-[#F7F6F2]">
      {/* Compact darkroom header */}
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-white/10 px-5 py-3 md:px-8">
        <button
          type="button"
          onClick={handleCancel}
          className="inline-flex min-h-[40px] items-center gap-2 text-sm font-medium text-white/75 transition-colors hover:text-white whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Cancel</span>
        </button>

        <div className="flex items-center gap-4">
          {isRecording && (
            <span className="inline-flex items-center gap-2 text-xs font-medium text-[#FF6B7F] whitespace-nowrap shrink-0">
              <span className="h-2.5 w-2.5 rounded-full bg-[var(--theme-accent)] animate-rec-blink" />
              <span>Recording video</span>
            </span>
          )}
          <span className="font-mono text-sm text-white/80 tabular-nums whitespace-nowrap shrink-0">
            {phase === 'idle'
              ? `0 / ${TOTAL_CAPTURE_SHOTS}`
              : `${Math.min(capturedShots.length + (phase === 'countdown' ? 1 : 0), TOTAL_CAPTURE_SHOTS)} / ${TOTAL_CAPTURE_SHOTS}`}
          </span>
        </div>
      </header>

      {/* Main viewfinder stage constrained neatly so filmstrip always shows */}
      <main className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col gap-3 px-5 py-4 md:px-8">
        <div
          className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-xl bg-[#0E0E10] shadow-2xl"
          style={isPortrait4x5 ? {containerType: 'size'} : undefined}
        >
          <div
            className={`relative flex items-center justify-center overflow-hidden ${
              isPortrait4x5 ? 'rounded-md ring-1 ring-white/25' : 'h-full w-full'
            }`}
            style={
              isPortrait4x5
                ? {
                    width: 'min(100cqw, calc(100cqh * 0.8))',
                    height: 'min(100cqh, calc(100cqw * 1.25))',
                  }
                : undefined
            }
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`h-full w-full -scale-x-100 object-cover transition-opacity duration-200 ${
                cameraState === 'ready' ? 'opacity-100' : 'opacity-0'
              }`}
            />
          </div>

          {cameraState === 'requesting' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <Camera className="h-10 w-10 text-white/50" />
              <h1 className="font-display text-2xl font-semibold text-white">
                Requesting camera access
              </h1>
              <p className="max-w-md text-sm text-white/65">
                Tap Allow when your browser asks for camera permission. No microphone is needed.
              </p>
            </div>
          )}

          {cameraState === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <AlertCircle className="h-10 w-10 text-[#FF6B7F]" />
              <h1 className="font-display text-2xl font-semibold text-white">
                Camera unavailable
              </h1>
              <p className="max-w-md text-sm leading-relaxed text-white/75">
                {cameraError}
              </p>
              <button
                type="button"
                onClick={() => void requestCamera()}
                className="mt-1 inline-flex min-h-[46px] items-center gap-2 rounded-lg bg-[var(--theme-accent)] px-6 py-2.5 text-sm font-semibold text-[var(--theme-accent-text)] transition-colors hover:bg-[var(--theme-accent-hover)]"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Retry Camera</span>
              </button>
            </div>
          )}

          {cameraState === 'ready' && phase === 'countdown' && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-black/20">
              <div
                key={`${currentShotIndex}-${countdownValue}`}
                className="animate-countdown-pop flex h-36 w-36 items-center justify-center rounded-full border-4 border-white/80 bg-black/35 backdrop-blur-[2px] md:h-48 md:w-48"
              >
                <span className="font-display text-7xl font-bold leading-none text-white tabular-nums md:text-[8rem]">
                  {countdownValue}
                </span>
              </div>
              <p className="mt-4 rounded-full bg-black/55 px-4 py-1.5 text-sm font-medium text-white backdrop-blur-sm">
                Shot {currentShotIndex + 1} of {TOTAL_CAPTURE_SHOTS} · Hold your pose
              </p>
            </div>
          )}

          {flashKey > 0 && phase === 'flash' && (
            <div
              key={flashKey}
              className="animate-shutter-flash pointer-events-none absolute inset-0 bg-white"
            />
          )}

          {phase === 'reviewing' && lastThumbUrl && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45 p-6">
              <div className="flex flex-col items-center gap-3">
                <img
                  src={lastThumbUrl}
                  alt={`Captured shot ${capturedShots.length}`}
                  className="max-h-[48vh] rounded-lg border-4 border-white shadow-2xl"
                />
                <span className="text-sm font-semibold text-white">
                  {capturedShots.length === TOTAL_CAPTURE_SHOTS
                    ? 'All 9 shots captured!'
                    : `Shot ${capturedShots.length} saved · Next shot coming up`}
                </span>
              </div>
            </div>
          )}

          {cameraState === 'ready' && phase === 'idle' && (
            <div className="absolute inset-x-0 bottom-0 flex flex-col items-center justify-end gap-3 bg-gradient-to-t from-black/80 via-black/35 to-transparent p-5 text-center">
              <div className="flex items-center gap-2 text-xs font-medium text-white/85">
                <Video className="h-4 w-4" />
                <span>
                  {TOTAL_CAPTURE_SHOTS} photos{isPortrait4x5 ? ' · 4:5 portrait' : ''} · {settings.countdownSeconds}s countdown · video-only clip (no mic)
                </span>
              </div>
              <button
                type="button"
                onClick={() => void runCaptureSequence()}
                className="inline-flex min-h-[52px] items-center justify-center gap-2.5 rounded-lg bg-[var(--theme-accent)] px-8 py-3 text-base font-semibold text-[var(--theme-accent-text)] transition-all hover:bg-[var(--theme-accent-hover)] active:scale-[0.98]"
              >
                <Camera className="h-5 w-5" />
                <span>Start 9-Shot Session</span>
              </button>
            </div>
          )}

          {phase === 'finishing' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/75 p-6 text-center">
              <p className="font-display text-2xl font-semibold text-white">
                Preparing your gallery...
              </p>
              <p className="text-sm text-white/70">
                Opening all 9 shots so you can pick your favorites.
              </p>
            </div>
          )}
        </div>

        {/* 9-slot filmstrip progress bar docked cleanly at bottom */}
        <div className="grid h-16 shrink-0 grid-cols-9 gap-2 md:h-20">
          {Array.from({length: TOTAL_CAPTURE_SHOTS}).map((_, idx) => {
            const shot = capturedShots.find((s) => s.index === idx);
            const isCurrent = phase === 'countdown' && currentShotIndex === idx;
            return (
              <div
                key={idx}
                className={`relative h-full overflow-hidden rounded border transition-all ${
                  shot
                    ? 'border-white/70 bg-[#1F1F22]'
                    : isCurrent
                      ? 'border-[var(--theme-accent)] bg-[#241317]'
                      : 'border-white/15 bg-[#161618]'
                }`}
              >
                {shot ? (
                  <img
                    src={shot.photoUrl}
                    alt={`Shot ${idx + 1}`}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <span
                      className={`font-mono text-xs tabular-nums ${
                        isCurrent ? 'font-semibold text-[#FF6B7F]' : 'text-white/35'
                      }`}
                    >
                      {idx + 1}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
}
