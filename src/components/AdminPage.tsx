import {
  ArrowLeft,
  Calendar,
  Check,
  Database,
  ExternalLink,
  Folder,
  Loader2,
  LogIn,
  LogOut,
  Minus,
  Plus,
  QrCode,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Sparkles,
  Tag,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {onAuthStateChanged, signOut} from 'firebase/auth';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {formatGoogleAuthError, signInWithGoogleSmart} from '../lib/googleAuth.ts';
import {
  deleteAdminSession,
  fetchBoothSettings,
  resetAdminSettings,
  saveAdminSettings,
} from '../lib/api.ts';
import {auth} from '../lib/firebase.ts';
import {
  deleteFirestoreSession,
  listAllDevicesAndSessionsForAdmin,
  recoverFirestoreSession,
  saveSessionAssetToFirestore,
  softDeleteFirestoreSession,
  type DeviceFolderSummary,
} from '../lib/firebaseSessions.ts';
import {saveLocalMedia} from '../lib/localMediaStore.ts';
import {buildSessionShareUrl, generateQrDataUrl} from '../lib/qr.ts';
import {transcodeVideoUrlToMp4} from '../lib/videoStripRenderer.ts';
import {
  ADMIN_EMAIL,
  getCaptureShotCount,
  LAYOUTS,
  type BoothSession,
  type BoothSettings,
  type LayoutId,
} from '../shared/types.ts';
import {PhotoStripPreview} from './PhotoStripPreview.tsx';

interface AdminPageProps {
  onSettingsUpdated: (settings: BoothSettings) => void;
  onGoToBooth: () => void;
  onOpenSession: (sessionId: string, deviceId?: string) => void;
}

type AdminTab = 'event' | 'controls' | 'instructions' | 'sessions';
type DateFilterPreset = 'all' | 'today' | 'week' | 'custom';
type StatusFilter = 'active' | 'saved' | 'guest' | 'deleted' | 'webm' | 'all';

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
    const ymd = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    return ymd === customDate;
  }
  return true;
}

function isExpiredGuest(s: BoothSession): boolean {
  if (!s.isGuest || !s.expiresAt) return false;
  const ts = Date.parse(s.expiresAt);
  return Number.isFinite(ts) && ts < Date.now();
}

export function AdminPage({
  onSettingsUpdated,
  onGoToBooth,
  onOpenSession,
}: AdminPageProps) {
  const [authReady, setAuthReady] = useState(false);
  const [userEmail, setUserEmail] = useState<string>('');
  const [emailVerified, setEmailVerified] = useState(false);
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  const isAdmin =
    emailVerified && userEmail.toLowerCase() === ADMIN_EMAIL.toLowerCase();

  const [tab, setTab] = useState<AdminTab>('sessions');
  const [settings, setSettings] = useState<BoothSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState('');

  // Database state
  const [devices, setDevices] = useState<DeviceFolderSummary[]>([]);
  const [sessions, setSessions] = useState<BoothSession[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [selectedDevice, setSelectedDevice] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [eventTitleFilter, setEventTitleFilter] = useState('all');
  const [datePreset, setDatePreset] = useState<DateFilterPreset>('all');
  const [customDate, setCustomDate] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState('');
  const [qrModal, setQrModal] = useState<{session: BoothSession; dataUrl: string} | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUserEmail(u?.email || '');
      setEmailVerified(Boolean(u?.emailVerified));
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  const loadSettings = useCallback(async () => {
    const s = await fetchBoothSettings();
    setSettings(s);
  }, []);

  const loadDatabase = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const {devices: devList, sessions: sessList} = await listAllDevicesAndSessionsForAdmin();
      setDevices(devList);
      setSessions(sessList);
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    void loadSettings();
    void loadDatabase();
  }, [isAdmin, loadSettings, loadDatabase]);

  const handleAdminSignIn = async () => {
    setAuthError('');
    setSigningIn(true);
    try {
      await signInWithGoogleSmart();
    } catch (err) {
      setAuthError(formatGoogleAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleSaveSettings = async () => {
    if (!settings) return;
    setSaving(true);
    setSavedToast('');
    try {
      const saved = await saveAdminSettings({
        brandName: settings.brandName.trim() || "Sammy's",
        eventTitle: settings.eventTitle,
        welcomeMessage: settings.welcomeMessage,
        layoutFooterText: settings.layoutFooterText,
        countdownSeconds: Math.min(15, Math.max(2, Math.round(Number(settings.countdownSeconds) || 5))),
        enabledLayouts: settings.enabledLayouts,
        instructions: settings.instructions,
      });
      setSettings(saved);
      onSettingsUpdated(saved);
      setSavedToast('Event defaults saved.');
      setTimeout(() => setSavedToast(''), 2500);
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = async () => {
    setSaving(true);
    try {
      const reset = await resetAdminSettings();
      setSettings(reset);
      onSettingsUpdated(reset);
      setSavedToast('Defaults restored.');
      setTimeout(() => setSavedToast(''), 2500);
    } finally {
      setSaving(false);
    }
  };

  const toggleLayout = (id: LayoutId) => {
    if (!settings) return;
    const exists = settings.enabledLayouts.includes(id);
    if (exists && settings.enabledLayouts.length === 1) return;
    const next = exists
      ? settings.enabledLayouts.filter((l) => l !== id)
      : [...settings.enabledLayouts, id];
    setSettings({...settings, enabledLayouts: next});
  };

  const convertSessionToMp4 = async (s: BoothSession): Promise<boolean> => {
    if (!s.finalVideo?.url) return false;
    setConvertingId(s.id);
    try {
      const mp4 = await transcodeVideoUrlToMp4(s.finalVideo.url);
      const blobUrl = URL.createObjectURL(mp4.blob);
      const isLegacy = !s.deviceId || s.deviceId === 'legacy';
      await saveLocalMedia({
        sessionId: s.id,
        deviceId: isLegacy ? undefined : s.deviceId,
        kind: 'final-video',
        filename: 'final-video.mp4',
        blob: mp4.blob,
        durationMs: mp4.durationMs,
      });
      await saveSessionAssetToFirestore({
        sessionId: s.id,
        deviceId: isLegacy ? undefined : s.deviceId,
        isLegacy,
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
                  url: blobUrl,
                  downloadUrl: blobUrl,
                },
              }
            : item
        )
      );
      return true;
    } catch {
      return false;
    } finally {
      setConvertingId(null);
    }
  };

  const webmSessions = useMemo(() => sessions.filter(isWebmVideo), [sessions]);

  const handleBatchFixAllToMp4 = async () => {
    if (webmSessions.length === 0 || batchProgress) return;
    let ok = 0;
    for (let i = 0; i < webmSessions.length; i++) {
      setBatchProgress(`Converting ${i + 1} of ${webmSessions.length} to MP4...`);
      const done = await convertSessionToMp4(webmSessions[i]);
      if (done) ok++;
    }
    setBatchProgress(`Finished! Converted ${ok} of ${webmSessions.length} video(s) to MP4.`);
    setTimeout(() => setBatchProgress(''), 4000);
  };

  const handleSoftDelete = async (s: BoothSession) => {
    const devId = s.deviceId && s.deviceId !== 'legacy' ? s.deviceId : undefined;
    await softDeleteFirestoreSession(s.id, devId);
    setSessions((prev) =>
      prev.map((item) =>
        item.id === s.id ? {...item, deletedAt: new Date().toISOString()} : item
      )
    );
  };

  const handleRecover = async (s: BoothSession) => {
    const devId = s.deviceId && s.deviceId !== 'legacy' ? s.deviceId : undefined;
    await recoverFirestoreSession(s.id, devId);
    setSessions((prev) =>
      prev.map((item) =>
        item.id === s.id ? {...item, deletedAt: null, expiresAt: null} : item
      )
    );
  };

  const handleDeleteForever = async (s: BoothSession) => {
    const devId = s.deviceId && s.deviceId !== 'legacy' ? s.deviceId : undefined;
    await deleteFirestoreSession(s.id, devId);
    await deleteAdminSession(s.id);
    setSessions((prev) => prev.filter((item) => item.id !== s.id));
  };

  const handleShowQr = async (s: BoothSession) => {
    const shareUrl = s.shareUrl || buildSessionShareUrl(s.id, s.deviceId);
    const dataUrl = await generateQrDataUrl(shareUrl);
    setQrModal({session: {...s, shareUrl}, dataUrl});
  };

  const eventTitles = useMemo(() => {
    const set = new Set<string>();
    for (const s of sessions) {
      if (s.eventTitle?.trim()) set.add(s.eventTitle.trim());
    }
    return Array.from(set).sort();
  }, [sessions]);

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sessions.filter((s) => {
      const devId = s.deviceId || 'legacy';
      if (selectedDevice !== 'all' && devId !== selectedDevice) return false;
      if (eventTitleFilter !== 'all' && s.eventTitle.trim() !== eventTitleFilter) return false;
      if (q && !s.eventTitle.toLowerCase().includes(q) && !s.id.toLowerCase().includes(q) && !(s.ownerEmail || '').toLowerCase().includes(q)) {
        return false;
      }
      if (!matchesDateFilter(s.createdAt, datePreset, customDate)) return false;

      const deletedOrExpired = Boolean(s.deletedAt) || isExpiredGuest(s);
      if (statusFilter === 'active' && deletedOrExpired) return false;
      if (statusFilter === 'saved' && (deletedOrExpired || s.isGuest)) return false;
      if (statusFilter === 'guest' && (deletedOrExpired || !s.isGuest)) return false;
      if (statusFilter === 'deleted' && !deletedOrExpired) return false;
      if (statusFilter === 'webm' && !isWebmVideo(s)) return false;
      return true;
    });
  }, [sessions, selectedDevice, eventTitleFilter, searchQuery, datePreset, customDate, statusFilter]);

  if (!authReady) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[var(--theme-canvas)]">
        <Loader2 className="h-7 w-7 animate-spin text-[var(--theme-accent)]" />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[var(--theme-canvas)] px-4 text-center text-[var(--theme-ink)]">
        <div className="w-full max-w-md rounded-2xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-7 shadow-xl">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--theme-surface-alt)]">
            <ShieldAlert className="h-6 w-6 text-[var(--theme-accent)]" />
          </div>
          <h1 className="font-display text-2xl font-semibold">Admin Access</h1>
          <p className="mt-1.5 text-sm text-[var(--theme-ink-muted)]">
            Sign in with your authorized account to manage event defaults, recover guest files, and browse all device folders.
          </p>

          {userEmail && (
            <p className="mt-3 rounded-lg border border-red-400/40 bg-red-500/10 px-3 py-2 text-xs text-red-700">
              This account does not have admin access.
            </p>
          )}
          {authError && (
            <div className="mt-3 rounded-lg border border-red-400/40 bg-red-500/10 px-3 py-2 text-xs text-red-700">
              <p>{authError}</p>
              {authError.includes('authentication/settings') && (
                <a
                  href="https://console.firebase.google.com/project/bold-willow-z0z9n/authentication/settings"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1.5 inline-flex items-center gap-1 font-semibold underline"
                >
                  <span>Open Firebase Authorized Domains</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          )}

          <div className="mt-5 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => void handleAdminSignIn()}
              disabled={signingIn}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--theme-accent)] px-5 text-sm font-semibold text-[var(--theme-accent-text)] hover:bg-[var(--theme-accent-hover)] disabled:opacity-60"
            >
              {signingIn ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
              <span>Continue with Gmail/Email</span>
            </button>

            {userEmail && (
              <button
                type="button"
                onClick={() => void signOut(auth)}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--theme-hairline)] text-xs font-semibold text-[var(--theme-ink-muted)] hover:border-[var(--theme-ink)]"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            )}
            <button
              type="button"
              onClick={onGoToBooth}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 text-xs font-semibold text-[var(--theme-ink-muted)] hover:text-[var(--theme-ink)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Photo Booth</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[var(--theme-canvas)] text-[var(--theme-ink)]">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--theme-hairline)] bg-[var(--theme-surface)]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 md:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onGoToBooth}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-3 text-xs font-semibold text-[var(--theme-ink)] hover:border-[var(--theme-ink)] sm:text-sm"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Booth</span>
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-display text-lg font-semibold sm:text-xl">
                Admin Dashboard
              </h1>
              <p className="hidden truncate text-[11px] text-[var(--theme-ink-muted)] sm:block">
                Manage booth name, event defaults, layouts, and all device folders.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {savedToast && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                <Check className="h-3.5 w-3.5" />
                <span>{savedToast}</span>
              </span>
            )}
            <button
              type="button"
              onClick={() => void signOut(auth)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--theme-hairline)] px-2.5 text-xs font-medium text-[var(--theme-ink-muted)] hover:border-[var(--theme-ink)] hover:text-[var(--theme-ink)]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs (Booth Name & Theme removed per requirement) */}
        <div className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2 md:px-8">
          {(
            [
              {id: 'sessions', label: 'Database & Sessions'},
              {id: 'event', label: 'Event Defaults'},
              {id: 'controls', label: 'Timer & Layouts'},
              {id: 'instructions', label: 'Instructions'},
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors sm:text-sm ${
                tab === item.id
                  ? 'bg-[var(--theme-accent)] text-[var(--theme-accent-text)]'
                  : 'text-[var(--theme-ink-muted)] hover:bg-[var(--theme-surface-alt)] hover:text-[var(--theme-ink)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 md:px-8">
        {/* DATABASE & SESSIONS */}
        {tab === 'sessions' && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Database className="h-5 w-5 text-[var(--theme-accent)]" />
                <div>
                  <h2 className="font-display text-xl font-semibold">All Device Folders</h2>
                  <p className="text-xs text-[var(--theme-ink-muted)]">
                    {sessions.length} total session{sessions.length === 1 ? '' : 's'} across {devices.length} folder{devices.length === 1 ? '' : 's'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {webmSessions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleBatchFixAllToMp4()}
                    disabled={Boolean(batchProgress || convertingId)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/15 px-3.5 text-xs font-semibold text-amber-900 hover:bg-amber-500/25 disabled:opacity-60"
                  >
                    {batchProgress ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    <span>Fix All to MP4 ({webmSessions.length})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void loadDatabase()}
                  disabled={loadingSessions}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-3 text-xs font-semibold hover:border-[var(--theme-ink)]"
                >
                  <RotateCcw className={`h-3.5 w-3.5 ${loadingSessions ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            {batchProgress && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-900">
                {batchProgress}
              </div>
            )}

            {/* Filters */}
            <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-3.5 sm:grid-cols-2 lg:grid-cols-5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--theme-ink-muted)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search title, email, ID..."
                  className="min-h-[38px] w-full rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] pl-9 pr-3 text-xs focus:border-[var(--theme-accent)] focus:outline-none"
                />
              </div>

              <div className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-2.5">
                <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--theme-ink-muted)]" />
                <select
                  aria-label="Filter by device folder"
                  value={selectedDevice}
                  onChange={(e) => setSelectedDevice(e.target.value)}
                  className="min-h-[36px] w-full bg-transparent text-xs font-medium focus:outline-none"
                >
                  <option value="all">All Devices ({devices.length})</option>
                  {devices.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label} · {d.deviceId.slice(0, 10)} ({d.sessionCount})
                    </option>
                  ))}
                </select>
              </div>

              <div className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-2.5">
                <Tag className="h-3.5 w-3.5 shrink-0 text-[var(--theme-ink-muted)]" />
                <select
                  aria-label="Filter by event title"
                  value={eventTitleFilter}
                  onChange={(e) => setEventTitleFilter(e.target.value)}
                  className="min-h-[36px] w-full bg-transparent text-xs font-medium focus:outline-none"
                >
                  <option value="all">All Events</option>
                  {eventTitles.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-2.5">
                <Calendar className="h-3.5 w-3.5 shrink-0 text-[var(--theme-ink-muted)]" />
                <select
                  aria-label="Filter by date"
                  value={datePreset}
                  onChange={(e) => setDatePreset(e.target.value as DateFilterPreset)}
                  className="min-h-[36px] w-full bg-transparent text-xs font-medium focus:outline-none"
                >
                  <option value="all">All Dates</option>
                  <option value="today">Today</option>
                  <option value="week">Last 7 Days</option>
                  <option value="custom">Specific Date</option>
                </select>
              </div>

              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                className="min-h-[38px] rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-2.5 text-xs font-medium focus:outline-none"
              >
                <option value="active">Active Only</option>
                <option value="saved">Saved Gmail</option>
                <option value="guest">Guests (7-day)</option>
                <option value="deleted">Deleted / Expired (Recover)</option>
                <option value="webm">Needs MP4 Fix</option>
                <option value="all">All Statuses</option>
              </select>

              {datePreset === 'custom' && (
                <input
                  type="date"
                  value={customDate}
                  onChange={(e) => setCustomDate(e.target.value)}
                  className="min-h-[38px] rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-2.5 text-xs focus:outline-none"
                />
              )}
            </div>

            {loadingSessions ? (
              <div className="flex justify-center py-16">
                <Loader2 className="h-7 w-7 animate-spin text-[var(--theme-accent)]" />
              </div>
            ) : filteredSessions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-12 text-center text-sm text-[var(--theme-ink-muted)]">
                No sessions match the selected filters.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {filteredSessions.map((s) => {
                  const needsMp4 = isWebmVideo(s);
                  const deleted = Boolean(s.deletedAt) || isExpiredGuest(s);
                  const isBusy = convertingId === s.id;
                  return (
                    <article
                      key={`${s.deviceId}-${s.id}`}
                      className={`flex flex-col overflow-hidden rounded-xl border bg-[var(--theme-surface)] shadow-sm ${
                        deleted ? 'border-amber-500/50 opacity-85' : 'border-[var(--theme-hairline)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onOpenSession(s.id, s.deviceId)}
                        className="flex h-52 w-full items-center justify-center bg-[var(--theme-surface-alt)] p-3"
                      >
                        {s.finalPhoto?.url ? (
                          <img
                            src={s.finalPhoto.url}
                            alt={`Preview for ${s.eventTitle}`}
                            className="h-full w-auto max-w-full rounded-[4px] object-contain shadow"
                          />
                        ) : (
                          <span className="text-xs text-[var(--theme-ink-muted)]">No preview</span>
                        )}
                      </button>

                      <div className="flex flex-1 flex-col gap-2 p-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="truncate font-display text-base font-semibold">
                              {s.eventTitle}
                            </h3>
                            <p className="truncate text-[11px] text-[var(--theme-ink-muted)]">
                              {new Date(s.createdAt).toLocaleString(undefined, {
                                month: 'short',
                                day: 'numeric',
                                hour: 'numeric',
                                minute: '2-digit',
                              })}{' '}
                              · {s.deviceId === 'legacy' ? 'Legacy' : s.deviceId?.slice(0, 10)}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              deleted
                                ? 'bg-red-500/15 text-red-700'
                                : s.isGuest
                                  ? 'bg-amber-500/15 text-amber-800'
                                  : 'bg-emerald-500/15 text-emerald-700'
                            }`}
                          >
                            {deleted ? 'Recoverable' : s.isGuest ? 'Guest' : 'Gmail'}
                          </span>
                        </div>

                        {s.ownerEmail && (
                          <p className="truncate text-[11px] font-medium text-[var(--theme-ink-muted)]">
                            {s.ownerEmail}
                          </p>
                        )}

                        {needsMp4 && (
                          <button
                            type="button"
                            onClick={() => void convertSessionToMp4(s)}
                            disabled={isBusy}
                            className="inline-flex min-h-[32px] w-full items-center justify-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/10 text-[11px] font-semibold text-amber-900 hover:bg-amber-500/20 disabled:opacity-60"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Sparkles className="h-3 w-3" />
                            )}
                            <span>Convert Video to MP4</span>
                          </button>
                        )}

                        <div className="mt-auto flex items-center gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => onOpenSession(s.id, s.deviceId)}
                            className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-lg bg-[var(--theme-accent)] px-2 text-xs font-semibold text-[var(--theme-accent-text)]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            <span>Open</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleShowQr(s)}
                            aria-label="Show QR code"
                            className="flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] hover:border-[var(--theme-ink)]"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                          </button>
                          {deleted ? (
                            <button
                              type="button"
                              onClick={() => void handleRecover(s)}
                              title="Recover session"
                              className="inline-flex h-[34px] items-center gap-1 rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-2 text-xs font-semibold text-emerald-700"
                            >
                              <Undo2 className="h-3.5 w-3.5" />
                              <span>Recover</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleSoftDelete(s)}
                              title="Move to recoverable trash"
                              className="flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] text-[var(--theme-ink-muted)] hover:border-amber-500 hover:text-amber-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {deleted && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteForever(s)}
                              title="Delete permanently"
                              className="flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-red-400/50 bg-red-500/10 text-red-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* EVENT DEFAULTS */}
        {tab === 'event' && settings && (
          <section className="grid gap-6 lg:grid-cols-12">
            <div className="space-y-4 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-5 lg:col-span-7">
              <div>
                <h2 className="font-display text-xl font-semibold">Event Defaults</h2>
                <p className="text-xs text-[var(--theme-ink-muted)]">
                  Booth Name appears only in the app header. Event Title &amp; Footer appear on the photo strip and can also be edited per device on the main page.
                </p>
              </div>

              <div>
                <label htmlFor="admin-brand-name" className="text-xs font-semibold">
                  Booth Name (Admin Only · App Header Only)
                </label>
                <input
                  id="admin-brand-name"
                  type="text"
                  maxLength={48}
                  value={settings.brandName}
                  onChange={(e) => setSettings({...settings, brandName: e.target.value})}
                  placeholder="Sammy's"
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-3 text-sm focus:border-[var(--theme-accent)] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-[var(--theme-ink-muted)]">
                  Never printed on photo strips. Only editable here on the Admin page.
                </p>
              </div>

              <div>
                <label htmlFor="admin-event-title" className="text-xs font-semibold">
                  Event Title (Shown on Photo Strip)
                </label>
                <input
                  id="admin-event-title"
                  type="text"
                  maxLength={80}
                  value={settings.eventTitle}
                  onChange={(e) => setSettings({...settings, eventTitle: e.target.value})}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-3 text-sm focus:border-[var(--theme-accent)] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="admin-welcome-msg" className="text-xs font-semibold">
                  Welcome Message
                </label>
                <textarea
                  id="admin-welcome-msg"
                  rows={2}
                  maxLength={400}
                  value={settings.welcomeMessage}
                  onChange={(e) => setSettings({...settings, welcomeMessage: e.target.value})}
                  className="mt-1 w-full rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-3 py-2 text-sm focus:border-[var(--theme-accent)] focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="admin-footer-text" className="text-xs font-semibold">
                    Strip Footer Lines (one per line)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setSettings({
                        ...settings,
                        layoutFooterText: settings.layoutFooterText
                          ? `${settings.layoutFooterText}\n`
                          : '',
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-2 py-1 text-[11px] font-semibold"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Add Line</span>
                  </button>
                </div>
                <textarea
                  id="admin-footer-text"
                  rows={3}
                  maxLength={240}
                  value={settings.layoutFooterText}
                  onChange={(e) => setSettings({...settings, layoutFooterText: e.target.value})}
                  className="mt-1 w-full rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] px-3 py-2 text-sm focus:border-[var(--theme-accent)] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => void handleSaveSettings()}
                  disabled={saving}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[var(--theme-accent)] px-6 text-sm font-semibold text-[var(--theme-accent-text)] disabled:opacity-60"
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  <span>Save Changes</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleResetDefaults()}
                  disabled={saving}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[var(--theme-hairline)] px-4 text-xs font-semibold text-[var(--theme-ink-muted)] hover:border-[var(--theme-ink)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Defaults</span>
                </button>
              </div>
            </div>

            <div className="flex min-h-[360px] flex-col items-center justify-center rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] p-5 lg:col-span-5">
              <p className="mb-3 text-xs font-medium text-[var(--theme-ink-muted)]">
                Default Strip Caption Preview
              </p>
              <div className="h-[320px] w-full">
                <PhotoStripPreview
                  layoutId="grid-4"
                  eventTitle={settings.eventTitle}
                  footerText={settings.layoutFooterText}
                />
              </div>
            </div>
          </section>
        )}

        {/* TIMER & LAYOUTS */}
        {tab === 'controls' && settings && (
          <section className="max-w-3xl space-y-6 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-5">
            <div>
              <h2 className="font-display text-xl font-semibold">Countdown Timer</h2>
              <p className="text-xs text-[var(--theme-ink-muted)]">
                Adjust how many seconds guests get before each shot is taken (2–15 seconds).
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setSettings({
                      ...settings,
                      countdownSeconds: Math.max(2, settings.countdownSeconds - 1),
                    })
                  }
                  aria-label="Decrease countdown seconds"
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] hover:border-[var(--theme-ink)]"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="min-w-[68px] text-center font-mono text-2xl font-bold tabular-nums">
                  {settings.countdownSeconds}s
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSettings({
                      ...settings,
                      countdownSeconds: Math.min(15, settings.countdownSeconds + 1),
                    })
                  }
                  aria-label="Increase countdown seconds"
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] hover:border-[var(--theme-ink)]"
                >
                  <Plus className="h-4 w-4" />
                </button>
                <input
                  type="range"
                  min={2}
                  max={15}
                  value={settings.countdownSeconds}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      countdownSeconds: Number(e.target.value),
                    })
                  }
                  className="min-w-[160px] flex-1 accent-[var(--theme-accent)]"
                />
              </div>
            </div>

            <div>
              <h2 className="font-display text-xl font-semibold">Enabled Layouts</h2>
              <p className="text-xs text-[var(--theme-ink-muted)]">
                3–4 photo layouts capture 6 shots automatically; 6-photo grids capture 9 shots.
              </p>
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {LAYOUTS.map((layout) => {
                  const enabled = settings.enabledLayouts.includes(layout.id);
                  return (
                    <button
                      key={layout.id}
                      type="button"
                      onClick={() => toggleLayout(layout.id)}
                      className={`flex items-center justify-between rounded-xl border p-3.5 text-left transition-all ${
                        enabled
                          ? 'border-[var(--theme-accent)] bg-[var(--theme-surface-alt)] ring-1 ring-[var(--theme-accent)]'
                          : 'border-[var(--theme-hairline)] opacity-60'
                      }`}
                    >
                      <div>
                        <p className="text-sm font-semibold">{layout.name}</p>
                        <p className="text-xs text-[var(--theme-ink-muted)]">
                          Pick {layout.photoCount} of {getCaptureShotCount(layout.id)} shots
                        </p>
                      </div>
                      <span
                        className={`flex h-6 w-6 items-center justify-center rounded-full ${
                          enabled
                            ? 'bg-[var(--theme-accent)] text-[var(--theme-accent-text)]'
                            : 'border border-[var(--theme-hairline)]'
                        }`}
                      >
                        {enabled && <Check className="h-3.5 w-3.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleSaveSettings()}
              disabled={saving}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[var(--theme-accent)] px-6 text-sm font-semibold text-[var(--theme-accent-text)] disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span>Save Timer &amp; Layouts</span>
            </button>
          </section>
        )}

        {/* INSTRUCTIONS */}
        {tab === 'instructions' && settings && (
          <section className="max-w-3xl space-y-4 rounded-xl border border-[var(--theme-hairline)] bg-[var(--theme-surface)] p-5">
            <div>
              <h2 className="font-display text-xl font-semibold">Welcome Instructions</h2>
              <p className="text-xs text-[var(--theme-ink-muted)]">
                Customize the 5 instruction steps shown on the main page.
              </p>
            </div>
            <div className="space-y-3">
              {settings.instructions.map((step, idx) => (
                <div
                  key={step.number}
                  className="grid gap-2 rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface-alt)] p-3 sm:grid-cols-12"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--theme-accent)] font-mono text-sm font-bold text-[var(--theme-accent-text)] sm:col-span-1">
                    {step.number}
                  </span>
                  <input
                    type="text"
                    value={step.title}
                    onChange={(e) => {
                      const next = [...settings.instructions];
                      next[idx] = {...next[idx], title: e.target.value};
                      setSettings({...settings, instructions: next});
                    }}
                    className="min-h-[38px] rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-3 text-sm font-semibold sm:col-span-4"
                  />
                  <input
                    type="text"
                    value={step.description}
                    onChange={(e) => {
                      const next = [...settings.instructions];
                      next[idx] = {...next[idx], description: e.target.value};
                      setSettings({...settings, instructions: next});
                    }}
                    className="min-h-[38px] rounded-lg border border-[var(--theme-hairline)] bg-[var(--theme-surface)] px-3 text-sm sm:col-span-7"
                  />
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void handleSaveSettings()}
              disabled={saving}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[var(--theme-accent)] px-6 text-sm font-semibold text-[var(--theme-accent-text)] disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span>Save Instructions</span>
            </button>
          </section>
        )}
      </main>

      {/* QR Popup */}
      {qrModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setQrModal(null)}
        >
          <div
            className="flex w-full max-w-xs flex-col items-center gap-3 rounded-2xl bg-[var(--theme-surface)] p-5 text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex w-full items-center justify-between">
              <h3 className="truncate font-display text-lg font-semibold">
                {qrModal.session.eventTitle}
              </h3>
              <button type="button" onClick={() => setQrModal(null)} aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="rounded-xl border border-[var(--theme-hairline)] bg-white p-2.5">
              <img src={qrModal.dataUrl} alt="Session QR code" className="h-52 w-52 object-contain" />
            </div>
            <p className="font-mono text-[11px] text-[var(--theme-ink-muted)]">
              {qrModal.session.id}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
