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
} from 'lucide-react';
import {useEffect, useState} from 'react';
import {fetchBoothSession} from '../lib/api.ts';
import {buildSessionShareUrl, generateQrDataUrl} from '../lib/qr.ts';
import type {BoothSession, BoothTheme} from '../shared/types.ts';
import {ThemeEmblem} from './ThemeBackdrop.tsx';

interface SessionDownloadPageProps {
  sessionId: string;
  brandName: string;
  theme?: BoothTheme;
  onGoHome: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SessionDownloadPage({
  sessionId,
  brandName,
  theme,
  onGoHome,
}: SessionDownloadPageProps) {
  const [session, setSession] = useState<BoothSession | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');

    fetchBoothSession(sessionId)
      .then(async (data) => {
        if (!active) return;
        setSession(data);
        const shareUrl = data.shareUrl || buildSessionShareUrl(data.id);
        const qr = data.qrDataUrl || (await generateQrDataUrl(shareUrl));
        if (active) setQrDataUrl(qr);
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
  }, [sessionId]);

  const handleCopyLink = async () => {
    const shareUrl = session?.shareUrl || buildSessionShareUrl(sessionId);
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
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[var(--theme-canvas)] px-6 text-center text-[var(--theme-ink)]">
        <Loader2 className="h-8 w-8 animate-spin text-[var(--theme-accent)]" />
        <p className="font-display text-xl font-semibold">
          Loading your photo strips...
        </p>
      </div>
    );
  }

  if (error || !session) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--theme-canvas)] px-6 text-center text-[var(--theme-ink)]">
        <AlertCircle className="h-10 w-10 text-[var(--theme-accent)]" />
        <h1 className="font-display text-2xl font-semibold">
          Session unavailable
        </h1>
        <p className="max-w-md text-sm text-[var(--theme-ink-muted)]">
          {error || 'This download link may have expired or been removed.'}
        </p>
        <button
          type="button"
          onClick={onGoHome}
          className="mt-2 inline-flex min-h-[48px] items-center gap-2 rounded-lg bg-[var(--theme-accent)] px-6 py-3 text-sm font-semibold text-[var(--theme-accent-text)] transition-colors hover:bg-[var(--theme-accent-hover)]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Photo Booth</span>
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
  const shareUrl = session.shareUrl || buildSessionShareUrl(session.id);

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
      <div className="no-print min-h-screen bg-transparent text-[var(--theme-ink)]">
        <header className="mx-auto flex max-w-5xl items-center justify-between gap-4 border-b border-[var(--theme-hairline)] px-5 py-4 md:px-8">
          <button
            type="button"
            onClick={onGoHome}
            className="inline-flex items-center gap-2 font-display text-lg font-semibold tracking-tight text-[var(--theme-ink)] whitespace-nowrap shrink-0 hover:text-[var(--theme-accent)]"
          >
            <ThemeEmblem theme={theme} className="h-4.5 w-4.5 text-[var(--theme-accent)]" />
            <span>{brandName}</span>
          </button>
          <span className="truncate text-xs font-medium text-[var(--theme-ink-muted)]">
            {formattedDate}
          </span>
        </header>

        <main className="mx-auto max-w-5xl px-5 pb-16 pt-6 md:px-8">
          <div>
            <h1 className="font-display text-[clamp(1.85rem,3.6vw,2.75rem)] font-semibold leading-tight tracking-tight text-[var(--theme-ink)]">
              {session.eventTitle}
            </h1>
            <p className="mt-1.5 text-sm text-[var(--theme-ink-muted)] md:text-base">
              Save your finished photo strip and moving video strip featuring your chosen shots.
            </p>
          </div>

          <div className="mt-6 grid gap-6 md:grid-cols-2">
            {/* 1. Static Photo Strip */}
            <section className="flex flex-col justify-between gap-5 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-5 md:p-6">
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
                    className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-lg bg-[var(--theme-ink)] px-5 py-2.5 text-sm font-semibold text-[var(--theme-surface)] transition-opacity hover:opacity-90 whitespace-nowrap"
                  >
                    <Download className="h-4 w-4" />
                    <span>Download Photo Strip</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-4 py-2.5 text-sm font-semibold text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] whitespace-nowrap"
                  >
                    <Printer className="h-4 w-4" />
                    <span>Print</span>
                  </button>
                </div>
              )}
            </section>

            {/* 2. Moving Video Photo Strip */}
            <section className="flex flex-col justify-between gap-5 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-5 md:p-6">
              <div>
                <div className="flex items-center gap-2">
                  <Film className="h-5 w-5 text-[var(--theme-accent)]" />
                  <h2 className="font-display text-xl font-semibold text-[var(--theme-ink)]">
                    Moving Video Strip
                  </h2>
                </div>
                <p className="mt-1 text-xs text-[var(--theme-ink-muted)]">
                  Animated photo strip built from the videos of your chosen pictures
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
                  <div className="text-center text-sm text-[var(--theme-ink-muted)]">
                    <p>Moving video strip is still processing.</p>
                    <p className="mt-1 text-xs">Refresh this page in a few seconds.</p>
                  </div>
                )}
              </div>

              {session.finalVideo?.url ? (
                <a
                  href={session.finalVideo.downloadUrl || session.finalVideo.url}
                  download={videoDownloadName}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[var(--theme-accent)] px-5 py-2.5 text-sm font-semibold text-[var(--theme-accent-text)] transition-colors hover:bg-[var(--theme-accent-hover)] whitespace-nowrap"
                >
                  <Download className="h-4 w-4" />
                  <span>Download Video Strip</span>
                </a>
              ) : (
                <button
                  type="button"
                  disabled
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-5 py-2.5 text-sm font-semibold text-[var(--theme-ink-muted)] whitespace-nowrap"
                >
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Preparing video strip...</span>
                </button>
              )}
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
