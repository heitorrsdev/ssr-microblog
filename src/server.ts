import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import express from 'express';
import { join } from 'node:path';
import { createApp } from './server/app';
import { loadConfig } from './server/config';
import { createDb } from './server/db/database';
import { createLogger } from './server/logger';
import { createRenderErrorHandler } from './server/render-error-handler';
import { readSessionToken } from './server/session/session-cookie';
import { applySessionCachePolicy } from './server/session/session-cache-policy';
import { clearStaleSessionCookie } from './server/session/session.middleware';

const browserDistFolder = join(import.meta.dirname, '../browser');

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);
const { db } = createDb(config.DATABASE_PATH, config.MIGRATIONS_DIR);

const listensItself = isMainModule(import.meta.url) || Boolean(process.env['pm_id']);
const loopbackOrigin = listensItself ? `http://127.0.0.1:${config.PORT}` : undefined;

const app = createApp({ config, db, logger });
const angularApp = new AngularNodeAppEngine();

app.use(
  express.static(browserDistFolder, {
    maxAge: '1y',
    index: false,
    redirect: false,
  }),
);

app.use((req, res, next) => {
  angularApp
    .handle(req, { siteUrl: config.SITE_URL, loopbackOrigin })
    .then((response) => {
      if (!response) {
        next();
        return;
      }
      clearStaleSessionCookie(req, res, config.SITE_URL);
      const hasSessionCookie = readSessionToken(req) !== undefined;
      return writeResponseToNodeResponse(applySessionCachePolicy(response, hasSessionCookie), res);
    })
    .catch(next);
});

app.use(createRenderErrorHandler(logger));

if (listensItself) {
  app.listen(config.PORT, (error) => {
    if (error) {
      throw error;
    }
    logger.info(`Server listening on http://localhost:${config.PORT}`);
  });
}

export const reqHandler = createNodeRequestHandler(app);
