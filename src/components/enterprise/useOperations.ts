import React from 'react';
import { authHeader } from '../../lib/auth/clientAuth';
import type { OperationsState } from '../../lib/enterprise/types';

export async function operationsRequest<T>(
  path: string,
  body?: unknown,
  idempotencyKey?: string,
): Promise<T> {
  if (import.meta.env.VITE_STATIC_PREVIEW)
    throw Error(
      'Saved enterprise workflows need the application server. Static previews cannot save or review records.',
    );
  const response = await fetch(`/api/enterprise${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'content-type': 'application/json',
      ...authHeader(),
      ...(body === undefined
        ? {}
        : { 'idempotency-key': idempotencyKey || crypto.randomUUID() }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Error(
      typeof data.error === 'string'
        ? data.error
        : data.error?.message ||
            `Request failed (${response.status}). No success is claimed.`,
    );
  return data as T;
}
export function useOperations() {
  const [state, setState] = React.useState<OperationsState | null>(null);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const inFlight = React.useRef(false);
  const retryKeys = React.useRef(new Map<string, string>());
  const load = React.useCallback(async () => {
    try {
      setState(await operationsRequest<OperationsState>('/state'));
      setError('');
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Workspace unavailable.',
      );
    }
  }, []);
  React.useEffect(() => {
    void load();
  }, [load]);
  async function mutate<T>(path: string, body: unknown): Promise<T | null> {
    if (inFlight.current) return null;
    inFlight.current = true;
    setBusy(true);
    setError('');
    const request = JSON.stringify([path, body]);
    const key = retryKeys.current.get(request) || crypto.randomUUID();
    retryKeys.current.set(request, key);
    try {
      const result = await operationsRequest<T>(path, body, key);
      retryKeys.current.delete(request);
      await load();
      return result;
    } catch (cause) {
      setError(
        cause instanceof TypeError
          ? 'Request outcome unknown. Reload to check saved state before retrying.'
          : cause instanceof Error
            ? cause.message
            : 'Request failed. Reload to check saved state.',
      );
      return null;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return { state, error, busy, load, mutate, setError };
}
export function downloadJson(value: unknown, filename: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
