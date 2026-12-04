import request from 'supertest';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { loadConfig } from '../config';
import type { DbHandle } from '../db/database';
import { createLogger } from '../logger';
import { hashPassword } from '../password';
import { insertUser } from '../testing/fixtures';
import { SAME_ORIGIN, loggedInAgent } from '../testing/http';
import { createTestDb } from '../testing/test-db';

describe('auth API', () => {
  let passwordHash: string;
  let handle: DbHandle;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    passwordHash = await hashPassword('correct-horse');
  });

  beforeEach(() => {
    handle = createTestDb();
    app = createApp({ config: loadConfig({}), db: handle.db, logger: createLogger('silent') });
    insertUser(handle.db, 'maria', 'Maria Souza', passwordHash);
  });

  afterEach(() => handle.close());

  const login = (password: string) =>
    request(app).post('/api/auth/login').set(SAME_ORIGIN).send({ handle: 'maria', password });

  describe('POST /api/auth/signup', () => {
    it('creates the account and sets an httpOnly session cookie', async () => {
      const res = await request(app)
        .post('/api/auth/signup')
        .set(SAME_ORIGIN)
        .send({ handle: 'novo_user', displayName: 'Novo', password: 'senha-segura' });
      const cookie = String(res.get('Set-Cookie'));

      expect(res.status).toBe(201);
      expect(res.body).toEqual({ handle: 'novo_user', displayName: 'Novo', bio: '' });
      expect(cookie).toMatch(/^sid=[\w-]{43}; /);
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('SameSite=Lax');
      expect(cookie).toContain('Path=/');
      expect(cookie).toContain('Expires=');
      expect(cookie).not.toContain('Secure');
    });

    it('rejects a taken handle with 409', async () => {
      const res = await request(app)
        .post('/api/auth/signup')
        .set(SAME_ORIGIN)
        .send({ handle: 'maria', displayName: 'Outra', password: 'senha-segura' });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('handle_taken');
    });

    it.each([
      { handle: 'Maria Souza', displayName: 'X', password: 'senha-segura' },
      { handle: 'ok_handle', displayName: '   ', password: 'senha-segura' },
      { handle: 'ok_handle', displayName: 'X', password: 'curta' },
      { handle: 'ok_handle', displayName: 'X', password: 'x'.repeat(129) },
    ])('rejects invalid input with 400 (%o)', async (body) => {
      const res = await request(app).post('/api/auth/signup').set(SAME_ORIGIN).send(body);

      expect(res.status).toBe(400);
    });
  });

  describe('POST /api/auth/login', () => {
    it('logs in and GET /api/me returns the user, privately and uncached', async () => {
      const agent = await loggedInAgent(app, 'maria', 'correct-horse');
      const me = await agent.get('/api/me');

      expect(me.body).toEqual({
        user: { handle: 'maria', displayName: 'Maria Souza', bio: 'Bio of maria' },
      });
      expect(me.headers['cache-control']).toBe('private, no-store');
      expect(me.headers['vary']).toContain('Cookie');
    });

    it('answers a wrong password and an unknown handle with the same 401', async () => {
      const wrong = await login('wrong-horse');
      const unknown = await request(app)
        .post('/api/auth/login')
        .set(SAME_ORIGIN)
        .send({ handle: 'nobody', password: 'correct-horse' });

      expect(wrong.status).toBe(401);
      expect(unknown.status).toBe(401);
      expect(wrong.body).toEqual(unknown.body);
      expect(wrong.body.error.code).toBe('invalid_credentials');
    });

    it('blocks the handle after 5 failures, even with the right password', async () => {
      for (let i = 0; i < 5; i++) {
        expect((await login('wrong-horse')).status).toBe(401);
      }
      const blocked = await login('correct-horse');

      expect(blocked.status).toBe(429);
      expect(blocked.headers['retry-after']).toBe('900');
      expect(blocked.body.error.code).toBe('too_many_attempts');
    });

    it('blocks concurrent wrong-password attempts beyond the limit', async () => {
      const responses = await Promise.all(Array.from({ length: 6 }, () => login('wrong-horse')));

      expect(responses.some((res) => res.status === 429)).toBe(true);
    });

    it('rejects a cross-origin login with 403', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .set({ Host: 'localhost', Origin: 'https://evil.example' })
        .send({ handle: 'maria', password: 'correct-horse' });

      expect(res.status).toBe(403);
    });

    it('rejects malformed JSON with 400', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .set(SAME_ORIGIN)
        .set('Content-Type', 'application/json')
        .send('{"handle":');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('invalid_request');
    });
  });

  it('GET /api/me without a session returns null and no Cache-Control', async () => {
    const res = await request(app).get('/api/me');

    expect(res.body).toEqual({ user: null });
    expect(res.headers['cache-control']).toBeUndefined();
  });

  it('POST /api/auth/logout deletes the session and clears the cookie', async () => {
    const res = await login('correct-horse');
    const sid = String(res.get('Set-Cookie')).split(';')[0];

    const logout = await request(app).post('/api/auth/logout').set(SAME_ORIGIN).set('Cookie', sid);
    const me = await request(app).get('/api/me').set('Cookie', sid);

    expect(logout.status).toBe(204);
    expect(String(logout.get('Set-Cookie'))).toContain('sid=;');
    expect(me.body).toEqual({ user: null });
  });
});
