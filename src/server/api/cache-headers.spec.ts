import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createSessionMiddleware } from '../session/session.middleware';
import { createApiCacheHeaders } from './cache-headers';

const maria = { id: 1, handle: 'maria', displayName: 'Maria', bio: '' };
const app = express();
app.use(createSessionMiddleware({ resolve: (token) => (token === 'valid' ? maria : undefined) }));
app.use(createApiCacheHeaders('http://localhost'));
app.get('/', (_req, res) => {
  res.json({ ok: true });
});

describe('API cache headers', () => {
  it('varies on Cookie and leaves anonymous responses alone', async () => {
    const res = await request(app).get('/');

    expect(res.headers['vary']).toBe('Cookie');
    expect(res.headers['cache-control']).toBeUndefined();
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('marks a response to a request with a valid session as private, no-store', async () => {
    const res = await request(app).get('/').set('Cookie', 'sid=valid');

    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('clears a stale session cookie, also without caching', async () => {
    const res = await request(app).get('/').set('Cookie', 'sid=stale');

    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(String(res.get('Set-Cookie'))).toMatch(/^sid=; .*Expires=Thu, 01 Jan 1970/);
  });
});
