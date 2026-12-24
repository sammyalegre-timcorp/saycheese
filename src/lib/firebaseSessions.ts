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
import type {BoothSession, BorderColorId, FilterId, LayoutId} from '../shared/types.ts';
import {db, handleFirestoreError, OperationType} from './firebase.ts';

const SESSIONS_COLLECTION = 'sessions';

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
    shareUrl: data.shareUrl || undefined,
  };
}

export async function saveSessionToFirestore(session: BoothSession): Promise<void> {
  const path = `${SESSIONS_COLLECTION}/${session.id}`;
  const docRef = doc(db, SESSIONS_COLLECTION, session.id);

  const photoUrls = sanitizeUrlList(session.photos.map((p) => p.url), 9);
  const videoUrls = sanitizeUrlList(session.videos.map((v) => v.url), 9);
  const selectedIndices = session.selectedIndices
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 8)
    .slice(0, 6);

  const finalPhotoUrl =
    session.finalPhoto?.url && session.finalPhoto.url.length <= 512
      ? session.finalPhoto.url
      : '';
  const finalPhotoDownloadUrl =
    session.finalPhoto?.downloadUrl && session.finalPhoto.downloadUrl.length <= 512
      ? session.finalPhoto.downloadUrl
      : '';
  const shareUrl =
    session.shareUrl && session.shareUrl.length <= 512 ? session.shareUrl : '';

  const basePayload = {
    id: session.id.slice(0, 48),
    eventTitle: clampString(session.eventTitle, 80, 'Event Photo Booth') || 'Event Photo Booth',
    layoutFooterText: clampString(session.layoutFooterText, 120, ''),
    layoutId: session.layoutId,
    filterId: session.filterId,
    borderColorId: session.borderColorId,
    selectedIndices,
    photoCount: Math.min(9, Math.max(0, Math.round(photoUrls.length))),
    videoCount: Math.min(9, Math.max(0, Math.round(videoUrls.length))),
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
    await deleteDoc(doc(db, SESSIONS_COLLECTION, sessionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
