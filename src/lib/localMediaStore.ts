const DB_NAME = 'sammys-photobooth-media';
const DB_VERSION = 2;
const STORE_NAME = 'media';
const SESSIONS_STORE = 'sessions';

export interface StoredMediaRecord {
  key: string;
  sessionId: string;
  deviceId?: string;
  kind: 'final' | 'final-video' | 'photo' | 'video';
  index: number;
  filename: string;
  mimeType: string;
  size: number;
  durationMs?: number;
  blob: Blob;
  savedAt: number;
}

export interface StoredSessionMeta {
  id: string;
  deviceId: string;
  ownerUid?: string;
  ownerEmail?: string;
  isGuest?: boolean;
  expiresAt?: string | null;
  deletedAt?: string | null;
  createdAt: string;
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
  shareUrl?: string;
  savedAt: number;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, {keyPath: 'key'});
          store.createIndex('sessionId', 'sessionId', {unique: false});
        }
        if (!db.objectStoreNames.contains(SESSIONS_STORE)) {
          const sStore = db.createObjectStore(SESSIONS_STORE, {keyPath: 'id'});
          sStore.createIndex('deviceId', 'deviceId', {unique: false});
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function mediaKey(
  sessionId: string,
  kind: 'final' | 'final-video' | 'photo' | 'video',
  index = 0
): string {
  return kind === 'final' || kind === 'final-video'
    ? `${sessionId}:${kind}`
    : `${sessionId}:${kind}:${index}`;
}

export async function saveLocalMedia(params: {
  sessionId: string;
  deviceId?: string;
  kind: 'final' | 'final-video' | 'photo' | 'video';
  index?: number;
  filename: string;
  blob: Blob;
  durationMs?: number;
}): Promise<void> {
  const db = await openDb();
  if (!db) return;
  const idx = params.kind === 'final' || params.kind === 'final-video' ? 0 : params.index ?? 0;
  const record: StoredMediaRecord = {
    key: mediaKey(params.sessionId, params.kind, idx),
    sessionId: params.sessionId,
    deviceId: params.deviceId,
    kind: params.kind,
    index: idx,
    filename: params.filename,
    mimeType: params.blob.type || 'application/octet-stream',
    size: params.blob.size,
    durationMs: params.durationMs,
    blob: params.blob,
    savedAt: Date.now(),
  };

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveLocalSessionMeta(meta: Omit<StoredSessionMeta, 'savedAt'>): Promise<void> {
  const db = await openDb();
  if (!db) return;
  const record: StoredSessionMeta = {
    ...meta,
    savedAt: Date.now(),
  };
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(SESSIONS_STORE, 'readwrite');
      tx.objectStore(SESSIONS_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function listLocalDeviceSessions(deviceId: string): Promise<StoredSessionMeta[]> {
  const db = await openDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(SESSIONS_STORE, 'readonly');
      const index = tx.objectStore(SESSIONS_STORE).index('deviceId');
      const req = index.getAll(deviceId);
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as StoredSessionMeta[]) : [];
        resolve(list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)));
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function getLocalSessionMedia(sessionId: string): Promise<StoredMediaRecord[]> {
  const db = await openDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const index = tx.objectStore(STORE_NAME).index('sessionId');
      const req = index.getAll(sessionId);
      req.onsuccess = () => {
        resolve(Array.isArray(req.result) ? (req.result as StoredMediaRecord[]) : []);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function deleteLocalSessionMedia(sessionId: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  const items = await getLocalSessionMedia(sessionId);
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([STORE_NAME, SESSIONS_STORE], 'readwrite');
      const mStore = tx.objectStore(STORE_NAME);
      for (const item of items) {
        mStore.delete(item.key);
      }
      tx.objectStore(SESSIONS_STORE).delete(sessionId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
