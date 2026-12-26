export interface R2UploadResult {
  ok: true;
  url: string;
  downloadUrl: string;
  filename: string;
  mimeType: string;
  size: number;
  durationMs?: number;
}

let cachedR2Status: boolean | null = null;

function isJsonResponse(res: Response): boolean {
  return (res.headers.get('content-type') || '').toLowerCase().includes('application/json');
}

function isSafeHttpUrl(val: unknown): val is string {
  if (typeof val !== 'string' || !val) return false;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Checks once per browser session whether server-side Cloudflare R2 credentials are configured.
 * Returns false gracefully when running offline, on a static host, or before R2 env vars are set.
 */
export async function checkR2Configured(): Promise<boolean> {
  if (cachedR2Status !== null) {
    return cachedR2Status;
  }
  try {
    const res = await fetch('/api/r2/status', {cache: 'no-store'});
    if (!res.ok || !isJsonResponse(res)) {
      cachedR2Status = false;
      return false;
    }
    const data = (await res.json()) as {configured?: unknown};
    cachedR2Status = data.configured === true;
    return cachedR2Status;
  } catch {
    cachedR2Status = false;
    return false;
  }
}

async function tryPresignedUpload(params: {
  deviceId: string;
  sessionId: string;
  kind: 'photo' | 'video' | 'final' | 'final-video';
  blob: Blob;
  index?: number;
  durationMs?: number;
  contentType: string;
}): Promise<R2UploadResult | null> {
  try {
    const presignRes = await fetch('/api/r2/presign', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        deviceId: params.deviceId,
        sessionId: params.sessionId,
        kind: params.kind,
        index: params.index,
        contentType: params.contentType,
        size: params.blob.size,
        durationMs: params.durationMs,
      }),
    });
    if (!presignRes.ok || !isJsonResponse(presignRes)) {
      if (presignRes.status === 503) cachedR2Status = false;
      return null;
    }

    const presignData = (await presignRes.json()) as {
      ok?: boolean;
      uploadUrl?: string;
      url?: string;
      downloadUrl?: string;
      filename?: string;
      mimeType?: string;
      size?: number;
      durationMs?: number;
    };

    if (
      !presignData.ok ||
      !isSafeHttpUrl(presignData.uploadUrl) ||
      !isSafeHttpUrl(presignData.url)
    ) {
      return null;
    }

    const putRes = await fetch(presignData.uploadUrl, {
      method: 'PUT',
      headers: {'Content-Type': params.contentType},
      body: params.blob,
    });
    if (!putRes.ok) {
      return null;
    }

    return {
      ok: true,
      url: presignData.url,
      downloadUrl: isSafeHttpUrl(presignData.downloadUrl) ? presignData.downloadUrl : presignData.url,
      filename: presignData.filename || params.kind,
      mimeType: presignData.mimeType || params.contentType,
      size: typeof presignData.size === 'number' ? presignData.size : params.blob.size,
      durationMs: presignData.durationMs,
    };
  } catch {
    return null;
  }
}

/**
 * Uploads a full-quality untouched photo or video blob to Cloudflare R2 via server-side credentials.
 * Uses multipart /api/r2/upload first (works without R2 CORS setup on Express/Cloud Run),
 * and falls back to presigned PUT /api/r2/presign if the server rejects the body size (e.g. 4.5 MB serverless cap).
 * Returns null cleanly when R2 is not configured yet so the app falls back to Firestore/IndexedDB.
 */
export async function uploadMediaToR2(params: {
  deviceId: string;
  sessionId: string;
  kind: 'photo' | 'video' | 'final' | 'final-video';
  blob: Blob;
  filename: string;
  index?: number;
  durationMs?: number;
}): Promise<R2UploadResult | null> {
  if (!params.blob || params.blob.size === 0) return null;
  const configured = await checkR2Configured();
  if (!configured) return null;

  const isImage = params.kind === 'photo' || params.kind === 'final';
  const rawMime = (params.blob.type || '').split(';')[0].trim().toLowerCase();
  const contentType = rawMime
    ? rawMime
    : isImage
      ? params.filename.toLowerCase().endsWith('.png')
        ? 'image/png'
        : params.filename.toLowerCase().endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg'
      : params.filename.toLowerCase().endsWith('.webm')
        ? 'video/webm'
        : params.filename.toLowerCase().endsWith('.mov')
          ? 'video/quicktime'
          : 'video/mp4';

  // Prefer direct presigned upload on large files (> 4 MB) if running on serverless,
  // otherwise send through /api/r2/upload first (no R2 CORS needed for Express!).
  try {
    const form = new FormData();
    form.append('deviceId', params.deviceId);
    form.append('sessionId', params.sessionId);
    form.append('kind', params.kind);
    if (typeof params.index === 'number') {
      form.append('index', String(params.index));
    }
    if (typeof params.durationMs === 'number') {
      form.append('durationMs', String(params.durationMs));
    }
    const typedBlob = rawMime ? params.blob : new Blob([params.blob], {type: contentType});
    form.append('file', typedBlob, params.filename);

    const res = await fetch('/api/r2/upload', {
      method: 'POST',
      body: form,
    });

    if (res.ok && isJsonResponse(res)) {
      const data = (await res.json()) as Partial<R2UploadResult>;
      if (data.ok && isSafeHttpUrl(data.url)) {
        return {
          ok: true,
          url: data.url,
          downloadUrl: isSafeHttpUrl(data.downloadUrl) ? data.downloadUrl : data.url,
          filename: data.filename || params.filename,
          mimeType: data.mimeType || contentType,
          size: typeof data.size === 'number' ? data.size : params.blob.size,
          durationMs: data.durationMs,
        };
      }
      return null;
    }

    if (res.status === 503) {
      cachedR2Status = false;
      return null;
    }

    // Serverless hosts like Vercel reject bodies >4.5 MB (413) or omit /api/r2/upload (404/405).
    if (res.status === 413 || res.status === 404 || res.status === 405) {
      return await tryPresignedUpload({
        deviceId: params.deviceId,
        sessionId: params.sessionId,
        kind: params.kind,
        blob: params.blob,
        index: params.index,
        durationMs: params.durationMs,
        contentType,
      });
    }

    return null;
  } catch {
    return await tryPresignedUpload({
      deviceId: params.deviceId,
      sessionId: params.sessionId,
      kind: params.kind,
      blob: params.blob,
      index: params.index,
      durationMs: params.durationMs,
      contentType,
    });
  }
}

export interface R2AdminBucketUsage {
  totalBytes: number;
  totalObjects: number;
  totalSessions: number;
  photoCount: number;
  videoCount: number;
  listOpsUsed: number;
  readOpsUsed: number;
  listedAt: string;
}

export interface R2AdminSessionRecord {
  id: string;
  deviceId: string;
  partial?: boolean;
  deviceLabel?: string;
  ownerUid?: string;
  ownerEmail?: string;
  isGuest?: boolean;
  expiresAt?: string | null;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  eventTitle: string;
  layoutFooterText: string;
  layoutId: string;
  filterId: string;
  faceFilterId?: string;
  borderColorId: string;
  stripFont?: string;
  stripFontSize?: string;
  stripBold?: boolean;
  stripItalic?: boolean;
  stripUnderline?: boolean;
  selectedIndices: number[];
  photoCount: number;
  videoCount: number;
  shareUrl?: string;
  finalPhotoUrl?: string;
  finalPhotoDownloadUrl?: string;
  finalVideoUrl?: string;
  finalVideoDownloadUrl?: string;
  finalVideoMimeType?: string;
  finalVideoSize?: number;
  finalVideoDurationMs?: number;
}

export interface R2AdminListResponse {
  configured: boolean;
  sessions: R2AdminSessionRecord[];
  devices: Array<{deviceId: string; label: string; sessionCount: number; lastSeenAt: string}>;
  usage: R2AdminBucketUsage;
}

/**
 * Saves a lightweight session meta.json index file directly in R2 so Admin can list sessions
 * with 0 Firestore reads. No-ops cleanly if R2 is not configured yet.
 */
export async function saveSessionMetaToR2(meta: R2AdminSessionRecord): Promise<boolean> {
  const configured = await checkR2Configured();
  if (!configured) return false;
  try {
    const res = await fetch('/api/r2/meta', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(meta),
    });
    if (res.status === 503) {
      cachedR2Status = false;
      return false;
    }
    return res.ok && isJsonResponse(res);
  } catch {
    return false;
  }
}

/**
 * Admin-only: Fetches the complete session list & exact R2 bucket storage total directly from R2
 * using a verified Firebase Admin ID token (0 Firestore reads, zero video downloads).
 */
export async function fetchAdminSessionsFromR2(
  idToken: string,
  options?: {forceRefresh?: boolean}
): Promise<R2AdminListResponse | null> {
  if (!idToken) return null;
  const configured = await checkR2Configured();
  if (!configured) return null;

  try {
    const url = options?.forceRefresh
      ? '/api/r2/admin/sessions?refresh=1'
      : '/api/r2/admin/sessions';
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    if (res.status === 503) {
      cachedR2Status = false;
      return null;
    }
    if (!res.ok || !isJsonResponse(res)) {
      return null;
    }
    const data = (await res.json()) as Partial<R2AdminListResponse>;
    if (!data.configured || !Array.isArray(data.sessions) || !data.usage) {
      return null;
    }
    return {
      configured: true,
      sessions: data.sessions,
      devices: Array.isArray(data.devices) ? data.devices : [],
      usage: data.usage,
    };
  } catch {
    return null;
  }
}

/**
 * Admin-only: Permanently deletes all objects inside a session's R2 folder.
 */
export async function deleteAdminSessionFromR2(
  idToken: string,
  deviceId: string,
  sessionId: string
): Promise<{ok: boolean; deletedCount?: number; error?: string}> {
  if (!idToken) return {ok: false, error: 'Missing admin sign-in token.'};
  try {
    const params = new URLSearchParams({deviceId, sessionId});
    const res = await fetch(`/api/r2/admin/session?${params.toString()}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    if (!res.ok) {
      const data = isJsonResponse(res) ? ((await res.json()) as {error?: string}) : null;
      return {ok: false, error: data?.error || 'Could not delete session from Cloudflare R2.'};
    }
    const data = isJsonResponse(res)
      ? ((await res.json()) as {ok?: boolean; deletedCount?: number})
      : {ok: true};
    return {ok: true, deletedCount: data.deletedCount};
  } catch {
    return {ok: false, error: 'Network error while deleting from Cloudflare R2.'};
  }
}
