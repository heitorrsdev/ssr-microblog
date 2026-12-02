import type { RequestHandler } from 'express';
import { ForbiddenError } from '../errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function hostOf(origin: string | undefined): string | undefined {
  if (!origin) {
    return undefined;
  }
  try {
    return new URL(origin).host;
  } catch {
    return undefined;
  }
}

export const checkOrigin: RequestHandler = (req, _res, next) => {
  const host = req.headers.host;
  if (SAFE_METHODS.has(req.method) || (host !== undefined && hostOf(req.headers.origin) === host)) {
    next();
    return;
  }
  next(new ForbiddenError('bad_origin', 'Request origin not allowed'));
};
