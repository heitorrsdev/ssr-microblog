import type { MeDto, PostDto } from '../../shared/dto';
import type { PostRow } from '../db/posts.repository';

export function toPostDto(row: PostRow): PostDto {
  return {
    id: row.id,
    body: row.body,
    createdAt: row.createdAt,
    author: { handle: row.authorHandle, displayName: row.authorDisplayName },
    likeCount: row.likeCount,
    likedByMe: row.likedByMe,
  };
}

export function toMeDto(user: { handle: string; displayName: string; bio: string }): MeDto {
  return { handle: user.handle, displayName: user.displayName, bio: user.bio };
}
