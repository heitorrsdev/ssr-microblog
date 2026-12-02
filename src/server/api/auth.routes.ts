import { Router } from 'express';
import { AppError, UnauthorizedError } from '../errors';
import type { AuthService } from '../services/auth.service';
import { clearSessionCookie, readSessionToken, setSessionCookie } from '../session/session-cookie';
import type { LoginLimiter } from './login-limiter';
import { loginBody, signupBody } from './schemas';

export interface AuthRouterDeps {
  auth: AuthService;
  loginLimiter: LoginLimiter;
  siteUrl: string;
}

export function createAuthRouter({ auth, loginLimiter, siteUrl }: AuthRouterDeps): Router {
  const router = Router();

  router.post('/signup', async (req, res) => {
    const { user, session } = await auth.signup(signupBody.parse(req.body));
    setSessionCookie(res, session.token, session.expiresAt, siteUrl);
    res.status(201).json(user);
  });

  router.post('/login', async (req, res) => {
    const credentials = loginBody.parse(req.body);
    const key = `${req.ip}|${credentials.handle}`;
    const retryAfter = loginLimiter.retryAfterSeconds(key);
    if (retryAfter > 0) {
      res.set('Retry-After', String(retryAfter));
      throw new AppError(429, 'too_many_attempts', 'Too many login attempts');
    }
    const { user, session } = await auth.login(credentials).catch((error: unknown) => {
      if (error instanceof UnauthorizedError) {
        loginLimiter.hit(key);
      }
      throw error;
    });
    loginLimiter.reset(key);
    setSessionCookie(res, session.token, session.expiresAt, siteUrl);
    res.json(user);
  });

  router.post('/logout', (req, res) => {
    const token = readSessionToken(req);
    if (token !== undefined) {
      auth.logout(token);
    }
    clearSessionCookie(res, siteUrl);
    res.status(204).end();
  });

  return router;
}
