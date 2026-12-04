import express, { Router } from 'express';
import { NotFoundError } from '../errors';
import type { Logger } from '../logger';
import type { AuthService } from '../services/auth.service';
import type { PostsService } from '../services/posts.service';
import type { UsersService } from '../services/users.service';
import { createAuthRouter } from './auth.routes';
import { createApiCacheHeaders } from './cache-headers';
import { createErrorHandler } from './error-handler';
import type { LoginLimiter } from './login-limiter';
import { createMeRouter } from './me.routes';
import { checkOrigin } from './origin-check';
import { handleParams, idParams, pageQuery } from './schemas';

export interface ApiServices {
  posts: PostsService;
  users: UsersService;
  auth: AuthService;
}

export interface ApiOptions {
  logger: Logger;
  siteUrl: string;
  loginLimiter: LoginLimiter;
}

export function createApiRouter(services: ApiServices, options: ApiOptions): Router {
  const router = Router();
  router.use(createApiCacheHeaders(options.siteUrl));
  router.use(checkOrigin);
  router.use(express.json({ limit: '10kb' }));

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  router.use(
    '/auth',
    createAuthRouter({
      auth: services.auth,
      loginLimiter: options.loginLimiter,
      siteUrl: options.siteUrl,
    }),
  );
  router.use('/me', createMeRouter());

  router.get('/posts', (req, res) => {
    res.json(services.posts.list(pageQuery.parse(req.query)));
  });

  router.get('/posts/:id', (req, res) => {
    const { id } = idParams.parse(req.params);
    res.json(services.posts.get(id));
  });

  router.get('/users/:handle', (req, res) => {
    const { handle } = handleParams.parse(req.params);
    res.json(services.users.getProfile(handle));
  });

  router.get('/users/:handle/posts', (req, res) => {
    const { handle } = handleParams.parse(req.params);
    res.json(services.users.listPosts(handle, pageQuery.parse(req.query)));
  });

  router.use((_req, _res, next) => {
    next(new NotFoundError('route_not_found', 'Route not found'));
  });
  router.use(createErrorHandler(options.logger));

  return router;
}
