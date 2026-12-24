import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import type {
  BoothSession,
  BoothSettings,
  BorderColorId,
  FilterId,
  LayoutId,
  SessionMediaFile,
} from '../shared/types.ts';
import {db, handleFirestoreError, OperationType} from './firebase.ts';
import {getLocalSessionMedia} from './localMediaStore.ts';
import {buildSessionShareUrl, generateQrDataUrl} from './qr.ts';

const SESSIONS_COLLECTION = 'sessions';
const SETTINGS_DOC_PATH = 'booth';
const MAX_ASSET_DATA_URL_LEN = 940_000;

export interface FirestoreSessionDoc {
  id: string;
  eventTitle: string;
  layoutFooterText: string;
  layoutId: LayoutId;
  filterId: FilterId;
  borderColorId: BorderColorId;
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

interface FirestoreAssetDoc {
  kind: 'final' | 'final-video' | 'photo' | 'video';
  index: number;
  filename: string;
  mimeType: string;
  size: number;
  dataUrl: string;
  durationMs?: number;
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

function docToBoothSession(data: FirestoreSessionDoc): BoothSession {
  const createdIso =
    data.createdAt instanceof Timestamp
      ? data.createdAt.toDate().toISOString()
      : typeof data.createdAt === 'string'
        ? data.createdAt
        : new Date().toISOString();

  return {
    id: data.id,
    createdAt: createdIso,
    layoutId: data.layoutId,
    filterId: data.filterId,
    borderColorId: data.borderColorId,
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
      filename: extractFilename(url, `video-${idx}.webm`),
      mimeType: 'video/webm',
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

      // Retry slightly smaller if still over cap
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

export async function saveSessionAssetToFirestore(params: {
  sessionId: string;
  kind: 'final' | 'final-video' | 'photo' | 'video';
  index?: number;
  filename: string;
  blob: Blob;
  durationMs?: number;
}): Promise<boolean> {
  const isSingle = params.kind === 'final' || params.kind === 'final-video';
  const idx = isSingle ? 0 : Math.min(8, Math.max(0, Math.round(params.index ?? 0)));
  const assetId = isSingle ? params.kind : `${params.kind}-${idx}`;

  let dataUrl = '';
  let mimeType = (params.blob.type || '').split(';')[0].trim().toLowerCase();
  let approxSize = params.blob.size;
  let filename = params.filename;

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
    // Only sync compact video files directly into Firestore subcollection docs (< 1 MB limit)
    if (params.blob.size > 700_000) {
      return false;
    }
    if (!['video/webm', 'video/mp4', 'video/quicktime'].includes(mimeType)) {
      mimeType = filename.endsWith('.mp4') ? 'video/mp4' : 'video/webm';
    }
    dataUrl = await blobToDataUrl(params.blob);
    if (dataUrl.length > MAX_ASSET_DATA_URL_LEN) {
      return false;
    }
    // Strip codec params from data URL header so it strictly matches Firestore mime validation
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx > 0) {
      const base64Part = dataUrl.slice(commaIdx + 1);
      dataUrl = `data:${mimeType};base64,${base64Part}`;
    }
  }

  const docRef = doc(db, SESSIONS_COLLECTION, params.sessionId, 'assets', assetId);
  const payload: Record<string, unknown> = {
    kind: params.kind,
    index: idx,
    filename: filename.slice(0, 80),
    mimeType,
    size: Math.min(1_048_576, Math.max(0, Math.round(approxSize))),
    dataUrl,
    updatedAt: serverTimestamp(),
  };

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
    await setDoc(docRef, payload);
    return true;
  } catch (error) {
    console.warn(`Could not save session asset ${assetId}:`, error);
    return false;
  }
}

export async function saveSessionToFirestore(
  session: BoothSession,
  countsOverride?: {photoCount?: number; videoCount?: number}
): Promise<void> {
  const path = `${SESSIONS_COLLECTION}/${session.id}`;
  const docRef = doc(db, SESSIONS_COLLECTION, session.id);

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
  const rawShareUrl = session.shareUrl || buildSessionShareUrl(session.id);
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

  const basePayload = {
    id: session.id.slice(0, 48),
    eventTitle: clampString(session.eventTitle, 80, 'Event Photo Booth') || 'Event Photo Booth',
    layoutFooterText: clampString(session.layoutFooterText, 240, ''),
    layoutId: session.layoutId,
    filterId: session.filterId,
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

  try {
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

export async function loadSessionFromFirestore(sessionId: string): Promise<BoothSession | null> {
  try {
    const docRef = doc(db, SESSIONS_COLLECTION, sessionId);
    const snap = await getDoc(docRef);

    // Load any locally stored IndexedDB blobs on the same device as a fallback
    const localMedia = await getLocalSessionMedia(sessionId);

    if (!snap.exists() && localMedia.length === 0) {
      return null;
    }

    const base: BoothSession = snap.exists()
      ? docToBoothSession(snap.data() as FirestoreSessionDoc)
      : {
          id: sessionId,
          createdAt: new Date().toISOString(),
          layoutId: 'strip-4',
          filterId: 'original',
          borderColorId: 'white',
          selectedIndices: [],
          eventTitle: 'Event Photo Booth',
          layoutFooterText: '',
          finalPhoto: null,
          photos: [],
          videos: [],
          shareUrl: buildSessionShareUrl(sessionId),
        };

    // Hydrate cross-device media from Firestore assets subcollection
    const photosByIndex = new Map<number, SessionMediaFile>();
    for (const p of base.photos) {
      photosByIndex.set(p.index, p);
    }
    const videosByIndex = new Map<number, SessionMediaFile>();
    for (const v of base.videos) {
      videosByIndex.set(v.index, v);
    }

    try {
      const assetsQuery = query(
        collection(db, SESSIONS_COLLECTION, sessionId, 'assets'),
        limit(25)
      );
      const assetsSnap = await getDocs(assetsQuery);
      for (const d of assetsSnap.docs) {
        const asset = d.data() as FirestoreAssetDoc;
        if (!asset?.dataUrl) continue;
        if (asset.kind === 'final') {
          base.finalPhoto = {
            filename: asset.filename || 'final.jpg',
            mimeType: asset.mimeType || 'image/jpeg',
            size: asset.size || 0,
            url: asset.dataUrl,
            downloadUrl: asset.dataUrl,
          };
        } else if (asset.kind === 'final-video') {
          base.finalVideo = {
            filename: asset.filename || 'final-video.webm',
            mimeType: asset.mimeType || 'video/webm',
            size: asset.size || 0,
            durationMs: asset.durationMs,
            url: asset.dataUrl,
            downloadUrl: asset.dataUrl,
          };
        } else if (asset.kind === 'photo') {
          photosByIndex.set(asset.index, {
            index: asset.index,
            filename: asset.filename || `photo-${asset.index}.jpg`,
            mimeType: asset.mimeType || 'image/jpeg',
            size: asset.size || 0,
            url: asset.dataUrl,
            downloadUrl: asset.dataUrl,
          });
        } else if (asset.kind === 'video') {
          videosByIndex.set(asset.index, {
            index: asset.index,
            filename: asset.filename || `video-${asset.index}.webm`,
            mimeType: asset.mimeType || 'video/webm',
            size: asset.size || 0,
            durationMs: asset.durationMs,
            url: asset.dataUrl,
            downloadUrl: asset.dataUrl,
          });
        }
      }
    } catch {
      // Proceed with available metadata/local media
    }

    // Prefer IndexedDB full-resolution blobs on the originating booth device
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
        base.finalVideo = {
          filename: rec.filename,
          mimeType: rec.mimeType,
          size: rec.size,
          durationMs: rec.durationMs,
          url: blobUrl,
          downloadUrl: blobUrl,
        };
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
    base.shareUrl = base.shareUrl || buildSessionShareUrl(sessionId);
    base.qrDataUrl = await generateQrDataUrl(base.shareUrl);
    return base;
  } catch (error) {
    console.warn('Could not load session from Firestore:', error);
    return null;
  }
}

export async function listFirestoreSessions(maxCount = 50): Promise<BoothSession[]> {
  try {
    const q = query(
      collection(db, SESSIONS_COLLECTION),
      orderBy('createdAt', 'desc'),
      limit(Math.min(100, Math.max(1, maxCount)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => docToBoothSession(d.data() as FirestoreSessionDoc));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, SESSIONS_COLLECTION);
  }
}

export async function deleteFirestoreSession(sessionId: string): Promise<void> {
  const path = `${SESSIONS_COLLECTION}/${sessionId}`;
  try {
    const assetsQuery = query(
      collection(db, SESSIONS_COLLECTION, sessionId, 'assets'),
      limit(30)
    );
    const assetsSnap = await getDocs(assetsQuery).catch(() => null);
    if (assetsSnap) {
      await Promise.allSettled(assetsSnap.docs.map((d) => deleteDoc(d.ref)));
    }
    await deleteDoc(doc(db, SESSIONS_COLLECTION, sessionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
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
    const cleanedPin = (settings.boothPin ?? '1234').replace(/\D/g, '').slice(0, 8);
    const payload: BoothSettings = {
      brandName: clampString(settings.brandName, 48, "Sammy's") || "Sammy's",
      eventTitle: clampString(settings.eventTitle, 80, 'The Winter Gala 2026') || 'The Winter Gala 2026',
      welcomeMessage: clampString(settings.welcomeMessage, 400, 'Step into the frame!'),
      layoutFooterText: clampString(settings.layoutFooterText, 240, ''),
      countdownSeconds: Math.min(15, Math.max(2, Math.round(Number(settings.countdownSeconds) || 5))),
      enabledLayouts: settings.enabledLayouts.slice(0, 4),
      instructions: settings.instructions.slice(0, 5),
      theme: settings.theme,
      boothPin: cleanedPin.length >= 4 || cleanedPin.length === 0 ? cleanedPin : '1234',
      boothPinEnabled: settings.boothPinEnabled !== false,
      updatedAt: settings.updatedAt || new Date().toISOString(),
    };
    await setDoc(doc(db, 'settings', SETTINGS_DOC_PATH), payload);
  } catch (error) {
    console.warn('Could not sync settings to Firestore:', error);
  }
}
