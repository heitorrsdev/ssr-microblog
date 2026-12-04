import { createHash, randomBytes } from 'node:crypto';
import type { SessionUser, SessionsRepository } from '../db/sessions.repository';

export type CurrentUser = SessionUser;

export interface NewSession {
  token: string;
  expiresAt: Date;
}

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function createSessionsService(deps: { sessions: SessionsRepository; now?: () => Date }) {
  const now = deps.now ?? (() => new Date());

  return {
    create(userId: number): NewSession {
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(now().getTime() + SESSION_TTL_MS);
      deps.sessions.insert({ id: hashToken(token), userId, expiresAt: expiresAt.toISOString() });
      return { token, expiresAt };
    },

    resolve(token: string): CurrentUser | undefined {
      const id = hashToken(token);
      const session = deps.sessions.findWithUser(id);
      if (!session) {
        return undefined;
      }
      if (new Date(session.expiresAt) <= now()) {
        deps.sessions.delete(id);
        return undefined;
      }
      return session.user;
    },

    delete(token: string): void {
      deps.sessions.delete(hashToken(token));
    },
  };
}

export type SessionsService = ReturnType<typeof createSessionsService>;
