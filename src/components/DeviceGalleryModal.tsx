import {
  ArrowLeft,
  Calendar,
  Download,
  ExternalLink,
  Film,
  Loader2,
  QrCode,
  Search,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {getLayoutById, type BoothSession} from '../shared/types.ts';
import {getOrCreateDeviceId} from '../lib/deviceIdentity.ts';
import {
  listMyDeviceSessions,
  saveSessionAssetToFirestore,
} from '../lib/firebaseSessions.ts';
import {downloadSelectedSessions} from '../lib/batchDownload.ts';
import {saveLocalMedia} from '../lib/localMediaStore.ts';
import {buildSessionShareUrl, generateQrDataUrl} from '../lib/qr.ts';
import {transcodeVideoUrlToMp4} from '../lib/videoStripRenderer.ts';

interface DeviceGalleryModalProps {
  onClose: () => void;
  onOpenSession: (sessionId: string, deviceId?: string) => void;
}

type DateFilterPreset = 'all' | 'today' | 'week' | 'custom';

function isWebmVideo(s: BoothSession): boolean {
  if (!s.finalVideo?.url) return false;
  const mime = (s.finalVideo.mimeType || '').toLowerCase();
  const fname = (s.finalVideo.filename || '').toLowerCase();
  return mime.includes('webm') || fname.endsWith('.webm');
}

function matchesDateFilter(iso: string, preset: DateFilterPreset, customDate: string): boolean {
  if (preset === 'all') return true;
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return true;
  const now = new Date();
  if (preset === 'today') {
    return (
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate()
    );
  }
  if (preset === 'week') {
    return now.getTime() - d.getTime() <= 7 * 24 * 60 * 60 * 1000;
  }
  if (preset === 'custom' && customDate) {
    const pad = (n: number) => String(n).padStart(2, '0');
    const localYmd = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    return localYmd === customDate;
  }
  return true;
}

export function DeviceGalleryModal({onClose, onOpenSession}: DeviceGalleryModalProps) {
  const deviceId = useMemo(() => getOrCreateDeviceId(), []);
  const [sessions, setSessions] = useState<BoothSession[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTitle, setSearchTitle] = useState('');
  const [selectedEventTitle, setSelectedEventTitle] = useState('all');
  const [datePreset, setDatePreset] = useState<DateFilterPreset>('all');
  const [customDate, setCustomDate] = useState('');
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [includeVideosInDownload, setIncludeVideosInDownload] = useState(false);
  const [isDownloadingSelected, setIsDownloadingSelected] = useState(false);
  const [qrModal, setQrModal] = useState<{session: BoothSession; dataUrl: string} | null>(null);

  const loadGallery = useCallback(async () => {
    setIsLoading(true);
    try {
      const list = await listMyDeviceSessions(deviceId);
      setSessions(list);
    } finally {
      setIsLoading(false);
    }
  }, [deviceId]);

  useEffect(() => {
    void loadGallery();
  }, [loadGallery]);

  const eventTitles = useMemo(() => {
    const set = new Set<string>();
    for (const s of sessions) {
      if (s.eventTitle?.trim()) set.add(s.eventTitle.trim());
    }
    return Array.from(set).sort();
  }, [sessions]);

  const filteredSessions = useMemo(() => {
    const q = searchTitle.trim().toLowerCase();
    return sessions.filter((s) => {
      if (selectedEventTitle !== 'all' && s.eventTitle.trim() !== selectedEventTitle) {
        return false;
      }
      if (q && !s.eventTitle.toLowerCase().includes(q) && !s.id.toLowerCase().includes(q)) {
        return false;
      }
      if (!matchesDateFilter(s.createdAt, datePreset, customDate)) {
        return false;
      }
      return true;
    });
  }, [sessions, selectedEventTitle, searchTitle, datePreset, customDate]);

  const selectedFilteredSessions = useMemo(
    () => filteredSessions.filter((s) => selectedIds.has(s.id)),
    [filteredSessions, selectedIds]
  );

  const allFilteredSelected =
    filteredSessions.length > 0 &&
    selectedFilteredSessions.length === filteredSessions.length;

  const selectedHasVideos = useMemo(
    () => selectedFilteredSessions.some((s) => Boolean(s.finalVideo?.url)),
    [selectedFilteredSessions]
  );

  const toggleSelectSession = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const s of filteredSessions) next.delete(s.id);
      } else {
        for (const s of filteredSessions) next.add(s.id);
      }
      return next;
    });
  };

  const handleDownloadSelected = async () => {
    if (selectedFilteredSessions.length === 0 || isDownloadingSelected) return;
    setIsDownloadingSelected(true);
    setStatusMessage('');
    try {
      const {downloaded, skipped} = await downloadSelectedSessions(
        selectedFilteredSessions,
        {
          includeVideos: includeVideosInDownload && selectedHasVideos,
          zipPrefix: 'my-photobooth-photos',
        }
      );
      if (downloaded === 0) {
        setStatusMessage('No downloadable photos available in the selected items.');
      } else if (skipped > 0) {
        setStatusMessage(`Downloaded ${downloaded} file${downloaded === 1 ? '' : 's'} (${skipped} unavailable).`);
      } else {
        setStatusMessage(`Downloaded ${downloaded} file${downloaded === 1 ? '' : 's'}.`);
      }
    } finally {
      setIsDownloadingSelected(false);
    }
  };

  const handleShowQr = async (s: BoothSession) => {
    const shareUrl = s.shareUrl || buildSessionShareUrl(s.id, s.deviceId || deviceId);
    const dataUrl = await generateQrDataUrl(shareUrl);
    setQrModal({session: {...s, shareUrl}, dataUrl});
  };

  const handleConvertOneToMp4 = async (s: BoothSession) => {
    if (!s.finalVideo?.url || convertingId) return;
    setConvertingId(s.id);
    setStatusMessage('');
    try {
      const mp4 = await transcodeVideoUrlToMp4(s.finalVideo.url);
      const localUrl = URL.createObjectURL(mp4.blob);
      await saveLocalMedia({
        sessionId: s.id,
        deviceId: s.deviceId || deviceId,
        kind: 'final-video',
        filename: 'final-video.mp4',
        blob: mp4.blob,
        durationMs: mp4.durationMs,
      });
      await saveSessionAssetToFirestore({
        sessionId: s.id,
        deviceId: s.deviceId === 'legacy' ? undefined : s.deviceId || deviceId,
        isLegacy: s.deviceId === 'legacy',
        kind: 'final-video',
        filename: 'final-video.mp4',
        blob: mp4.blob,
        durationMs: mp4.durationMs,
      });
      setSessions((prev) =>
        prev.map((item) =>
          item.id === s.id
            ? {
                ...item,
                finalVideo: {
                  filename: 'final-video.mp4',
                  mimeType: 'video/mp4',
                  size: mp4.blob.size,
                  durationMs: mp4.durationMs,
                  url: localUrl,
                  downloadUrl: localUrl,
                },
              }
            : item
        )
      );
      setStatusMessage('Converted video to sendable MP4 format.');
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : 'Could not convert video to MP4.'
      );
    } finally {
      setConvertingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[var(--theme-canvas)] text-[var(--theme-ink)]">
      {/* Header */}
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-4 py-3 md:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-3.5 py-1.5 text-sm font-semibold text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-ink)] whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </button>
          <div className="min-w-0">
            <h1 className="truncate font-display text-lg font-semibold text-[var(--theme-ink)] sm:text-xl md:text-2xl">
              This Device Gallery
            </h1>
            <p className="hidden truncate text-xs text-[var(--theme-ink-muted)] sm:block">
              Private folder showing only photos &amp; videos taken on this device.
            </p>
          </div>
        </div>
      </header>

      {/* Filter Bar matching Admin database */}
      <div className="shrink-0 border-b border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-4 py-3 md:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2.5">
          <div className="relative min-w-[180px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--theme-ink-muted)]" />
            <input
              type="text"
              value={searchTitle}
              onChange={(e) => setSearchTitle(e.target.value)}
              placeholder="Search event title or ID..."
              className="min-h-[40px] w-full rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] pl-9 pr-3 text-sm text-[var(--theme-ink)] focus:border-[var(--theme-accent)] focus:outline-none"
            />
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-2.5">
            <Tag className="h-3.5 w-3.5 text-[var(--theme-ink-muted)]" />
            <select
              aria-label="Filter by event title"
              value={selectedEventTitle}
              onChange={(e) => setSelectedEventTitle(e.target.value)}
              className="min-h-[38px] bg-transparent pr-2 text-xs font-medium text-[var(--theme-ink)] focus:outline-none sm:text-sm"
              style={{colorScheme: 'light'}}
            >
              <option value="all" className="bg-white text-neutral-900">All Events</option>
              {eventTitles.map((title) => (
                <option key={title} value={title} className="bg-white text-neutral-900">
                  {title}
                </option>
              ))}
            </select>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-2.5">
            <Calendar className="h-3.5 w-3.5 text-[var(--theme-ink-muted)]" />
            <select
              aria-label="Filter by date"
              value={datePreset}
              onChange={(e) => setDatePreset(e.target.value as DateFilterPreset)}
              className="min-h-[38px] bg-transparent pr-2 text-xs font-medium text-[var(--theme-ink)] focus:outline-none sm:text-sm"
              style={{colorScheme: 'light'}}
            >
              <option value="all" className="bg-white text-neutral-900">All Dates</option>
              <option value="today" className="bg-white text-neutral-900">Today</option>
              <option value="week" className="bg-white text-neutral-900">Last 7 Days</option>
              <option value="custom" className="bg-white text-neutral-900">Specific Date</option>
            </select>
          </div>

          {datePreset === 'custom' && (
            <input
              type="date"
              value={customDate}
              onChange={(e) => setCustomDate(e.target.value)}
              className="min-h-[40px] rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-3 text-xs text-[var(--theme-ink)] focus:border-[var(--theme-accent)] focus:outline-none"
            />
          )}
        </div>

        {filteredSessions.length > 0 && (
          <div className="mx-auto mt-2.5 flex max-w-6xl flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-3 py-2">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[var(--theme-ink)]">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={toggleSelectAllFiltered}
                  className="h-4 w-4 cursor-pointer accent-[var(--theme-accent)]"
                />
                <span>
                  {allFilteredSelected
                    ? `All selected (${filteredSessions.length})`
                    : `Select all (${filteredSessions.length})`}
                </span>
              </label>
              {selectedFilteredSessions.length > 0 && (
                <span className="text-xs text-[var(--theme-ink-muted)]">
                  {selectedFilteredSessions.length} selected
                </span>
              )}
              {selectedHasVideos && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--theme-ink-muted)]">
                  <input
                    type="checkbox"
                    checked={includeVideosInDownload}
                    onChange={(e) => setIncludeVideosInDownload(e.target.checked)}
                    className="h-3.5 w-3.5 cursor-pointer accent-[var(--theme-accent)]"
                  />
                  <span>Include videos</span>
                </label>
              )}
            </div>

            {selectedFilteredSessions.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="inline-flex min-h-[32px] items-center rounded-lg border border-[var(--theme-hairline)] px-2.5 text-xs font-semibold text-[var(--theme-ink-muted)] hover:border-[var(--theme-ink)] hover:text-[var(--theme-ink)]"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadSelected()}
                  disabled={isDownloadingSelected}
                  className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg bg-[var(--theme-accent)] px-3 text-xs font-semibold text-[var(--theme-accent-text)] hover:bg-[var(--theme-accent-hover)] disabled:opacity-60"
                >
                  {isDownloadingSelected ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  <span>Download Selected ({selectedFilteredSessions.length})</span>
                </button>
              </div>
            )}
          </div>
        )}

        {statusMessage && (
          <p className="mx-auto mt-2 max-w-6xl text-xs font-medium text-[var(--theme-accent)]">
            {statusMessage}
          </p>
        )}
      </div>

      {/* Gallery Grid */}
      <main className="flex-1 overflow-y-auto px-4 py-5 md:px-8">
        <div className="mx-auto max-w-6xl">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center gap-2 py-20 text-[var(--theme-ink-muted)]">
              <Loader2 className="h-7 w-7 animate-spin" />
              <p className="text-sm">Loading this device&apos;s sessions...</p>
            </div>
          ) : filteredSessions.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--theme-hairline)] bg-[var(--theme-surface)]/70 py-16 text-center">
              <p className="font-display text-xl font-semibold text-[var(--theme-ink)]">
                No sessions found
              </p>
              <p className="max-w-sm text-sm text-[var(--theme-ink-muted)]">
                {sessions.length === 0
                  ? 'Photos and videos taken on this device will appear here privately.'
                  : 'Try clearing your event title or date filter to see more sessions.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredSessions.map((s) => {
                const layout = getLayoutById(s.layoutId);
                const needsMp4 = isWebmVideo(s);
                const isConverting = convertingId === s.id;
                const dateLabel = new Date(s.createdAt).toLocaleString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                });

                const isSelected = selectedIds.has(s.id);
                return (
                  <article
                    key={s.id}
                    className={`relative flex flex-col overflow-hidden rounded-xl border bg-[var(--theme-surface)] shadow-sm transition-colors ${
                      isSelected
                        ? 'border-[var(--theme-accent)] ring-2 ring-[var(--theme-accent)]/40'
                        : 'border-[var(--theme-hairline)]'
                    }`}
                  >
                    <label
                      aria-label={`Select ${s.eventTitle}`}
                      className="absolute left-2.5 top-2.5 z-10 flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[var(--theme-hairline)] bg-[var(--theme-surface)]/95 shadow-sm backdrop-blur-sm"
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectSession(s.id)}
                        className="h-4 w-4 cursor-pointer accent-[var(--theme-accent)]"
                      />
                    </label>
                    {/* Actual photo strip preview */}
                    <button
                      type="button"
                      onClick={() => onOpenSession(s.id, s.deviceId || deviceId)}
                      className="flex h-56 w-full items-center justify-center overflow-hidden bg-[var(--theme-surface-alt)] p-3"
                    >
                      {s.finalPhoto?.url ? (
                        <img
                          src={s.finalPhoto.url}
                          alt={`Photo strip for ${s.eventTitle}`}
                          className="h-full w-auto max-w-full rounded-[4px] object-contain shadow-md transition-transform hover:scale-[1.02]"
                        />
                      ) : (
                        <span className="text-xs font-medium text-[var(--theme-ink-muted)]">
                          Preview unavailable offline
                        </span>
                      )}
                    </button>

                    <div className="flex flex-1 flex-col gap-2.5 p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h2 className="truncate font-display text-base font-semibold text-[var(--theme-ink)]">
                            {s.eventTitle}
                          </h2>
                          <p className="text-[11px] text-[var(--theme-ink-muted)] tabular-nums">
                            {dateLabel} · {layout.name}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-full border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-2 py-0.5 text-[10px] font-semibold text-[var(--theme-ink-muted)]">
                          {s.isGuest ? 'Guest · 7d' : 'Saved'}
                        </span>
                      </div>

                      {needsMp4 && (
                        <button
                          type="button"
                          onClick={() => void handleConvertOneToMp4(s)}
                          disabled={isConverting}
                          className="inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 text-xs font-semibold text-amber-800 hover:bg-amber-500/20 disabled:opacity-60"
                        >
                          {isConverting ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              <span>Converting to MP4...</span>
                            </>
                          ) : (
                            <>
                              <Sparkles className="h-3.5 w-3.5" />
                              <span>Convert Video to MP4</span>
                            </>
                          )}
                        </button>
                      )}

                      <div className="mt-auto grid grid-cols-3 gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => onOpenSession(s.id, s.deviceId || deviceId)}
                          className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg bg-[var(--theme-accent)] px-2 text-xs font-semibold text-[var(--theme-accent-text)] hover:bg-[var(--theme-accent-hover)]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>Open</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleShowQr(s)}
                          className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-2 text-xs font-semibold text-[var(--theme-ink)] hover:border-[var(--theme-ink)]"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                          <span>QR</span>
                        </button>
                        {s.finalPhoto?.url ? (
                          <a
                            href={s.finalPhoto.downloadUrl || s.finalPhoto.url}
                            download={`strip-${s.id}.png`}
                            className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-2 text-xs font-semibold text-[var(--theme-ink)] hover:border-[var(--theme-ink)]"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Save</span>
                          </a>
                        ) : (
                          <button
                            type="button"
                            disabled
                            className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-2 text-xs text-[var(--theme-ink-muted)] opacity-50"
                          >
                            <Film className="h-3.5 w-3.5" />
                            <span>Saved</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </main>

      {/* QR Popup */}
      {qrModal && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setQrModal(null)}
        >
          <div
            className="flex w-full max-w-xs flex-col items-center gap-3 rounded-2xl bg-[var(--theme-surface)] p-5 text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-lg font-semibold text-[var(--theme-ink)]">
              {qrModal.session.eventTitle}
            </h3>
            <div className="rounded-xl border border-[var(--theme-hairline)] bg-white p-2.5">
              <img src={qrModal.dataUrl} alt="Session QR code" className="h-52 w-52 object-contain" />
            </div>
            <p className="font-mono text-[11px] text-[var(--theme-ink-muted)]">{qrModal.session.id}</p>
            <button
              type="button"
              onClick={() => setQrModal(null)}
              className="min-h-[40px] w-full rounded-lg bg-[var(--theme-ink)] text-sm font-semibold text-[var(--theme-surface)]"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
