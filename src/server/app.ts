import express, { type Express } from 'express';
import { createLoginLimiter } from './api/login-limiter';
import { createApiRouter } from './api/router';
import type { Config } from './config';
import type { Db } from './db/database';
import { createLikesRepository } from './db/likes.repository';
import { createPostsRepository } from './db/posts.repository';
import { createSessionsRepository } from './db/sessions.repository';
import { createUsersRepository } from './db/users.repository';
import type { Logger } from './logger';
import { createSeoRouter } from './seo/seo.router';
import { createAuthService } from './services/auth.service';
import { createLikesService } from './services/likes.service';
import { createPostsService } from './services/posts.service';
import { createSessionsService } from './services/sessions.service';
import { createUsersService } from './services/users.service';
import { createSessionMiddleware } from './session/session.middleware';

export interface AppDeps {
  config: Config;
  db: Db;
  logger: Logger;
}

export function createApp({ config, db, logger }: AppDeps): Express {
  const posts = createPostsRepository(db);
  const users = createUsersRepository(db);
  const sessions = createSessionsService({ sessions: createSessionsRepository(db) });

  const app = express();
  app.disable('x-powered-by');
  app.use(createSessionMiddleware(sessions));
  app.use(
    '/api',
    createApiRouter(
      {
        posts: createPostsService({ posts }),
        likes: createLikesService({ likes: createLikesRepository(db), posts }),
        users: createUsersService({ users, posts }),
        auth: createAuthService({ users, sessions }),
      },
      { logger, siteUrl: config.SITE_URL, loginLimiter: createLoginLimiter() },
    ),
  );
  app.use(createSeoRouter({ siteUrl: config.SITE_URL, posts, users }));
  return app;
}
