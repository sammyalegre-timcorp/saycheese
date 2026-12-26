import {DeleteObjectsCommand, ListObjectsV2Command, S3Client} from '@aws-sdk/client-s3';
import crypto from 'crypto';

interface ServerlessReq {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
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
const VALID_ID = /^[a-zA-Z0-9_-]{8,48}$/;
const VALID_ACCOUNT_ID = /^[a-zA-Z0-9]{16,64}$/;
const VALID_BUCKET_NAME = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

let cachedJwks: {keys: Map<string, crypto.KeyObject>; expiresAt: number} | null = null;

async function getKeys(): Promise<Map<string, crypto.KeyObject>> {
  if (cachedJwks && Date.now() < cachedJwks.expiresAt) return cachedJwks.keys;
  const res = await fetch(JWKS_URL);
  if (!res.ok) throw new Error('Could not fetch Google signing keys.');
  const data = (await res.json()) as {
    keys?: Array<{kid: string; kty: string; n?: string; e?: string}>;
  };
  const map = new Map<string, crypto.KeyObject>();
  for (const jwk of data.keys || []) {
    if (!jwk.kid || jwk.kty !== 'RSA' || !jwk.n || !jwk.e) continue;
    try {
      map.set(
        jwk.kid,
        crypto.createPublicKey({key: {kty: jwk.kty, n: jwk.n, e: jwk.e}, format: 'jwk'})
      );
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

async function verifyAdmin(
  authHeader: string | undefined
): Promise<{ok: true} | {ok: false; status: 401 | 403; error: string}> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {ok: false, status: 401, error: 'Missing admin sign-in token.'};
  }
  const parts = authHeader.slice(7).trim().split('.');
  if (parts.length !== 3) return {ok: false, status: 401, error: 'Invalid sign-in token format.'};
  let header: {alg?: string; kid?: string};
  let payload: {
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };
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
  const valid = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8'),
    key,
    b64UrlDecode(parts[2])
  );
  if (!valid) return {ok: false, status: 401, error: 'Invalid token signature.'};
  const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
  if (email !== ADMIN_EMAIL.toLowerCase() || payload.email_verified !== true) {
    return {ok: false, status: 403, error: 'Admin access required.'};
  }
  return {ok: true};
}

function firstQueryValue(v: string | string[] | undefined): string {
  if (Array.isArray(v)) return (v[0] || '').trim();
  return (v || '').trim();
}

export default async function handler(req: ServerlessReq, res: ServerlessRes) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'DELETE, OPTIONS');
    res.status(204).end();
    return;
  }
  if (req.method !== 'DELETE') {
    res.setHeader('Allow', 'DELETE, OPTIONS');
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

  const deviceId = firstQueryValue(req.query?.deviceId);
  const sessionId = firstQueryValue(req.query?.sessionId);
  if (!VALID_ID.test(deviceId) || !VALID_ID.test(sessionId)) {
    res.status(400).json({error: 'Invalid device or session identifier.'});
    return;
  }

  const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = (process.env.R2_BUCKET_NAME || '').trim();

  if (
    !accountId ||
    !VALID_ACCOUNT_ID.test(accountId) ||
    !accessKeyId ||
    !secretAccessKey ||
    !bucketName ||
    !VALID_BUCKET_NAME.test(bucketName)
  ) {
    res.status(503).json({ok: false, error: 'Cloudflare R2 storage is not configured yet.'});
    return;
  }

  try {
    const client = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: {accessKeyId, secretAccessKey},
    });
    const prefix = `devices/${deviceId}/${sessionId}/`;
    let continuationToken: string | undefined;
    let deletedCount = 0;

    for (let page = 0; page < 5; page++) {
      const listed = await client.send(
        new ListObjectsV2Command({
          Bucket: bucketName,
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
            Bucket: bucketName,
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

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ok: true, deletedCount});
  } catch (err) {
    console.error('Vercel R2 delete error:', err);
    res.status(500).json({error: 'Could not delete session from Cloudflare R2.'});
  }
}
