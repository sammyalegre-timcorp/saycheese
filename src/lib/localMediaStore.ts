const DB_NAME = 'sammys-photobooth-media';
const DB_VERSION = 1;
const STORE_NAME = 'media';

interface StoredMediaRecord {
  key: string;
  sessionId: string;
  kind: 'final' | 'final-video' | 'photo' | 'video';
  index: number;
  filename: string;
  mimeType: string;
  size: number;
  durationMs?: number;
  blob: Blob;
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
  if (items.length === 0) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const item of items) {
        store.delete(item.key);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
