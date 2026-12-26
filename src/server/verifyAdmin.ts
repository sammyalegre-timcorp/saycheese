import crypto from 'crypto';

const FIREBASE_PROJECT_ID = 'bold-willow-z0z9n';
const ADMIN_EMAIL = 'ashatmnaenliocalegre@gmail.com';
const JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

interface JwkKey {
  kid: string;
  kty: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
}

let cachedJwks: {keys: Map<string, crypto.KeyObject>; expiresAt: number} | null = null;

async function getFirebasePublicKeys(): Promise<Map<string, crypto.KeyObject>> {
  if (cachedJwks && Date.now() < cachedJwks.expiresAt) {
    return cachedJwks.keys;
  }

  const res = await fetch(JWKS_URL);
  if (!res.ok) {
    throw new Error('Could not fetch Google public signing keys.');
  }

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Math.min(21_600, Math.max(300, Number(maxAgeMatch[1]))) * 1000 : 3_600_000;

  const data = (await res.json()) as {keys?: JwkKey[]};
  const map = new Map<string, crypto.KeyObject>();
  for (const jwk of data.keys || []) {
    if (!jwk.kid || jwk.kty !== 'RSA' || !jwk.n || !jwk.e) continue;
    try {
      const keyObj = crypto.createPublicKey({
        key: {kty: jwk.kty, n: jwk.n, e: jwk.e},
        format: 'jwk',
      });
      map.set(jwk.kid, keyObj);
    } catch {
      // Skip malformed key
    }
  }

  cachedJwks = {keys: map, expiresAt: Date.now() + ttlMs};
  return map;
}

function base64UrlDecode(segment: string): Buffer {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

export interface VerifiedAdminResult {
  ok: true;
  uid: string;
  email: string;
}

export interface RejectedAdminResult {
  ok: false;
  status: 401 | 403;
  error: string;
}

export async function verifyAdminAuthHeader(
  authHeader: string | undefined
): Promise<VerifiedAdminResult | RejectedAdminResult> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {ok: false, status: 401, error: 'Missing admin sign-in token.'};
  }

  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    return {ok: false, status: 401, error: 'Invalid sign-in token format.'};
  }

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
    header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8'));
    payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8'));
  } catch {
    return {ok: false, status: 401, error: 'Malformed sign-in token.'};
  }

  if (header.alg !== 'RS256' || !header.kid) {
    return {ok: false, status: 401, error: 'Unsupported token algorithm.'};
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec ||
    typeof payload.iat !== 'number' ||
    payload.iat > nowSec + 300
  ) {
    return {ok: false, status: 401, error: 'Admin sign-in token has expired.'};
  }

  if (
    payload.aud !== FIREBASE_PROJECT_ID ||
    payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
    !payload.sub
  ) {
    return {ok: false, status: 401, error: 'Token does not match this project.'};
  }

  const keys = await getFirebasePublicKeys();
  const publicKey = keys.get(header.kid);
  if (!publicKey) {
    return {ok: false, status: 401, error: 'Unknown signing key.'};
  }

  const signedContent = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
  const signature = base64UrlDecode(parts[2]);
  const valid = crypto.verify('RSA-SHA256', signedContent, publicKey, signature);
  if (!valid) {
    return {ok: false, status: 401, error: 'Invalid token signature.'};
  }

  const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
  if (email !== ADMIN_EMAIL.toLowerCase() || payload.email_verified !== true) {
    return {ok: false, status: 403, error: 'Admin access required.'};
  }

  return {ok: true, uid: payload.sub, email};
}
