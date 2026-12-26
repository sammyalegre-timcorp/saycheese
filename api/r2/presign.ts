import {PutObjectCommand, S3Client} from '@aws-sdk/client-s3';
import {getSignedUrl} from '@aws-sdk/s3-request-presigner';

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

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024;
const VALID_ID = /^[a-zA-Z0-9_-]{8,48}$/;
const VALID_ACCOUNT_ID = /^[a-zA-Z0-9]{16,64}$/;
const VALID_BUCKET_NAME = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const VALID_KINDS = new Set(['photo', 'video', 'final', 'final-video']);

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
    res.status(503).json({
      ok: false,
      configured: false,
      error: 'Cloudflare R2 storage is not configured yet.',
    });
    return;
  }

  let body: Record<string, unknown> = {};
  if (typeof req.body === 'string') {
    try {
      body = JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      res.status(400).json({error: 'Invalid JSON request body.'});
      return;
    }
  } else if (req.body && typeof req.body === 'object') {
    body = req.body as Record<string, unknown>;
  }

  const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
  const kind = typeof body.kind === 'string' ? body.kind.trim() : '';
  const baseMime = (typeof body.contentType === 'string' ? body.contentType : '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const size = Number(body.size);

  if (!VALID_ID.test(deviceId) || !VALID_ID.test(sessionId)) {
    res.status(400).json({error: 'Invalid device or session identifier.'});
    return;
  }
  if (!VALID_KINDS.has(kind)) {
    res.status(400).json({error: 'Invalid media kind.'});
    return;
  }
  if (!Number.isInteger(size) || size <= 0 || size > MAX_FILE_SIZE_BYTES) {
    res.status(400).json({error: 'File size must be between 1 byte and 50 MB.'});
    return;
  }

  const isImageKind = kind === 'photo' || kind === 'final';
  const ext = isImageKind ? ALLOWED_IMAGE_MIME[baseMime] : ALLOWED_VIDEO_MIME[baseMime];
  if (!ext) {
    res.status(400).json({error: 'Unsupported media format.'});
    return;
  }

  let index = 0;
  if (kind === 'photo' || kind === 'video') {
    const parsedIndex = Number(body.index);
    if (!Number.isInteger(parsedIndex) || parsedIndex < 0 || parsedIndex > 8) {
      res.status(400).json({error: 'Shot index must be an integer between 0 and 8.'});
      return;
    }
    index = parsedIndex;
  }

  const filename =
    kind === 'final'
      ? `final.${ext}`
      : kind === 'final-video'
        ? `final-video.${ext}`
        : `${kind}-${index}.${ext}`;
  const objectKey = `devices/${deviceId}/${sessionId}/${filename}`;

  const rawDuration = Number(body.durationMs);
  const durationMs =
    !isImageKind && Number.isFinite(rawDuration) && rawDuration >= 0 && rawDuration <= 60_000
      ? Math.round(rawDuration)
      : undefined;

  try {
    const expiresIn = 300;
    const client = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: {accessKeyId, secretAccessKey},
    });
    const uploadUrl = await getSignedUrl(
      client,
      new PutObjectCommand({
        Bucket: bucketName,
        Key: objectKey,
        ContentType: baseMime,
        ContentLength: size,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
      {expiresIn}
    );
    const publicUrl = `${publicBaseUrl}/${objectKey}`;
    res.status(200).json({
      ok: true,
      uploadUrl,
      url: publicUrl,
      downloadUrl: publicUrl,
      filename,
      mimeType: baseMime,
      size,
      durationMs,
      expiresIn,
    });
  } catch (err) {
    console.error('R2 presign error:', err);
    res.status(500).json({error: 'Could not prepare upload to Cloudflare R2.'});
  }
}
