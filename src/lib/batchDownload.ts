import JSZip from 'jszip';
import type {BoothSession} from '../shared/types.ts';
import {loadSessionFromFirestore} from './firebaseSessions.ts';

export type ZipFolderMode = 'per-session' | 'single-folder';

export interface BatchDownloadOptions {
  folderMode: ZipFolderMode;
  includeVideos: boolean;
  onProgress?: (message: string) => void;
  zipLabel?: string;
}

export interface BatchDownloadResult {
  downloadedSessions: number;
  downloadedFiles: number;
  skippedSessions: number;
}

function sanitizeFilePart(raw: string, fallback = 'Event'): string {
  const cleaned = raw
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
  return cleaned || fallback;
}

function formatYmd(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function inferImageExtension(mimeType?: string, filename?: string, url?: string): string {
  const m = (mimeType || '').toLowerCase();
  const f = (filename || '').toLowerCase();
  const u = (url || '').toLowerCase();
  if (m.includes('png') || f.endsWith('.png') || u.startsWith('data:image/png')) return 'png';
  if (m.includes('webp') || f.endsWith('.webp') || u.startsWith('data:image/webp')) return 'webp';
  return 'jpg';
}

function inferVideoExtension(mimeType?: string, filename?: string, url?: string): string {
  const m = (mimeType || '').toLowerCase();
  const f = (filename || '').toLowerCase();
  const u = (url || '').toLowerCase();
  if (m.includes('mp4') || f.endsWith('.mp4') || u.startsWith('data:video/mp4')) return 'mp4';
  if (m.includes('quicktime') || f.endsWith('.mov') || u.startsWith('data:video/quicktime')) return 'mov';
  return 'webm';
}

async function fetchMediaBlob(url: string): Promise<Blob | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return blob.size > 0 ? blob : null;
  } catch {
    return null;
  }
}

export function formatSessionBaseName(session: BoothSession, indexOneBased: number): string {
  const eventPart = sanitizeFilePart(session.eventTitle || 'Event', 'Event');
  const datePart = formatYmd(session.createdAt);
  const numPart = String(indexOneBased).padStart(3, '0');
  return `${eventPart} - ${datePart} - ${numPart}`;
}

export async function downloadSessionsZip(
  sessions: BoothSession[],
  options: BatchDownloadOptions
): Promise<BatchDownloadResult> {
  if (sessions.length === 0) {
    return {downloadedSessions: 0, downloadedFiles: 0, skippedSessions: 0};
  }

  const zip = new JSZip();
  let downloadedFiles = 0;
  let downloadedSessions = 0;
  let skippedSessions = 0;

  for (let i = 0; i < sessions.length; i++) {
    const initial = sessions[i];
    options.onProgress?.(`Preparing session ${i + 1} of ${sessions.length}...`);

    let session = initial;
    const missingPhoto = !session.finalPhoto?.url;
    const missingVideo = options.includeVideos && !session.finalVideo?.url;

    if (missingPhoto || missingVideo) {
      const hydrated = await loadSessionFromFirestore(
        session.id,
        session.deviceId && session.deviceId !== 'legacy' ? session.deviceId : undefined
      );
      if (hydrated) {
        session = {
          ...session,
          finalPhoto: session.finalPhoto?.url ? session.finalPhoto : hydrated.finalPhoto,
          finalVideo: session.finalVideo?.url ? session.finalVideo : hydrated.finalVideo,
        };
      }
    }

    const baseName = formatSessionBaseName(session, i + 1);
    const prefix = options.folderMode === 'per-session' ? `${baseName}/` : '';
    let gotAny = false;

    if (session.finalPhoto?.url) {
      const photoBlob = await fetchMediaBlob(session.finalPhoto.url);
      if (photoBlob) {
        const ext = inferImageExtension(
          photoBlob.type || session.finalPhoto.mimeType,
          session.finalPhoto.filename,
          session.finalPhoto.url
        );
        zip.file(`${prefix}${baseName}.${ext}`, photoBlob);
        downloadedFiles++;
        gotAny = true;
      }
    }

    if (options.includeVideos && session.finalVideo?.url) {
      const videoBlob = await fetchMediaBlob(session.finalVideo.url);
      if (videoBlob) {
        const ext = inferVideoExtension(
          videoBlob.type || session.finalVideo.mimeType,
          session.finalVideo.filename,
          session.finalVideo.url
        );
        zip.file(`${prefix}${baseName}.${ext}`, videoBlob);
        downloadedFiles++;
        gotAny = true;
      }
    }

    if (gotAny) {
      downloadedSessions++;
    } else {
      skippedSessions++;
    }
  }

  if (downloadedFiles === 0) {
    return {downloadedSessions: 0, downloadedFiles: 0, skippedSessions};
  }

  options.onProgress?.(`Zipping ${downloadedFiles} file${downloadedFiles === 1 ? '' : 's'}...`);
  const zipBlob = await zip.generateAsync({type: 'blob', compression: 'STORE'});
  const safeLabel = sanitizeFilePart(options.zipLabel || 'PhotoBooth Export', 'PhotoBooth Export');
  const modeSuffix = options.folderMode === 'per-session' ? 'By Session' : 'All In One';
  const today = formatYmd(new Date().toISOString());
  const zipFilename = `${safeLabel} - ${modeSuffix} - ${today}.zip`;

  const objectUrl = URL.createObjectURL(zipBlob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = zipFilename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);

  return {downloadedSessions, downloadedFiles, skippedSessions};
}
