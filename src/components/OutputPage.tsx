import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Loader2,
  Printer,
  RotateCcw,
} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {
  getLayoutById,
  type BoothSession,
  type BoothTheme,
  type BorderColorId,
  type FaceFilterId,
  type FilterId,
  type FontSizeScale,
  type LayoutId,
  type ThemeFontDisplay,
} from '../shared/types.ts';
import type {CapturedShot} from './CapturePage.tsx';
import {MovingStripPreview} from './MovingStripPreview.tsx';
import {ThemeEmblem} from './ThemeBackdrop.tsx';

interface OutputPageProps {
  session: BoothSession;
  brandName: string;
  theme?: BoothTheme;
  layoutId: LayoutId;
  filterId: FilterId;
  faceFilterId?: FaceFilterId;
  borderColorId: BorderColorId;
  eventTitle: string;
  footerText: string;
  fontDisplay?: ThemeFontDisplay;
  fontSizeScale?: FontSizeScale;
  fontBold?: boolean;
  fontItalic?: boolean;
  fontUnderline?: boolean;
  finalImageDataUrl: string;
  finalVideoUrl: string;
  finalVideoFilename: string;
  isEncodingVideo: boolean;
  videoEncodeError: string;
  shots: CapturedShot[];
  selectedIndices: number[];
  onStartNew: () => void;
  onOpenDownloadPage: (sessionId: string) => void;
  onRetryVideo?: () => void;
}

export function OutputPage({
  session,
  brandName,
  theme,
  layoutId,
  filterId,
  faceFilterId = 'none',
  borderColorId,
  eventTitle,
  footerText,
  fontDisplay,
  fontSizeScale = 'md',
  fontBold = false,
  fontItalic = false,
  fontUnderline = false,
  finalImageDataUrl,
  finalVideoUrl,
  finalVideoFilename,
  isEncodingVideo,
  videoEncodeError,
  shots,
  selectedIndices,
  onStartNew,
  onOpenDownloadPage,
  onRetryVideo,
}: OutputPageProps) {
  const [copied, setCopied] = useState(false);
  const [previewMode, setPreviewMode] = useState<'photo' | 'video'>('video');

  const layout = getLayoutById(layoutId);
  const isVertical = layout.cols === 1;

  // Live preview URLs for ONLY the chosen shots' countdown clips
  const chosenSlots = useMemo(() => {
    return selectedIndices.map((shotIdx) => {
      const shot = shots.find((s) => s.index === shotIdx);
      const videoUrl = shot?.videoBlob ? URL.createObjectURL(shot.videoBlob) : null;
      return {
        photoUrl: shot?.photoUrl,
        videoUrl,
        durationMs: shot?.videoDurationMs,
      };
    });
  }, [selectedIndices, shots]);

  useEffect(() => {
    return () => {
      for (const slot of chosenSlots) {
        if (slot.videoUrl) {
          URL.revokeObjectURL(slot.videoUrl);
        }
      }
    };
  }, [chosenSlots]);

  const handleCopyLink = async () => {
    if (!session.shareUrl) return;
    try {
      await navigator.clipboard.writeText(session.shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be blocked in some contexts
    }
  };

  const slugTitle =
    session.eventTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'photo-strip';

  const photoDownloadFilename = `${slugTitle}-${session.id}.png`;
  const isMp4 =
    finalVideoFilename.toLowerCase().endsWith('.mp4') ||
    (session.finalVideo?.mimeType || '').toLowerCase().includes('mp4');
  const videoExt = isMp4 ? 'mp4' : 'webm';
  const videoDownloadFilename = `${slugTitle}-${session.id}-video.${videoExt}`;
  const videoHref = finalVideoUrl || session.finalVideo?.downloadUrl || session.finalVideo?.url || '';

  return (
    <>
      <div className="print-only-sheet hidden">
        <img src={finalImageDataUrl} alt={`${session.eventTitle} photo strip`} />
      </div>

      <div className="no-print flex min-h-screen flex-col bg-transparent text-[var(--theme-ink)] md:h-screen md:overflow-hidden">
        <header className="flex w-full shrink-0 items-center justify-between gap-6 border-b border-[var(--theme-hairline)] px-6 py-3 sm:px-10 md:px-14 lg:px-20 xl:px-24">
          <span className="inline-flex items-center gap-2 font-display text-xl font-semibold tracking-tight text-[var(--theme-ink)] whitespace-nowrap shrink-0">
            <ThemeEmblem theme={theme} className="h-4.5 w-4.5 text-[var(--theme-accent)]" />
            <span>{brandName}</span>
          </span>
          <button
            type="button"
            onClick={onStartNew}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-4 py-1.5 text-sm font-medium text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-4 w-4" />
            <span>New Session</span>
          </button>
        </header>

        <main className="flex w-full flex-1 flex-col gap-4 px-6 py-4 sm:px-10 md:min-h-0 md:px-14 lg:px-20 xl:px-24">
          <div className="grid flex-1 gap-6 md:min-h-0 lg:grid-cols-12">
            {/* Left: Photo Strip & Moving Video Strip preview */}
            <section className="flex flex-col overflow-hidden rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] p-4 md:min-h-0 lg:col-span-6">
              {isVertical ? (
                <div className="flex min-h-0 flex-1 items-center justify-center gap-5 overflow-hidden">
                  <div className="flex h-full min-h-0 flex-1 flex-col items-center justify-center gap-2">
                    <span className="shrink-0 text-xs font-semibold text-[var(--theme-ink-muted)]">
                      Photo Strip
                    </span>
                    <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden">
                      <img
                        src={finalImageDataUrl}
                        alt={`Final photo strip for ${session.eventTitle}`}
                        className="max-h-full w-auto max-w-full rounded-[4px] object-contain shadow-[0_14px_38px_-14px_rgba(0,0,0,0.34)]"
                      />
                    </div>
                  </div>
                  <div className="flex h-full min-h-0 flex-1 flex-col items-center justify-center gap-2">
                    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-[var(--theme-accent)]">
                      <Film className="h-3.5 w-3.5" />
                      <span>Moving Strip</span>
                    </span>
                    <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden">
                      <MovingStripPreview
                        layoutId={layoutId}
                        filterId={filterId}
                        faceFilterId={faceFilterId}
                        borderColorId={borderColorId}
                        slots={chosenSlots}
                        eventTitle={eventTitle}
                        footerText={footerText}
                        fontDisplay={fontDisplay}
                        fontSizeScale={fontSizeScale}
                        fontBold={fontBold}
                        fontItalic={fontItalic}
                        fontUnderline={fontUnderline}
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex min-h-0 flex-1 flex-col items-center gap-3 overflow-hidden">
                  <div className="inline-flex shrink-0 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-1">
                    <button
                      type="button"
                      onClick={() => setPreviewMode('photo')}
                      className={`inline-flex items-center gap-1.5 rounded-md px-4 py-1.5 text-xs font-semibold transition-colors ${
                        previewMode === 'photo'
                          ? 'bg-[var(--theme-ink)] text-[var(--theme-surface)]'
                          : 'text-[var(--theme-ink-muted)] hover:text-[var(--theme-ink)]'
                      }`}
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      <span>Photo Strip</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewMode('video')}
                      className={`inline-flex items-center gap-1.5 rounded-md px-4 py-1.5 text-xs font-semibold transition-colors ${
                        previewMode === 'video'
                          ? 'bg-[var(--theme-accent)] text-[var(--theme-accent-text)]'
                          : 'text-[var(--theme-ink-muted)] hover:text-[var(--theme-ink)]'
                      }`}
                    >
                      <Film className="h-3.5 w-3.5" />
                      <span>Moving Strip</span>
                    </button>
                  </div>

                  <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden">
                    {previewMode === 'photo' ? (
                      <img
                        src={finalImageDataUrl}
                        alt={`Final photo strip for ${session.eventTitle}`}
                        className="max-h-full w-auto max-w-full rounded-[4px] object-contain shadow-[0_14px_38px_-14px_rgba(0,0,0,0.34)]"
                      />
                    ) : (
                      <MovingStripPreview
                        layoutId={layoutId}
                        filterId={filterId}
                        faceFilterId={faceFilterId}
                        borderColorId={borderColorId}
                        slots={chosenSlots}
                        eventTitle={eventTitle}
                        footerText={footerText}
                        fontDisplay={fontDisplay}
                        fontSizeScale={fontSizeScale}
                        fontBold={fontBold}
                        fontItalic={fontItalic}
                        fontUnderline={fontUnderline}
                      />
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Right: Headline + HUGE QR Code + Print / Photo / Video downloads */}
            <section className="flex flex-col justify-between gap-4 md:min-h-0 lg:col-span-6">
              <div className="shrink-0 text-center lg:text-left">
                <h1 className="font-display text-[clamp(1.6rem,2.8vw,2.3rem)] font-semibold leading-tight tracking-tight text-[var(--theme-ink)]">
                  Your photo strips are ready
                </h1>
                <p className="mt-1 text-sm text-[var(--theme-ink-muted)]">
                  Scan the QR code to download your photo strip and moving video strip.
                </p>
              </div>

              {/* HUGE scannable QR card */}
              <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-5 md:min-h-0">
                {session.qrDataUrl ? (
                  <div className="flex items-center justify-center rounded-xl border-2 border-[var(--theme-hairline)] bg-white p-3 shadow-sm">
                    <img
                      src={session.qrDataUrl}
                      alt="Large QR code to download your photo strip and moving video strip"
                      className="h-52 w-52 object-contain sm:h-60 sm:w-60 lg:h-64 lg:w-64 xl:h-72 xl:w-72"
                    />
                  </div>
                ) : (
                  <div className="flex h-56 w-56 items-center justify-center rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] sm:h-64 sm:w-64">
                    <Loader2 className="h-8 w-8 animate-spin text-[var(--theme-ink-muted)]" />
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenDownloadPage(session.id)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-3.5 py-1.5 text-xs font-semibold text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] whitespace-nowrap"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Open Download Page</span>
                  </button>
                  {session.shareUrl && (
                    <button
                      type="button"
                      onClick={() => void handleCopyLink()}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] whitespace-nowrap"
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
                  )}
                </div>

                <span className="font-mono text-[11px] text-[var(--theme-ink-muted)] tabular-nums">
                  Session {session.id}
                </span>
              </div>

              {/* Action buttons: Print + Download Photo Strip + Download Video Strip */}
              <div className="flex shrink-0 flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[var(--theme-accent)] px-6 py-2.5 text-sm font-semibold text-[var(--theme-accent-text)] transition-colors hover:bg-[var(--theme-accent-hover)] whitespace-nowrap"
                >
                  <Printer className="h-4 w-4" />
                  <span>PRINT PHOTO STRIP</span>
                </button>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <a
                    href={session.finalPhoto?.downloadUrl || finalImageDataUrl}
                    download={photoDownloadFilename}
                    className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg border border-[var(--theme-ink)] bg-[var(--theme-surface)] px-4 py-2 text-sm font-semibold text-[var(--theme-ink)] transition-colors hover:bg-[var(--theme-ink)] hover:text-[var(--theme-surface)] whitespace-nowrap"
                  >
                    <Download className="h-4 w-4" />
                    <span>Download Photo</span>
                  </a>

                  {videoHref && !isEncodingVideo ? (
                    <a
                      href={videoHref}
                      download={videoDownloadFilename}
                      className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg border border-[var(--theme-accent)] bg-[var(--theme-surface)] px-4 py-2 text-sm font-semibold text-[var(--theme-accent)] transition-colors hover:bg-[var(--theme-accent)] hover:text-[var(--theme-accent-text)] whitespace-nowrap"
                    >
                      <Film className="h-4 w-4" />
                      <span>Download Video</span>
                    </a>
                  ) : isEncodingVideo ? (
                    <button
                      type="button"
                      disabled
                      className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-4 py-2 text-sm font-semibold text-[var(--theme-ink-muted)] disabled:cursor-wait whitespace-nowrap"
                    >
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Finishing video...</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onRetryVideo}
                      className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg border border-[var(--theme-accent)] bg-[var(--theme-surface)] px-4 py-2 text-sm font-semibold text-[var(--theme-accent)] transition-colors hover:bg-[var(--theme-accent)] hover:text-[var(--theme-accent-text)] whitespace-nowrap"
                    >
                      <RotateCcw className="h-4 w-4" />
                      <span>Retry Video</span>
                    </button>
                  )}
                </div>

                {videoEncodeError && (
                  <p className="text-center text-xs text-red-700">{videoEncodeError}</p>
                )}
              </div>
            </section>
          </div>
        </main>
      </div>
    </>
  );
}
