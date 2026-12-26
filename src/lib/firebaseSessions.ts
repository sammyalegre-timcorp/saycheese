import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  GUEST_RETENTION_DAYS,
  type BoothSession,
  type BoothSettings,
  type BorderColorId,
  type FaceFilterId,
  type FilterId,
  type FontSizeScale,
  type LayoutId,
  type SessionMediaFile,
  type ThemeFontDisplay,
} from '../shared/types.ts';
import {getOrCreateDeviceId} from './deviceIdentity.ts';
import {auth, db, handleFirestoreError, OperationType} from './firebase.ts';
import {
  getLocalSessionMedia,
  listLocalDeviceSessions,
  saveLocalMedia,
  saveLocalSessionMeta,
} from './localMediaStore.ts';
import {buildSessionShareUrl, generateQrDataUrl} from './qr.ts';
import {renderVideoStrip} from './videoStripRenderer.ts';

const DEVICES_COLLECTION = 'devices';
const LEGACY_SESSIONS_COLLECTION = 'sessions';
const SETTINGS_DOC_PATH = 'booth';
const MAX_ASSET_DATA_URL_LEN = 940_000;
const BASE64_CHUNK_LEN = 700_000;
const MAX_CHUNKS_PER_ASSET = 100;
const MAX_ASSET_SIZE_BYTES = 52_428_800; // 50 MB raw binary cap (matches Firestore rules)

export interface FirestoreSessionDoc {
  id: string;
  deviceId?: string;
  ownerUid?: string;
  ownerEmail?: string;
  isGuest?: boolean;
  expiresAt?: string;
  deletedAt?: string;
  eventTitle: string;
  layoutFooterText: string;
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
  photoCount: number;
  videoCount: number;
  finalPhotoUrl: string;
  finalPhotoDownloadUrl: string;
  shareUrl: string;
  photoUrls: string[];
  videoUrls: string[];
  createdAt: Timestamp | string;
  updatedAt: Timestamp | string;
}

export interface DeviceFolderSummary {
  deviceId: string;
  label: string;
  sessionCount: number;
  lastSeenAt: string;
}

interface FirestoreAssetDoc {
  kind: 'final' | 'final-video' | 'photo' | 'video';
  index: number;
  filename: string;
  mimeType: string;
  size: number;
  dataUrl: string;
  chunkCount?: number;
  durationMs?: number;
}

interface FirestoreAssetChunkDoc {
  index: number;
  data: string;
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], {type: mimeType});
}

async function loadChunkedAssetBlobUrl(
  assetDocRef: ReturnType<typeof doc>,
  chunkCount: number,
  mimeType: string
): Promise<string | null> {
  if (!Number.isInteger(chunkCount) || chunkCount < 1 || chunkCount > MAX_CHUNKS_PER_ASSET) {
    return null;
  }
  try {
    const chunksCol = collection(assetDocRef, 'chunks');
    const snap = await getDocs(query(chunksCol, limit(MAX_CHUNKS_PER_ASSET)));
    if (snap.empty) return null;
    const chunksByIndex = new Map<number, string>();
    for (const d of snap.docs) {
      const data = d.data() as FirestoreAssetChunkDoc;
      if (typeof data?.index === 'number' && typeof data?.data === 'string' && data.data.length > 0) {
        chunksByIndex.set(data.index, data.data);
      }
    }
    const ordered: string[] = [];
    for (let i = 0; i < chunkCount; i++) {
      const part = chunksByIndex.get(i);
      if (!part) {
        console.warn(`Missing video chunk ${i} of ${chunkCount} at ${assetDocRef.path}`);
        return null;
      }
      ordered.push(part);
    }
    const blob = base64ToBlob(ordered.join(''), mimeType || 'video/mp4');
    return blob.size > 0 ? URL.createObjectURL(blob) : null;
  } catch (err) {
    console.warn(`Could not load chunked asset at ${assetDocRef.path}:`, err);
    return null;
  }
}

function clampString(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

function sanitizeUrlList(urls: (string | undefined)[], maxItems = 9): string[] {
  return urls
    .filter((u): u is string => typeof u === 'string' && u.length > 0 && u.length <= 512)
    .filter((u) => u.startsWith('/api/sessions/') || u.startsWith('http://') || u.startsWith('https://'))
    .slice(0, maxItems);
}

function extractFilename(url: string, fallback: string): string {
  const clean = url.split('?')[0] || '';
  const parts = clean.split('/');
  const last = parts[parts.length - 1];
  return last ? decodeURIComponent(last) : fallback;
}

function isExpiredGuestSession(s: BoothSession): boolean {
  if (!s.isGuest || !s.expiresAt) return false;
  const ts = Date.parse(s.expiresAt);
  return Number.isFinite(ts) && ts < Date.now();
}

function docToBoothSession(data: FirestoreSessionDoc, fallbackDeviceId?: string): BoothSession {
  const createdIso =
    data.createdAt instanceof Timestamp
      ? data.createdAt.toDate().toISOString()
      : typeof data.createdAt === 'string'
        ? data.createdAt
        : new Date().toISOString();

  return {
    id: data.id,
    deviceId: data.deviceId || fallbackDeviceId || 'legacy',
    ownerUid: data.ownerUid || '',
    ownerEmail: data.ownerEmail || '',
    isGuest: data.isGuest === true,
    expiresAt: data.expiresAt || null,
    deletedAt: data.deletedAt || null,
    createdAt: createdIso,
    layoutId: data.layoutId,
    filterId: data.filterId,
    faceFilterId: data.faceFilterId || 'none',
    borderColorId: data.borderColorId,
    stripFont: data.stripFont,
    stripFontSize: data.stripFontSize,
    stripBold: data.stripBold === true,
    stripItalic: data.stripItalic === true,
    stripUnderline: data.stripUnderline === true,
    selectedIndices: Array.isArray(data.selectedIndices) ? data.selectedIndices : [],
    eventTitle: data.eventTitle || 'Event Photo Booth',
    layoutFooterText: data.layoutFooterText || '',
    finalPhoto: data.finalPhotoUrl
      ? {
          filename: extractFilename(data.finalPhotoUrl, 'final.png'),
          mimeType: 'image/png',
          size: 0,
          url: data.finalPhotoUrl,
          downloadUrl: data.finalPhotoDownloadUrl || `${data.finalPhotoUrl}?download=1`,
        }
      : null,
    photos: (data.photoUrls || []).map((url, idx) => ({
      index: idx,
      filename: extractFilename(url, `photo-${idx}.jpg`),
      mimeType: 'image/jpeg',
      size: 0,
      url,
      downloadUrl: `${url}?download=1`,
    })),
    videos: (data.videoUrls || []).map((url, idx) => ({
      index: idx,
      filename: extractFilename(url, `video-${idx}.mp4`),
      mimeType: url.includes('.webm') ? 'video/webm' : 'video/mp4',
      size: 0,
      url,
      downloadUrl: `${url}?download=1`,
    })),
    shareUrl: data.shareUrl || buildSessionShareUrl(data.id),
  };
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not convert blob to data URL'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read media blob'));
    reader.readAsDataURL(blob);
  });
}

async function compressImageBlobToDataUrl(
  blob: Blob,
  maxDimension: number,
  quality: number
): Promise<{dataUrl: string; mimeType: string; size: number} | null> {
  try {
    const srcUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image load failed'));
        el.src = srcUrl;
      });

      const scale = Math.min(1, maxDimension / Math.max(img.width, img.height, 1));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, width, height);

      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= MAX_ASSET_DATA_URL_LEN) {
        return {
          dataUrl,
          mimeType: 'image/jpeg',
          size: Math.round((dataUrl.length * 3) / 4),
        };
      }

      const retryUrl = canvas.toDataURL('image/jpeg', Math.max(0.5, quality - 0.2));
      if (retryUrl.length <= MAX_ASSET_DATA_URL_LEN) {
        return {
          dataUrl: retryUrl,
          mimeType: 'image/jpeg',
          size: Math.round((retryUrl.length * 3) / 4),
        };
      }
      return null;
    } finally {
      URL.revokeObjectURL(srcUrl);
    }
  } catch {
    return null;
  }
}

function getDeviceFriendlyLabel(): string {
  if (typeof navigator === 'undefined') return 'Booth Device';
  const ua = navigator.userAgent;
  if (/iPad/i.test(ua)) return 'iPad Booth';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? 'Android Phone' : 'Android Tablet';
  if (/Mac/i.test(ua)) return 'Mac Studio';
  if (/Win/i.test(ua)) return 'Windows Booth';
  return 'Web Booth';
}

function getSessionAssetsCollectionRef(sessionId: string, deviceId?: string) {
  if (deviceId && deviceId !== 'legacy') {
    return collection(db, DEVICES_COLLECTION, deviceId, 'sessions', sessionId, 'assets');
  }
  return collection(db, LEGACY_SESSIONS_COLLECTION, sessionId, 'assets');
}

function getSessionDocRef(sessionId: string, deviceId?: string) {
  if (deviceId && deviceId !== 'legacy') {
    return doc(db, DEVICES_COLLECTION, deviceId, 'sessions', sessionId);
  }
  return doc(db, LEGACY_SESSIONS_COLLECTION, sessionId);
}

export async function saveSessionAssetToFirestore(params: {
  sessionId: string;
  deviceId?: string;
  kind: 'final' | 'final-video' | 'photo' | 'video';
  index?: number;
  filename: string;
  blob: Blob;
  durationMs?: number;
  isLegacy?: boolean;
}): Promise<boolean> {
  const deviceId = params.isLegacy ? undefined : params.deviceId || getOrCreateDeviceId();
  const isSingle = params.kind === 'final' || params.kind === 'final-video';
  const idx = isSingle ? 0 : Math.min(8, Math.max(0, Math.round(params.index ?? 0)));
  const assetId = isSingle ? params.kind : `${params.kind}-${idx}`;

  let dataUrl = '';
  let mimeType = (params.blob.type || '').split(';')[0].trim().toLowerCase();
  let approxSize = params.blob.size;
  let filename = params.filename;
  let base64Chunks: string[] | null = null;

  if (params.kind === 'final') {
    const compressed = await compressImageBlobToDataUrl(params.blob, 1100, 0.82);
    if (!compressed) return false;
    dataUrl = compressed.dataUrl;
    mimeType = compressed.mimeType;
    approxSize = compressed.size;
    filename = 'final.jpg';
  } else if (params.kind === 'photo') {
    const compressed = await compressImageBlobToDataUrl(params.blob, 760, 0.72);
    if (!compressed) return false;
    dataUrl = compressed.dataUrl;
    mimeType = compressed.mimeType;
    approxSize = compressed.size;
    filename = `photo-${idx}.jpg`;
  } else {
    // Store video at 100% original quality with ZERO compression.
    // If larger than a single Firestore document, split losslessly into chunks.
    if (!['video/webm', 'video/mp4', 'video/quicktime'].includes(mimeType)) {
      mimeType = filename.endsWith('.mp4') ? 'video/mp4' : 'video/webm';
    }
    const fullDataUrl = await blobToDataUrl(params.blob);
    const commaIdx = fullDataUrl.indexOf(',');
    const base64Part = commaIdx > 0 ? fullDataUrl.slice(commaIdx + 1) : fullDataUrl;
    const normalizedDataUrl = `data:${mimeType};base64,${base64Part}`;

    if (normalizedDataUrl.length <= MAX_ASSET_DATA_URL_LEN) {
      dataUrl = normalizedDataUrl;
    } else {
      const chunks: string[] = [];
      for (let offset = 0; offset < base64Part.length; offset += BASE64_CHUNK_LEN) {
        chunks.push(base64Part.slice(offset, offset + BASE64_CHUNK_LEN));
      }
      if (chunks.length > MAX_CHUNKS_PER_ASSET) {
        console.warn(
          `Video asset ${assetId} (${Math.round(params.blob.size / (1024 * 1024))} MB) exceeds the ${MAX_CHUNKS_PER_ASSET}-chunk storage cap.`
        );
        return false;
      }
      base64Chunks = chunks;
      dataUrl = '';
    }
  }

  const targetRef = params.isLegacy
    ? doc(db, LEGACY_SESSIONS_COLLECTION, params.sessionId, 'assets', assetId)
    : doc(db, DEVICES_COLLECTION, deviceId!, 'sessions', params.sessionId, 'assets', assetId);

  const payload: Record<string, unknown> = {
    kind: params.kind,
    index: idx,
    filename: filename.slice(0, 80),
    mimeType,
    size: Math.min(MAX_ASSET_SIZE_BYTES, Math.max(0, Math.round(approxSize))),
    dataUrl,
    updatedAt: serverTimestamp(),
  };

  if (base64Chunks) {
    payload.chunkCount = base64Chunks.length;
  }

  if (
    (params.kind === 'video' || params.kind === 'final-video') &&
    typeof params.durationMs === 'number' &&
    Number.isFinite(params.durationMs) &&
    params.durationMs >= 0 &&
    params.durationMs <= 60_000
  ) {
    payload.durationMs = Math.round(params.durationMs);
  }

  try {
    // Write chunks FIRST so readers never observe an asset doc before all chunks are committed
    if (base64Chunks && base64Chunks.length > 0) {
      const chunksCol = collection(targetRef, 'chunks');
      const BATCH_SIZE = 4;
      for (let i = 0; i < base64Chunks.length; i += BATCH_SIZE) {
        const batch = base64Chunks.slice(i, i + BATCH_SIZE);
        await Promise.all(
          batch.map((chunkData, offset) => {
            const chunkIdx = i + offset;
            return setDoc(doc(chunksCol, `chunk-${chunkIdx}`), {
              index: chunkIdx,
              data: chunkData,
              updatedAt: serverTimestamp(),
            });
          })
        );
      }
    }
    await setDoc(targetRef, payload);
    return true;
  } catch (error) {
    console.warn(`Could not save session asset ${assetId}:`, error);
    return false;
  }
}

export async function saveSessionToFirestore(
  session: BoothSession,
  countsOverride?: {photoCount?: number; videoCount?: number; isGuest?: boolean}
): Promise<void> {
  const deviceId = session.deviceId && session.deviceId !== 'legacy'
    ? session.deviceId
    : getOrCreateDeviceId();

  const currentUser = auth.currentUser;
  const isGuest = countsOverride?.isGuest ?? session.isGuest ?? !currentUser;
  const ownerUid = currentUser?.uid || session.ownerUid || '';
  const ownerEmail = currentUser?.email || session.ownerEmail || '';
  const expiresAt = isGuest
    ? session.expiresAt || new Date(Date.now() + GUEST_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString()
    : '';

  const path = `${DEVICES_COLLECTION}/${deviceId}/sessions/${session.id}`;
  const deviceDocRef = doc(db, DEVICES_COLLECTION, deviceId);
  const docRef = doc(db, DEVICES_COLLECTION, deviceId, 'sessions', session.id);

  // Also cache locally in IndexedDB for offline gallery access
  void saveLocalSessionMeta({
    id: session.id,
    deviceId,
    ownerUid,
    ownerEmail,
    isGuest,
    expiresAt: expiresAt || null,
    deletedAt: session.deletedAt || null,
    createdAt: session.createdAt,
    eventTitle: session.eventTitle,
    layoutFooterText: session.layoutFooterText,
    layoutId: session.layoutId,
    filterId: session.filterId,
    faceFilterId: session.faceFilterId || 'none',
    borderColorId: session.borderColorId,
    stripFont: session.stripFont,
    stripFontSize: session.stripFontSize,
    stripBold: Boolean(session.stripBold),
    stripItalic: Boolean(session.stripItalic),
    stripUnderline: Boolean(session.stripUnderline),
    selectedIndices: session.selectedIndices,
    shareUrl: session.shareUrl || buildSessionShareUrl(session.id, deviceId),
  });

  const photoUrls = sanitizeUrlList(session.photos.map((p) => p.url), 9);
  const videoUrls = sanitizeUrlList(session.videos.map((v) => v.url), 9);
  const selectedIndices = session.selectedIndices
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 8)
    .slice(0, 6);

  const finalPhotoUrl =
    session.finalPhoto?.url &&
    session.finalPhoto.url.length <= 512 &&
    (session.finalPhoto.url.startsWith('/api/sessions/') ||
      session.finalPhoto.url.startsWith('http://') ||
      session.finalPhoto.url.startsWith('https://'))
      ? session.finalPhoto.url
      : '';
  const finalPhotoDownloadUrl =
    session.finalPhoto?.downloadUrl &&
    session.finalPhoto.downloadUrl.length <= 512 &&
    (session.finalPhoto.downloadUrl.startsWith('/api/sessions/') ||
      session.finalPhoto.downloadUrl.startsWith('http://') ||
      session.finalPhoto.downloadUrl.startsWith('https://'))
      ? session.finalPhoto.downloadUrl
      : '';
  const rawShareUrl = session.shareUrl || buildSessionShareUrl(session.id, deviceId);
  const shareUrl =
    rawShareUrl.length <= 512 &&
    (rawShareUrl.startsWith('http://') || rawShareUrl.startsWith('https://'))
      ? rawShareUrl
      : '';

  const photoCount = Math.min(
    9,
    Math.max(0, Math.round(countsOverride?.photoCount ?? Math.max(photoUrls.length, session.photos.length)))
  );
  const videoCount = Math.min(
    9,
    Math.max(0, Math.round(countsOverride?.videoCount ?? Math.max(videoUrls.length, session.videos.length)))
  );

  const basePayload: Record<string, unknown> = {
    id: session.id.slice(0, 48),
    deviceId: deviceId.slice(0, 48),
    ownerUid: ownerUid.slice(0, 128),
    ownerEmail: ownerEmail.slice(0, 160),
    isGuest,
    expiresAt,
    deletedAt: session.deletedAt || '',
    eventTitle: clampString(session.eventTitle, 80, 'Event Photo Booth') || 'Event Photo Booth',
    layoutFooterText: clampString(session.layoutFooterText, 240, ''),
    layoutId: session.layoutId,
    filterId: session.filterId,
    faceFilterId: session.faceFilterId || 'none',
    borderColorId: session.borderColorId,
    selectedIndices,
    photoCount,
    videoCount,
    finalPhotoUrl,
    finalPhotoDownloadUrl,
    shareUrl,
    photoUrls,
    videoUrls,
  };

  if (session.stripFont) basePayload.stripFont = session.stripFont;
  if (session.stripFontSize) basePayload.stripFontSize = session.stripFontSize;
  if (typeof session.stripBold === 'boolean') basePayload.stripBold = session.stripBold;
  if (typeof session.stripItalic === 'boolean') basePayload.stripItalic = session.stripItalic;
  if (typeof session.stripUnderline === 'boolean') basePayload.stripUnderline = session.stripUnderline;

  try {
    // Ensure device folder exists so Admin can browse devices cleanly
    await setDoc(
      deviceDocRef,
      {
        deviceId: deviceId.slice(0, 48),
        label: getDeviceFriendlyLabel(),
        lastSeenAt: serverTimestamp(),
      },
      {merge: true}
    );

    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data();
      await setDoc(docRef, {
        ...basePayload,
        createdAt: existingData.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        ...basePayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function hydrateSessionAssets(
  base: BoothSession,
  deviceId?: string
): Promise<BoothSession> {
  const localMedia = await getLocalSessionMedia(base.id);
  const photosByIndex = new Map<number, SessionMediaFile>();
  for (const p of base.photos) photosByIndex.set(p.index, p);
  const videosByIndex = new Map<number, SessionMediaFile>();
  for (const v of base.videos) videosByIndex.set(v.index, v);

  try {
    const assetsQuery = query(getSessionAssetsCollectionRef(base.id, deviceId), limit(25));
    const assetsSnap = await getDocs(assetsQuery);
    for (const d of assetsSnap.docs) {
      const asset = d.data() as FirestoreAssetDoc;
      if (!asset) continue;
      let resolvedUrl = asset.dataUrl || '';
      const isChunked = typeof asset.chunkCount === 'number' && asset.chunkCount > 0;
      if (!resolvedUrl && isChunked) {
        const reassembled = await loadChunkedAssetBlobUrl(
          d.ref,
          asset.chunkCount!,
          asset.mimeType || 'video/mp4'
        );
        if (reassembled) resolvedUrl = reassembled;
      }
      if (!resolvedUrl) continue;

      if (asset.kind === 'final') {
        base.finalPhoto = {
          filename: asset.filename || 'final.jpg',
          mimeType: asset.mimeType || 'image/jpeg',
          size: asset.size || 0,
          url: resolvedUrl,
          downloadUrl: resolvedUrl,
        };
      } else if (asset.kind === 'final-video') {
        base.finalVideo = {
          filename: asset.filename || (asset.mimeType?.includes('mp4') ? 'final-video.mp4' : 'final-video.webm'),
          mimeType: asset.mimeType || 'video/mp4',
          size: asset.size || 0,
          durationMs: asset.durationMs,
          url: resolvedUrl,
          downloadUrl: resolvedUrl,
          ...(isChunked ? {chunkCount: asset.chunkCount} : {}),
        };
      } else if (asset.kind === 'photo') {
        photosByIndex.set(asset.index, {
          index: asset.index,
          filename: asset.filename || `photo-${asset.index}.jpg`,
          mimeType: asset.mimeType || 'image/jpeg',
          size: asset.size || 0,
          url: resolvedUrl,
          downloadUrl: resolvedUrl,
        });
      } else if (asset.kind === 'video') {
        videosByIndex.set(asset.index, {
          index: asset.index,
          filename: asset.filename || `video-${asset.index}.webm`,
          mimeType: asset.mimeType || 'video/webm',
          size: asset.size || 0,
          durationMs: asset.durationMs,
          url: resolvedUrl,
          downloadUrl: resolvedUrl,
          ...(isChunked ? {chunkCount: asset.chunkCount} : {}),
        });
      }
    }
  } catch {
    // Offline or permission-limited: proceed with local media cache
  }

  for (const rec of localMedia) {
    const blobUrl = URL.createObjectURL(rec.blob);
    if (rec.kind === 'final') {
      base.finalPhoto = {
        filename: rec.filename,
        mimeType: rec.mimeType,
        size: rec.size,
        url: blobUrl,
        downloadUrl: blobUrl,
      };
    } else if (rec.kind === 'final-video') {
      // Only prefer local copy over Firestore copy if local is MP4 or remote is missing
      const remoteIsMp4 = (base.finalVideo?.mimeType || '').includes('mp4');
      const localIsMp4 = rec.mimeType.includes('mp4');
      if (!base.finalVideo || localIsMp4 || !remoteIsMp4) {
        base.finalVideo = {
          filename: rec.filename,
          mimeType: rec.mimeType,
          size: rec.size,
          durationMs: rec.durationMs,
          url: blobUrl,
          downloadUrl: blobUrl,
        };
      }
    } else if (rec.kind === 'photo') {
      photosByIndex.set(rec.index, {
        index: rec.index,
        filename: rec.filename,
        mimeType: rec.mimeType,
        size: rec.size,
        url: blobUrl,
        downloadUrl: blobUrl,
      });
    } else if (rec.kind === 'video') {
      videosByIndex.set(rec.index, {
        index: rec.index,
        filename: rec.filename,
        mimeType: rec.mimeType,
        size: rec.size,
        durationMs: rec.durationMs,
        url: blobUrl,
        downloadUrl: blobUrl,
      });
    }
  }

  base.photos = Array.from(photosByIndex.values()).sort((a, b) => a.index - b.index);
  base.videos = Array.from(videosByIndex.values()).sort((a, b) => a.index - b.index);
  base.shareUrl = base.shareUrl || buildSessionShareUrl(base.id, deviceId);
  base.qrDataUrl = await generateQrDataUrl(base.shareUrl);
  return base;
}

interface CachedThumbEntry {
  finalPhoto: BoothSession['finalPhoto'];
  finalVideo?: BoothSession['finalVideo'];
  cachedAt: number;
  hasFinal: boolean;
}

const previewThumbCache = new Map<string, CachedThumbEntry>();
const MISSING_THUMB_TTL_MS = 45_000;

function getThumbCacheKey(sessionId: string, deviceId?: string): string {
  return `${deviceId || 'legacy'}:${sessionId}`;
}

export function invalidatePreviewThumbCache(sessionId: string, deviceId?: string): void {
  previewThumbCache.delete(getThumbCacheKey(sessionId, deviceId));
}

async function hydratePreviewThumb(s: BoothSession): Promise<BoothSession> {
  if (s.finalPhoto?.url) return s;

  const cacheKey = getThumbCacheKey(s.id, s.deviceId);
  const cached = previewThumbCache.get(cacheKey);
  if (
    cached &&
    (cached.hasFinal || Date.now() - cached.cachedAt < MISSING_THUMB_TTL_MS)
  ) {
    return {
      ...s,
      finalPhoto: cached.finalPhoto,
      finalVideo: cached.finalVideo ?? s.finalVideo,
    };
  }

  try {
    const localMedia = await getLocalSessionMedia(s.id);
    const localFinal = localMedia.find((m) => m.kind === 'final');
    if (localFinal) {
      const url = URL.createObjectURL(localFinal.blob);
      const localVid = localMedia.find((m) => m.kind === 'final-video');
      const finalPhoto = {
        filename: localFinal.filename,
        mimeType: localFinal.mimeType,
        size: localFinal.size,
        url,
        downloadUrl: url,
      };
      const finalVideo = localVid
        ? {
            filename: localVid.filename,
            mimeType: localVid.mimeType,
            size: localVid.size,
            durationMs: localVid.durationMs,
            url: URL.createObjectURL(localVid.blob),
          }
        : s.finalVideo;
      previewThumbCache.set(cacheKey, {
        finalPhoto,
        finalVideo,
        cachedAt: Date.now(),
        hasFinal: true,
      });
      return {...s, finalPhoto, finalVideo};
    }

    const assetsCol = getSessionAssetsCollectionRef(s.id, s.deviceId);
    const [snap, vidSnap] = await Promise.all([
      getDoc(doc(assetsCol, 'final')),
      getDoc(doc(assetsCol, 'final-video')),
    ]);

    let finalPhoto = s.finalPhoto;
    if (snap.exists()) {
      const asset = snap.data() as FirestoreAssetDoc;
      if (asset?.dataUrl) {
        finalPhoto = {
          filename: asset.filename || 'final.jpg',
          mimeType: asset.mimeType || 'image/jpeg',
          size: asset.size || 0,
          url: asset.dataUrl,
          downloadUrl: asset.dataUrl,
        };
      }
    }

    let finalVideo = s.finalVideo;
    if (vidSnap.exists()) {
      const vAsset = vidSnap.data() as FirestoreAssetDoc;
      const isChunked = typeof vAsset?.chunkCount === 'number' && vAsset.chunkCount > 0;
      if (vAsset?.dataUrl) {
        finalVideo = {
          filename: vAsset.filename || (vAsset.mimeType?.includes('mp4') ? 'final-video.mp4' : 'final-video.webm'),
          mimeType: vAsset.mimeType || 'video/webm',
          size: vAsset.size || 0,
          durationMs: vAsset.durationMs,
          url: vAsset.dataUrl,
          downloadUrl: vAsset.dataUrl,
        };
      } else if (isChunked) {
        // Record metadata without eagerly downloading multi-MB chunks for list/grid thumbnails
        finalVideo = {
          filename: vAsset.filename || (vAsset.mimeType?.includes('mp4') ? 'final-video.mp4' : 'final-video.webm'),
          mimeType: vAsset.mimeType || 'video/mp4',
          size: vAsset.size || 0,
          durationMs: vAsset.durationMs,
          url: '',
          downloadUrl: '',
          chunkCount: vAsset.chunkCount,
        };
      }
    }

    previewThumbCache.set(cacheKey, {
      finalPhoto,
      finalVideo,
      cachedAt: Date.now(),
      hasFinal: Boolean(finalPhoto?.url),
    });

    return {...s, finalPhoto, finalVideo};
  } catch {
    return s;
  }
}

export async function loadSessionFromFirestore(
  sessionId: string,
  hintDeviceId?: string
): Promise<BoothSession | null> {
  try {
    // 1. Check hinted device folder first
    const candidateDeviceIds = Array.from(
      new Set([hintDeviceId, getOrCreateDeviceId()].filter((x): x is string => Boolean(x && x !== 'legacy')))
    );

    for (const devId of candidateDeviceIds) {
      try {
        const snap = await getDoc(doc(db, DEVICES_COLLECTION, devId, 'sessions', sessionId));
        if (snap.exists()) {
          const base = docToBoothSession(snap.data() as FirestoreSessionDoc, devId);
          return await hydrateSessionAssets(base, devId);
        }
      } catch {
        // Try next candidate
      }
    }

    // 2. Fallback to legacy top-level /sessions/{sessionId}
    try {
      const legacySnap = await getDoc(doc(db, LEGACY_SESSIONS_COLLECTION, sessionId));
      if (legacySnap.exists()) {
        const base = docToBoothSession(legacySnap.data() as FirestoreSessionDoc, 'legacy');
        return await hydrateSessionAssets(base, 'legacy');
      }
    } catch {
      // Offline / not found
    }

    // 3. Offline fallback from IndexedDB on the originating device
    const localMedia = await getLocalSessionMedia(sessionId);
    const localSessions = await listLocalDeviceSessions(getOrCreateDeviceId());
    const localMeta = localSessions.find((s) => s.id === sessionId);
    if (localMedia.length > 0 || localMeta) {
      const base: BoothSession = {
        id: sessionId,
        deviceId: localMeta?.deviceId || getOrCreateDeviceId(),
        ownerUid: localMeta?.ownerUid || '',
        ownerEmail: localMeta?.ownerEmail || '',
        isGuest: localMeta?.isGuest ?? true,
        expiresAt: localMeta?.expiresAt || null,
        deletedAt: localMeta?.deletedAt || null,
        createdAt: localMeta?.createdAt || new Date().toISOString(),
        layoutId: (localMeta?.layoutId as LayoutId) || 'strip-4',
        filterId: (localMeta?.filterId as FilterId) || 'original',
        faceFilterId: (localMeta?.faceFilterId as FaceFilterId) || 'none',
        borderColorId: (localMeta?.borderColorId as BorderColorId) || 'white',
        stripFont: localMeta?.stripFont as ThemeFontDisplay | undefined,
        stripFontSize: localMeta?.stripFontSize as FontSizeScale | undefined,
        stripBold: Boolean(localMeta?.stripBold),
        stripItalic: Boolean(localMeta?.stripItalic),
        stripUnderline: Boolean(localMeta?.stripUnderline),
        selectedIndices: localMeta?.selectedIndices || [],
        eventTitle: localMeta?.eventTitle || 'Event Photo Booth',
        layoutFooterText: localMeta?.layoutFooterText || '',
        finalPhoto: null,
        photos: [],
        videos: [],
        shareUrl: localMeta?.shareUrl || buildSessionShareUrl(sessionId, localMeta?.deviceId),
      };
      return await hydrateSessionAssets(base, base.deviceId);
    }

    return null;
  } catch (error) {
    console.warn('Could not load session from Firestore:', error);
    return null;
  }
}

/**
 * Lists ONLY sessions taken on the current device (merged with offline IndexedDB records).
 */
export async function listMyDeviceSessions(deviceId?: string): Promise<BoothSession[]> {
  const myDeviceId = deviceId || getOrCreateDeviceId();
  const byId = new Map<string, BoothSession>();

  // 1. Offline IndexedDB sessions for this device first (instant!)
  const localMetas = await listLocalDeviceSessions(myDeviceId);
  for (const m of localMetas) {
    if (m.deletedAt) continue;
    byId.set(m.id, {
      id: m.id,
      deviceId: m.deviceId,
      ownerUid: m.ownerUid || '',
      ownerEmail: m.ownerEmail || '',
      isGuest: m.isGuest ?? true,
      expiresAt: m.expiresAt || null,
      deletedAt: m.deletedAt || null,
      createdAt: m.createdAt,
      layoutId: m.layoutId as LayoutId,
      filterId: m.filterId as FilterId,
      faceFilterId: (m.faceFilterId as FaceFilterId) || 'none',
      borderColorId: m.borderColorId as BorderColorId,
      stripFont: m.stripFont as ThemeFontDisplay | undefined,
      stripFontSize: m.stripFontSize as FontSizeScale | undefined,
      stripBold: Boolean(m.stripBold),
      stripItalic: Boolean(m.stripItalic),
      stripUnderline: Boolean(m.stripUnderline),
      selectedIndices: m.selectedIndices || [],
      eventTitle: m.eventTitle,
      layoutFooterText: m.layoutFooterText,
      finalPhoto: null,
      photos: [],
      videos: [],
      shareUrl: m.shareUrl || buildSessionShareUrl(m.id, myDeviceId),
    });
  }

  // 2. Sync remote Firestore records for THIS device folder only
  try {
    const q = query(
      collection(db, DEVICES_COLLECTION, myDeviceId, 'sessions'),
      orderBy('createdAt', 'desc'),
      limit(60)
    );
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      const s = docToBoothSession(d.data() as FirestoreSessionDoc, myDeviceId);
      if (s.deletedAt || isExpiredGuestSession(s)) continue;
      byId.set(s.id, s);
    }
  } catch {
    // Offline or no sessions yet
  }

  const sorted = Array.from(byId.values()).sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : -1
  );

  // Hydrate actual photo strip preview thumbnails for the gallery
  const hydrated = await Promise.all(sorted.slice(0, 40).map((s) => hydratePreviewThumb(s)));
  return hydrated;
}

/**
 * Uploads any sessions stored locally in IndexedDB that are missing in Firestore
 * (for example, sessions captured while offline) so they appear in Admin once online.
 */
let isSyncingLocal = false;
export async function syncPendingLocalSessionsToFirestore(deviceId?: string): Promise<number> {
  if (isSyncingLocal) return 0;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 0;
  isSyncingLocal = true;
  let uploaded = 0;

  try {
    const myDeviceId = deviceId || getOrCreateDeviceId();
    const localMetas = await listLocalDeviceSessions(myDeviceId);
    if (localMetas.length === 0) return 0;

    for (const meta of localMetas) {
      if (!meta.id || meta.deletedAt) continue;
      const docRef = doc(db, DEVICES_COLLECTION, myDeviceId, 'sessions', meta.id);
      try {
        const snap = await getDoc(docRef);
        if (snap.exists()) {
          // Ensure BOTH final photo AND final-video assets exist remotely if stored locally
          const localMedia = await getLocalSessionMedia(meta.id);
          const localFinal = localMedia.find((m) => m.kind === 'final');
          if (localFinal) {
            const finalRef = doc(db, DEVICES_COLLECTION, myDeviceId, 'sessions', meta.id, 'assets', 'final');
            const finalSnap = await getDoc(finalRef).catch(() => null);
            if (finalSnap && !finalSnap.exists()) {
              await saveSessionAssetToFirestore({
                sessionId: meta.id,
                deviceId: myDeviceId,
                kind: 'final',
                filename: localFinal.filename || 'final.jpg',
                blob: localFinal.blob,
              });
            }
          }

          const finalVidRef = doc(
            db,
            DEVICES_COLLECTION,
            myDeviceId,
            'sessions',
            meta.id,
            'assets',
            'final-video'
          );
          const finalVidSnap = await getDoc(finalVidRef).catch(() => null);
          if (finalVidSnap && !finalVidSnap.exists()) {
            const localFinalVid = localMedia.find((m) => m.kind === 'final-video');
            if (localFinalVid) {
              const ok = await saveSessionAssetToFirestore({
                sessionId: meta.id,
                deviceId: myDeviceId,
                kind: 'final-video',
                filename: localFinalVid.filename || 'final-video.mp4',
                blob: localFinalVid.blob,
                durationMs: localFinalVid.durationMs,
              });
              if (ok) {
                invalidatePreviewThumbCache(meta.id, myDeviceId);
                uploaded++;
              }
            }
          }
          continue;
        }

        const localMedia = await getLocalSessionMedia(meta.id);
        const photoCount = localMedia.filter((m) => m.kind === 'photo').length || meta.selectedIndices.length;
        const videoCount = localMedia.filter((m) => m.kind === 'video').length;

        const sessionObj: BoothSession = {
          id: meta.id,
          deviceId: myDeviceId,
          ownerUid: meta.ownerUid || '',
          ownerEmail: meta.ownerEmail || '',
          isGuest: meta.isGuest ?? true,
          expiresAt: meta.expiresAt || null,
          deletedAt: meta.deletedAt || null,
          createdAt: meta.createdAt || new Date().toISOString(),
          layoutId: (meta.layoutId as LayoutId) || 'strip-4',
          filterId: (meta.filterId as FilterId) || 'original',
          faceFilterId: (meta.faceFilterId as FaceFilterId) || 'none',
          borderColorId: (meta.borderColorId as BorderColorId) || 'white',
          stripFont: meta.stripFont as ThemeFontDisplay | undefined,
          stripFontSize: meta.stripFontSize as FontSizeScale | undefined,
          stripBold: Boolean(meta.stripBold),
          stripItalic: Boolean(meta.stripItalic),
          stripUnderline: Boolean(meta.stripUnderline),
          selectedIndices: Array.isArray(meta.selectedIndices) ? meta.selectedIndices : [],
          eventTitle: meta.eventTitle || 'Event Photo Booth',
          layoutFooterText: meta.layoutFooterText || '',
          finalPhoto: null,
          photos: [],
          videos: [],
          shareUrl: meta.shareUrl || buildSessionShareUrl(meta.id, myDeviceId),
        };

        await saveSessionToFirestore(sessionObj, {
          photoCount,
          videoCount,
          isGuest: sessionObj.isGuest,
        });

        const localFinal = localMedia.find((m) => m.kind === 'final');
        if (localFinal) {
          await saveSessionAssetToFirestore({
            sessionId: meta.id,
            deviceId: myDeviceId,
            kind: 'final',
            filename: localFinal.filename || 'final.jpg',
            blob: localFinal.blob,
          });
        }
        const localFinalVid = localMedia.find((m) => m.kind === 'final-video');
        if (localFinalVid) {
          await saveSessionAssetToFirestore({
            sessionId: meta.id,
            deviceId: myDeviceId,
            kind: 'final-video',
            filename: localFinalVid.filename || 'final-video.mp4',
            blob: localFinalVid.blob,
            durationMs: localFinalVid.durationMs,
          });
        }
        uploaded++;
      } catch {
        // Still offline or transient error; retry on next online event
      }
    }
  } finally {
    isSyncingLocal = false;
  }

  return uploaded;
}

/**
 * Subscribes to the lightweight /devices metadata collection so the Admin page
 * detects new sessions from any device in real time without polling or re-reading assets.
 */
export function subscribeAdminDeviceChanges(onDeviceActivity: () => void): () => void {
  let initialSnapshot = true;
  let lastSignature = '';

  const q = query(collection(db, DEVICES_COLLECTION), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const sig = snap.docs
        .map((d) => {
          const data = d.data();
          const ts =
            data.lastSeenAt instanceof Timestamp
              ? data.lastSeenAt.toMillis()
              : typeof data.lastSeenAt === 'string'
                ? data.lastSeenAt
                : '';
          return `${d.id}:${ts}`;
        })
        .sort()
        .join('|');

      if (initialSnapshot) {
        initialSnapshot = false;
        lastSignature = sig;
        return;
      }
      if (sig !== lastSignature) {
        lastSignature = sig;
        onDeviceActivity();
      }
    },
    (error) => {
      console.warn('Admin live device listener paused:', error);
    }
  );
}

/**
 * Admin-only: Lists ALL device folders, all sessions across devices, and legacy sessions.
 * Uses unordered queries and client-side sorting so no session with missing or string
 * createdAt is ever omitted from the Admin view, and reuses cached preview thumbnails.
 */
export async function listAllDevicesAndSessionsForAdmin(options?: {
  includeLocalSync?: boolean;
}): Promise<{
  devices: DeviceFolderSummary[];
  sessions: BoothSession[];
}> {
  // Only run local offline-queue sync when requested (initial load / reconnect)
  if (options?.includeLocalSync) {
    await syncPendingLocalSessionsToFirestore().catch(() => 0);
  }

  const devices: DeviceFolderSummary[] = [];
  const allSessions: BoothSession[] = [];
  const seenKeys = new Set<string>();

  try {
    const devSnap = await getDocs(query(collection(db, DEVICES_COLLECTION), limit(200)));
    await Promise.all(
      devSnap.docs.map(async (d) => {
        const data = d.data();
        const devId = d.id;
        const lastSeen =
          data.lastSeenAt instanceof Timestamp
            ? data.lastSeenAt.toDate().toISOString()
            : typeof data.lastSeenAt === 'string'
              ? data.lastSeenAt
              : new Date().toISOString();

        let devSessionCount = 0;
        try {
          const sSnap = await getDocs(
            query(collection(db, DEVICES_COLLECTION, devId, 'sessions'), limit(200))
          );
          devSessionCount = sSnap.size;
          for (const sd of sSnap.docs) {
            const parsed = docToBoothSession(sd.data() as FirestoreSessionDoc, devId);
            const key = `${devId}:${parsed.id}`;
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              allSessions.push(parsed);
            }
          }
        } catch (err) {
          console.warn(`Could not read sessions for device ${devId}:`, err);
        }

        devices.push({
          deviceId: devId,
          label: typeof data.label === 'string' && data.label.trim() ? data.label : devId,
          sessionCount: devSessionCount,
          lastSeenAt: lastSeen,
        });
      })
    );
  } catch (err) {
    console.warn('Could not list devices for admin:', err);
  }

  // Also include legacy top-level /sessions (firestore.rules caps list limit at 100)
  try {
    const legacySnap = await getDocs(
      query(collection(db, LEGACY_SESSIONS_COLLECTION), limit(100))
    );
    if (legacySnap.size > 0) {
      devices.push({
        deviceId: 'legacy',
        label: 'Earlier Booth Sessions',
        sessionCount: legacySnap.size,
        lastSeenAt: new Date().toISOString(),
      });
      for (const d of legacySnap.docs) {
        const parsed = docToBoothSession(d.data() as FirestoreSessionDoc, 'legacy');
        const key = `legacy:${parsed.id}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          allSessions.push(parsed);
        }
      }
    }
  } catch {
    // Non-admin or no legacy sessions
  }

  const sorted = allSessions.sort((a, b) => {
    const ta = Date.parse(a.createdAt) || 0;
    const tb = Date.parse(b.createdAt) || 0;
    return tb - ta;
  });

  // Hydrate thumbnails in parallel chunks — cached entries return immediately (0 reads)
  const toHydrate = sorted.slice(0, 200);
  const rest = sorted.slice(200);
  const hydrated: BoothSession[] = [];
  const CHUNK = 16;
  for (let i = 0; i < toHydrate.length; i += CHUNK) {
    const batch = toHydrate.slice(i, i + CHUNK);
    const done = await Promise.all(batch.map((s) => hydratePreviewThumb(s)));
    hydrated.push(...done);
  }

  devices.sort((a, b) => (a.lastSeenAt < b.lastSeenAt ? 1 : -1));
  return {devices, sessions: [...hydrated, ...rest]};
}

export async function softDeleteFirestoreSession(
  sessionId: string,
  deviceId?: string
): Promise<void> {
  const ref = getSessionDocRef(sessionId, deviceId);
  try {
    await updateDoc(ref, {
      deletedAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, ref.path);
  }
}

export async function recoverFirestoreSession(
  sessionId: string,
  deviceId?: string
): Promise<void> {
  const ref = getSessionDocRef(sessionId, deviceId);
  try {
    await updateDoc(ref, {
      deletedAt: '',
      expiresAt: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, ref.path);
  }
}

export async function deleteFirestoreSession(
  sessionId: string,
  deviceId?: string
): Promise<void> {
  const ref = getSessionDocRef(sessionId, deviceId);
  try {
    const assetsSnap = await getDocs(
      query(getSessionAssetsCollectionRef(sessionId, deviceId), limit(30))
    ).catch(() => null);
    if (assetsSnap) {
      await Promise.allSettled(
        assetsSnap.docs.map(async (d) => {
          const chunksSnap = await getDocs(
            query(collection(d.ref, 'chunks'), limit(MAX_CHUNKS_PER_ASSET))
          ).catch(() => null);
          if (chunksSnap && !chunksSnap.empty) {
            await Promise.allSettled(chunksSnap.docs.map((c) => deleteDoc(c.ref)));
          }
          await deleteDoc(d.ref);
        })
      );
    }
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, ref.path);
  }
}

export async function loadSettingsFromFirestore(): Promise<BoothSettings | null> {
  try {
    const snap = await getDoc(doc(db, 'settings', SETTINGS_DOC_PATH));
    if (!snap.exists()) return null;
    return snap.data() as BoothSettings;
  } catch {
    return null;
  }
}

export async function saveSettingsToFirestore(settings: BoothSettings): Promise<void> {
  try {
    const payload: BoothSettings = {
      brandName: clampString(settings.brandName, 48, "Sammy's") || "Sammy's",
      eventTitle: clampString(settings.eventTitle, 80, 'The Winter Gala 2026') || 'The Winter Gala 2026',
      welcomeMessage: clampString(settings.welcomeMessage, 400, 'Step into the frame!'),
      layoutFooterText: clampString(settings.layoutFooterText, 240, ''),
      countdownSeconds: Math.min(15, Math.max(2, Math.round(Number(settings.countdownSeconds) || 5))),
      enabledLayouts: settings.enabledLayouts.slice(0, 4),
      instructions: settings.instructions.slice(0, 5),
      theme: settings.theme,
      boothPin: '',
      boothPinEnabled: false,
      updatedAt: settings.updatedAt || new Date().toISOString(),
    };
    await setDoc(doc(db, 'settings', SETTINGS_DOC_PATH), payload);
  } catch (error) {
    console.warn('Could not sync settings to Firestore:', error);
  }
}

export interface VideoRecoveryResult {
  recovered: NonNullable<BoothSession['finalVideo']> | null;
  source: 'local-final' | 'rebuilt-clips' | 'none';
  message: string;
}

/**
 * Attempts to recover a missing moving video strip by:
 * 1) Finding a locally stored `final-video` in IndexedDB on this device and uploading it (compressed if needed) to Firestore.
 * 2) Rebuilding the moving strip from raw countdown clips (`video-0..8`) if stored locally or in Firestore, then saving it.
 */
export async function recoverSessionVideo(session: BoothSession): Promise<VideoRecoveryResult> {
  const isLegacy = !session.deviceId || session.deviceId === 'legacy';
  const devId = isLegacy ? undefined : session.deviceId;
  const localMedia = await getLocalSessionMedia(session.id);

  // 1. Check if this device still has the rendered final-video in IndexedDB
  const localFinalVid = localMedia.find((m) => m.kind === 'final-video' && m.blob.size > 0);
  if (localFinalVid) {
    const workingBlob = localFinalVid.blob;
    const workingMime = (localFinalVid.mimeType || workingBlob.type || 'video/mp4').split(';')[0];
    const workingName = localFinalVid.filename || (workingMime.includes('mp4') ? 'final-video.mp4' : 'final-video.webm');
    const workingDur = localFinalVid.durationMs;

    const synced = await saveSessionAssetToFirestore({
      sessionId: session.id,
      deviceId: devId,
      isLegacy,
      kind: 'final-video',
      filename: workingName,
      blob: workingBlob,
      durationMs: workingDur,
    });
    invalidatePreviewThumbCache(session.id, session.deviceId);
    const localUrl = URL.createObjectURL(workingBlob);
    return {
      recovered: {
        filename: workingName,
        mimeType: workingMime,
        size: workingBlob.size,
        durationMs: workingDur,
        url: localUrl,
        downloadUrl: localUrl,
      },
      source: 'local-final',
      message: synced
        ? 'Recovered full-quality video from this device and synced it to the cloud!'
        : 'Recovered video from this device (could not sync to cloud right now).',
    };
  }

  // 2. Otherwise check if raw countdown clips (local IndexedDB or Firestore) still exist and rebuild the strip
  const localClipByIndex = new Map<number, {blob: Blob; durationMs?: number}>();
  const localPhotoUrlByIndex = new Map<number, string>();
  const createdUrls: string[] = [];

  for (const rec of localMedia) {
    if (rec.kind === 'video' && rec.blob.size > 0) {
      localClipByIndex.set(rec.index, {blob: rec.blob, durationMs: rec.durationMs});
    } else if (rec.kind === 'photo' && rec.blob.size > 0) {
      const u = URL.createObjectURL(rec.blob);
      createdUrls.push(u);
      localPhotoUrlByIndex.set(rec.index, u);
    }
  }

  // Also check any remote video URLs attached to session.videos
  if (localClipByIndex.size === 0 && session.videos?.length > 0) {
    for (const v of session.videos) {
      if (!v.url) continue;
      try {
        const res = await fetch(v.url);
        if (!res.ok) continue;
        const blob = await res.blob();
        if (blob.size > 0) {
          localClipByIndex.set(v.index, {blob, durationMs: v.durationMs});
        }
      } catch {
        // Skip unreachable clips
      }
    }
  }

  if (localClipByIndex.size > 0) {
    const indices =
      session.selectedIndices.length > 0
        ? session.selectedIndices
        : Array.from(localClipByIndex.keys()).sort((a, b) => a - b);

    const slots = indices.map((idx) => {
      const clip = localClipByIndex.get(idx);
      const remotePhoto = session.photos.find((p) => p.index === idx)?.url;
      return {
        photoUrl: localPhotoUrlByIndex.get(idx) || remotePhoto,
        videoBlob: clip?.blob || null,
        durationMs: clip?.durationMs,
      };
    });

    try {
      const rebuilt = await renderVideoStrip({
        layoutId: session.layoutId,
        filterId: session.filterId,
        faceFilterId: session.faceFilterId || 'none',
        borderColorId: session.borderColorId,
        slots,
        eventTitle: session.eventTitle || 'Event Photo Booth',
        footerText: session.layoutFooterText || '',
        fontDisplay: session.stripFont,
        fontSizeScale: session.stripFontSize,
        fontBold: session.stripBold,
        fontItalic: session.stripItalic,
        fontUnderline: session.stripUnderline,
      });

      const filename = `final-video.${rebuilt.extension}`;
      await saveLocalMedia({
        sessionId: session.id,
        deviceId: devId,
        kind: 'final-video',
        filename,
        blob: rebuilt.blob,
        durationMs: rebuilt.durationMs,
      });
      const synced = await saveSessionAssetToFirestore({
        sessionId: session.id,
        deviceId: devId,
        isLegacy,
        kind: 'final-video',
        filename,
        blob: rebuilt.blob,
        durationMs: rebuilt.durationMs,
      });
      invalidatePreviewThumbCache(session.id, session.deviceId);
      const url = URL.createObjectURL(rebuilt.blob);
      return {
        recovered: {
          filename,
          mimeType: rebuilt.mimeType,
          size: rebuilt.blob.size,
          durationMs: rebuilt.durationMs,
          url,
          downloadUrl: url,
        },
        source: 'rebuilt-clips',
        message: synced
          ? 'Rebuilt moving video strip from saved clips and synced it to the cloud!'
          : 'Rebuilt moving video strip from saved clips on this device.',
      };
    } catch (err) {
      return {
        recovered: null,
        source: 'none',
        message:
          err instanceof Error
            ? `Found clips, but could not rebuild video: ${err.message}`
            : 'Found clips, but could not rebuild video in this browser.',
      };
    } finally {
      for (const u of createdUrls) URL.revokeObjectURL(u);
    }
  }

  return {
    recovered: null,
    source: 'none',
    message:
      'No saved video or raw clips were found on this device or in the cloud for this session. If it was taken on another device, open this link there to check its local storage.',
  };
}
