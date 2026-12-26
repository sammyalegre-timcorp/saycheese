import {GetObjectCommand, ListObjectsV2Command, S3Client} from '@aws-sdk/client-s3';
import crypto from 'crypto';

interface ServerlessReq {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
}

interface ServerlessRes {
  setHeader: (name: string, value: string) => void;
  status: (code: number) => {
    json: (body: unknown) => void;
    end: () => void;
  };
}

const FIREBASE_PROJECT_ID = 'bold-willow-z0z9n';
const ADMIN_EMAIL = 'ashatmnaenliocalegre@gmail.com';
const JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const VALID_ACCOUNT_ID = /^[a-zA-Z0-9]{16,64}$/;
const VALID_BUCKET_NAME = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

let cachedJwks: {keys: Map<string, crypto.KeyObject>; expiresAt: number} | null = null;

async function getKeys(): Promise<Map<string, crypto.KeyObject>> {
  if (cachedJwks && Date.now() < cachedJwks.expiresAt) return cachedJwks.keys;
  const res = await fetch(JWKS_URL);
  if (!res.ok) throw new Error('Could not fetch Google signing keys.');
  const data = (await res.json()) as {keys?: Array<{kid: string; kty: string; n?: string; e?: string}>};
  const map = new Map<string, crypto.KeyObject>();
  for (const jwk of data.keys || []) {
    if (!jwk.kid || jwk.kty !== 'RSA' || !jwk.n || !jwk.e) continue;
    try {
      map.set(jwk.kid, crypto.createPublicKey({key: {kty: jwk.kty, n: jwk.n, e: jwk.e}, format: 'jwk'}));
    } catch {
      // Skip malformed key
    }
  }
  cachedJwks = {keys: map, expiresAt: Date.now() + 3_600_000};
  return map;
}

function b64UrlDecode(segment: string): Buffer {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(padded + '='.repeat((4 - (padded.length % 4)) % 4), 'base64');
}

async function verifyAdmin(authHeader: string | undefined): Promise<{ok: true} | {ok: false; status: 401 | 403; error: string}> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {ok: false, status: 401, error: 'Missing admin sign-in token.'};
  }
  const parts = authHeader.slice(7).trim().split('.');
  if (parts.length !== 3) return {ok: false, status: 401, error: 'Invalid sign-in token format.'};
  let header: {alg?: string; kid?: string};
  let payload: {iss?: string; aud?: string; sub?: string; exp?: number; iat?: number; email?: string; email_verified?: boolean};
  try {
    header = JSON.parse(b64UrlDecode(parts[0]).toString('utf8'));
    payload = JSON.parse(b64UrlDecode(parts[1]).toString('utf8'));
  } catch {
    return {ok: false, status: 401, error: 'Malformed sign-in token.'};
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    header.alg !== 'RS256' ||
    !header.kid ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec ||
    typeof payload.iat !== 'number' ||
    payload.iat > nowSec + 300 ||
    payload.aud !== FIREBASE_PROJECT_ID ||
    payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
    !payload.sub
  ) {
    return {ok: false, status: 401, error: 'Admin sign-in token is invalid or expired.'};
  }
  const keys = await getKeys();
  const key = keys.get(header.kid);
  if (!key) return {ok: false, status: 401, error: 'Unknown signing key.'};
  const valid = crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8'), key, b64UrlDecode(parts[2]));
  if (!valid) return {ok: false, status: 401, error: 'Invalid token signature.'};
  const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
  if (email !== ADMIN_EMAIL.toLowerCase() || payload.email_verified !== true) {
    return {ok: false, status: 403, error: 'Admin access required.'};
  }
  return {ok: true};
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

export default async function handler(req: ServerlessReq, res: ServerlessRes) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET, OPTIONS');
    res.status(204).end();
    return;
  }
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, OPTIONS');
    res.status(405).json({error: 'Method not allowed.'});
    return;
  }

  const rawAuth = req.headers?.authorization || req.headers?.Authorization;
  const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;
  const authCheck = await verifyAdmin(authHeader);
  if (!authCheck.ok) {
    res.status(authCheck.status).json({error: authCheck.error});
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

  try {
    const client = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: {accessKeyId, secretAccessKey},
    });

    let token: string | undefined;
    let totalBytes = 0;
    let totalObjects = 0;
    let photoCount = 0;
    let videoCount = 0;
    let listOpsUsed = 0;
    const groups = new Map<string, {deviceId: string; sessionId: string; lastModified: string; metaKey?: string; finalPhotoKey?: string; finalVideoKey?: string; finalVideoExt?: string; finalVideoSize?: number}>();

    for (let page = 0; page < 10; page++) {
      listOpsUsed++;
      const out = await client.send(new ListObjectsV2Command({Bucket: bucketName, Prefix: 'devices/', MaxKeys: 1000, ContinuationToken: token}));
      for (const item of out.Contents || []) {
        const key = item.Key || '';
        const size = Number(item.Size) || 0;
        totalBytes += size;
        totalObjects++;
        const match = key.match(/^devices\/([a-zA-Z0-9_-]{8,48})\/([a-zA-Z0-9_-]{8,48})\/([^/]+)$/);
        if (!match) continue;
        const [, deviceId, sessionId, filename] = match;
        const gk = `${deviceId}:${sessionId}`;
        const lm = item.LastModified ? item.LastModified.toISOString() : new Date().toISOString();
        let g = groups.get(gk);
        if (!g) {
          g = {deviceId, sessionId, lastModified: lm};
          groups.set(gk, g);
        } else if (lm > g.lastModified) {
          g.lastModified = lm;
        }
        if (filename === 'meta.json') g.metaKey = key;
        else if (/^final\.(jpg|png|webp)$/i.test(filename)) {
          photoCount++;
          g.finalPhotoKey = key;
        } else if (/^final-video\.(mp4|webm|mov)$/i.test(filename)) {
          videoCount++;
          g.finalVideoKey = key;
          g.finalVideoExt = filename.split('.').pop()?.toLowerCase() || 'mp4';
          g.finalVideoSize = size;
        } else if (/^photo-[0-8]\./i.test(filename)) photoCount++;
        else if (/^video-[0-8]\./i.test(filename)) videoCount++;
      }
      if (!out.IsTruncated || !out.NextContinuationToken) break;
      token = out.NextContinuationToken;
    }

    const sortedGroups = Array.from(groups.values()).sort((a, b) => (a.lastModified < b.lastModified ? 1 : -1)).slice(0, 300);
    const sessions: Array<Record<string, unknown>> = [];
    let readOpsUsed = 0;

    for (let i = 0; i < sortedGroups.length; i += 12) {
      const batch = sortedGroups.slice(i, i + 12);
      const resolved = await Promise.all(
        batch.map(async (g) => {
          let meta: Record<string, unknown> = {};
          if (g.metaKey) {
            readOpsUsed++;
            try {
              const obj = await client.send(new GetObjectCommand({Bucket: bucketName, Key: g.metaKey}));
              const txt = await obj.Body?.transformToString('utf8');
              if (txt) meta = JSON.parse(txt) as Record<string, unknown>;
            } catch {
              meta = {};
            }
          }
          const photoUrl = g.finalPhotoKey ? `${publicBaseUrl}/${g.finalPhotoKey}` : String(meta.finalPhotoUrl || '');
          const videoUrl = g.finalVideoKey ? `${publicBaseUrl}/${g.finalVideoKey}` : String(meta.finalVideoUrl || '');
          const videoMime = g.finalVideoExt
            ? g.finalVideoExt === 'webm'
              ? 'video/webm'
              : g.finalVideoExt === 'mov'
                ? 'video/quicktime'
                : 'video/mp4'
            : meta.finalVideoMimeType;
          return {
            ...meta,
            id: g.sessionId,
            deviceId: g.deviceId,
            createdAt: String(meta.createdAt || g.lastModified),
            updatedAt: String(meta.updatedAt || g.lastModified),
            eventTitle: String(meta.eventTitle || 'Event Photo Booth'),
            layoutFooterText: String(meta.layoutFooterText || ''),
            layoutId: String(meta.layoutId || 'strip-4'),
            filterId: String(meta.filterId || 'original'),
            borderColorId: String(meta.borderColorId || 'white'),
            selectedIndices: Array.isArray(meta.selectedIndices) ? meta.selectedIndices : [],
            photoCount: typeof meta.photoCount === 'number' ? meta.photoCount : 0,
            videoCount: typeof meta.videoCount === 'number' ? meta.videoCount : 0,
            finalPhotoUrl: photoUrl,
            finalPhotoDownloadUrl: String(meta.finalPhotoDownloadUrl || photoUrl),
            finalVideoUrl: videoUrl,
            finalVideoDownloadUrl: String(meta.finalVideoDownloadUrl || videoUrl),
            ...(videoMime ? {finalVideoMimeType: videoMime} : {}),
            finalVideoSize: g.finalVideoSize || Number(meta.finalVideoSize) || 0,
          };
        })
      );
      sessions.push(...resolved);
    }

    sessions.sort((a, b) => (String(a.createdAt) < String(b.createdAt) ? 1 : -1));
    const devMap = new Map<string, {deviceId: string; label: string; sessionCount: number; lastSeenAt: string}>();
    for (const s of sessions) {
      const devId = String(s.deviceId);
      const ts = String(s.updatedAt || s.createdAt);
      const lbl = String(s.deviceLabel || devId);
      const cur = devMap.get(devId);
      if (!cur) devMap.set(devId, {deviceId: devId, label: lbl, sessionCount: 1, lastSeenAt: ts});
      else {
        cur.sessionCount++;
        if (ts > cur.lastSeenAt) cur.lastSeenAt = ts;
      }
    }

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      ok: true,
      configured: true,
      sessions,
      devices: Array.from(devMap.values()).sort((a, b) => (a.lastSeenAt < b.lastSeenAt ? 1 : -1)),
      usage: {
        totalBytes,
        totalObjects,
        totalSessions: groups.size,
        photoCount,
        videoCount,
        listOpsUsed,
        readOpsUsed,
        listedAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    console.error('Vercel R2 admin list error:', err);
    res.status(500).json({error: 'Could not list sessions from Cloudflare R2.'});
  }
}
