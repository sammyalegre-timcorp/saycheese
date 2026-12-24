import {
  AlertCircle,
  ArrowLeft,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  Printer,
} from 'lucide-react';
import {useEffect, useState} from 'react';
import {fetchBoothSession} from '../lib/api.ts';
import type {BoothSession} from '../shared/types.ts';

interface SessionDownloadPageProps {
  sessionId: string;
  brandName: string;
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
  onGoHome,
}: SessionDownloadPageProps) {
  const [session, setSession] = useState<BoothSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');

    fetchBoothSession(sessionId)
      .then((data) => {
        if (active) setSession(data);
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

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[var(--theme-canvas)] px-6 text-center text-[var(--theme-ink)]">
        <Loader2 className="h-8 w-8 animate-spin text-[var(--theme-accent)]" />
        <p className="font-display text-xl font-semibold">
          Loading your photos and videos...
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
      <div className="no-print min-h-screen bg-[var(--theme-canvas)] text-[var(--theme-ink)]">
        <header className="mx-auto flex max-w-5xl items-center justify-between gap-4 border-b border-[var(--theme-hairline)] px-5 py-4 md:px-8">
          <span className="font-display text-lg font-semibold tracking-tight text-[var(--theme-ink)] whitespace-nowrap shrink-0">
            {brandName}
          </span>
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
              Tap any download button below to save your finished layout, original photos, and behind-the-scenes clips.
            </p>
          </div>

          {session.finalPhoto?.url && (
            <section className="mt-6 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-5 md:p-7">
              <div className="grid items-center gap-6 md:grid-cols-12">
                <div className="flex justify-center rounded-lg bg-[var(--theme-surface-alt)] p-4 md:col-span-6">
                  <img
                    src={session.finalPhoto.url}
                    alt={`Final photo strip for ${session.eventTitle}`}
                    className="max-h-[420px] w-auto rounded shadow-lg"
                  />
                </div>
                <div className="space-y-4 md:col-span-6">
                  <h2 className="font-display text-2xl font-semibold text-[var(--theme-ink)]">
                    Final Photo Layout
                  </h2>
                  <p className="text-sm leading-relaxed text-[var(--theme-ink-muted)]">
                    High-resolution print-ready image
                    {session.finalPhoto.size > 0 ? ` (${formatBytes(session.finalPhoto.size)})` : ''}. Save it to your camera roll or share with friends.
                  </p>
                  <div className="flex flex-wrap gap-3 pt-1">
                    <a
                      href={session.finalPhoto.downloadUrl || session.finalPhoto.url}
                      download={`${session.id}-final.png`}
                      className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-lg bg-[var(--theme-accent)] px-6 py-2.5 text-sm font-semibold text-[var(--theme-accent-text)] transition-colors hover:bg-[var(--theme-accent-hover)] whitespace-nowrap"
                    >
                      <Download className="h-4 w-4" />
                      <span>Download Final Strip</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-5 py-2.5 text-sm font-semibold text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] whitespace-nowrap"
                    >
                      <Printer className="h-4 w-4" />
                      <span>Print</span>
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}

          <section className="mt-10 border-t border-[var(--theme-hairline)] pt-8">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <Film className="h-5 w-5 text-[var(--theme-accent)]" />
                <h2 className="font-display text-2xl font-semibold text-[var(--theme-ink)]">
                  Behind-the-scenes videos
                </h2>
              </div>
              <span className="font-mono text-xs text-[var(--theme-ink-muted)] tabular-nums">
                {session.videos.length} clip{session.videos.length === 1 ? '' : 's'}
              </span>
            </div>

            {session.videos.length === 0 ? (
              <p className="mt-4 text-sm text-[var(--theme-ink-muted)]">
                No video clips were uploaded for this session yet.
              </p>
            ) : (
              <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {session.videos.map((video) => {
                  const matchingPhoto = session.photos.find((p) => p.index === video.index);
                  return (
                    <div
                      key={video.filename}
                      className="overflow-hidden rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)]"
                    >
                      <div className="aspect-[4/3] bg-[#141413]">
                        <video
                          src={video.url}
                          poster={matchingPhoto?.url}
                          controls
                          playsInline
                          preload="metadata"
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-3 px-4 py-3">
                        <span className="text-sm font-medium text-[var(--theme-ink)] tabular-nums">
                          Clip {video.index + 1}
                          {video.durationMs ? ` · ${(video.durationMs / 1000).toFixed(1)}s` : ''}
                        </span>
                        <a
                          href={video.downloadUrl || video.url}
                          download={`${session.id}-${video.filename}`}
                          className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-[var(--theme-accent)] hover:opacity-80 whitespace-nowrap"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Download</span>
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="mt-10 border-t border-[var(--theme-hairline)] pt-8">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <ImageIcon className="h-5 w-5 text-[var(--theme-ink)]" />
                <h2 className="font-display text-2xl font-semibold text-[var(--theme-ink)]">
                  Original individual photos
                </h2>
              </div>
              <span className="font-mono text-xs text-[var(--theme-ink-muted)] tabular-nums">
                {session.photos.length} photo{session.photos.length === 1 ? '' : 's'}
              </span>
            </div>

            {session.photos.length === 0 ? (
              <p className="mt-4 text-sm text-[var(--theme-ink-muted)]">
                No individual photos found for this session.
              </p>
            ) : (
              <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3">
                {session.photos.map((photo) => (
                  <div
                    key={photo.filename}
                    className="overflow-hidden rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)]"
                  >
                    <div className="aspect-[4/3] bg-[#1D1D1B]">
                      <img
                        src={photo.url}
                        alt={`Original shot ${photo.index + 1}`}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                      <span className="font-mono text-xs text-[var(--theme-ink-muted)] tabular-nums">
                        Shot #{photo.index + 1}
                      </span>
                      <a
                        href={photo.downloadUrl || photo.url}
                        download={`${session.id}-${photo.filename}`}
                        className="inline-flex min-h-[34px] items-center gap-1 text-xs font-semibold text-[var(--theme-ink)] hover:text-[var(--theme-accent)] whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Save</span>
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </main>
      </div>
    </>
  );
}
