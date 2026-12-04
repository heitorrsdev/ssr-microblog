import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../logger';
import { createErrorHandler } from './error-handler';
import { checkOrigin } from './origin-check';

const app = express();
app.use(checkOrigin);
app.all('/', (_req, res) => {
  res.sendStatus(204);
});
app.use(createErrorHandler(createLogger('silent')));

describe('checkOrigin', () => {
  it('lets safe methods through without an Origin', async () => {
    await request(app).get('/').expect(204);
  });

  it('accepts a write whose Origin matches the Host', async () => {
    await request(app)
      .post('/')
      .set({ Host: 'localhost:4000', Origin: 'http://localhost:4000' })
      .expect(204);
  });

  it.each([
    ['another site', 'https://evil.example'],
    ['the opaque origin', 'null'],
    ['the same host on another port', 'http://localhost:4001'],
  ])('rejects a write from %s with 403', async (_case, origin) => {
    const res = await request(app).post('/').set({ Host: 'localhost:4000', Origin: origin });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('bad_origin');
  });

  it('rejects a write without an Origin', async () => {
    await request(app).delete('/').set('Host', 'localhost:4000').expect(403);
  });
});
