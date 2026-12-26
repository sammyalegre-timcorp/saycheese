import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  Printer,
  QrCode,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {useCallback, useEffect, useRef, useState} from 'react';
import {fetchBoothSession} from '../lib/api.ts';
import {recoverSessionVideo, saveSessionMediaCloud} from '../lib/firebaseSessions.ts';
import {saveLocalMedia} from '../lib/localMediaStore.ts';
import {buildSessionShareUrl, generateQrDataUrl} from '../lib/qr.ts';
import {transcodeVideoUrlToMp4} from '../lib/videoStripRenderer.ts';
import type {BoothSession, BoothTheme} from '../shared/types.ts';
import {ThemeEmblem} from './ThemeBackdrop.tsx';

interface SessionDownloadPageProps {
  sessionId: string;
  hintDeviceId?: string;
  brandName: string;
  theme?: BoothTheme;
  backLabel?: string;
  onBack: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SessionDownloadPage({
  sessionId,
  hintDeviceId,
  brandName,
  theme,
  backLabel = 'Back',
  onBack,
}: SessionDownloadPageProps) {
  const [session, setSession] = useState<BoothSession | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [convertingMp4, setConvertingMp4] = useState(false);
  const [convertNotice, setConvertNotice] = useState('');
  const [recoveringVideo, setRecoveringVideo] = useState(false);
  const [recoveryNotice, setRecoveryNotice] = useState('');
  const mountedRef = useRef(true);
  const recoveringRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const runVideoRecovery = useCallback(
    async (target: BoothSession, silentIfNone = false) => {
      if (recoveringRef.current) return;
      recoveringRef.current = true;
      setRecoveringVideo(true);
      if (!silentIfNone) setRecoveryNotice('');
      try {
        const res = await recoverSessionVideo(target);
        if (!mountedRef.current) return;
        if (res.recovered) {
          setSession((prev) =>
            prev && prev.id === target.id
              ? {...prev, finalVideo: res.recovered}
              : prev
          );
          setRecoveryNotice(res.message);
        } else if (!silentIfNone) {
          setRecoveryNotice(res.message);
        }
      } catch (err) {
        if (!mountedRef.current) return;
        if (!silentIfNone) {
          setRecoveryNotice(
            err instanceof Error
              ? err.message
              : 'Could not check local storage for this video.'
          );
        }
      } finally {
        recoveringRef.current = false;
        if (mountedRef.current) setRecoveringVideo(false);
      }
    },
    []
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setConvertNotice('');
    setRecoveryNotice('');

    fetchBoothSession(sessionId, hintDeviceId)
      .then(async (data) => {
        if (!active) return;
        setSession(data);
        const shareUrl = data.shareUrl || buildSessionShareUrl(data.id, data.deviceId || hintDeviceId);
        const qr = data.qrDataUrl || (await generateQrDataUrl(shareUrl));
        if (active) setQrDataUrl(qr);
        if (active && !data.finalVideo?.url) {
          void runVideoRecovery(data, true);
        }
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Could not find this photo booth session.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [sessionId, hintDeviceId, runVideoRecovery]);

  const isWebm = Boolean(
    session?.finalVideo?.url &&
      ((session.finalVideo.mimeType || '').toLowerCase().includes('webm') ||
        (session.finalVideo.filename || '').toLowerCase().endsWith('.webm'))
  );

  const handleConvertToMp4 = async () => {
    if (!session?.finalVideo?.url || convertingMp4) return;
    setConvertingMp4(true);
    setConvertNotice('');
    try {
      const mp4 = await transcodeVideoUrlToMp4(session.finalVideo.url);
      const blobUrl = URL.createObjectURL(mp4.blob);
      const devId = session.deviceId && session.deviceId !== 'legacy' ? session.deviceId : undefined;
      await saveLocalMedia({
        sessionId: session.id,
        deviceId: devId,
        kind: 'final-video',
        filename: 'final-video.mp4',
        blob: mp4.blob,
        durationMs: mp4.durationMs,
      });
      const cloudRes = await saveSessionMediaCloud({
        sessionId: session.id,
        deviceId: devId,
        isLegacy: !devId,
        kind: 'final-video',
        filename: 'final-video.mp4',
        blob: mp4.blob,
        durationMs: mp4.durationMs,
      });
      const nextUrl = cloudRes.url || blobUrl;
      const nextDownloadUrl = cloudRes.downloadUrl || nextUrl;
      setSession((prev) =>
        prev
          ? {
              ...prev,
              finalVideo: {
                filename: 'final-video.mp4',
                mimeType: 'video/mp4',
                size: mp4.blob.size,
                durationMs: mp4.durationMs,
                url: nextUrl,
                downloadUrl: nextDownloadUrl,
              },
            }
          : prev
      );
      setConvertNotice('Video upgraded to sendable MP4 format!');
    } catch (err) {
      setConvertNotice(
        err instanceof Error
          ? err.message
          : 'Could not convert this video to MP4 in this browser.'
      );
    } finally {
      setConvertingMp4(false);
    }
  };

  const handleCopyLink = async () => {
    const shareUrl =
      session?.shareUrl || buildSessionShareUrl(sessionId, session?.deviceId || hintDeviceId);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be blocked in some browsers
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 bg-[var(--theme-canvas)] px-6 text-center text-[var(--theme-ink)]">
        <Loader2 className="h-8 w-8 animate-spin text-[var(--theme-accent)]" />
        <p className="font-display text-xl font-semibold">
          Loading your photo strips...
        </p>
      </div>
    );
  }

  if (error || !session) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-[var(--theme-canvas)] px-6 text-center text-[var(--theme-ink)]">
        <AlertCircle className="h-10 w-10 text-[var(--theme-accent)]" />
        <h1 className="font-display text-2xl font-semibold">
          Session unavailable
        </h1>
        <p className="max-w-md text-sm text-[var(--theme-ink-muted)]">
          {error || 'This download link may have expired or been removed.'}
        </p>
        <button
          type="button"
          onClick={onBack}
          className="mt-2 inline-flex min-h-[48px] items-center gap-2 rounded-lg bg-[var(--theme-accent)] px-6 py-3 text-sm font-semibold text-[var(--theme-accent-text)] transition-colors hover:bg-[var(--theme-accent-hover)]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{backLabel}</span>
        </button>
      </div>
    );
  }

  const formattedDate = new Date(session.createdAt).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  const slugTitle =
    session.eventTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'photo-strip';

  const photoDownloadName = `${slugTitle}-${session.id}.png`;
  const isMp4 =
    (session.finalVideo?.filename || '').toLowerCase().endsWith('.mp4') ||
    (session.finalVideo?.mimeType || '').toLowerCase().includes('mp4');
  const videoExt = isMp4 ? 'mp4' : 'webm';
  const videoDownloadName = `${slugTitle}-${session.id}-video.${videoExt}`;
  const shareUrl = session.shareUrl || buildSessionShareUrl(session.id, session.deviceId || hintDeviceId);

  return (
    <>
      {session.finalPhoto?.url && (
        <div className="print-only-sheet hidden">
          <img
            src={session.finalPhoto.url}
            alt={`${session.eventTitle} photo strip`}
          />
        </div>
      )}
      <div className="no-print min-h-[100dvh] bg-transparent text-[var(--theme-ink)]">
        <header className="mx-auto flex max-w-5xl items-center justify-between gap-3 border-b border-[var(--theme-hairline)] px-4 py-3 md:px-8 md:py-4">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] whitespace-nowrap shrink-0 sm:text-sm"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>{backLabel}</span>
            </button>
            <span className="hidden items-center gap-2 font-display text-lg font-semibold tracking-tight text-[var(--theme-ink)] sm:inline-flex">
              <ThemeEmblem theme={theme} className="h-4.5 w-4.5 text-[var(--theme-accent)]" />
              <span>{brandName}</span>
            </span>
          </div>
          <span className="truncate text-xs font-medium text-[var(--theme-ink-muted)]">
            {formattedDate}
          </span>
        </header>

        <main className="mx-auto max-w-5xl px-4 pb-16 pt-5 md:px-8 md:pt-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="font-display text-[clamp(1.7rem,3.4vw,2.5rem)] font-semibold leading-tight tracking-tight text-[var(--theme-ink)]">
                {session.eventTitle}
              </h1>
              <p className="mt-1 text-sm text-[var(--theme-ink-muted)]">
                Preview, print, and download your photo strip and moving video strip.
              </p>
            </div>
            <span className="rounded-full border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-3 py-1 text-xs font-medium text-[var(--theme-ink-muted)]">
              {session.isGuest
                ? `Guest${session.expiresAt ? ` · expires ${new Date(session.expiresAt).toLocaleDateString()}` : ' · 7-day retention'}`
                : session.ownerEmail
                  ? `Saved · ${session.ownerEmail}`
                  : 'Saved session'}
            </span>
          </div>

          <div className="mt-6 grid gap-6 md:grid-cols-2">
            {/* 1. Actual Photo Strip Preview */}
            <section className="flex flex-col justify-between gap-4 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-5 md:p-6">
              <div>
                <div className="flex items-center gap-2">
                  <ImageIcon className="h-5 w-5 text-[var(--theme-ink)]" />
                  <h2 className="font-display text-xl font-semibold text-[var(--theme-ink)]">
                    Photo Strip
                  </h2>
                </div>
                <p className="mt-1 text-xs text-[var(--theme-ink-muted)]">
                  Print-ready strip with your chosen pictures
                  {session.finalPhoto && session.finalPhoto.size > 0
                    ? ` · ${formatBytes(session.finalPhoto.size)}`
                    : ''}
                  .
                </p>
              </div>

              <div className="flex min-h-[300px] flex-1 items-center justify-center rounded-lg bg-[var(--theme-surface-alt)] p-4">
                {session.finalPhoto?.url ? (
                  <img
                    src={session.finalPhoto.url}
                    alt={`Final photo strip for ${session.eventTitle}`}
                    className="max-h-[420px] w-auto max-w-full rounded shadow-lg"
                  />
                ) : (
                  <p className="text-sm text-[var(--theme-ink-muted)]">
                    Photo strip is still saving. Please refresh in a moment.
                  </p>
                )}
              </div>

              {session.finalPhoto?.url && (
                <div className="flex flex-wrap gap-2.5">
                  <a
                    href={session.finalPhoto.downloadUrl || session.finalPhoto.url}
                    download={photoDownloadName}
                    className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-lg bg-[var(--theme-ink)] px-5 py-2.5 text-sm font-semibold text-[var(--theme-surface)] transition-opacity hover:opacity-90 whitespace-nowrap"
                  >
                    <Download className="h-4 w-4" />
                    <span>Download Photo Strip</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-4 py-2.5 text-sm font-semibold text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] whitespace-nowrap"
                  >
                    <Printer className="h-4 w-4" />
                    <span>Print</span>
                  </button>
                </div>
              )}
            </section>

            {/* 2. Moving Video Photo Strip */}
            <section className="flex flex-col justify-between gap-4 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-5 md:p-6">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Film className="h-5 w-5 text-[var(--theme-accent)]" />
                    <h2 className="font-display text-xl font-semibold text-[var(--theme-ink)]">
                      Moving Video Strip
                    </h2>
                  </div>
                  {session.finalVideo?.url && (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                        isMp4
                          ? 'bg-emerald-500/15 text-emerald-700'
                          : 'bg-amber-500/20 text-amber-800'
                      }`}
                    >
                      {isMp4 ? 'MP4 Ready' : 'WebM · Convert'}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-[var(--theme-ink-muted)]">
                  GIF-like clip leading smoothly into your captured photos
                  {session.finalVideo && session.finalVideo.size > 0
                    ? ` · ${formatBytes(session.finalVideo.size)}`
                    : ''}
                  .
                </p>
              </div>

              <div className="flex min-h-[300px] flex-1 items-center justify-center rounded-lg bg-[var(--theme-surface-alt)] p-4">
                {session.finalVideo?.url ? (
                  <video
                    key={session.finalVideo.url}
                    src={session.finalVideo.url}
                    poster={session.finalPhoto?.url}
                    autoPlay
                    loop
                    muted
                    controls
                    playsInline
                    className="max-h-[420px] w-auto max-w-full rounded shadow-lg"
                  />
                ) : (
                  <div className="max-w-xs space-y-2 text-center text-sm text-[var(--theme-ink-muted)]">
                    {recoveringVideo ? (
                      <>
                        <Loader2 className="mx-auto h-6 w-6 animate-spin text-[var(--theme-accent)]" />
                        <p>Checking this device for saved video or clips...</p>
                      </>
                    ) : (
                      <>
                        <p className="font-medium text-[var(--theme-ink)]">
                          No moving video clip was saved in the cloud for this session.
                        </p>
                        <p className="text-xs leading-relaxed">
                          Open this page on the booth device that took the photos to check local storage and recover it.
                        </p>
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2">
                {isWebm && (
                  <button
                    type="button"
                    onClick={() => void handleConvertToMp4()}
                    disabled={convertingMp4}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-amber-500/50 bg-amber-500/15 px-4 py-2 text-sm font-semibold text-amber-900 transition-colors hover:bg-amber-500/25 disabled:opacity-60"
                  >
                    {convertingMp4 ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Converting to sendable MP4...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        <span>Convert to MP4 (Sendable Format)</span>
                      </>
                    )}
                  </button>
                )}

                {convertNotice && (
                  <p className="text-center text-xs font-medium text-[var(--theme-accent)]">
                    {convertNotice}
                  </p>
                )}

                {recoveryNotice && (
                  <p
                    className={`text-center text-xs font-medium ${
                      session.finalVideo?.url
                        ? 'text-emerald-700'
                        : 'text-[var(--theme-ink-muted)]'
                    }`}
                  >
                    {recoveryNotice}
                  </p>
                )}

                {session.finalVideo?.url ? (
                  <a
                    href={session.finalVideo.downloadUrl || session.finalVideo.url}
                    download={videoDownloadName}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[var(--theme-accent)] px-5 py-2.5 text-sm font-semibold text-[var(--theme-accent-text)] transition-colors hover:bg-[var(--theme-accent-hover)] whitespace-nowrap"
                  >
                    <Download className="h-4 w-4" />
                    <span>Download Video ({videoExt.toUpperCase()})</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => void runVideoRecovery(session, false)}
                    disabled={recoveringVideo}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg border border-[var(--theme-accent)]/60 bg-[var(--theme-surface)] px-5 py-2.5 text-sm font-semibold text-[var(--theme-accent)] transition-colors hover:bg-[var(--theme-accent)] hover:text-[var(--theme-accent-text)] disabled:opacity-60"
                  >
                    {recoveringVideo ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Checking This Device...</span>
                      </>
                    ) : (
                      <>
                        <RotateCcw className="h-4 w-4" />
                        <span>Recover Video from This Device</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </section>
          </div>

          {/* 3. Persistent Session QR Code card */}
          <section className="mt-8 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-6">
            <div className="flex flex-col items-center gap-6 sm:flex-row">
              <div className="shrink-0 rounded-xl border-2 border-[var(--theme-hairline)] bg-white p-3 shadow-sm">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt={`QR code for session ${session.id}`}
                    className="h-48 w-48 object-contain sm:h-52 sm:w-52"
                  />
                ) : (
                  <div className="flex h-48 w-48 items-center justify-center sm:h-52 sm:w-52">
                    <Loader2 className="h-6 w-6 animate-spin text-[var(--theme-ink-muted)]" />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1 text-center sm:text-left">
                <div className="inline-flex items-center gap-2 text-[var(--theme-accent)]">
                  <QrCode className="h-5 w-5" />
                  <h2 className="font-display text-2xl font-semibold text-[var(--theme-ink)]">
                    Share this session
                  </h2>
                </div>
                <p className="mt-1.5 text-sm text-[var(--theme-ink-muted)]">
                  Scan this QR code anytime to reopen this page and download both strips on another phone.
                </p>
                <p className="mt-2 truncate font-mono text-xs text-[var(--theme-ink-muted)]">
                  {shareUrl}
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2.5 sm:justify-start">
                  {qrDataUrl && (
                    <a
                      href={qrDataUrl}
                      download={`qr-${session.id}.png`}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[var(--theme-ink)] px-5 py-2 text-xs font-semibold text-[var(--theme-surface)] transition-opacity hover:opacity-90 whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download QR</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopyLink()}
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-canvas)] px-5 py-2 text-xs font-semibold text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] whitespace-nowrap"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        <span>Link Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy Link</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </section>
        </main>
      </div>
    </>
  );
}
