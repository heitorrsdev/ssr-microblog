import express, { Router } from 'express';
import { NotFoundError } from '../errors';
import type { Logger } from '../logger';
import type { AuthService } from '../services/auth.service';
import type { LikesService } from '../services/likes.service';
import type { PostsService } from '../services/posts.service';
import type { UsersService } from '../services/users.service';
import { currentUser } from '../session/session.middleware';
import { createAuthRouter } from './auth.routes';
import { createApiCacheHeaders } from './cache-headers';
import { createErrorHandler } from './error-handler';
import type { LoginLimiter } from './login-limiter';
import { createMeRouter } from './me.routes';
import { checkOrigin } from './origin-check';
import { createPostsRouter } from './posts.routes';
import { handleParams, pageQuery } from './schemas';

export interface ApiServices {
  posts: PostsService;
  users: UsersService;
  auth: AuthService;
  likes: LikesService;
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
  router.use('/me', createMeRouter(services.users));

  router.use('/posts', createPostsRouter({ posts: services.posts, likes: services.likes }));

  router.get('/users/:handle', (req, res) => {
    const { handle } = handleParams.parse(req.params);
    res.json(services.users.getProfile(handle));
  });

  router.get('/users/:handle/posts', (req, res) => {
    const { handle } = handleParams.parse(req.params);
    res.json(services.users.listPosts(handle, pageQuery.parse(req.query), currentUser(res)?.id));
  });

  router.use((_req, _res, next) => {
    next(new NotFoundError('route_not_found', 'Route not found'));
  });
  router.use(createErrorHandler(options.logger));

  return router;
}
