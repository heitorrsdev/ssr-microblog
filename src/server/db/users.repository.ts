import { asc, eq } from 'drizzle-orm';
import type { Db } from './database';
import { users } from './schema';

export type UserRow = typeof users.$inferSelect;

export function createUsersRepository(db: Db) {
  return {
    findByHandle(handle: string): UserRow | undefined {
      return db.select().from(users).where(eq(users.handle, handle)).get();
    },

    insert(values: { handle: string; displayName: string; passwordHash: string }): UserRow {
      return db.insert(users).values(values).returning().get();
    },

    updateProfile(id: number, values: { displayName: string; bio: string }): UserRow | undefined {
      return db.update(users).set(values).where(eq(users.id, id)).returning().get();
    },

    listHandles(): string[] {
      return db
        .select({ handle: users.handle })
        .from(users)
        .orderBy(asc(users.handle))
        .all()
        .map((row) => row.handle);
    },
  };
}

export type UsersRepository = ReturnType<typeof createUsersRepository>;
