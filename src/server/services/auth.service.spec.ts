import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DbHandle } from '../db/database';
import { createSessionsRepository } from '../db/sessions.repository';
import { createUsersRepository } from '../db/users.repository';
import { ConflictError, UnauthorizedError } from '../errors';
import { hashPassword, verifyPassword } from '../password';
import { insertUser } from '../testing/fixtures';
import { createTestDb } from '../testing/test-db';
import { createAuthService } from './auth.service';
import { createSessionsService } from './sessions.service';

describe('AuthService', () => {
  let passwordHash: string;
  let handle: DbHandle;
  let sessions: ReturnType<typeof createSessionsService>;
  let auth: ReturnType<typeof createAuthService>;

  beforeAll(async () => {
    passwordHash = await hashPassword('correct-horse');
  });

  beforeEach(() => {
    handle = createTestDb();
    sessions = createSessionsService({ sessions: createSessionsRepository(handle.db) });
    auth = createAuthService({ users: createUsersRepository(handle.db), sessions });
    insertUser(handle.db, 'maria', 'Maria Souza', passwordHash);
    insertUser(handle.db, 'legacy', 'Sem Senha');
  });

  afterEach(() => handle.close());

  describe('signup', () => {
    it('creates the user with a hashed password and starts a session', async () => {
      const { user, session } = await auth.signup({
        handle: 'novo',
        displayName: 'Novo Usuário',
        password: 'senha-segura',
      });
      const stored = createUsersRepository(handle.db).findByHandle('novo');

      expect(user).toEqual({ handle: 'novo', displayName: 'Novo Usuário', bio: '' });
      expect(sessions.resolve(session.token)?.handle).toBe('novo');
      expect(stored?.passwordHash).not.toBe('senha-segura');
      expect(await verifyPassword('senha-segura', stored?.passwordHash ?? '')).toBe(true);
    });

    it('rejects a taken handle', async () => {
      await expect(
        auth.signup({ handle: 'maria', displayName: 'Outra', password: 'senha-segura' }),
      ).rejects.toThrow(ConflictError);
    });
  });

  describe('login', () => {
    it('starts a session with the right password', async () => {
      const { user, session } = await auth.login({ handle: 'maria', password: 'correct-horse' });

      expect(user).toEqual({ handle: 'maria', displayName: 'Maria Souza', bio: 'Bio of maria' });
      expect(sessions.resolve(session.token)?.handle).toBe('maria');
    });

    it.each([
      ['a wrong password', 'maria', 'wrong-horse'],
      ['an unknown handle', 'nobody', 'correct-horse'],
      ['a user without a password', 'legacy', 'correct-horse'],
    ])('rejects %s with the same generic error', async (_case, userHandle, password) => {
      const attempt = auth.login({ handle: userHandle, password });

      await expect(attempt).rejects.toThrow(UnauthorizedError);
      await expect(attempt).rejects.toMatchObject({ code: 'invalid_credentials' });
    });
  });

  it('logout deletes the session', async () => {
    const { session } = await auth.login({ handle: 'maria', password: 'correct-horse' });
    auth.logout(session.token);

    expect(sessions.resolve(session.token)).toBeUndefined();
  });
});
