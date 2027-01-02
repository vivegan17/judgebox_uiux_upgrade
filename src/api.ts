export function storeValue(key: string, value: string | null): void {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // storage blocked
  }
}

export function loadValue(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

type UnauthorizedListener = (message?: string) => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

export function onUnauthorized(fn: UnauthorizedListener): () => void {
  unauthorizedListeners.add(fn);
  return () => unauthorizedListeners.delete(fn);
}

function notifyUnauthorized(message?: string) {
  unauthorizedListeners.forEach((fn) => {
    try {
      fn(message);
    } catch {}
  });
}

const SILENT_401_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/reset-password',
  '/api/auth/logout',
  '/api/me',
]);

export interface ApiOptions extends RequestInit {
  silentUnauthorized?: boolean;
}

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const { silentUnauthorized, headers: customHeaders, ...fetchOptions } = options;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    ...(customHeaders as Record<string, string> | undefined),
  };

  const res = await fetch(path, {
    ...fetchOptions,
    credentials: 'include',
    headers,
  });

  if (res.status === 204) return null as unknown as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !silentUnauthorized && !SILENT_401_PATHS.has(path)) {
      notifyUnauthorized(body.detail || 'Invalid or expired session');
    }
    throw new Error(body.detail || `Something went wrong (${res.status}).`);
  }
  return body as T;
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

export function formatMemory(kb?: number): string {
  if (kb == null || kb === 0) return '';
  return `${Math.max(1, Math.round(kb / 1024))} MB`;
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${days ? `${days}d ` : ''}${pad(h)}:${pad(m)}:${pad(s % 60)}`;
}

export function verdictClass(verdict?: string): string {
  if (!verdict) return '';
  if (verdict === 'Accepted') return 'ac';
  if (/Time Limit/i.test(verdict)) return 'tle';
  if (/Runtime Error/i.test(verdict)) return 're';
  return 'wa';
}
