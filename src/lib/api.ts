import {
  DEFAULT_SETTINGS,
  DEFAULT_THEME,
  type BoothSession,
  type BoothSettings,
  type BoothTheme,
  type BorderColorId,
  type FaceFilterId,
  type FilterId,
  type FontSizeScale,
  type LayoutId,
  type ThemeFontDisplay,
} from '../shared/types.ts';
import {getOrCreateDeviceId} from './deviceIdentity.ts';
import {
  loadSessionFromFirestore,
  loadSettingsFromFirestore,
  saveSettingsToFirestore,
} from './firebaseSessions.ts';
import {deleteLocalSessionMedia, saveLocalMedia} from './localMediaStore.ts';
import {
  buildSessionShareUrl,
  createClientSessionId,
  generateQrDataUrl,
} from './qr.ts';

export interface ApiError extends Error {
  status?: number;
}

const LOCAL_SETTINGS_KEY = 'sammys-booth-settings-v1';

// Automatically detects static hosts (like Vercel) where Express /api/* routes are absent.
let serverApiAvailable: boolean | null = null;

function isJsonResponse(res: Response): boolean {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  return ct.includes('application/json');
}

function readCachedSettings(): BoothSettings {
  try {
    const raw = localStorage.getItem(LOCAL_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<BoothSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      theme: parsed.theme ? {...DEFAULT_THEME, ...parsed.theme} : DEFAULT_THEME,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function writeCachedSettings(settings: BoothSettings): void {
  try {
    localStorage.setItem(LOCAL_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      data && typeof data.error === 'string'
        ? data.error
        : `Request failed (${res.status})`;
    const err: ApiError = new Error(message);
    err.status = res.status;
    throw err;
  }
  return data as T;
}

async function tryServerFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response | null> {
  if (serverApiAvailable === false) {
    return null;
  }
  try {
    const res = await fetch(input, init);
    if (!isJsonResponse(res) && (res.status === 404 || res.status === 405)) {
      serverApiAvailable = false;
      return null;
    }
    if (res.ok && isJsonResponse(res)) {
      serverApiAvailable = true;
    }
    return res;
  } catch {
    return null;
  }
}

export async function fetchBoothSettings(): Promise<BoothSettings> {
  const res = await tryServerFetch('/api/settings', {cache: 'no-store'});
  if (res && res.ok && isJsonResponse(res)) {
    const serverSettings = await parseJson<BoothSettings>(res);
    writeCachedSettings(serverSettings);
    return serverSettings;
  }

  // Vercel / static deployment fallback: Firebase Firestore -> localStorage -> defaults
  const firestoreSettings = await loadSettingsFromFirestore();
  if (firestoreSettings) {
    const merged: BoothSettings = {
      ...DEFAULT_SETTINGS,
      ...firestoreSettings,
      theme: firestoreSettings.theme
        ? {...DEFAULT_THEME, ...firestoreSettings.theme}
        : DEFAULT_THEME,
    };
    writeCachedSettings(merged);
    return merged;
  }

  return readCachedSettings();
}

export async function createBoothSession(
  layoutId: LayoutId,
  options?: {
    deviceId?: string;
    eventTitle?: string;
    layoutFooterText?: string;
    isGuest?: boolean;
    ownerUid?: string;
    ownerEmail?: string;
  }
): Promise<BoothSession> {
  const deviceId = options?.deviceId || getOrCreateDeviceId();
  const res = await tryServerFetch('/api/sessions', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({layoutId, deviceId}),
  });
  if (res && res.ok && isJsonResponse(res)) {
    const serverSession = await parseJson<BoothSession>(res);
    return {
      ...serverSession,
      deviceId,
      isGuest: options?.isGuest ?? true,
      ownerUid: options?.ownerUid || '',
      ownerEmail: options?.ownerEmail || '',
      eventTitle: options?.eventTitle || serverSession.eventTitle,
      layoutFooterText: options?.layoutFooterText ?? serverSession.layoutFooterText,
      shareUrl: buildSessionShareUrl(serverSession.id, deviceId),
    };
  }

  // Client-side session creation for Vercel static / offline deployments
  const id = createClientSessionId();
  const settings = readCachedSettings();
  const shareUrl = buildSessionShareUrl(id, deviceId);
  const qrDataUrl = await generateQrDataUrl(shareUrl);
  return {
    id,
    deviceId,
    isGuest: options?.isGuest ?? true,
    ownerUid: options?.ownerUid || '',
    ownerEmail: options?.ownerEmail || '',
    createdAt: new Date().toISOString(),
    layoutId,
    filterId: 'original',
    faceFilterId: 'none',
    borderColorId: settings.theme?.defaultBorderColor || 'white',
    selectedIndices: [],
    eventTitle: options?.eventTitle || settings.eventTitle,
    layoutFooterText: options?.layoutFooterText ?? settings.layoutFooterText,
    finalPhoto: null,
    photos: [],
    videos: [],
    shareUrl,
    qrDataUrl,
  };
}

export async function uploadSessionMedia(params: {
  sessionId: string;
  deviceId?: string;
  kind: 'photo' | 'video' | 'final' | 'final-video';
  blob: Blob;
  filename: string;
  index?: number;
  durationMs?: number;
}): Promise<{ok: boolean; filename: string; url: string; downloadUrl?: string; localOnly?: boolean}> {
  const deviceId = params.deviceId || getOrCreateDeviceId();
  // Always keep a fast local copy in IndexedDB for instant same-device preview & offline gallery
  void saveLocalMedia({
    sessionId: params.sessionId,
    deviceId,
    kind: params.kind,
    index: params.index,
    filename: params.filename,
    blob: params.blob,
    durationMs: params.durationMs,
  });

  if (serverApiAvailable === false) {
    return {
      ok: true,
      filename: params.filename,
      url: '',
      downloadUrl: '',
      localOnly: true,
    };
  }

  const form = new FormData();
  form.append('kind', params.kind);
  if (typeof params.index === 'number') {
    form.append('index', String(params.index));
  }
  if (typeof params.durationMs === 'number') {
    form.append('durationMs', String(params.durationMs));
  }
  form.append('file', params.blob, params.filename);

  const res = await tryServerFetch(
    `/api/sessions/${encodeURIComponent(params.sessionId)}/media`,
    {
      method: 'POST',
      body: form,
    }
  );
  if (res && res.ok && isJsonResponse(res)) {
    return parseJson(res);
  }

  // Graceful fallback when running on Vercel without an Express server
  return {
    ok: true,
    filename: params.filename,
    url: '',
    downloadUrl: '',
    localOnly: true,
  };
}

export async function finalizeBoothSession(params: {
  sessionId: string;
  deviceId?: string;
  layoutId: LayoutId;
  filterId: FilterId;
  faceFilterId?: FaceFilterId;
  borderColorId: BorderColorId;
  stripFont?: ThemeFontDisplay;
  stripFontSize?: FontSizeScale;
  stripBold?: boolean;
  stripItalic?: boolean;
  stripUnderline?: boolean;
  selectedIndices: number[];
  eventTitle?: string;
  layoutFooterText?: string;
  isGuest?: boolean;
  ownerUid?: string;
  ownerEmail?: string;
}): Promise<BoothSession> {
  const deviceId = params.deviceId || getOrCreateDeviceId();
  const res = await tryServerFetch(
    `/api/sessions/${encodeURIComponent(params.sessionId)}/finalize`,
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        layoutId: params.layoutId,
        filterId: params.filterId,
        faceFilterId: params.faceFilterId || 'none',
        borderColorId: params.borderColorId,
        selectedIndices: params.selectedIndices,
      }),
    }
  );
  if (res && res.ok && isJsonResponse(res)) {
    const finalized = await parseJson<BoothSession>(res);
    const shareUrl = buildSessionShareUrl(finalized.id, deviceId);
    const qrDataUrl = await generateQrDataUrl(shareUrl);
    return {
      ...finalized,
      deviceId,
      faceFilterId: params.faceFilterId || 'none',
      stripFont: params.stripFont,
      stripFontSize: params.stripFontSize,
      stripBold: params.stripBold,
      stripItalic: params.stripItalic,
      stripUnderline: params.stripUnderline,
      eventTitle: params.eventTitle || finalized.eventTitle,
      layoutFooterText: params.layoutFooterText ?? finalized.layoutFooterText,
      isGuest: params.isGuest ?? true,
      ownerUid: params.ownerUid || '',
      ownerEmail: params.ownerEmail || '',
      shareUrl,
      qrDataUrl,
    };
  }

  // Client-side finalization + QR code generation for Vercel static / offline deployments
  const settings = readCachedSettings();
  const shareUrl = buildSessionShareUrl(params.sessionId, deviceId);
  const qrDataUrl = await generateQrDataUrl(shareUrl);
  return {
    id: params.sessionId,
    deviceId,
    isGuest: params.isGuest ?? true,
    ownerUid: params.ownerUid || '',
    ownerEmail: params.ownerEmail || '',
    createdAt: new Date().toISOString(),
    layoutId: params.layoutId,
    filterId: params.filterId,
    faceFilterId: params.faceFilterId || 'none',
    borderColorId: params.borderColorId,
    stripFont: params.stripFont,
    stripFontSize: params.stripFontSize,
    stripBold: params.stripBold,
    stripItalic: params.stripItalic,
    stripUnderline: params.stripUnderline,
    selectedIndices: params.selectedIndices,
    eventTitle: params.eventTitle || settings.eventTitle,
    layoutFooterText: params.layoutFooterText ?? settings.layoutFooterText,
    finalPhoto: {
      filename: 'final.png',
      mimeType: 'image/png',
      size: 0,
    },
    photos: [],
    videos: [],
    shareUrl,
    qrDataUrl,
  };
}

export async function fetchBoothSession(
  sessionId: string,
  hintDeviceId?: string
): Promise<BoothSession> {
  // Always prefer Firestore/IndexedDB first when a device folder hint exists or when offline
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const offline = await loadSessionFromFirestore(sessionId, hintDeviceId);
    if (offline) return offline;
  }

  const res = await tryServerFetch(`/api/sessions/${encodeURIComponent(sessionId)}`, {
    cache: 'no-store',
  });
  if (res && res.ok && isJsonResponse(res)) {
    const serverSession = await parseJson<BoothSession>(res);
    // Also merge any newer Firestore MP4 conversion or metadata if available
    const remote = await loadSessionFromFirestore(sessionId, hintDeviceId).catch(() => null);
    if (remote?.finalVideo && remote.finalVideo.mimeType.includes('mp4')) {
      return {...serverSession, ...remote, finalPhoto: remote.finalPhoto || serverSession.finalPhoto};
    }
    return serverSession;
  }

  // Load cross-device media from Firestore + same-device IndexedDB fallback
  const hydrated = await loadSessionFromFirestore(sessionId, hintDeviceId);
  if (hydrated) {
    return hydrated;
  }

  throw new Error('This download link could not be found or has expired.');
}

export async function saveAdminSettings(
  settings: Partial<BoothSettings>
): Promise<BoothSettings> {
  const current = readCachedSettings();
  const merged: BoothSettings = {
    ...current,
    ...settings,
    theme: settings.theme ? {...current.theme, ...settings.theme} : current.theme,
    updatedAt: new Date().toISOString(),
  };

  let finalSettings = merged;
  const res = await tryServerFetch('/api/admin/settings', {
    method: 'PUT',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(settings),
  });
  if (res && res.ok && isJsonResponse(res)) {
    finalSettings = await parseJson<BoothSettings>(res);
  }

  writeCachedSettings(finalSettings);
  await saveSettingsToFirestore(finalSettings);
  return finalSettings;
}

export async function resetAdminSettings(): Promise<BoothSettings> {
  let reset: BoothSettings = {
    ...DEFAULT_SETTINGS,
    instructions: DEFAULT_SETTINGS.instructions.map((s) => ({...s})),
    enabledLayouts: [...DEFAULT_SETTINGS.enabledLayouts],
    theme: {...DEFAULT_THEME},
    updatedAt: new Date().toISOString(),
  };

  const res = await tryServerFetch('/api/admin/reset', {
    method: 'POST',
  });
  if (res && res.ok && isJsonResponse(res)) {
    reset = await parseJson<BoothSettings>(res);
  }

  writeCachedSettings(reset);
  await saveSettingsToFirestore(reset);
  return reset;
}

export async function generateAdminTheme(prompt: string): Promise<BoothTheme> {
  let res: Response;
  try {
    res = await fetch('/api/admin/generate-theme', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({prompt}),
    });
  } catch {
    throw new Error(
      'Could not reach the theme generator right now. Please try again or pick a ready-made theme above.'
    );
  }

  if (!isJsonResponse(res)) {
    throw new Error(
      'AI theme endpoint is not active on this host yet. Redeploy to Vercel with GEMINI_API_KEY set, or pick a ready-made theme above.'
    );
  }

  const data = await parseJson<{theme: BoothTheme}>(res);
  return data.theme;
}

export async function fetchAdminSessions(): Promise<BoothSession[]> {
  const res = await tryServerFetch('/api/admin/sessions', {cache: 'no-store'});
  if (res && res.ok && isJsonResponse(res)) {
    const data = await parseJson<{sessions: BoothSession[]}>(res);
    return data.sessions;
  }
  return [];
}

export async function deleteAdminSession(sessionId: string): Promise<void> {
  void deleteLocalSessionMedia(sessionId);
  const res = await tryServerFetch(
    `/api/admin/sessions/${encodeURIComponent(sessionId)}`,
    {
      method: 'DELETE',
    }
  );
  if (res && !res.ok && res.status !== 404 && isJsonResponse(res)) {
    await parseJson(res);
  }
}
