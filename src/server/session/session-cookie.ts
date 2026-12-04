import type { CookieOptions, Request, Response } from 'express';

const SESSION_COOKIE = 'sid';

function baseOptions(siteUrl: string): CookieOptions {
  return { httpOnly: true, sameSite: 'lax', path: '/', secure: siteUrl.startsWith('https:') };
}

export function readSessionToken(req: Request): string | undefined {
  for (const pair of req.headers.cookie?.split(';') ?? []) {
    const [name, ...value] = pair.trim().split('=');
    if (name === SESSION_COOKIE) {
      return value.join('=') || undefined;
    }
  }
  return undefined;
}

export function setSessionCookie(
  res: Response,
  token: string,
  expiresAt: Date,
  siteUrl: string,
): void {
  res.cookie(SESSION_COOKIE, token, { ...baseOptions(siteUrl), expires: expiresAt });
}

export function clearSessionCookie(res: Response, siteUrl: string): void {
  res.clearCookie(SESSION_COOKIE, baseOptions(siteUrl));
}
