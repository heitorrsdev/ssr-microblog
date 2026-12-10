import request from 'supertest';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { loadConfig } from '../config';
import type { DbHandle } from '../db/database';
import { createLogger } from '../logger';
import { hashPassword } from '../password';
import { insertPost, insertUser } from '../testing/fixtures';
import { SAME_ORIGIN, loggedInAgent } from '../testing/http';
import { createTestDb } from '../testing/test-db';

describe('posts, likes and profile API', () => {
  let passwordHash: string;
  let handle: DbHandle;
  let app: ReturnType<typeof createApp>;
  let joaoPostId: number;

  beforeAll(async () => {
    passwordHash = await hashPassword('correct-horse');
  });

  beforeEach(() => {
    handle = createTestDb();
    app = createApp({ config: loadConfig({}), db: handle.db, logger: createLogger('silent') });
    insertUser(handle.db, 'maria', 'Maria Souza', passwordHash);
    const joao = insertUser(handle.db, 'joao', 'João Lima', passwordHash);
    joaoPostId = insertPost(handle.db, joao.id, 'by joao', '2026-11-01T10:00:00.000Z').id;
  });

  afterEach(() => handle.close());

  const asMaria = () => loggedInAgent(app, 'maria', 'correct-horse');

  describe('POST /api/posts', () => {
    it('creates a trimmed post for the logged-in user', async () => {
      const agent = await asMaria();
      const res = await agent.post('/api/posts').set(SAME_ORIGIN).send({ body: '  olá  ' });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ body: 'olá', author: { handle: 'maria' }, likeCount: 0 });
    });

    it('requires a session', async () => {
      const res = await request(app).post('/api/posts').set(SAME_ORIGIN).send({ body: 'x' });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthenticated');
    });

    it.each(['', '   ', 'x'.repeat(281)])('rejects an invalid body with 400', async (body) => {
      const agent = await asMaria();

      expect((await agent.post('/api/posts').set(SAME_ORIGIN).send({ body })).status).toBe(400);
    });
  });

  describe('DELETE /api/posts/:id', () => {
    it("forbids deleting someone else's post", async () => {
      const agent = await asMaria();
      const res = await agent.delete(`/api/posts/${joaoPostId}`).set(SAME_ORIGIN);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('not_owner');
    });

    it('deletes your own post', async () => {
      const agent = await asMaria();
      const created = await agent.post('/api/posts').set(SAME_ORIGIN).send({ body: 'mine' });

      await agent.delete(`/api/posts/${created.body.id}`).set(SAME_ORIGIN).expect(204);
      await agent.get(`/api/posts/${created.body.id}`).expect(404);
    });

    it('requires a session and an existing post', async () => {
      const agent = await asMaria();

      await request(app).delete(`/api/posts/${joaoPostId}`).set(SAME_ORIGIN).expect(401);
      await agent.delete('/api/posts/999').set(SAME_ORIGIN).expect(404);
    });
  });

  describe('likes', () => {
    it('likes and unlikes idempotently, and reads reflect the viewer', async () => {
      const agent = await asMaria();
      const url = `/api/posts/${joaoPostId}/like`;

      await agent.put(url).set(SAME_ORIGIN).expect(200);
      const again = await agent.put(url).set(SAME_ORIGIN);
      const mine = await agent.get(`/api/posts/${joaoPostId}`);
      const anonymous = await request(app).get(`/api/posts/${joaoPostId}`);
      const unliked = await agent.delete(url).set(SAME_ORIGIN);

      expect(again.body).toEqual({ likeCount: 1, likedByMe: true });
      expect(mine.body).toMatchObject({ likeCount: 1, likedByMe: true });
      expect(anonymous.body).toMatchObject({ likeCount: 1, likedByMe: false });
      expect(unliked.body).toEqual({ likeCount: 0, likedByMe: false });
    });

    it('fills likedByMe in the feed and the profile lists', async () => {
      const agent = await asMaria();
      await agent.put(`/api/posts/${joaoPostId}/like`).set(SAME_ORIGIN);

      expect((await agent.get('/api/posts')).body.items[0].likedByMe).toBe(true);
      expect((await agent.get('/api/users/joao/posts')).body.items[0].likedByMe).toBe(true);
    });

    it('requires a session and an existing post', async () => {
      const agent = await asMaria();

      await request(app).put(`/api/posts/${joaoPostId}/like`).set(SAME_ORIGIN).expect(401);
      await request(app).delete(`/api/posts/${joaoPostId}/like`).set(SAME_ORIGIN).expect(401);
      await agent.put('/api/posts/999/like').set(SAME_ORIGIN).expect(404);
    });

    it('rejects a write from another origin', async () => {
      const agent = await asMaria();
      const res = await agent
        .put(`/api/posts/${joaoPostId}/like`)
        .set({ Host: 'localhost', Origin: 'https://evil.example' });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('bad_origin');
    });
  });

  describe('caching', () => {
    it('keeps a logged-in feed out of shared caches', async () => {
      const agent = await asMaria();
      const res = await agent.get('/api/posts');

      expect(res.headers['cache-control']).toBe('private, no-store');
      expect(res.headers['vary']).toContain('Cookie');
    });
  });

  describe('PATCH /api/me', () => {
    it('updates the profile of the logged-in user', async () => {
      const agent = await asMaria();
      const res = await agent
        .patch('/api/me')
        .set(SAME_ORIGIN)
        .send({ displayName: ' Maria S. ', bio: 'Nova bio' });

      expect(res.body).toEqual({ handle: 'maria', displayName: 'Maria S.', bio: 'Nova bio' });
      expect((await agent.get('/api/me')).body.user.displayName).toBe('Maria S.');
    });

    it('requires a session and validates the input', async () => {
      const agent = await asMaria();

      await request(app)
        .patch('/api/me')
        .set(SAME_ORIGIN)
        .send({ displayName: 'X', bio: '' })
        .expect(401);
      await agent.patch('/api/me').set(SAME_ORIGIN).send({ displayName: '', bio: '' }).expect(400);
      await agent
        .patch('/api/me')
        .set(SAME_ORIGIN)
        .send({ displayName: 'X', bio: 'x'.repeat(161) })
        .expect(400);
    });
  });
});
