import type { Request, RequestHandler, Response } from 'express';
import { UnauthorizedError } from '../errors';
import type { CurrentUser, SessionsService } from '../services/sessions.service';
import { clearSessionCookie, readSessionToken } from './session-cookie';

const CURRENT_USER = 'currentUser';

export function createSessionMiddleware(
  sessions: Pick<SessionsService, 'resolve'>,
): RequestHandler {
  return (req, res, next) => {
    const token = readSessionToken(req);
    res.locals[CURRENT_USER] = token === undefined ? undefined : sessions.resolve(token);
    next();
  };
}

export function currentUser(res: Response): CurrentUser | undefined {
  return res.locals[CURRENT_USER] as CurrentUser | undefined;
}

export function requireUser(res: Response): CurrentUser {
  const user = currentUser(res);
  if (!user) {
    throw new UnauthorizedError('unauthenticated', 'Login required');
  }
  return user;
}

export function clearStaleSessionCookie(req: Request, res: Response, siteUrl: string): void {
  if (readSessionToken(req) !== undefined && !currentUser(res)) {
    clearSessionCookie(res, siteUrl);
  }
}
