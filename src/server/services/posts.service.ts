import type { Page, PostDto } from '../../shared/dto';
import type { PostsRepository } from '../db/posts.repository';
import { ForbiddenError, NotFoundError } from '../errors';
import { offsetOf, toPage, type PageRequest } from '../pagination';
import { toPostDto } from './mappers';

const postNotFound = () => new NotFoundError('post_not_found', 'Post not found');

export function createPostsService(deps: { posts: PostsRepository }) {
  function get(id: number, viewerId?: number): PostDto {
    const row = deps.posts.findById(id, viewerId);
    if (!row) {
      throw postNotFound();
    }
    return toPostDto(row);
  }

  return {
    list(request: PageRequest, viewerId?: number): Page<PostDto> {
      const rows = deps.posts.findPage({
        limit: request.limit,
        offset: offsetOf(request),
        viewerId,
      });
      return toPage(rows.map(toPostDto), deps.posts.count(), request);
    },

    get,

    create(userId: number, body: string): PostDto {
      return get(deps.posts.insert({ userId, body }), userId);
    },

    delete(userId: number, postId: number): void {
      const ownerId = deps.posts.findOwnerId(postId);
      if (ownerId === undefined) {
        throw postNotFound();
      }
      if (ownerId !== userId) {
        throw new ForbiddenError('not_owner', 'Only the author can delete this post');
      }
      deps.posts.delete(postId);
    },
  };
}

export type PostsService = ReturnType<typeof createPostsService>;
