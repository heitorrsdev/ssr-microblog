import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DbHandle } from '../db/database';
import { createLikesRepository } from '../db/likes.repository';
import { createPostsRepository } from '../db/posts.repository';
import { NotFoundError } from '../errors';
import { insertPost, insertUser } from '../testing/fixtures';
import { createTestDb } from '../testing/test-db';
import { createLikesService } from './likes.service';

describe('LikesService', () => {
  let handle: DbHandle;
  let service: ReturnType<typeof createLikesService>;
  let mariaId: number;
  let joaoId: number;
  let postId: number;

  beforeEach(() => {
    handle = createTestDb();
    service = createLikesService({
      likes: createLikesRepository(handle.db),
      posts: createPostsRepository(handle.db),
    });
    mariaId = insertUser(handle.db, 'maria').id;
    joaoId = insertUser(handle.db, 'joao').id;
    postId = insertPost(handle.db, mariaId, 'hello', '2026-11-01T10:00:00.000Z').id;
  });

  afterEach(() => handle.close());

  it('likes a post and returns the new state', () => {
    expect(service.like(joaoId, postId)).toEqual({ likeCount: 1, likedByMe: true });
  });

  it('is idempotent when liking twice', () => {
    service.like(joaoId, postId);

    expect(service.like(joaoId, postId)).toEqual({ likeCount: 1, likedByMe: true });
  });

  it('counts likes from different users', () => {
    service.like(joaoId, postId);

    expect(service.like(mariaId, postId)).toEqual({ likeCount: 2, likedByMe: true });
  });

  it('unlikes, also idempotently', () => {
    service.like(joaoId, postId);

    expect(service.unlike(joaoId, postId)).toEqual({ likeCount: 0, likedByMe: false });
    expect(service.unlike(joaoId, postId)).toEqual({ likeCount: 0, likedByMe: false });
  });

  it('throws NotFoundError for a nonexistent post', () => {
    expect(() => service.like(joaoId, 999)).toThrow(NotFoundError);
    expect(() => service.unlike(joaoId, 999)).toThrow(NotFoundError);
  });
});
