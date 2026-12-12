// Browser side of the six-month check: upload with a progress bar, then poll
// the server's job until it finishes. Same-origin, signed-in calls only.
import { authHeader } from '../../lib/auth/clientAuth';

export type JobView<T = unknown> = {
  id: string; kind: string; state: 'queued' | 'running' | 'done' | 'failed';
  phase: string; pct: number; file_name: string | null; elapsed_ms: number;
  result?: T; error?: string; code?: string;
};

export class LabError extends Error {
  constructor(message: string, public code = 'FAILED', public status = 0) { super(message); }
}

const plainNetError = 'The server could not be reached. Check the connection and try again.';

export async function labJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, { ...init, headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...authHeader(), ...(init.headers ?? {}) } });
  } catch { throw new LabError(plainNetError, 'NETWORK'); }
  const body = await r.json().catch(() => ({})) as { error?: string; code?: string };
  if (!r.ok) throw new LabError(body.error || (r.status === 401 ? 'Sign in to use the six-month check.' : 'That did not work. Try again.'), body.code, r.status);
  return body as T;
}

/** Sends a file with upload progress (0 to 100). */
export function uploadFile(file: File, onProgress: (pct: number) => void): Promise<JobView> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/lookback/files');
    for (const [k, v] of Object.entries(authHeader())) xhr.setRequestHeader(k, v);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
    xhr.onerror = () => reject(new LabError(plainNetError, 'NETWORK'));
    xhr.ontimeout = () => reject(new LabError('Sending the file took too long. Try again on a faster connection, or split the file into two by date.', 'TIMEOUT'));
    xhr.timeout = 15 * 60_000;
    xhr.onload = () => {
      let body: JobView & { error?: string; code?: string } = {} as JobView;
      try { body = JSON.parse(xhr.responseText); } catch { /* keep empty */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body);
      else reject(new LabError(body.error || 'The file could not be sent. Try again.', body.code, xhr.status));
    };
    xhr.send(file);
  });
}

/** Polls a job until it is done; calls onTick with each view. Rejects with the job's plain-English error. */
export async function waitForJob<T>(id: string, onTick: (j: JobView<T>) => void, signal?: { cancelled: boolean }): Promise<JobView<T>> {
  for (;;) {
    if (signal?.cancelled) throw new LabError('Stopped.', 'CANCELLED');
    const j = await labJson<JobView<T>>(`/api/lookback/jobs/${encodeURIComponent(id)}`);
    onTick(j);
    if (j.state === 'done') return j;
    if (j.state === 'failed') throw new LabError(j.error || 'That did not work. Try again.', j.code);
    await new Promise((r) => setTimeout(r, 300));
  }
}

export const postJob = <T = unknown>(path: string, body?: unknown) =>
  labJson<JobView<T>>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

/** Downloads text or a blob as a file. */
export function saveBlob(name: string, data: Blob) {
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function downloadSample(claims: number, format: 'csv' | 'xlsx') {
  let r: Response;
  try { r = await fetch(`/api/lookback/sample-file?claims=${claims}&format=${format}`, { headers: authHeader() }); } catch { throw new LabError(plainNetError, 'NETWORK'); }
  if (!r.ok) { const b = await r.json().catch(() => ({})) as { error?: string }; throw new LabError(b.error || 'The sample file could not be made.'); }
  saveBlob(`synthetic-six-month-${claims}.${format}`, await r.blob());
}
