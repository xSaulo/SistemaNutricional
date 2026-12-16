import type { CookieOptions, Response } from 'express';

export const ACCESS_COOKIE = 'sn_at';
export const REFRESH_COOKIE = 'sn_rt';

/**
 * Cookies solo del dominio exacto (sin Domain): la sesión de clinica-a no
 * viaja a clinica-b aunque compartan el dominio principal.
 */
function base(secure: boolean): CookieOptions {
  return { httpOnly: true, secure, sameSite: 'lax' };
}

export function setSessionCookies(
  res: Response,
  opts: { access: string; accessTtlSeconds: number; refresh: string; refreshExpiresAt: Date; secure: boolean },
): void {
  res.cookie(ACCESS_COOKIE, opts.access, { ...base(opts.secure), path: '/api', maxAge: opts.accessTtlSeconds * 1000 });
  res.cookie(REFRESH_COOKIE, opts.refresh, { ...base(opts.secure), path: '/api/auth', expires: opts.refreshExpiresAt });
}

export function clearSessionCookies(res: Response, secure: boolean): void {
  res.clearCookie(ACCESS_COOKIE, { ...base(secure), path: '/api' });
  res.clearCookie(REFRESH_COOKIE, { ...base(secure), path: '/api/auth' });
}
