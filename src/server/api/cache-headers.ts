import type { RequestHandler } from 'express';
import { readSessionToken } from '../session/session-cookie';
import { clearStaleSessionCookie } from '../session/session.middleware';

export function createApiCacheHeaders(siteUrl: string): RequestHandler {
  return (req, res, next) => {
    res.vary('Cookie');
    if (readSessionToken(req) !== undefined) {
      res.set('Cache-Control', 'private, no-store');
    }
    clearStaleSessionCookie(req, res, siteUrl);
    next();
  };
}
