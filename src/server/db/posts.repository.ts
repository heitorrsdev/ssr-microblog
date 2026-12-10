import { count, desc, eq, sql } from 'drizzle-orm';
import type { Db } from './database';
import { likes, posts, users } from './schema';

export interface PostRow {
  id: number;
  body: string;
  createdAt: string;
  authorHandle: string;
  authorDisplayName: string;
  likeCount: number;
  likedByMe: boolean;
}

export interface PostsFilter {
  userId?: number;
}

function columnsFor(viewerId?: number) {
  return {
    id: posts.id,
    body: posts.body,
    createdAt: posts.createdAt,
    authorHandle: users.handle,
    authorDisplayName: users.displayName,
    likeCount:
      sql<number>`(select count(*) from ${likes} where ${likes.postId} = ${posts.id})`.mapWith(
        Number,
      ),
    likedByMe:
      viewerId === undefined
        ? sql<boolean>`0`.mapWith(Boolean)
        : sql<boolean>`exists(select 1 from ${likes} where ${likes.postId} = ${posts.id} and ${likes.userId} = ${viewerId})`.mapWith(
            Boolean,
          ),
  };
}

export function createPostsRepository(db: Db) {
  const byUser = (userId?: number) => (userId === undefined ? undefined : eq(posts.userId, userId));

  return {
    findPage(
      options: PostsFilter & { limit: number; offset: number; viewerId?: number },
    ): PostRow[] {
      return db
        .select(columnsFor(options.viewerId))
        .from(posts)
        .innerJoin(users, eq(posts.userId, users.id))
        .where(byUser(options.userId))
        .orderBy(desc(posts.createdAt), desc(posts.id))
        .limit(options.limit)
        .offset(options.offset)
        .all();
    },

    count(filter: PostsFilter = {}): number {
      return (
        db.select({ total: count() }).from(posts).where(byUser(filter.userId)).get()?.total ?? 0
      );
    },

    findById(id: number, viewerId?: number): PostRow | undefined {
      return db
        .select(columnsFor(viewerId))
        .from(posts)
        .innerJoin(users, eq(posts.userId, users.id))
        .where(eq(posts.id, id))
        .get();
    },

    exists(id: number): boolean {
      return db.select({ id: posts.id }).from(posts).where(eq(posts.id, id)).get() !== undefined;
    },

    findOwnerId(id: number): number | undefined {
      return db.select({ userId: posts.userId }).from(posts).where(eq(posts.id, id)).get()?.userId;
    },

    insert(values: { userId: number; body: string }): number {
      return db.insert(posts).values(values).returning({ id: posts.id }).get().id;
    },

    delete(id: number): void {
      db.delete(posts).where(eq(posts.id, id)).run();
    },

    listIds(): number[] {
      return db
        .select({ id: posts.id })
        .from(posts)
        .orderBy(desc(posts.id))
        .all()
        .map((row) => row.id);
    },
  };
}

export type PostsRepository = ReturnType<typeof createPostsRepository>;
