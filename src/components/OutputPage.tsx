import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Play,
  Printer,
  RotateCcw,
  X,
} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import type {BoothSession} from '../shared/types.ts';
import type {CapturedShot} from './CapturePage.tsx';

interface OutputPageProps {
  session: BoothSession;
  brandName: string;
  finalImageDataUrl: string;
  shots: CapturedShot[];
  uploadingCount: number;
  onStartNew: () => void;
  onOpenDownloadPage: (sessionId: string) => void;
}

export function OutputPage({
  session,
  brandName,
  finalImageDataUrl,
  shots,
  uploadingCount,
  onStartNew,
  onOpenDownloadPage,
}: OutputPageProps) {
  const [copied, setCopied] = useState(false);
  const [activeClipIndex, setActiveClipIndex] = useState<number | null>(null);

  const localVideoUrls = useMemo(() => {
    const map = new Map<number, string>();
    for (const shot of shots) {
      if (shot.videoBlob) {
        map.set(shot.index, URL.createObjectURL(shot.videoBlob));
      }
    }
    return map;
  }, [shots]);

  useEffect(() => {
    return () => {
      for (const url of localVideoUrls.values()) {
        URL.revokeObjectURL(url);
      }
    };
  }, [localVideoUrls]);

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

  const downloadFilename = `${session.eventTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'photo-strip'}-${session.id}.png`;

  const activeShot =
    activeClipIndex !== null ? shots.find((s) => s.index === activeClipIndex) : null;
  const activeServerVideo =
    activeClipIndex !== null
      ? session.videos.find((v) => v.index === activeClipIndex)
      : null;
  const activeVideoUrl =
    activeClipIndex !== null
      ? activeServerVideo?.url || localVideoUrls.get(activeClipIndex) || null
      : null;

  return (
    <>
      <div className="print-only-sheet hidden">
        <img src={finalImageDataUrl} alt={`${session.eventTitle} photo strip`} />
      </div>

      <div className="no-print flex min-h-screen flex-col bg-[var(--theme-canvas)] text-[var(--theme-ink)] md:h-screen md:overflow-hidden">
        <header className="mx-auto flex w-full max-w-6xl shrink-0 items-center justify-between gap-6 border-b border-[var(--theme-hairline)] px-6 py-3 md:px-10">
          <span className="font-display text-xl font-semibold tracking-tight text-[var(--theme-ink)] whitespace-nowrap shrink-0">
            {brandName}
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

        <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-6 py-4 md:min-h-0 md:px-10">
          <div className="grid flex-1 gap-6 md:min-h-0 lg:grid-cols-12">
            {/* Final high-res strip preview constrained neatly */}
            <section className="flex flex-col items-center justify-center overflow-hidden rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] p-4 md:min-h-0 lg:col-span-5">
              <img
                src={finalImageDataUrl}
                alt={`Final edited photo strip for ${session.eventTitle}`}
                className="max-h-full w-auto max-w-full rounded object-contain shadow-[0_16px_42px_-16px_rgba(0,0,0,0.35)]"
              />
            </section>

            {/* Right panel: title + actions + QR + compact 9-clip grid */}
            <section className="flex flex-col justify-between gap-4 md:min-h-0 lg:col-span-7">
              <div className="shrink-0">
                <h1 className="font-display text-[clamp(1.6rem,2.8vw,2.35rem)] font-semibold leading-tight tracking-tight text-[var(--theme-ink)]">
                  Your photos are ready
                </h1>
                <p className="mt-1 text-sm text-[var(--theme-ink-muted)]">
                  Print now or scan the QR code to save your layout, photos, and all {shots.length} countdown clips.
                </p>
              </div>

              {/* Print & Download CTAs */}
              <div className="flex shrink-0 flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-lg bg-[var(--theme-accent)] px-6 py-2.5 text-sm font-semibold text-[var(--theme-accent-text)] transition-colors hover:bg-[var(--theme-accent-hover)] whitespace-nowrap"
                >
                  <Printer className="h-4 w-4" />
                  <span>PRINT</span>
                </button>
                <a
                  href={session.finalPhoto?.downloadUrl || finalImageDataUrl}
                  download={downloadFilename}
                  className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-lg border border-[var(--theme-ink)] bg-[var(--theme-surface)] px-6 py-2.5 text-sm font-semibold text-[var(--theme-ink)] transition-colors hover:bg-[var(--theme-ink)] hover:text-[var(--theme-surface)] whitespace-nowrap"
                >
                  <Download className="h-4 w-4" />
                  <span>Download Strip</span>
                </a>
              </div>

              {/* QR Code card */}
              <div className="shrink-0 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-4">
                <div className="flex flex-col items-center gap-4 sm:flex-row">
                  {session.qrDataUrl ? (
                    <div className="shrink-0 rounded-lg border border-[var(--theme-hairline)] bg-white p-2">
                      <img
                        src={session.qrDataUrl}
                        alt="QR code to download session photos and videos"
                        className="h-28 w-28 object-contain md:h-32 md:w-32"
                      />
                    </div>
                  ) : (
                    <div className="flex h-32 w-32 shrink-0 items-center justify-center rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)]">
                      <Loader2 className="h-5 w-5 animate-spin text-[var(--theme-ink-muted)]" />
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <h2 className="font-display text-lg font-semibold text-[var(--theme-ink)]">
                      Scan to download on your phone
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--theme-ink-muted)]">
                      Opens your private gallery with the final strip, original photos, and all 9 video clips.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenDownloadPage(session.id)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-3 py-1.5 text-xs font-semibold text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] whitespace-nowrap"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Open Page</span>
                      </button>
                      {session.shareUrl && (
                        <button
                          type="button"
                          onClick={() => void handleCopyLink()}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] whitespace-nowrap"
                        >
                          {copied ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                              <span>Copied</span>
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
                    <div className="mt-2 flex items-center gap-3 text-[11px] font-mono text-[var(--theme-ink-muted)] tabular-nums">
                      <span>ID: {session.id}</span>
                      {uploadingCount > 0 && (
                        <span className="inline-flex items-center gap-1 text-[var(--theme-accent)]">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          Saving {uploadingCount}...
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Compact 9-clip video strip (tap any tile to preview & save) */}
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="mb-2 flex shrink-0 items-baseline justify-between">
                  <h2 className="font-display text-base font-semibold text-[var(--theme-ink)]">
                    Behind-the-scenes clips (tap to play)
                  </h2>
                  <span className="font-mono text-[11px] text-[var(--theme-ink-muted)] tabular-nums">
                    {shots.filter((s) => s.videoBlob).length} / 9 clips
                  </span>
                </div>
                <div className="grid min-h-0 flex-1 grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">
                  {shots.map((shot) => {
                    const hasVideo = Boolean(
                      session.videos.find((v) => v.index === shot.index)?.url ||
                        localVideoUrls.get(shot.index)
                    );
                    return (
                      <button
                        key={shot.index}
                        type="button"
                        onClick={() => setActiveClipIndex(shot.index)}
                        className="group relative min-h-[60px] overflow-hidden rounded-md border border-[var(--theme-hairline)] bg-[#141413] text-left transition-transform hover:scale-[1.03] focus-visible:outline-2 focus-visible:outline-[var(--theme-accent)] md:min-h-0"
                      >
                        <img
                          src={shot.photoUrl}
                          alt={`Clip ${shot.index + 1}`}
                          className="h-full w-full object-cover opacity-80 group-hover:opacity-100"
                        />
                        {hasVideo && (
                          <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                            <Play className="h-4 w-4 fill-white text-white drop-shadow" />
                          </span>
                        )}
                        <span className="absolute bottom-0.5 left-1 font-mono text-[10px] font-semibold text-white drop-shadow tabular-nums">
                          {shot.index + 1}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          </div>
        </main>
      </div>

      {/* Video Clip Lightbox Modal */}
      {activeClipIndex !== null && activeShot && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setActiveClipIndex(null)}
        >
          <div
            className="w-full max-w-xl overflow-hidden rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--theme-hairline)] px-4 py-3">
              <span className="font-display text-base font-semibold text-[var(--theme-ink)] tabular-nums">
                Clip {activeShot.index + 1}
                {activeShot.videoDurationMs > 0
                  ? ` · ${(activeShot.videoDurationMs / 1000).toFixed(1)}s`
                  : ''}
              </span>
              <button
                type="button"
                onClick={() => setActiveClipIndex(null)}
                aria-label="Close video preview"
                className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--theme-ink-muted)] hover:bg-[var(--theme-surface-alt)] hover:text-[var(--theme-ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="aspect-[4/3] bg-black">
              {activeVideoUrl ? (
                <video
                  src={activeVideoUrl}
                  poster={activeShot.photoUrl}
                  controls
                  autoPlay
                  playsInline
                  className="h-full w-full object-contain"
                />
              ) : (
                <img
                  src={activeShot.photoUrl}
                  alt={`Shot ${activeShot.index + 1}`}
                  className="h-full w-full object-contain"
                />
              )}
            </div>
            <div className="flex items-center justify-end gap-3 px-4 py-3">
              {activeVideoUrl && (
                <a
                  href={activeServerVideo?.downloadUrl || activeVideoUrl}
                  download={`${
                    brandName
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, '-')
                      .replace(/^-|-$/g, '') || 'photo-booth'
                  }-${session.id}-clip-${activeShot.index + 1}.${
                    activeShot.videoMimeType.includes('mp4') ? 'mp4' : 'webm'
                  }`}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[var(--theme-accent)] px-4 py-2 text-xs font-semibold text-[var(--theme-accent-text)] hover:bg-[var(--theme-accent-hover)]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Save Clip</span>
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
