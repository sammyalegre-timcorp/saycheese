import JSZip from 'jszip';
import type {BoothSession} from '../shared/types.ts';

function sanitizeFilename(input: string, fallback = 'photo'): string {
  const cleaned = input
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 48);
  return cleaned || fallback;
}

function getExtensionFromMime(mimeType: string, fallback: string): string {
  const lower = (mimeType || '').toLowerCase();
  if (lower.includes('png')) return 'png';
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg';
  if (lower.includes('mp4')) return 'mp4';
  if (lower.includes('webm')) return 'webm';
  if (lower.includes('quicktime')) return 'mov';
  return fallback;
}

function formatDateStamp(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return 'date';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function fetchMediaAsBlob(url: string): Promise<Blob | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Downloads all selected session photos (and optional videos) at once.
 * A single selected photo downloads directly; multiple items are packaged into
 * one ZIP archive so browsers and phones don't block simultaneous downloads.
 */
export async function downloadSelectedSessions(
  sessions: BoothSession[],
  options?: {includeVideos?: boolean; zipPrefix?: string}
): Promise<{downloaded: number; skipped: number}> {
  if (sessions.length === 0) return {downloaded: 0, skipped: 0};

  const includeVideos = Boolean(options?.includeVideos);
  const entries: {filename: string; blob: Blob}[] = [];
  let skipped = 0;

  for (let i = 0; i < sessions.length; i++) {
    const s = sessions[i];
    const baseName = `${sanitizeFilename(s.eventTitle || 'photo-strip')}_${formatDateStamp(s.createdAt)}_${s.id.slice(0, 8)}`;

    if (s.finalPhoto?.url) {
      const blob = await fetchMediaAsBlob(s.finalPhoto.url);
      if (blob && blob.size > 0) {
        const ext = getExtensionFromMime(blob.type || s.finalPhoto.mimeType, 'jpg');
        entries.push({filename: `${baseName}.${ext}`, blob});
      } else {
        skipped++;
      }
    } else {
      skipped++;
    }

    if (includeVideos && s.finalVideo?.url) {
      const vBlob = await fetchMediaAsBlob(s.finalVideo.url);
      if (vBlob && vBlob.size > 0) {
        const vExt = getExtensionFromMime(vBlob.type || s.finalVideo.mimeType, 'mp4');
        entries.push({filename: `${baseName}-video.${vExt}`, blob: vBlob});
      }
    }
  }

  if (entries.length === 0) {
    return {downloaded: 0, skipped};
  }

  // Single file downloads directly without zipping
  if (entries.length === 1) {
    triggerBlobDownload(entries[0].blob, entries[0].filename);
    return {downloaded: 1, skipped};
  }

  const zip = new JSZip();
  const usedNames = new Set<string>();
  for (const entry of entries) {
    let name = entry.filename;
    let counter = 2;
    while (usedNames.has(name)) {
      const dotIdx = entry.filename.lastIndexOf('.');
      name =
        dotIdx > 0
          ? `${entry.filename.slice(0, dotIdx)}-${counter}${entry.filename.slice(dotIdx)}`
          : `${entry.filename}-${counter}`;
      counter++;
    }
    usedNames.add(name);
    zip.file(name, entry.blob);
  }

  const zipBlob = await zip.generateAsync({type: 'blob'});
  const stamp = formatDateStamp(new Date().toISOString());
  const prefix = sanitizeFilename(options?.zipPrefix || 'photobooth-photos', 'photobooth-photos');
  triggerBlobDownload(zipBlob, `${prefix}-${stamp}.zip`);

  return {downloaded: entries.length, skipped};
}
