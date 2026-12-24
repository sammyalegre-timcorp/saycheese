import type {
  BoothSession,
  BoothSettings,
  BoothTheme,
  BorderColorId,
  FilterId,
  LayoutId,
} from '../shared/types.ts';

export interface ApiError extends Error {
  status?: number;
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      data && typeof data.error === 'string'
        ? data.error
        : `Request failed (${res.status})`;
    const err: ApiError = new Error(message);
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export async function fetchBoothSettings(): Promise<BoothSettings> {
  const res = await fetch('/api/settings', {cache: 'no-store'});
  return parseJson<BoothSettings>(res);
}

export async function createBoothSession(layoutId: LayoutId): Promise<BoothSession> {
  const res = await fetch('/api/sessions', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({layoutId}),
  });
  return parseJson<BoothSession>(res);
}

export async function uploadSessionMedia(params: {
  sessionId: string;
  kind: 'photo' | 'video' | 'final';
  blob: Blob;
  filename: string;
  index?: number;
  durationMs?: number;
}): Promise<{ok: boolean; filename: string; url: string; downloadUrl?: string}> {
  const form = new FormData();
  form.append('kind', params.kind);
  if (typeof params.index === 'number') {
    form.append('index', String(params.index));
  }
  if (typeof params.durationMs === 'number') {
    form.append('durationMs', String(params.durationMs));
  }
  form.append('file', params.blob, params.filename);

  const res = await fetch(`/api/sessions/${encodeURIComponent(params.sessionId)}/media`, {
    method: 'POST',
    body: form,
  });
  return parseJson(res);
}

export async function finalizeBoothSession(params: {
  sessionId: string;
  layoutId: LayoutId;
  filterId: FilterId;
  borderColorId: BorderColorId;
  selectedIndices: number[];
}): Promise<BoothSession> {
  const res = await fetch(
    `/api/sessions/${encodeURIComponent(params.sessionId)}/finalize`,
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        layoutId: params.layoutId,
        filterId: params.filterId,
        borderColorId: params.borderColorId,
        selectedIndices: params.selectedIndices,
      }),
    }
  );
  return parseJson<BoothSession>(res);
}

export async function fetchBoothSession(sessionId: string): Promise<BoothSession> {
  const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`, {
    cache: 'no-store',
  });
  return parseJson<BoothSession>(res);
}

export async function saveAdminSettings(
  settings: Partial<BoothSettings>
): Promise<BoothSettings> {
  const res = await fetch('/api/admin/settings', {
    method: 'PUT',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(settings),
  });
  return parseJson<BoothSettings>(res);
}

export async function resetAdminSettings(): Promise<BoothSettings> {
  const res = await fetch('/api/admin/reset', {
    method: 'POST',
  });
  return parseJson<BoothSettings>(res);
}

export async function generateAdminTheme(prompt: string): Promise<BoothTheme> {
  const res = await fetch('/api/admin/generate-theme', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({prompt}),
  });
  const data = await parseJson<{theme: BoothTheme}>(res);
  return data.theme;
}

export async function fetchAdminSessions(): Promise<BoothSession[]> {
  const res = await fetch('/api/admin/sessions', {cache: 'no-store'});
  const data = await parseJson<{sessions: BoothSession[]}>(res);
  return data.sessions;
}

export async function deleteAdminSession(sessionId: string): Promise<void> {
  const res = await fetch(`/api/admin/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  });
  await parseJson(res);
}
