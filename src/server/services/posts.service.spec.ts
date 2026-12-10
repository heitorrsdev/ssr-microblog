import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DbHandle } from '../db/database';
import { createLikesRepository } from '../db/likes.repository';
import { createPostsRepository } from '../db/posts.repository';
import { likes } from '../db/schema';
import { ForbiddenError, NotFoundError } from '../errors';
import { insertPost, insertUser } from '../testing/fixtures';
import { createTestDb } from '../testing/test-db';
import { createPostsService } from './posts.service';

describe('PostsService', () => {
  let handle: DbHandle;
  let service: ReturnType<typeof createPostsService>;
  let mariaId: number;

  beforeEach(() => {
    handle = createTestDb();
    service = createPostsService({ posts: createPostsRepository(handle.db) });
    const maria = insertUser(handle.db, 'maria', 'Maria Souza');
    mariaId = maria.id;
    insertPost(handle.db, maria.id, 'first', '2026-11-01T10:00:00.000Z');
    insertPost(handle.db, maria.id, 'second', '2026-11-02T10:00:00.000Z');
    insertPost(handle.db, maria.id, 'third', '2026-11-03T10:00:00.000Z');
  });

  afterEach(() => handle.close());

  describe('list', () => {
    it('returns the newest posts first and reports the total page count', () => {
      const page = service.list({ page: 1, limit: 2 });

      expect(page.items.map((post) => post.body)).toEqual(['third', 'second']);
      expect(page).toMatchObject({ page: 1, limit: 2, total: 3, totalPages: 2 });
    });

    it('returns the second page with the remainder', () => {
      const page = service.list({ page: 2, limit: 2 });

      expect(page.items.map((post) => post.body)).toEqual(['first']);
    });

    it('returns an empty page past the end, without error', () => {
      expect(service.list({ page: 9, limit: 2 }).items).toEqual([]);
    });
  });

  describe('get', () => {
    it('returns the post with its author', () => {
      const [newest] = service.list({ page: 1, limit: 1 }).items;

      expect(service.get(newest.id)).toEqual({
        id: newest.id,
        body: 'third',
        createdAt: '2026-11-03T10:00:00.000Z',
        author: { handle: 'maria', displayName: 'Maria Souza' },
        likeCount: 0,
        likedByMe: false,
      });
    });

    it('throws NotFoundError when the post does not exist', () => {
      expect(() => service.get(999)).toThrow(NotFoundError);
    });
  });

  describe('viewer', () => {
    it('counts likes and tells whether the viewer liked each post', () => {
      const joao = insertUser(handle.db, 'joao');
      const [newest] = service.list({ page: 1, limit: 1 }).items;
      createLikesRepository(handle.db).add(joao.id, newest.id);

      expect(service.list({ page: 1, limit: 1 }, joao.id).items[0]).toMatchObject({
        likeCount: 1,
        likedByMe: true,
      });
      expect(service.get(newest.id, mariaId)).toMatchObject({ likeCount: 1, likedByMe: false });
      expect(service.get(newest.id)).toMatchObject({ likeCount: 1, likedByMe: false });
    });
  });

  describe('create', () => {
    it('stores the post and returns it as the newest one', () => {
      const created = service.create(mariaId, 'brand new');

      expect(created).toMatchObject({
        body: 'brand new',
        author: { handle: 'maria' },
        likeCount: 0,
        likedByMe: false,
      });
      expect(service.list({ page: 1, limit: 1 }).items[0].id).toBe(created.id);
    });
  });

  describe('delete', () => {
    it('lets the author delete the post along with its likes', () => {
      const created = service.create(mariaId, 'to delete');
      createLikesRepository(handle.db).add(mariaId, created.id);
      service.delete(mariaId, created.id);

      expect(() => service.get(created.id)).toThrow(NotFoundError);
      expect(handle.db.select().from(likes).all()).toEqual([]);
    });

    it('forbids deleting a post by someone else', () => {
      const joao = insertUser(handle.db, 'joao');
      const created = service.create(mariaId, 'mine');

      expect(() => service.delete(joao.id, created.id)).toThrow(ForbiddenError);
    });

    it('throws NotFoundError for a nonexistent post', () => {
      expect(() => service.delete(mariaId, 999)).toThrow(NotFoundError);
    });
  });
});
