import { eq } from 'drizzle-orm';
import type { Db } from './database';
import { sessions, users } from './schema';

export interface SessionUser {
  id: number;
  handle: string;
  displayName: string;
  bio: string;
}

export interface SessionWithUser {
  expiresAt: string;
  user: SessionUser;
}

export function createSessionsRepository(db: Db) {
  return {
    insert(values: { id: string; userId: number; expiresAt: string }): void {
      db.insert(sessions).values(values).run();
    },

    findWithUser(id: string): SessionWithUser | undefined {
      return db
        .select({
          expiresAt: sessions.expiresAt,
          user: {
            id: users.id,
            handle: users.handle,
            displayName: users.displayName,
            bio: users.bio,
          },
        })
        .from(sessions)
        .innerJoin(users, eq(sessions.userId, users.id))
        .where(eq(sessions.id, id))
        .get();
    },

    delete(id: string): void {
      db.delete(sessions).where(eq(sessions.id, id)).run();
    },
  };
}

export type SessionsRepository = ReturnType<typeof createSessionsRepository>;
