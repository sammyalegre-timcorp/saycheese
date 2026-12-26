import {GetObjectCommand, PutObjectCommand, S3Client} from '@aws-sdk/client-s3';

interface ServerlessReq {
  method?: string;
  body?: unknown;
}

interface ServerlessRes {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => {
    json: (body: unknown) => void;
    end: () => void;
  };
}

const VALID_ID = /^[a-zA-Z0-9_-]{8,48}$/;
const VALID_ACCOUNT_ID = /^[a-zA-Z0-9]{16,64}$/;
const VALID_BUCKET_NAME = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const VALID_LAYOUTS = new Set(['strip-3', 'strip-4', 'grid-4', 'grid-6']);
const VALID_FILTERS = new Set(['original', 'vibrant', 'bw', 'noir', 'sepia', 'vintage', 'warm', 'cool', 'pastel']);
const VALID_FACE_FILTERS = new Set(['none', 'smooth', 'blemish', 'contour', 'glow', 'rosy']);
const VALID_BORDERS = new Set(['black', 'white', 'pink', 'red', 'blue', 'purple', 'yellow', 'green', 'brown', 'gray']);
const VALID_VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : fallback;
}

function normalizePublicUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

function safeUrl(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 512) return '';
  if (trimmed.startsWith('/api/sessions/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? trimmed : '';
  } catch {
    return '';
  }
}

export default async function handler(req: ServerlessReq, res: ServerlessRes) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'POST, OPTIONS');
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    res.status(405).json({error: 'Method not allowed.'});
    return;
  }

  const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = (process.env.R2_BUCKET_NAME || '').trim();
  const publicBaseUrl = normalizePublicUrl(process.env.R2_PUBLIC_URL || '');

  if (
    !accountId ||
    !VALID_ACCOUNT_ID.test(accountId) ||
    !accessKeyId ||
    !secretAccessKey ||
    !bucketName ||
    !VALID_BUCKET_NAME.test(bucketName) ||
    !publicBaseUrl
  ) {
    res.status(503).json({ok: false, configured: false, error: 'Cloudflare R2 storage is not configured yet.'});
    return;
  }

  let obj: Record<string, unknown> = {};
  if (typeof req.body === 'string') {
    try {
      obj = JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      res.status(400).json({error: 'Invalid JSON request body.'});
      return;
    }
  } else if (req.body && typeof req.body === 'object') {
    obj = req.body as Record<string, unknown>;
  }

  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const deviceId = typeof obj.deviceId === 'string' ? obj.deviceId.trim() : '';
  if (!VALID_ID.test(id) || !VALID_ID.test(deviceId)) {
    res.status(400).json({error: 'Invalid session or device ID.'});
    return;
  }

  const rawVideoMime = typeof obj.finalVideoMimeType === 'string'
    ? obj.finalVideoMimeType.split(';')[0].trim().toLowerCase()
    : '';
  const finalVideoMimeType = VALID_VIDEO_MIMES.has(rawVideoMime) ? rawVideoMime : '';

  const incoming: Record<string, unknown> = {
    id,
    deviceId,
    deviceLabel: clampStr(obj.deviceLabel, 64, ''),
    ownerUid: clampStr(obj.ownerUid, 128, ''),
    ownerEmail: clampStr(obj.ownerEmail, 160, ''),
    isGuest: obj.isGuest === true,
    expiresAt: obj.expiresAt ? clampStr(obj.expiresAt, 64, '') : null,
    deletedAt: obj.deletedAt ? clampStr(obj.deletedAt, 64, '') : null,
    createdAt:
      typeof obj.createdAt === 'string' && !Number.isNaN(Date.parse(obj.createdAt))
        ? obj.createdAt
        : new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    eventTitle: clampStr(obj.eventTitle, 80, 'Event Photo Booth') || 'Event Photo Booth',
    layoutFooterText: clampStr(obj.layoutFooterText, 240, ''),
    layoutId: typeof obj.layoutId === 'string' && VALID_LAYOUTS.has(obj.layoutId) ? obj.layoutId : 'strip-4',
    filterId: typeof obj.filterId === 'string' && VALID_FILTERS.has(obj.filterId) ? obj.filterId : 'original',
    faceFilterId:
      typeof obj.faceFilterId === 'string' && VALID_FACE_FILTERS.has(obj.faceFilterId)
        ? obj.faceFilterId
        : 'none',
    borderColorId:
      typeof obj.borderColorId === 'string' && VALID_BORDERS.has(obj.borderColorId)
        ? obj.borderColorId
        : 'white',
    selectedIndices: Array.isArray(obj.selectedIndices)
      ? obj.selectedIndices.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0 && n <= 8).slice(0, 6)
      : [],
    photoCount: Math.min(9, Math.max(0, Math.round(Number(obj.photoCount) || 0))),
    videoCount: Math.min(9, Math.max(0, Math.round(Number(obj.videoCount) || 0))),
    shareUrl: safeUrl(obj.shareUrl),
    finalPhotoUrl: safeUrl(obj.finalPhotoUrl),
    finalPhotoDownloadUrl: safeUrl(obj.finalPhotoDownloadUrl),
    finalVideoUrl: safeUrl(obj.finalVideoUrl),
    finalVideoDownloadUrl: safeUrl(obj.finalVideoDownloadUrl),
    ...(finalVideoMimeType ? {finalVideoMimeType} : {}),
    ...(Number.isFinite(Number(obj.finalVideoSize)) && Number(obj.finalVideoSize) >= 0
      ? {finalVideoSize: Math.min(104_857_600, Math.round(Number(obj.finalVideoSize)))}
      : {}),
    ...(Number.isFinite(Number(obj.finalVideoDurationMs)) && Number(obj.finalVideoDurationMs) >= 0
      ? {finalVideoDurationMs: Math.min(60_000, Math.round(Number(obj.finalVideoDurationMs)))}
      : {}),
  };

  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {accessKeyId, secretAccessKey},
  });
  const key = `devices/${deviceId}/${id}/meta.json`;

  try {
    const existing = await client
      .send(new GetObjectCommand({Bucket: bucketName, Key: key}))
      .then(async (r) => {
        const txt = await r.Body?.transformToString('utf8');
        return txt ? (JSON.parse(txt) as Record<string, unknown>) : null;
      })
      .catch(() => null);

    const isPartial = obj.partial === true;
    const merged = isPartial
      ? {
          ...(existing || {}),
          id,
          deviceId,
          createdAt: existing?.createdAt || incoming.createdAt,
          updatedAt: new Date().toISOString(),
          eventTitle: existing?.eventTitle || incoming.eventTitle,
          layoutFooterText: existing?.layoutFooterText ?? incoming.layoutFooterText,
          layoutId: existing?.layoutId || incoming.layoutId,
          filterId: existing?.filterId || incoming.filterId,
          faceFilterId: existing?.faceFilterId || incoming.faceFilterId,
          borderColorId: existing?.borderColorId || incoming.borderColorId,
          selectedIndices:
            Array.isArray(existing?.selectedIndices) && existing!.selectedIndices.length > 0
              ? existing!.selectedIndices
              : incoming.selectedIndices,
          photoCount: typeof existing?.photoCount === 'number' ? existing.photoCount : incoming.photoCount,
          videoCount: typeof existing?.videoCount === 'number' ? existing.videoCount : incoming.videoCount,
          ...('deletedAt' in obj ? {deletedAt: incoming.deletedAt} : {}),
          ...('expiresAt' in obj ? {expiresAt: incoming.expiresAt} : {}),
          finalPhotoUrl: incoming.finalPhotoUrl || existing?.finalPhotoUrl || '',
          finalPhotoDownloadUrl: incoming.finalPhotoDownloadUrl || existing?.finalPhotoDownloadUrl || '',
          finalVideoUrl: incoming.finalVideoUrl || existing?.finalVideoUrl || '',
          finalVideoDownloadUrl: incoming.finalVideoDownloadUrl || existing?.finalVideoDownloadUrl || '',
          finalVideoMimeType: incoming.finalVideoMimeType || existing?.finalVideoMimeType,
          finalVideoSize: incoming.finalVideoSize || existing?.finalVideoSize,
          finalVideoDurationMs: incoming.finalVideoDurationMs || existing?.finalVideoDurationMs,
        }
      : {
          ...(existing || {}),
          ...incoming,
          createdAt: existing?.createdAt || incoming.createdAt,
          deviceLabel: incoming.deviceLabel || existing?.deviceLabel || '',
          finalPhotoUrl: incoming.finalPhotoUrl || existing?.finalPhotoUrl || '',
          finalPhotoDownloadUrl: incoming.finalPhotoDownloadUrl || existing?.finalPhotoDownloadUrl || '',
          finalVideoUrl: incoming.finalVideoUrl || existing?.finalVideoUrl || '',
          finalVideoDownloadUrl: incoming.finalVideoDownloadUrl || existing?.finalVideoDownloadUrl || '',
          finalVideoMimeType: incoming.finalVideoMimeType || existing?.finalVideoMimeType,
          finalVideoSize: incoming.finalVideoSize || existing?.finalVideoSize,
          finalVideoDurationMs: incoming.finalVideoDurationMs || existing?.finalVideoDurationMs,
          updatedAt: new Date().toISOString(),
        };

    await client.send(
      new PutObjectCommand({
        Bucket: bucketName,
        Key: key,
        Body: JSON.stringify(merged),
        ContentType: 'application/json',
        CacheControl: 'no-store',
      })
    );
    res.status(200).json({ok: true, metaUrl: `${publicBaseUrl}/${key}`});
  } catch (err) {
    console.error('Vercel R2 meta error:', err);
    res.status(500).json({error: 'Could not save session index to Cloudflare R2.'});
  }
}
