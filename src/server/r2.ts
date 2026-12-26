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
