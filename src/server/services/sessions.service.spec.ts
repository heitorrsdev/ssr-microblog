import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DbHandle } from '../db/database';
import { sessions } from '../db/schema';
import { createSessionsRepository } from '../db/sessions.repository';
import { insertUser } from '../testing/fixtures';
import { createTestDb } from '../testing/test-db';
import { createSessionsService } from './sessions.service';

describe('SessionsService', () => {
  let handle: DbHandle;
  let clock: Date;
  let service: ReturnType<typeof createSessionsService>;
  let userId: number;

  beforeEach(() => {
    handle = createTestDb();
    clock = new Date('2026-12-01T12:00:00.000Z');
    service = createSessionsService({
      sessions: createSessionsRepository(handle.db),
      now: () => clock,
    });
    userId = insertUser(handle.db, 'maria', 'Maria Souza').id;
  });

  afterEach(() => handle.close());

  it('creates a session that expires in 30 days and resolves its user', () => {
    const { token, expiresAt } = service.create(userId);

    expect(expiresAt.toISOString()).toBe('2026-12-31T12:00:00.000Z');
    expect(service.resolve(token)).toEqual({
      id: userId,
      handle: 'maria',
      displayName: 'Maria Souza',
      bio: 'Bio of maria',
    });
  });

  it('stores only the SHA-256 of the token', () => {
    const { token } = service.create(userId);
    const storedId = handle.db.select().from(sessions).get()?.id;

    expect(token).toMatch(/^[\w-]{43}$/);
    expect(storedId).not.toBe(token);
    expect(storedId).toMatch(/^[0-9a-f]{64}$/);
  });

  it('issues a different token for each session', () => {
    expect(service.create(userId).token).not.toBe(service.create(userId).token);
  });

  it('returns undefined for an unknown token', () => {
    expect(service.resolve('unknown')).toBeUndefined();
  });

  it('rejects and deletes an expired session', () => {
    const { token } = service.create(userId);
    clock = new Date('2026-12-31T12:00:00.000Z');

    expect(service.resolve(token)).toBeUndefined();
    expect(handle.db.select().from(sessions).all()).toEqual([]);
  });

  it('deletes a session', () => {
    const { token } = service.create(userId);
    service.delete(token);

    expect(service.resolve(token)).toBeUndefined();
  });
});
