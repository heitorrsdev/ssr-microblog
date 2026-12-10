import { and, count, eq } from 'drizzle-orm';
import type { Db } from './database';
import { likes } from './schema';

export function createLikesRepository(db: Db) {
  return {
    add(userId: number, postId: number): void {
      db.insert(likes).values({ userId, postId }).onConflictDoNothing().run();
    },

    remove(userId: number, postId: number): void {
      db.delete(likes)
        .where(and(eq(likes.userId, userId), eq(likes.postId, postId)))
        .run();
    },

    count(postId: number): number {
      return (
        db.select({ total: count() }).from(likes).where(eq(likes.postId, postId)).get()?.total ?? 0
      );
    },
  };
}

export type LikesRepository = ReturnType<typeof createLikesRepository>;
