const base = () => {
  const envApi = import.meta.env.VITE_API_URL?.replace(/\/$/, '');
  console.log(`getJson:::`, envApi);

  if (typeof window !== 'undefined' && window.location.hostname === 'localhost') {
    return 'http://localhost:3000';
  }
  return envApi ?? 'http://localhost:3000';
};

const NGROK_SKIP_HEADER = 'ngrok-skip-browser-warning';

function mergeHeaders(h?: HeadersInit): HeadersInit {
  const src = new Headers(h ?? {});
  src.set(NGROK_SKIP_HEADER, 'true');
  return src;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body: Record<string, unknown> | null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function getJson<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const r = await fetch(`${base()}${path}`, {
    cache: 'no-store',
    ...init,
    headers: mergeHeaders(init?.headers),
  });
  if (!r.ok) {
    const body = await parseErrorBody(r);
    throw new ApiError(body.message, r.status, body.raw);
  }
  return r.json() as Promise<T>;
}

export async function postJson<T>(
  path: string,
  body: unknown,
  init?: RequestInit,
): Promise<T> {
  const r = await fetch(`${base()}${path}`, {
    ...init,
    method: 'POST',
    headers: mergeHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    const parsed = await parseErrorBody(r);
    throw new ApiError(parsed.message, r.status, parsed.raw);
  }
  return r.json() as Promise<T>;
}

export async function patchJson<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(`${base()}${path}`, {
    method: 'PATCH',
    headers: mergeHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    const parsed = await parseErrorBody(r);
    throw new ApiError(parsed.message, r.status, parsed.raw);
  }
  return r.json() as Promise<T>;
}

export async function deleteJson<T>(path: string): Promise<T> {
  const r = await fetch(`${base()}${path}`, {
    method: 'DELETE',
    headers: mergeHeaders(),
  });
  if (!r.ok) {
    const parsed = await parseErrorBody(r);
    throw new ApiError(parsed.message, r.status, parsed.raw);
  }
  if (r.status === 204 || r.headers.get('content-length') === '0') {
    return undefined as T;
  }
  const text = await r.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

async function parseErrorBody(r: Response): Promise<{
  message: string;
  raw: Record<string, unknown> | null;
}> {
  const text = await r.text();
  let raw: Record<string, unknown> | null = null;
  let msg = r.statusText;
  if (!text) return { message: msg, raw };
  try {
    const j = JSON.parse(text) as Record<string, unknown>;
    raw = j;
    if (typeof j.message === 'string') msg = j.message;
    else if (Array.isArray(j.message)) msg = j.message.join(', ');
    else if (j.message && typeof j.message === 'object') {
      const m = j.message as Record<string, unknown>;
      if (typeof m.message === 'string') msg = m.message;
      else msg = JSON.stringify(j.message);
    }
    else if (typeof j.error === 'string' && j.error.trim()) {
      msg = j.error;
    }
    if (
      Array.isArray(j.parseErrors) &&
      j.parseErrors.length > 0 &&
      j.parseErrors.every((x) => typeof x === 'string')
    ) {
      const details = (j.parseErrors as string[]).join(' | ');
      msg = msg ? `${msg}: ${details}` : details;
    }
  } catch {
    msg = text;
  }
  return { message: msg, raw };
}
