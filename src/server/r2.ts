import {PutObjectCommand, S3Client} from '@aws-sdk/client-s3';
import {getSignedUrl} from '@aws-sdk/s3-request-presigner';

export const R2_MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

const VALID_ID = /^[a-zA-Z0-9_-]{8,48}$/;
const VALID_ACCOUNT_ID = /^[a-zA-Z0-9]{16,64}$/;
const VALID_BUCKET_NAME = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

const ALLOWED_IMAGE_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const ALLOWED_VIDEO_MIME: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
};

export type R2MediaKind = 'photo' | 'video' | 'final' | 'final-video';

const VALID_KINDS = new Set<R2MediaKind>(['photo', 'video', 'final', 'final-video']);

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  publicBaseUrl: string;
}

let cachedClient: {signature: string; client: S3Client} | null = null;

export function normalizeR2PublicUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

export function getR2Config(): R2Config | null {
  const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = (process.env.R2_BUCKET_NAME || '').trim();
  const publicBaseUrl = normalizeR2PublicUrl(process.env.R2_PUBLIC_URL || '');

  if (
    !accountId ||
    !VALID_ACCOUNT_ID.test(accountId) ||
    !accessKeyId ||
    !secretAccessKey ||
    !bucketName ||
    !VALID_BUCKET_NAME.test(bucketName) ||
    !publicBaseUrl
  ) {
    return null;
  }

  return {accountId, accessKeyId, secretAccessKey, bucketName, publicBaseUrl};
}

export function isR2Configured(): boolean {
  return getR2Config() !== null;
}

function getS3Client(config: R2Config): S3Client {
  const signature = `${config.accountId}:${config.accessKeyId}:${config.bucketName}`;
  if (!cachedClient || cachedClient.signature !== signature) {
    cachedClient = {
      signature,
      client: new S3Client({
        region: 'auto',
        endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
        },
      }),
    };
  }
  return cachedClient.client;
}

export interface ValidatedR2Target {
  deviceId: string;
  sessionId: string;
  kind: R2MediaKind;
  index: number;
  mimeType: string;
  filename: string;
  objectKey: string;
  durationMs?: number;
}

export function validateR2UploadTarget(input: {
  deviceId: unknown;
  sessionId: unknown;
  kind: unknown;
  index?: unknown;
  mimeType: unknown;
  durationMs?: unknown;
}): {ok: true; target: ValidatedR2Target} | {ok: false; error: string} {
  const deviceId = typeof input.deviceId === 'string' ? input.deviceId.trim() : '';
  const sessionId = typeof input.sessionId === 'string' ? input.sessionId.trim() : '';
  const kind = typeof input.kind === 'string' ? input.kind.trim() : '';
  const rawMime = typeof input.mimeType === 'string' ? input.mimeType : '';
  const baseMime = rawMime.split(';')[0].trim().toLowerCase();

  if (!VALID_ID.test(deviceId)) {
    return {ok: false, error: 'Invalid device identifier.'};
  }
  if (!VALID_ID.test(sessionId)) {
    return {ok: false, error: 'Invalid session identifier.'};
  }
  if (!VALID_KINDS.has(kind as R2MediaKind)) {
    return {ok: false, error: 'Invalid media kind.'};
  }

  const typedKind = kind as R2MediaKind;
  const isImageKind = typedKind === 'photo' || typedKind === 'final';
  const ext = isImageKind ? ALLOWED_IMAGE_MIME[baseMime] : ALLOWED_VIDEO_MIME[baseMime];
  if (!ext) {
    return {
      ok: false,
      error: isImageKind
        ? 'Unsupported image format. Use JPEG, PNG, or WebP.'
        : 'Unsupported video format. Use MP4, WebM, or MOV.',
    };
  }

  let index = 0;
  if (typedKind === 'photo' || typedKind === 'video') {
    const parsedIndex = Number(input.index);
    if (!Number.isInteger(parsedIndex) || parsedIndex < 0 || parsedIndex > 8) {
      return {ok: false, error: 'Shot index must be an integer between 0 and 8.'};
    }
    index = parsedIndex;
  }

  const filename =
    typedKind === 'final'
      ? `final.${ext}`
      : typedKind === 'final-video'
        ? `final-video.${ext}`
        : `${typedKind}-${index}.${ext}`;

  const objectKey = `devices/${deviceId}/${sessionId}/${filename}`;

  let durationMs: number | undefined;
  if (!isImageKind && input.durationMs !== undefined && input.durationMs !== '') {
    const parsedDuration = Number(input.durationMs);
    if (Number.isFinite(parsedDuration) && parsedDuration >= 0 && parsedDuration <= 60_000) {
      durationMs = Math.round(parsedDuration);
    }
  }

  return {
    ok: true,
    target: {
      deviceId,
      sessionId,
      kind: typedKind,
      index,
      mimeType: baseMime,
      filename,
      objectKey,
      durationMs,
    },
  };
}

export async function putR2Object(params: {
  target: ValidatedR2Target;
  body: Buffer;
}): Promise<{url: string; downloadUrl: string; filename: string; mimeType: string; size: number; durationMs?: number}> {
  const config = getR2Config();
  if (!config) {
    throw new Error('Cloudflare R2 is not configured.');
  }

  const client = getS3Client(config);
  await client.send(
    new PutObjectCommand({
      Bucket: config.bucketName,
      Key: params.target.objectKey,
      Body: params.body,
      ContentType: params.target.mimeType,
      CacheControl: 'public, max-age=31536000, immutable',
    })
  );

  const publicUrl = `${config.publicBaseUrl}/${params.target.objectKey}`;
  return {
    url: publicUrl,
    downloadUrl: publicUrl,
    filename: params.target.filename,
    mimeType: params.target.mimeType,
    size: params.body.length,
    durationMs: params.target.durationMs,
  };
}

export async function createR2PresignedUpload(params: {
  target: ValidatedR2Target;
  size: number;
}): Promise<{
  uploadUrl: string;
  url: string;
  downloadUrl: string;
  filename: string;
  mimeType: string;
  size: number;
  durationMs?: number;
  expiresIn: number;
}> {
  const config = getR2Config();
  if (!config) {
    throw new Error('Cloudflare R2 is not configured.');
  }

  const expiresIn = 300;
  const client = getS3Client(config);
  const command = new PutObjectCommand({
    Bucket: config.bucketName,
    Key: params.target.objectKey,
    ContentType: params.target.mimeType,
    ContentLength: params.size,
    CacheControl: 'public, max-age=31536000, immutable',
  });

  const uploadUrl = await getSignedUrl(client, command, {expiresIn});
  const publicUrl = `${config.publicBaseUrl}/${params.target.objectKey}`;

  return {
    uploadUrl,
    url: publicUrl,
    downloadUrl: publicUrl,
    filename: params.target.filename,
    mimeType: params.target.mimeType,
    size: params.size,
    durationMs: params.target.durationMs,
    expiresIn,
  };
}

export interface R2SessionMeta {
  id: string;
  deviceId: string;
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

const VALID_LAYOUTS = new Set(['strip-3', 'strip-4', 'grid-4', 'grid-6']);
const VALID_FILTERS = new Set(['original', 'vibrant', 'bw', 'noir', 'sepia', 'vintage', 'warm', 'cool', 'pastel']);
const VALID_FACE_FILTERS = new Set(['none', 'smooth', 'blemish', 'contour', 'glow', 'rosy']);
const VALID_BORDERS = new Set(['black', 'white', 'pink', 'red', 'blue', 'purple', 'yellow', 'green', 'brown', 'gray']);
const VALID_VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

function safeUrlOrEmpty(val: unknown): string {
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

export function sanitizeR2SessionMeta(
  input: unknown
): {ok: true; meta: R2SessionMeta; partial?: boolean} | {ok: false; error: string} {
  if (!input || typeof input !== 'object') {
    return {ok: false, error: 'Invalid session metadata payload.'};
  }
  const obj = input as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const deviceId = typeof obj.deviceId === 'string' ? obj.deviceId.trim() : '';
  if (!VALID_ID.test(id) || !VALID_ID.test(deviceId)) {
    return {ok: false, error: 'Invalid session or device ID.'};
  }

  const partial = obj.partial === true;

  const layoutId = typeof obj.layoutId === 'string' && VALID_LAYOUTS.has(obj.layoutId) ? obj.layoutId : 'strip-4';
  const filterId = typeof obj.filterId === 'string' && VALID_FILTERS.has(obj.filterId) ? obj.filterId : 'original';
  const faceFilterId =
    typeof obj.faceFilterId === 'string' && VALID_FACE_FILTERS.has(obj.faceFilterId)
      ? obj.faceFilterId
      : 'none';
  const borderColorId =
    typeof obj.borderColorId === 'string' && VALID_BORDERS.has(obj.borderColorId)
      ? obj.borderColorId
      : 'white';

  const selectedIndices = Array.isArray(obj.selectedIndices)
    ? obj.selectedIndices
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 8)
        .slice(0, 6)
    : [];

  const rawVideoMime = typeof obj.finalVideoMimeType === 'string'
    ? obj.finalVideoMimeType.split(';')[0].trim().toLowerCase()
    : '';
  const finalVideoMimeType = VALID_VIDEO_MIMES.has(rawVideoMime) ? rawVideoMime : '';

  const rawCreatedAt = typeof obj.createdAt === 'string' && !Number.isNaN(Date.parse(obj.createdAt))
    ? obj.createdAt
    : new Date().toISOString();

  if (partial) {
    const patch: R2SessionMeta = {
      id,
      deviceId,
      createdAt: rawCreatedAt,
      updatedAt: new Date().toISOString(),
      eventTitle: clampStr(obj.eventTitle, 80, ''),
      layoutFooterText: clampStr(obj.layoutFooterText, 240, ''),
      layoutId: typeof obj.layoutId === 'string' && VALID_LAYOUTS.has(obj.layoutId) ? obj.layoutId : '',
      filterId: typeof obj.filterId === 'string' && VALID_FILTERS.has(obj.filterId) ? obj.filterId : '',
      borderColorId:
        typeof obj.borderColorId === 'string' && VALID_BORDERS.has(obj.borderColorId)
          ? obj.borderColorId
          : '',
      selectedIndices,
      photoCount: Math.min(9, Math.max(0, Math.round(Number(obj.photoCount) || 0))),
      videoCount: Math.min(9, Math.max(0, Math.round(Number(obj.videoCount) || 0))),
      ...('deletedAt' in obj ? {deletedAt: obj.deletedAt ? clampStr(obj.deletedAt, 64, '') : null} : {}),
      ...('expiresAt' in obj ? {expiresAt: obj.expiresAt ? clampStr(obj.expiresAt, 64, '') : null} : {}),
      ...(obj.finalPhotoUrl !== undefined ? {finalPhotoUrl: safeUrlOrEmpty(obj.finalPhotoUrl)} : {}),
      ...(obj.finalPhotoDownloadUrl !== undefined
        ? {finalPhotoDownloadUrl: safeUrlOrEmpty(obj.finalPhotoDownloadUrl)}
        : {}),
      ...(obj.finalVideoUrl !== undefined ? {finalVideoUrl: safeUrlOrEmpty(obj.finalVideoUrl)} : {}),
      ...(obj.finalVideoDownloadUrl !== undefined
        ? {finalVideoDownloadUrl: safeUrlOrEmpty(obj.finalVideoDownloadUrl)}
        : {}),
      ...(finalVideoMimeType ? {finalVideoMimeType} : {}),
      ...(Number.isFinite(Number(obj.finalVideoSize)) && obj.finalVideoSize !== undefined
        ? {finalVideoSize: Math.min(104_857_600, Math.max(0, Math.round(Number(obj.finalVideoSize))))}
        : {}),
      ...(Number.isFinite(Number(obj.finalVideoDurationMs)) && obj.finalVideoDurationMs !== undefined
        ? {finalVideoDurationMs: Math.min(60_000, Math.max(0, Math.round(Number(obj.finalVideoDurationMs))))}
        : {}),
    };
    return {ok: true, meta: patch, partial: true};
  }

  const meta: R2SessionMeta = {
    id,
    deviceId,
    deviceLabel: clampStr(obj.deviceLabel, 64, ''),
    ownerUid: clampStr(obj.ownerUid, 128, ''),
    ownerEmail: clampStr(obj.ownerEmail, 160, ''),
    isGuest: obj.isGuest === true,
    expiresAt: obj.expiresAt ? clampStr(obj.expiresAt, 64, '') : null,
    deletedAt: obj.deletedAt ? clampStr(obj.deletedAt, 64, '') : null,
    createdAt: rawCreatedAt,
    updatedAt: new Date().toISOString(),
    eventTitle: clampStr(obj.eventTitle, 80, 'Event Photo Booth') || 'Event Photo Booth',
    layoutFooterText: clampStr(obj.layoutFooterText, 240, ''),
    layoutId,
    filterId,
    faceFilterId,
    borderColorId,
    ...(typeof obj.stripFont === 'string' ? {stripFont: clampStr(obj.stripFont, 48)} : {}),
    ...(typeof obj.stripFontSize === 'string' && ['sm', 'md', 'lg', 'xl'].includes(obj.stripFontSize)
      ? {stripFontSize: obj.stripFontSize}
      : {}),
    ...(typeof obj.stripBold === 'boolean' ? {stripBold: obj.stripBold} : {}),
    ...(typeof obj.stripItalic === 'boolean' ? {stripItalic: obj.stripItalic} : {}),
    ...(typeof obj.stripUnderline === 'boolean' ? {stripUnderline: obj.stripUnderline} : {}),
    selectedIndices,
    photoCount: Math.min(9, Math.max(0, Math.round(Number(obj.photoCount) || 0))),
    videoCount: Math.min(9, Math.max(0, Math.round(Number(obj.videoCount) || 0))),
    shareUrl: safeUrlOrEmpty(obj.shareUrl),
    finalPhotoUrl: safeUrlOrEmpty(obj.finalPhotoUrl),
    finalPhotoDownloadUrl: safeUrlOrEmpty(obj.finalPhotoDownloadUrl),
    finalVideoUrl: safeUrlOrEmpty(obj.finalVideoUrl),
    finalVideoDownloadUrl: safeUrlOrEmpty(obj.finalVideoDownloadUrl),
    ...(finalVideoMimeType ? {finalVideoMimeType} : {}),
    ...(Number.isFinite(Number(obj.finalVideoSize)) && Number(obj.finalVideoSize) >= 0
      ? {finalVideoSize: Math.min(104_857_600, Math.round(Number(obj.finalVideoSize)))}
      : {}),
    ...(Number.isFinite(Number(obj.finalVideoDurationMs)) && Number(obj.finalVideoDurationMs) >= 0
      ? {finalVideoDurationMs: Math.min(60_000, Math.round(Number(obj.finalVideoDurationMs)))}
      : {}),
  };

  return {ok: true, meta, partial: false};
}

let cachedAdminIndex: {expiresAt: number; payload: R2AdminIndexPayload} | null = null;

export interface R2AdminIndexPayload {
  sessions: R2SessionMeta[];
  devices: Array<{deviceId: string; label: string; sessionCount: number; lastSeenAt: string}>;
  usage: {
    totalBytes: number;
    totalObjects: number;
    totalSessions: number;
    photoCount: number;
    videoCount: number;
    listOpsUsed: number;
    readOpsUsed: number;
    listedAt: string;
  };
}

export function invalidateR2AdminIndexCache(): void {
  cachedAdminIndex = null;
}

export async function putR2SessionMeta(
  meta: R2SessionMeta,
  options?: {partial?: boolean}
): Promise<string> {
  const config = getR2Config();
  if (!config) {
    throw new Error('Cloudflare R2 is not configured.');
  }
  const client = getS3Client(config);
  const key = `devices/${meta.deviceId}/${meta.id}/meta.json`;
  const {GetObjectCommand} = await import('@aws-sdk/client-s3');
  const existing = await client
    .send(new GetObjectCommand({Bucket: config.bucketName, Key: key}))
    .then(async (r) => {
      const txt = await r.Body?.transformToString('utf8');
      return txt ? (JSON.parse(txt) as Partial<R2SessionMeta>) : null;
    })
    .catch(() => null);

  const merged: R2SessionMeta = options?.partial
    ? {
        id: meta.id,
        deviceId: meta.deviceId,
        deviceLabel: existing?.deviceLabel || meta.deviceLabel || '',
        ownerUid: existing?.ownerUid || '',
        ownerEmail: existing?.ownerEmail || '',
        isGuest: existing?.isGuest ?? true,
        expiresAt: 'expiresAt' in meta ? meta.expiresAt : (existing?.expiresAt ?? null),
        deletedAt: 'deletedAt' in meta ? meta.deletedAt : (existing?.deletedAt ?? null),
        createdAt: existing?.createdAt || meta.createdAt,
        updatedAt: new Date().toISOString(),
        eventTitle: existing?.eventTitle || meta.eventTitle || 'Event Photo Booth',
        layoutFooterText: existing?.layoutFooterText ?? meta.layoutFooterText ?? '',
        layoutId: existing?.layoutId || meta.layoutId || 'strip-4',
        filterId: existing?.filterId || meta.filterId || 'original',
        faceFilterId: existing?.faceFilterId || 'none',
        borderColorId: existing?.borderColorId || meta.borderColorId || 'white',
        stripFont: existing?.stripFont,
        stripFontSize: existing?.stripFontSize,
        stripBold: existing?.stripBold,
        stripItalic: existing?.stripItalic,
        stripUnderline: existing?.stripUnderline,
        selectedIndices:
          Array.isArray(existing?.selectedIndices) && existing!.selectedIndices.length > 0
            ? existing!.selectedIndices
            : meta.selectedIndices,
        photoCount: typeof existing?.photoCount === 'number' ? existing.photoCount : meta.photoCount,
        videoCount: typeof existing?.videoCount === 'number' ? existing.videoCount : meta.videoCount,
        shareUrl: existing?.shareUrl || meta.shareUrl || '',
        finalPhotoUrl: meta.finalPhotoUrl || existing?.finalPhotoUrl || '',
        finalPhotoDownloadUrl: meta.finalPhotoDownloadUrl || existing?.finalPhotoDownloadUrl || '',
        finalVideoUrl: meta.finalVideoUrl || existing?.finalVideoUrl || '',
        finalVideoDownloadUrl: meta.finalVideoDownloadUrl || existing?.finalVideoDownloadUrl || '',
        finalVideoMimeType: meta.finalVideoMimeType || existing?.finalVideoMimeType,
        finalVideoSize: meta.finalVideoSize || existing?.finalVideoSize,
        finalVideoDurationMs: meta.finalVideoDurationMs || existing?.finalVideoDurationMs,
      }
    : {
        ...(existing || {}),
        ...meta,
        createdAt: existing?.createdAt || meta.createdAt,
        deviceLabel: meta.deviceLabel || existing?.deviceLabel || '',
        finalPhotoUrl: meta.finalPhotoUrl || existing?.finalPhotoUrl || '',
        finalPhotoDownloadUrl: meta.finalPhotoDownloadUrl || existing?.finalPhotoDownloadUrl || '',
        finalVideoUrl: meta.finalVideoUrl || existing?.finalVideoUrl || '',
        finalVideoDownloadUrl: meta.finalVideoDownloadUrl || existing?.finalVideoDownloadUrl || '',
        finalVideoMimeType: meta.finalVideoMimeType || existing?.finalVideoMimeType,
        finalVideoSize: meta.finalVideoSize || existing?.finalVideoSize,
        finalVideoDurationMs: meta.finalVideoDurationMs || existing?.finalVideoDurationMs,
        updatedAt: new Date().toISOString(),
      };

  await client.send(
    new PutObjectCommand({
      Bucket: config.bucketName,
      Key: key,
      Body: JSON.stringify(merged),
      ContentType: 'application/json',
      CacheControl: 'no-store',
    })
  );
  invalidateR2AdminIndexCache();
  return `${config.publicBaseUrl}/${key}`;
}

export async function listR2SessionsAndUsage(options?: {forceRefresh?: boolean}): Promise<R2AdminIndexPayload> {
  if (!options?.forceRefresh && cachedAdminIndex && Date.now() < cachedAdminIndex.expiresAt) {
    return cachedAdminIndex.payload;
  }

  const config = getR2Config();
  if (!config) {
    throw new Error('Cloudflare R2 is not configured.');
  }

  const {GetObjectCommand, ListObjectsV2Command} = await import('@aws-sdk/client-s3');
  const client = getS3Client(config);

  let continuationToken: string | undefined;
  let totalBytes = 0;
  let totalObjects = 0;
  let photoCount = 0;
  let videoCount = 0;
  let listOpsUsed = 0;

  interface BucketSessionGroup {
    deviceId: string;
    sessionId: string;
    lastModified: string;
    hasMeta: boolean;
    metaKey?: string;
    finalPhotoKey?: string;
    finalPhotoExt?: string;
    finalPhotoSize?: number;
    finalVideoKey?: string;
    finalVideoExt?: string;
    finalVideoSize?: number;
  }

  const groups = new Map<string, BucketSessionGroup>();

  for (let page = 0; page < 10; page++) {
    listOpsUsed++;
    const out = await client.send(
      new ListObjectsV2Command({
        Bucket: config.bucketName,
        Prefix: 'devices/',
        MaxKeys: 1000,
        ContinuationToken: continuationToken,
      })
    );
    for (const item of out.Contents || []) {
      const key = item.Key || '';
      const size = Number(item.Size) || 0;
      totalBytes += size;
      totalObjects++;

      const match = key.match(/^devices\/([a-zA-Z0-9_-]{8,48})\/([a-zA-Z0-9_-]{8,48})\/([^/]+)$/);
      if (!match) continue;
      const [, deviceId, sessionId, filename] = match;
      const groupKey = `${deviceId}:${sessionId}`;
      const lm = item.LastModified ? item.LastModified.toISOString() : new Date().toISOString();
      let g = groups.get(groupKey);
      if (!g) {
        g = {deviceId, sessionId, lastModified: lm, hasMeta: false};
        groups.set(groupKey, g);
      } else if (lm > g.lastModified) {
        g.lastModified = lm;
      }

      if (filename === 'meta.json') {
        g.hasMeta = true;
        g.metaKey = key;
      } else if (/^final\.(jpg|png|webp)$/i.test(filename)) {
        photoCount++;
        g.finalPhotoKey = key;
        g.finalPhotoExt = filename.split('.').pop()?.toLowerCase() || 'jpg';
        g.finalPhotoSize = size;
      } else if (/^final-video\.(mp4|webm|mov)$/i.test(filename)) {
        videoCount++;
        g.finalVideoKey = key;
        g.finalVideoExt = filename.split('.').pop()?.toLowerCase() || 'mp4';
        g.finalVideoSize = size;
      } else if (/^photo-[0-8]\./i.test(filename)) {
        photoCount++;
      } else if (/^video-[0-8]\./i.test(filename)) {
        videoCount++;
      }
    }

    if (!out.IsTruncated || !out.NextContinuationToken) break;
    continuationToken = out.NextContinuationToken;
  }

  // Only read tiny meta.json files (never download photos or videos!).
  const allGroups = Array.from(groups.values()).sort((a, b) =>
    a.lastModified < b.lastModified ? 1 : -1
  );
  const metaGroups = allGroups.slice(0, 300);
  const sessions: R2SessionMeta[] = [];
  let readOpsUsed = 0;

  const CONCURRENCY = 12;
  for (let i = 0; i < metaGroups.length; i += CONCURRENCY) {
    const slice = metaGroups.slice(i, i + CONCURRENCY);
    const resolved = await Promise.all(
      slice.map(async (g): Promise<R2SessionMeta> => {
        let meta: Partial<R2SessionMeta> | null = null;
        if (g.metaKey) {
          readOpsUsed++;
          try {
            const obj = await client.send(
              new GetObjectCommand({Bucket: config.bucketName, Key: g.metaKey})
            );
            const raw = await obj.Body?.transformToString('utf8');
            if (raw) {
              meta = JSON.parse(raw) as Partial<R2SessionMeta>;
            }
          } catch {
            meta = null;
          }
        }

        const photoUrl = g.finalPhotoKey
          ? `${config.publicBaseUrl}/${g.finalPhotoKey}`
          : meta?.finalPhotoUrl || '';
        const videoUrl = g.finalVideoKey
          ? `${config.publicBaseUrl}/${g.finalVideoKey}`
          : meta?.finalVideoUrl || '';
        const videoMime = g.finalVideoExt
          ? g.finalVideoExt === 'webm'
            ? 'video/webm'
            : g.finalVideoExt === 'mov'
              ? 'video/quicktime'
              : 'video/mp4'
          : meta?.finalVideoMimeType;

        return {
          id: g.sessionId,
          deviceId: g.deviceId,
          deviceLabel: meta?.deviceLabel || '',
          ownerUid: meta?.ownerUid || '',
          ownerEmail: meta?.ownerEmail || '',
          isGuest: meta?.isGuest ?? true,
          expiresAt: meta?.expiresAt ?? null,
          deletedAt: meta?.deletedAt ?? null,
          createdAt: meta?.createdAt || g.lastModified,
          updatedAt: meta?.updatedAt || g.lastModified,
          eventTitle: meta?.eventTitle || 'Event Photo Booth',
          layoutFooterText: meta?.layoutFooterText || '',
          layoutId: meta?.layoutId || 'strip-4',
          filterId: meta?.filterId || 'original',
          faceFilterId: meta?.faceFilterId || 'none',
          borderColorId: meta?.borderColorId || 'white',
          stripFont: meta?.stripFont,
          stripFontSize: meta?.stripFontSize,
          stripBold: meta?.stripBold,
          stripItalic: meta?.stripItalic,
          stripUnderline: meta?.stripUnderline,
          selectedIndices: Array.isArray(meta?.selectedIndices) ? meta!.selectedIndices : [],
          photoCount: typeof meta?.photoCount === 'number' ? meta.photoCount : 0,
          videoCount: typeof meta?.videoCount === 'number' ? meta.videoCount : 0,
          shareUrl: meta?.shareUrl || '',
          finalPhotoUrl: photoUrl,
          finalPhotoDownloadUrl: meta?.finalPhotoDownloadUrl || photoUrl,
          finalVideoUrl: videoUrl,
          finalVideoDownloadUrl: meta?.finalVideoDownloadUrl || videoUrl,
          ...(videoMime ? {finalVideoMimeType: videoMime} : {}),
          finalVideoSize: g.finalVideoSize || meta?.finalVideoSize || 0,
          finalVideoDurationMs: meta?.finalVideoDurationMs,
        };
      })
    );
    sessions.push(...resolved);
  }

  sessions.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

  const devMap = new Map<string, {deviceId: string; label: string; sessionCount: number; lastSeenAt: string}>();
  for (const s of sessions) {
    const cur = devMap.get(s.deviceId);
    if (!cur) {
      devMap.set(s.deviceId, {
        deviceId: s.deviceId,
        label: s.deviceLabel || s.deviceId,
        sessionCount: 1,
        lastSeenAt: s.updatedAt || s.createdAt,
      });
    } else {
      cur.sessionCount++;
      if ((s.updatedAt || s.createdAt) > cur.lastSeenAt) {
        cur.lastSeenAt = s.updatedAt || s.createdAt;
      }
      if (cur.label === cur.deviceId && s.deviceLabel) {
        cur.label = s.deviceLabel;
      }
    }
  }

  const payload: R2AdminIndexPayload = {
    sessions,
    devices: Array.from(devMap.values()).sort((a, b) => (a.lastSeenAt < b.lastSeenAt ? 1 : -1)),
    usage: {
      totalBytes,
      totalObjects,
      totalSessions: allGroups.length,
      photoCount,
      videoCount,
      listOpsUsed,
      readOpsUsed,
      listedAt: new Date().toISOString(),
    },
  };

  cachedAdminIndex = {expiresAt: Date.now() + 25_000, payload};
  return payload;
}

export async function deleteR2SessionObjects(
  deviceId: string,
  sessionId: string
): Promise<{deletedCount: number}> {
  const cleanDevice = typeof deviceId === 'string' ? deviceId.trim() : '';
  const cleanSession = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (!VALID_ID.test(cleanDevice) || !VALID_ID.test(cleanSession)) {
    throw new Error('Invalid device or session identifier.');
  }

  const config = getR2Config();
  if (!config) {
    throw new Error('Cloudflare R2 is not configured.');
  }

  const {DeleteObjectsCommand, ListObjectsV2Command} = await import('@aws-sdk/client-s3');
  const client = getS3Client(config);
  const prefix = `devices/${cleanDevice}/${cleanSession}/`;
  let continuationToken: string | undefined;
  let deletedCount = 0;

  for (let page = 0; page < 5; page++) {
    const listed = await client.send(
      new ListObjectsV2Command({
        Bucket: config.bucketName,
        Prefix: prefix,
        MaxKeys: 1000,
        ContinuationToken: continuationToken,
      })
    );
    const keys = (listed.Contents || [])
      .map((item) => item.Key)
      .filter((k): k is string => typeof k === 'string' && k.startsWith(prefix));

    if (keys.length > 0) {
      await client.send(
        new DeleteObjectsCommand({
          Bucket: config.bucketName,
          Delete: {
            Objects: keys.map((Key) => ({Key})),
            Quiet: true,
          },
        })
      );
      deletedCount += keys.length;
    }

    if (!listed.IsTruncated || !listed.NextContinuationToken) break;
    continuationToken = listed.NextContinuationToken;
  }

  invalidateR2AdminIndexCache();
  return {deletedCount};
}
