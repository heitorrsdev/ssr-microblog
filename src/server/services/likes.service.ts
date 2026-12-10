import type { LikeStateDto } from '../../shared/dto';
import type { LikesRepository } from '../db/likes.repository';
import type { PostsRepository } from '../db/posts.repository';
import { NotFoundError } from '../errors';

export function createLikesService(deps: { likes: LikesRepository; posts: PostsRepository }) {
  function requirePost(postId: number): void {
    if (deps.posts.findOwnerId(postId) === undefined) {
      throw new NotFoundError('post_not_found', 'Post not found');
    }
  }

  return {
    like(userId: number, postId: number): LikeStateDto {
      requirePost(postId);
      deps.likes.add(userId, postId);
      return { likeCount: deps.likes.count(postId), likedByMe: true };
    },

    unlike(userId: number, postId: number): LikeStateDto {
      requirePost(postId);
      deps.likes.remove(userId, postId);
      return { likeCount: deps.likes.count(postId), likedByMe: false };
    },
  };
}

export type LikesService = ReturnType<typeof createLikesService>;
