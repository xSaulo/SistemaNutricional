import type { ApiErrorBody, ErrorCode } from '@sn/shared';

/** Error de la API con su código estable y el mensaje para mostrar. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | 'network_error',
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}

/** Rutas de acceso: un 401 aquí no se arregla renovando la sesión. */
const NO_REFRESH = new Set(['/auth/login', '/auth/mfa/verify', '/auth/mfa/setup', '/auth/mfa/setup/confirm', '/auth/refresh', '/auth/logout', '/auth/forgot-password', '/auth/reset-password']);

let refreshing: Promise<boolean> | null = null;

/** Renueva la sesión una sola vez aunque varias peticiones fallen a la vez. */
function refreshSession(): Promise<boolean> {
  refreshing ??= fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

async function toError(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
  if (body?.error) return new ApiError(res.status, body.error.code, body.error.message, body.error.fields);
  return new ApiError(res.status, 'internal_error', 'Algo salió mal. Probá de nuevo en un momento.');
}

/**
 * Llama a la API con las cookies de sesión. Si el token de acceso venció,
 * renueva la sesión una vez y repite la petición.
 */
export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown; raw?: Blob; retry?: boolean } = {},
): Promise<T> {
  const { method = 'GET', body, raw, retry = true } = init;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: raw ? { 'Content-Type': raw.type } : body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
  } catch {
    throw new ApiError(0, 'network_error', 'No hay conexión con el servidor. Revisá tu internet.');
  }
  if (res.status === 401 && retry && !NO_REFRESH.has(path)) {
    if (await refreshSession()) return api<T>(path, { ...init, retry: false });
  }
  if (!res.ok) throw await toError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Errores por campo de un ApiError (400 o 409), o {} si no trae. */
export function fieldErrorsOf(err: unknown): Record<string, string> {
  return err instanceof ApiError && err.fields ? err.fields : {};
}
