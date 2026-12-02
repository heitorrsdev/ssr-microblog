# Microblog SSR, Phase 2 (session, posts and likes): Implementation Plan

> **For agents:** REQUIRED SUB-SKILL: use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to execute this plan task by task. Steps use checkboxes (`- [ ]`) for tracking.

**Goal:** Add sign-up, login and logout with an `httpOnly` cookie session, creating and deleting posts, likes and profile editing, while SSR renders user state and personalized responses never reach a shared cache.

**Architecture:** Same Node monolith as phase 1. Opaque session tokens are stored hashed in SQLite, resolved by an application-level Express middleware, and exposed to routes through `res.locals`. The API gains write endpoints guarded by an `Origin` check. On the SSR side, `LoopbackBackend` forwards the visitor's cookie, `SessionStore` carries the user to the browser through `TransferState`, and `server.ts` turns any response to a request with the session cookie into `private, no-store` with `Vary: Cookie`.

**Stack:** unchanged (Node 24, pnpm, Angular 22 + `@angular/ssr`, Express 5, SQLite + Drizzle, Zod 4, pino, Vitest 5, Playwright). No new dependency: passwords use `node:crypto` `scrypt`.

**Spec:** `docs/superpowers/specs/2026-12-02-fase-2-sessao-posts-curtidas-design.md` (phase 2) on top of `docs/superpowers/specs/2026-11-23-microblog-ssr-design.md`. Working rules: `AGENTS.md`.

---

## Verified facts (do not re-verify, just use)

Read in `node_modules` (Angular 22.3) while writing this plan:

- **Transfer cache and private responses.** `@angular/common/http` does not store a server response in the transfer cache when it has `Cache-Control` with `private`, `no-store` or `no-cache`, or a `Set-Cookie` header, unless `withHttpTransferCacheOptions({ includeNonCacheableRequests: true })` is used. Requests with a `Cookie` header are also skipped, but the header added by `LoopbackBackend` is not seen because the backend runs after the interceptors.
- **Guard redirects during SSR.** When the final URL differs from the requested one, `AngularNodeAppEngine` returns `createRedirectResponse(location, responseInit.status, responseInit.headers)`: a `302` (the default when the route has no `status`) with `Location` set to the relative path and query, and `Vary: X-Forwarded-Prefix`.
- **`REQUEST` exists only in `RenderMode.Server`.** During build-time prerendering `REQUEST` is `null`.
- **`writeResponseToNodeResponse`** calls `setHeader` only for headers present in Angular's `Response`. A `Set-Cookie` set earlier on the Express `res` survives unless Angular's `Response` also has one.
- **Query params in `UrlTree`s** are encoded with `encodeURIComponent` (so `/` becomes `%2F`): `createUrlTree(['/entrar'], { queryParams: { next: '/configuracoes' } })` serializes to `/entrar?next=%2Fconfiguracoes`.
- `package.json` has no `"type"`, so `tsx` runs `seed.run.ts` as CommonJS: no top-level `await` there.

## Conventions of this plan

- Same as phase 1: Node 24 in every command (`eval "$(fnm env)" && fnm use 24`), English Conventional Commits **without `Co-Authored-By` and without mentioning AI**, `git add` with explicit paths, TDD in the service and API layers.
- **Slices and PRs:** each slice (I-L) is a branch off the updated `main`. At the end of each slice there is a **checkpoint**: stop and ask the user for authorization to push and open the PR. Start the next slice only after the user says it was merged (`git switch main && git pull`). Each slice updates `docs/superpowers/HANDOFF.md`.
- Server tests: `pnpm test:server`. UI tests: `pnpm test --no-watch`. E2E: `pnpm test:e2e`. Server specs import `describe`/`it`/`expect` from `vitest`; UI specs use the globals (`describe`, `it`, `expect`, `vi`).
- `noPropertyAccessFromIndexSignature` is on: use brackets for index signatures (`res.locals['x']`, `res.headers['cache-control']`).
- Before each commit that touches code: `pnpm format` on the changed files is allowed (Prettier ignores `docs/`).
- Full verification at each checkpoint: `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test --no-watch && pnpm test:server && pnpm build`, plus `pnpm test:e2e` from slice K on.
- **Local database:** after slice I, a database seeded in phase 1 has users without passwords. Recreate it: `rm -f data/microblog.db data/microblog.db-shm data/microblog.db-wal && pnpm db:seed`.

## File map

```
drizzle/0001_add_auth.sql, drizzle/0002_add_post_likes.sql   # generated
docs/adr/0006-opaque-sessions-in-sqlite.md
docs/adr/0007-in-memory-login-limiter.md
docs/adr/0008-ssr-caching-with-a-session.md
e2e/support.ts, e2e/session.e2e.ts, e2e/interactions.e2e.ts
src/shared/dto.ts                                  # + MeDto, SessionDto, inputs, LikeStateDto, PostDto likes
src/server/errors.ts                               # + Unauthorized, Forbidden, Conflict
src/server/password.ts                             # scrypt hash/verify
src/server/db/schema.ts                            # + users.password_hash, sessions, likes
src/server/db/{sessions,likes}.repository.ts       # new
src/server/db/{posts,users}.repository.ts          # + writes, viewer-aware columns
src/server/db/seed.ts, seed.run.ts                 # seed passwords
src/server/services/{sessions,auth,likes}.service.ts   # new
src/server/services/{posts,users}.service.ts, mappers.ts
src/server/session/session-cookie.ts               # read/set/clear the sid cookie
src/server/session/session.middleware.ts           # resolve the user into res.locals
src/server/session/session-cache-policy.ts         # SSR Response: Vary + private, no-store
src/server/api/{login-limiter,origin-check,cache-headers}.ts
src/server/api/{auth,me,posts}.routes.ts, router.ts, schemas.ts, error-handler.ts
src/server/testing/{fixtures,http}.ts
src/server/app.ts, src/server.ts
src/app/app.config.ts, app.ts, app.html, app.routes.ts, app.routes.server.ts
src/app/core/{api.service,session.store,session.guards,safe-next,error-message,loopback-backend}.ts
src/app/layout/site-header.ts
src/app/features/auth/{login,signup}.page.ts
src/app/features/settings/settings.page.ts
src/app/features/feed/{feed.page,composer}.ts
src/app/features/post/{post.page,delete-post-button}.ts
src/app/shared-ui/{post-card,like-button}.ts
src/styles.css, playwright.config.ts, README.md
```

---

# Slice I: Accounts and sessions API (branch `feat/auth-api`)

`git switch main && git pull && git switch -c feat/auth-api`

### Task 21: Errors, DTOs and password hashing

**Files:**
- Modify: `src/server/errors.ts`, `src/shared/dto.ts`
- Create: `src/server/password.ts`
- Test: `src/server/password.spec.ts`

- [ ] **Step 1: Add the error classes.** Append to `src/server/errors.ts`:

```ts
export class UnauthorizedError extends AppError {
  constructor(code: string, message: string) {
    super(401, code, message);
    this.name = 'UnauthorizedError';
  }
}

export class ForbiddenError extends AppError {
  constructor(code: string, message: string) {
    super(403, code, message);
    this.name = 'ForbiddenError';
  }
}

export class ConflictError extends AppError {
  constructor(code: string, message: string) {
    super(409, code, message);
    this.name = 'ConflictError';
  }
}
```

- [ ] **Step 2: Add the session DTOs.** Append to `src/shared/dto.ts`:

```ts
export interface MeDto {
  handle: string;
  displayName: string;
  bio: string;
}

export interface SessionDto {
  user: MeDto | null;
}

export interface SignupInput {
  handle: string;
  displayName: string;
  password: string;
}

export interface LoginInput {
  handle: string;
  password: string;
}
```

- [ ] **Step 3: Write the failing password test** in `src/server/password.spec.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './password';

describe('password', () => {
  it('hashes in the scrypt$N$r$p$salt$hash format', async () => {
    expect(await hashPassword('correct-horse')).toMatch(/^scrypt\$16384\$8\$1\$[\w-]+\$[\w-]+$/);
  });

  it('verifies the right password and rejects a wrong one', async () => {
    const stored = await hashPassword('correct-horse');

    expect(await verifyPassword('correct-horse', stored)).toBe(true);
    expect(await verifyPassword('wrong-horse', stored)).toBe(false);
  });

  it('uses a random salt, so equal passwords get different hashes', async () => {
    expect(await hashPassword('same')).not.toBe(await hashPassword('same'));
  });

  it.each(['plain-text', 'scrypt$16384$8$1$c2FsdA$', 'scrypt$16384$8$1$c2FsdA$YWJj'])(
    'rejects a malformed stored value (%s)',
    async (stored) => {
      expect(await verifyPassword('anything', stored)).toBe(false);
    },
  );
});
```

- [ ] **Step 4: Run it and see it fail**

Run: `pnpm test:server src/server/password.spec.ts`
Expected: FAIL, cannot resolve `./password`.

- [ ] **Step 5: Implement** `src/server/password.ts`:

```ts
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

interface ScryptCost {
  N: number;
  r: number;
  p: number;
}

const COST: ScryptCost = { N: 16384, r: 8, p: 1 };
const SALT_BYTES = 16;
const KEY_BYTES = 64;
const MAX_MEMORY = 64 * 1024 * 1024;

function derive(password: string, salt: Buffer, cost: ScryptCost): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_BYTES, { ...cost, maxmem: MAX_MEMORY }, (error, key) =>
      error ? reject(error) : resolve(key),
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await derive(password, salt, COST);
  return ['scrypt', COST.N, COST.r, COST.p, salt.toString('base64url'), key.toString('base64url')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algorithm, N, r, p, salt, hash] = stored.split('$');
  if (algorithm !== 'scrypt' || salt === undefined || hash === undefined) {
    return false;
  }
  const expected = Buffer.from(hash, 'base64url');
  if (expected.length !== KEY_BYTES) {
    return false;
  }
  const key = await derive(password, Buffer.from(salt, 'base64url'), {
    N: Number(N),
    r: Number(r),
    p: Number(p),
  });
  return timingSafeEqual(key, expected);
}
```

- [ ] **Step 6: Run the tests and see them pass**

Run: `pnpm test:server src/server/password.spec.ts`
Expected: PASS (6 tests).

- [ ] **Step 7: Commit**

```bash
git add src/server/errors.ts src/shared/dto.ts src/server/password.ts src/server/password.spec.ts
git commit -m "feat: add password hashing, auth errors and session DTOs"
```

### Task 22: Sessions table, repository and service (TDD)

**Files:**
- Modify: `src/server/db/schema.ts`, `src/server/testing/fixtures.ts`
- Create: `drizzle/0001_add_auth.sql` (generated), `src/server/db/sessions.repository.ts`, `src/server/services/sessions.service.ts`
- Test: `src/server/services/sessions.service.spec.ts`

- [ ] **Step 1: Extend the schema.** In `src/server/db/schema.ts`, add `passwordHash` to `users` (between `bio` and `createdAt`) and the `sessions` table at the end:

```ts
export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  handle: text('handle').notNull().unique(),
  displayName: text('display_name').notNull(),
  bio: text('bio').notNull().default(''),
  passwordHash: text('password_hash'),
  createdAt: text('created_at').notNull().default(now),
});
```

```ts
export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull().default(now),
    expiresAt: text('expires_at').notNull(),
  },
  (table) => [index('sessions_user_id_idx').on(table.userId)],
);
```

- [ ] **Step 2: Generate the migration**

Run: `pnpm db:generate --name=add_auth`
Expected: `drizzle/0001_add_auth.sql` with `CREATE TABLE \`sessions\``, `CREATE INDEX \`sessions_user_id_idx\`` and `ALTER TABLE \`users\` ADD \`password_hash\` text;`, plus `drizzle/meta/0001_snapshot.json` and an updated `_journal.json`. Open the SQL and check exactly that; do not edit it.

- [ ] **Step 3: Let fixtures set a password.** In `src/server/testing/fixtures.ts`, replace `insertUser` with:

```ts
export function insertUser(
  db: Db,
  handle: string,
  displayName = handle,
  passwordHash: string | null = null,
) {
  return db
    .insert(users)
    .values({ handle, displayName, bio: `Bio of ${handle}`, passwordHash })
    .returning()
    .get();
}
```

- [ ] **Step 4: Create the repository** `src/server/db/sessions.repository.ts`:

```ts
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
```

- [ ] **Step 5: Write the failing service test** `src/server/services/sessions.service.spec.ts`:

```ts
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
```

- [ ] **Step 6: Run it and see it fail**

Run: `pnpm test:server src/server/services/sessions.service.spec.ts`
Expected: FAIL, cannot resolve `./sessions.service`.

- [ ] **Step 7: Implement** `src/server/services/sessions.service.ts`:

```ts
import { createHash, randomBytes } from 'node:crypto';
import type { SessionUser, SessionsRepository } from '../db/sessions.repository';

export type CurrentUser = SessionUser;

export interface NewSession {
  token: string;
  expiresAt: Date;
}

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function createSessionsService(deps: {
  sessions: SessionsRepository;
  now?: () => Date;
}) {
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
```

- [ ] **Step 8: Run all server tests**

Run: `pnpm test:server`
Expected: PASS, including the 6 new tests and every phase 1 test (the migration applies on top of `0000`).

- [ ] **Step 9: Commit**

```bash
git add src/server/db/schema.ts drizzle/0001_add_auth.sql drizzle/meta src/server/testing/fixtures.ts src/server/db/sessions.repository.ts src/server/services/sessions.service.ts src/server/services/sessions.service.spec.ts
git commit -m "feat: store hashed session tokens in SQLite"
```

### Task 23: Auth service (TDD)

**Files:**
- Modify: `src/server/db/users.repository.ts`, `src/server/services/mappers.ts`
- Create: `src/server/services/auth.service.ts`
- Test: `src/server/services/auth.service.spec.ts`

- [ ] **Step 1: Add `insert` to the users repository.** In `src/server/db/users.repository.ts`, add inside the returned object:

```ts
    insert(values: { handle: string; displayName: string; passwordHash: string }): UserRow {
      return db.insert(users).values(values).returning().get();
    },
```

- [ ] **Step 2: Add the `MeDto` mapper.** Append to `src/server/services/mappers.ts` (and add `MeDto` to its `dto` import):

```ts
export function toMeDto(user: { handle: string; displayName: string; bio: string }): MeDto {
  return { handle: user.handle, displayName: user.displayName, bio: user.bio };
}
```

- [ ] **Step 3: Write the failing test** `src/server/services/auth.service.spec.ts`:

```ts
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
```

- [ ] **Step 4: Run it and see it fail**

Run: `pnpm test:server src/server/services/auth.service.spec.ts`
Expected: FAIL, cannot resolve `./auth.service`.

- [ ] **Step 5: Implement** `src/server/services/auth.service.ts`:

```ts
import type { LoginInput, MeDto, SignupInput } from '../../shared/dto';
import type { UserRow, UsersRepository } from '../db/users.repository';
import { ConflictError, UnauthorizedError } from '../errors';
import { hashPassword, verifyPassword } from '../password';
import { toMeDto } from './mappers';
import type { NewSession, SessionsService } from './sessions.service';

export interface AuthResult {
  user: MeDto;
  session: NewSession;
}

export function createAuthService(deps: { users: UsersRepository; sessions: SessionsService }) {
  // Unknown handles still pay for one scrypt run, so response time does not reveal which handles exist.
  const decoyHash = hashPassword('decoy-password');

  function start(user: UserRow): AuthResult {
    return { user: toMeDto(user), session: deps.sessions.create(user.id) };
  }

  return {
    async signup(input: SignupInput): Promise<AuthResult> {
      // Hashing first keeps the check and the insert in one synchronous turn, so no other request takes the handle in between.
      const passwordHash = await hashPassword(input.password);
      if (deps.users.findByHandle(input.handle)) {
        throw new ConflictError('handle_taken', 'Handle already taken');
      }
      return start(
        deps.users.insert({ handle: input.handle, displayName: input.displayName, passwordHash }),
      );
    },

    async login(input: LoginInput): Promise<AuthResult> {
      const user = deps.users.findByHandle(input.handle);
      const valid = await verifyPassword(input.password, user?.passwordHash ?? (await decoyHash));
      if (!user?.passwordHash || !valid) {
        throw new UnauthorizedError('invalid_credentials', 'Invalid handle or password');
      }
      return start(user);
    },

    logout(token: string): void {
      deps.sessions.delete(token);
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
```

- [ ] **Step 6: Run the tests and see them pass**

Run: `pnpm test:server src/server/services/auth.service.spec.ts`
Expected: PASS (7 tests).

- [ ] **Step 7: Commit**

```bash
git add src/server/db/users.repository.ts src/server/services/mappers.ts src/server/services/auth.service.ts src/server/services/auth.service.spec.ts
git commit -m "feat: add sign-up, login and logout service"
```

### Task 24: In-memory login limiter (TDD)

**Files:**
- Create: `src/server/api/login-limiter.ts`
- Test: `src/server/api/login-limiter.spec.ts`

- [ ] **Step 1: Write the failing test** `src/server/api/login-limiter.spec.ts`:

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { createLoginLimiter, type LoginLimiter } from './login-limiter';

const MINUTE = 60_000;

describe('LoginLimiter', () => {
  let clock: number;
  let limiter: LoginLimiter;

  beforeEach(() => {
    clock = 0;
    limiter = createLoginLimiter({ now: () => clock });
  });

  const fail = (key: string, times: number) => {
    for (let i = 0; i < times; i++) limiter.hit(key);
  };

  it('allows up to 4 failures and blocks on the 5th for the rest of the window', () => {
    fail('ip|maria', 4);
    expect(limiter.retryAfterSeconds('ip|maria')).toBe(0);

    fail('ip|maria', 1);
    expect(limiter.retryAfterSeconds('ip|maria')).toBe(900);
  });

  it('counts the window from the first failure', () => {
    fail('ip|maria', 1);
    clock = 10 * MINUTE;
    fail('ip|maria', 4);

    expect(limiter.retryAfterSeconds('ip|maria')).toBe(300);
  });

  it('unblocks when the window ends', () => {
    fail('ip|maria', 5);
    clock = 15 * MINUTE;

    expect(limiter.retryAfterSeconds('ip|maria')).toBe(0);
  });

  it('reset clears the failures', () => {
    fail('ip|maria', 5);
    limiter.reset('ip|maria');

    expect(limiter.retryAfterSeconds('ip|maria')).toBe(0);
  });

  it('keeps keys independent', () => {
    fail('ip|maria', 5);

    expect(limiter.retryAfterSeconds('ip|joao')).toBe(0);
  });
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `pnpm test:server src/server/api/login-limiter.spec.ts`
Expected: FAIL, cannot resolve `./login-limiter`.

- [ ] **Step 3: Implement** `src/server/api/login-limiter.ts`:

```ts
export interface LoginLimiter {
  retryAfterSeconds(key: string): number;
  hit(key: string): void;
  reset(key: string): void;
}

export interface LoginLimiterOptions {
  maxFailures?: number;
  windowMs?: number;
  now?: () => number;
}

interface FailureWindow {
  failures: number;
  resetAt: number;
}

const MAX_KEYS = 10_000;

export function createLoginLimiter({
  maxFailures = 5,
  windowMs = 15 * 60_000,
  now = Date.now,
}: LoginLimiterOptions = {}): LoginLimiter {
  const windows = new Map<string, FailureWindow>();

  function active(key: string): FailureWindow | undefined {
    const window = windows.get(key);
    if (window && window.resetAt <= now()) {
      windows.delete(key);
      return undefined;
    }
    return window;
  }

  function pruneExpired(): void {
    for (const [key, window] of windows) {
      if (window.resetAt <= now()) windows.delete(key);
    }
  }

  return {
    retryAfterSeconds(key) {
      const window = active(key);
      return window && window.failures >= maxFailures
        ? Math.ceil((window.resetAt - now()) / 1000)
        : 0;
    },

    hit(key) {
      const window = active(key);
      if (window) {
        window.failures += 1;
        return;
      }
      if (windows.size >= MAX_KEYS) pruneExpired();
      windows.set(key, { failures: 1, resetAt: now() + windowMs });
    },

    reset(key) {
      windows.delete(key);
    },
  };
}
```

- [ ] **Step 4: Run the tests and see them pass**

Run: `pnpm test:server src/server/api/login-limiter.spec.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add src/server/api/login-limiter.ts src/server/api/login-limiter.spec.ts
git commit -m "feat: add in-memory login limiter"
```

### Task 25: Session cookie, middleware, Origin check and API cache headers (TDD)

**Files:**
- Create: `src/server/session/session-cookie.ts`, `src/server/session/session.middleware.ts`, `src/server/api/origin-check.ts`, `src/server/api/cache-headers.ts`
- Modify: `src/server/api/error-handler.ts`
- Test: `src/server/session/session-cookie.spec.ts`, `src/server/api/origin-check.spec.ts`, `src/server/api/cache-headers.spec.ts`

- [ ] **Step 1: Write the failing cookie test** `src/server/session/session-cookie.spec.ts`:

```ts
import type { Request } from 'express';
import { describe, expect, it } from 'vitest';
import { readSessionToken } from './session-cookie';

const withCookie = (cookie?: string) => ({ headers: { cookie } }) as Request;

describe('readSessionToken', () => {
  it('reads sid among other cookies', () => {
    expect(readSessionToken(withCookie('theme=dark; sid=abc-123; lang=pt'))).toBe('abc-123');
  });

  it('returns undefined without a cookie header, without sid or with an empty sid', () => {
    expect(readSessionToken(withCookie())).toBeUndefined();
    expect(readSessionToken(withCookie('theme=dark'))).toBeUndefined();
    expect(readSessionToken(withCookie('sid='))).toBeUndefined();
  });

  it('does not confuse a cookie whose name ends in sid', () => {
    expect(readSessionToken(withCookie('xsid=evil'))).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `pnpm test:server src/server/session/session-cookie.spec.ts`
Expected: FAIL, cannot resolve `./session-cookie`.

- [ ] **Step 3: Implement** `src/server/session/session-cookie.ts`:

```ts
import type { CookieOptions, Request, Response } from 'express';

const SESSION_COOKIE = 'sid';

function baseOptions(siteUrl: string): CookieOptions {
  return { httpOnly: true, sameSite: 'lax', path: '/', secure: siteUrl.startsWith('https:') };
}

export function readSessionToken(req: Request): string | undefined {
  for (const pair of req.headers.cookie?.split(';') ?? []) {
    const [name, ...value] = pair.trim().split('=');
    if (name === SESSION_COOKIE) {
      return value.join('=') || undefined;
    }
  }
  return undefined;
}

export function setSessionCookie(
  res: Response,
  token: string,
  expiresAt: Date,
  siteUrl: string,
): void {
  res.cookie(SESSION_COOKIE, token, { ...baseOptions(siteUrl), expires: expiresAt });
}

export function clearSessionCookie(res: Response, siteUrl: string): void {
  res.clearCookie(SESSION_COOKIE, baseOptions(siteUrl));
}
```

- [ ] **Step 4: Run it and see it pass**

Run: `pnpm test:server src/server/session/session-cookie.spec.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Create the session middleware** `src/server/session/session.middleware.ts`. It is exercised by the cache-header test below and by the route tests in Task 26:

```ts
import type { Request, RequestHandler, Response } from 'express';
import { UnauthorizedError } from '../errors';
import type { CurrentUser, SessionsService } from '../services/sessions.service';
import { clearSessionCookie, readSessionToken } from './session-cookie';

const CURRENT_USER = 'currentUser';

export function createSessionMiddleware(sessions: Pick<SessionsService, 'resolve'>): RequestHandler {
  return (req, res, next) => {
    const token = readSessionToken(req);
    res.locals[CURRENT_USER] = token === undefined ? undefined : sessions.resolve(token);
    next();
  };
}

export function currentUser(res: Response): CurrentUser | undefined {
  return res.locals[CURRENT_USER] as CurrentUser | undefined;
}

export function requireUser(res: Response): CurrentUser {
  const user = currentUser(res);
  if (!user) {
    throw new UnauthorizedError('unauthenticated', 'Login required');
  }
  return user;
}

export function clearStaleSessionCookie(req: Request, res: Response, siteUrl: string): void {
  if (readSessionToken(req) !== undefined && !currentUser(res)) {
    clearSessionCookie(res, siteUrl);
  }
}
```

- [ ] **Step 6: Write the failing Origin test** `src/server/api/origin-check.spec.ts`:

```ts
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../logger';
import { createErrorHandler } from './error-handler';
import { checkOrigin } from './origin-check';

const app = express();
app.use(checkOrigin);
app.all('/', (_req, res) => {
  res.sendStatus(204);
});
app.use(createErrorHandler(createLogger('silent')));

describe('checkOrigin', () => {
  it('lets safe methods through without an Origin', async () => {
    await request(app).get('/').expect(204);
  });

  it('accepts a write whose Origin matches the Host', async () => {
    await request(app).post('/').set({ Host: 'localhost:4000', Origin: 'http://localhost:4000' }).expect(204);
  });

  it.each([
    ['another site', 'https://evil.example'],
    ['the opaque origin', 'null'],
    ['the same host on another port', 'http://localhost:4001'],
  ])('rejects a write from %s with 403', async (_case, origin) => {
    const res = await request(app).post('/').set({ Host: 'localhost:4000', Origin: origin });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('bad_origin');
  });

  it('rejects a write without an Origin', async () => {
    await request(app).delete('/').set('Host', 'localhost:4000').expect(403);
  });
});
```

- [ ] **Step 7: Run it and see it fail**

Run: `pnpm test:server src/server/api/origin-check.spec.ts`
Expected: FAIL, cannot resolve `./origin-check`.

- [ ] **Step 8: Implement** `src/server/api/origin-check.ts`:

```ts
import type { RequestHandler } from 'express';
import { ForbiddenError } from '../errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function hostOf(origin: string | undefined): string | undefined {
  if (!origin) {
    return undefined;
  }
  try {
    return new URL(origin).host;
  } catch {
    return undefined;
  }
}

export const checkOrigin: RequestHandler = (req, _res, next) => {
  const host = req.headers.host;
  if (SAFE_METHODS.has(req.method) || (host !== undefined && hostOf(req.headers.origin) === host)) {
    next();
    return;
  }
  next(new ForbiddenError('bad_origin', 'Request origin not allowed'));
};
```

- [ ] **Step 9: Run it and see it pass**

Run: `pnpm test:server src/server/api/origin-check.spec.ts`
Expected: PASS (6 tests).

- [ ] **Step 10: Write the failing cache-header test** `src/server/api/cache-headers.spec.ts`:

```ts
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createSessionMiddleware } from '../session/session.middleware';
import { createApiCacheHeaders } from './cache-headers';

const maria = { id: 1, handle: 'maria', displayName: 'Maria', bio: '' };
const app = express();
app.use(createSessionMiddleware({ resolve: (token) => (token === 'valid' ? maria : undefined) }));
app.use(createApiCacheHeaders('http://localhost'));
app.get('/', (_req, res) => {
  res.json({ ok: true });
});

describe('API cache headers', () => {
  it('varies on Cookie and leaves anonymous responses alone', async () => {
    const res = await request(app).get('/');

    expect(res.headers['vary']).toBe('Cookie');
    expect(res.headers['cache-control']).toBeUndefined();
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('marks a response to a request with a valid session as private, no-store', async () => {
    const res = await request(app).get('/').set('Cookie', 'sid=valid');

    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('clears a stale session cookie, also without caching', async () => {
    const res = await request(app).get('/').set('Cookie', 'sid=stale');

    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(String(res.get('Set-Cookie'))).toMatch(/^sid=; .*Expires=Thu, 01 Jan 1970/);
  });
});
```

- [ ] **Step 11: Run it and see it fail**

Run: `pnpm test:server src/server/api/cache-headers.spec.ts`
Expected: FAIL, cannot resolve `./cache-headers`.

- [ ] **Step 12: Implement** `src/server/api/cache-headers.ts`:

```ts
import type { RequestHandler } from 'express';
import { readSessionToken } from '../session/session-cookie';
import { clearStaleSessionCookie } from '../session/session.middleware';

export function createApiCacheHeaders(siteUrl: string): RequestHandler {
  return (req, res, next) => {
    res.vary('Cookie');
    if (readSessionToken(req) !== undefined) {
      res.set('Cache-Control', 'private, no-store');
    }
    clearStaleSessionCookie(req, res, siteUrl);
    next();
  };
}
```

- [ ] **Step 13: Run it and see it pass**

Run: `pnpm test:server src/server/api/cache-headers.spec.ts`
Expected: PASS (3 tests).

- [ ] **Step 14: Answer body-parser errors with 400.** In `src/server/api/error-handler.ts`, add this branch right after the `ZodError` branch:

```ts
    if (isClientHttpError(error)) {
      res
        .status(error.status)
        .json({ error: { code: 'invalid_request', message: 'Invalid request body' } });
      return;
    }
```

and this function at the end of the file:

```ts
function isClientHttpError(error: unknown): error is { status: number } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    typeof error.status === 'number' &&
    error.status >= 400 &&
    error.status < 500
  );
}
```

(Covered by the malformed JSON test in Task 26.)

- [ ] **Step 15: Commit**

```bash
git add src/server/session src/server/api/origin-check.ts src/server/api/origin-check.spec.ts src/server/api/cache-headers.ts src/server/api/cache-headers.spec.ts src/server/api/error-handler.ts
git commit -m "feat: resolve sessions per request and guard API writes by Origin"
```

### Task 26: Auth and me routes, application wiring (TDD)

**Files:**
- Modify: `src/server/api/schemas.ts`, `src/server/api/router.ts`, `src/server/app.ts`, `src/server/api/router.spec.ts`
- Create: `src/server/api/auth.routes.ts`, `src/server/api/me.routes.ts`, `src/server/testing/http.ts`
- Test: `src/server/api/auth.routes.spec.ts`

- [ ] **Step 1: Add the body schemas.** Append to `src/server/api/schemas.ts`:

```ts
export const signupBody = z.object({
  handle: z.string().regex(/^[a-z0-9_]{3,20}$/),
  displayName: z.string().trim().min(1).max(50),
  password: z.string().min(8).max(128),
});

export const loginBody = z.object({
  handle: z.string().min(1).max(20),
  password: z.string().min(1).max(128),
});
```

- [ ] **Step 2: Add the HTTP test helper** `src/server/testing/http.ts`:

```ts
import type { Express } from 'express';
import request from 'supertest';

export const SAME_ORIGIN = { Host: 'localhost', Origin: 'http://localhost' };

export async function loggedInAgent(app: Express, handle: string, password: string) {
  const agent = request.agent(app);
  await agent.post('/api/auth/login').set(SAME_ORIGIN).send({ handle, password }).expect(200);
  return agent;
}
```

- [ ] **Step 3: Write the failing route test** `src/server/api/auth.routes.spec.ts`:

```ts
import request from 'supertest';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { loadConfig } from '../config';
import type { DbHandle } from '../db/database';
import { createLogger } from '../logger';
import { hashPassword } from '../password';
import { insertUser } from '../testing/fixtures';
import { SAME_ORIGIN, loggedInAgent } from '../testing/http';
import { createTestDb } from '../testing/test-db';

describe('auth API', () => {
  let passwordHash: string;
  let handle: DbHandle;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    passwordHash = await hashPassword('correct-horse');
  });

  beforeEach(() => {
    handle = createTestDb();
    app = createApp({ config: loadConfig({}), db: handle.db, logger: createLogger('silent') });
    insertUser(handle.db, 'maria', 'Maria Souza', passwordHash);
  });

  afterEach(() => handle.close());

  const login = (password: string) =>
    request(app).post('/api/auth/login').set(SAME_ORIGIN).send({ handle: 'maria', password });

  describe('POST /api/auth/signup', () => {
    it('creates the account and sets an httpOnly session cookie', async () => {
      const res = await request(app)
        .post('/api/auth/signup')
        .set(SAME_ORIGIN)
        .send({ handle: 'novo_user', displayName: 'Novo', password: 'senha-segura' });
      const cookie = String(res.get('Set-Cookie'));

      expect(res.status).toBe(201);
      expect(res.body).toEqual({ handle: 'novo_user', displayName: 'Novo', bio: '' });
      expect(cookie).toMatch(/^sid=[\w-]{43}; /);
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('SameSite=Lax');
      expect(cookie).toContain('Path=/');
      expect(cookie).toContain('Expires=');
      expect(cookie).not.toContain('Secure');
    });

    it('rejects a taken handle with 409', async () => {
      const res = await request(app)
        .post('/api/auth/signup')
        .set(SAME_ORIGIN)
        .send({ handle: 'maria', displayName: 'Outra', password: 'senha-segura' });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('handle_taken');
    });

    it.each([
      { handle: 'Maria Souza', displayName: 'X', password: 'senha-segura' },
      { handle: 'ok_handle', displayName: '   ', password: 'senha-segura' },
      { handle: 'ok_handle', displayName: 'X', password: 'curta' },
      { handle: 'ok_handle', displayName: 'X', password: 'x'.repeat(129) },
    ])('rejects invalid input with 400 (%o)', async (body) => {
      const res = await request(app).post('/api/auth/signup').set(SAME_ORIGIN).send(body);

      expect(res.status).toBe(400);
    });
  });

  describe('POST /api/auth/login', () => {
    it('logs in and GET /api/me returns the user, privately and uncached', async () => {
      const agent = await loggedInAgent(app, 'maria', 'correct-horse');
      const me = await agent.get('/api/me');

      expect(me.body).toEqual({
        user: { handle: 'maria', displayName: 'Maria Souza', bio: 'Bio of maria' },
      });
      expect(me.headers['cache-control']).toBe('private, no-store');
      expect(me.headers['vary']).toContain('Cookie');
    });

    it('answers a wrong password and an unknown handle with the same 401', async () => {
      const wrong = await login('wrong-horse');
      const unknown = await request(app)
        .post('/api/auth/login')
        .set(SAME_ORIGIN)
        .send({ handle: 'nobody', password: 'correct-horse' });

      expect(wrong.status).toBe(401);
      expect(unknown.status).toBe(401);
      expect(wrong.body).toEqual(unknown.body);
      expect(wrong.body.error.code).toBe('invalid_credentials');
    });

    it('blocks the handle after 5 failures, even with the right password', async () => {
      for (let i = 0; i < 5; i++) {
        expect((await login('wrong-horse')).status).toBe(401);
      }
      const blocked = await login('correct-horse');

      expect(blocked.status).toBe(429);
      expect(blocked.headers['retry-after']).toBe('900');
      expect(blocked.body.error.code).toBe('too_many_attempts');
    });

    it('rejects a cross-origin login with 403', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .set({ Host: 'localhost', Origin: 'https://evil.example' })
        .send({ handle: 'maria', password: 'correct-horse' });

      expect(res.status).toBe(403);
    });

    it('rejects malformed JSON with 400', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .set(SAME_ORIGIN)
        .set('Content-Type', 'application/json')
        .send('{"handle":');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('invalid_request');
    });
  });

  it('GET /api/me without a session returns null and no Cache-Control', async () => {
    const res = await request(app).get('/api/me');

    expect(res.body).toEqual({ user: null });
    expect(res.headers['cache-control']).toBeUndefined();
  });

  it('POST /api/auth/logout deletes the session and clears the cookie', async () => {
    const res = await login('correct-horse');
    const sid = String(res.get('Set-Cookie')).split(';')[0];

    const logout = await request(app).post('/api/auth/logout').set(SAME_ORIGIN).set('Cookie', sid);
    const me = await request(app).get('/api/me').set('Cookie', sid);

    expect(logout.status).toBe(204);
    expect(String(logout.get('Set-Cookie'))).toContain('sid=;');
    expect(me.body).toEqual({ user: null });
  });
});
```

- [ ] **Step 4: Run it and see it fail**

Run: `pnpm test:server src/server/api/auth.routes.spec.ts`
Expected: FAIL (404 on `/api/auth/*` and `/api/me`).

- [ ] **Step 5: Create** `src/server/api/auth.routes.ts`:

```ts
import { Router } from 'express';
import { AppError, UnauthorizedError } from '../errors';
import type { AuthService } from '../services/auth.service';
import {
  clearSessionCookie,
  readSessionToken,
  setSessionCookie,
} from '../session/session-cookie';
import type { LoginLimiter } from './login-limiter';
import { loginBody, signupBody } from './schemas';

export interface AuthRouterDeps {
  auth: AuthService;
  loginLimiter: LoginLimiter;
  siteUrl: string;
}

export function createAuthRouter({ auth, loginLimiter, siteUrl }: AuthRouterDeps): Router {
  const router = Router();

  router.post('/signup', async (req, res) => {
    const { user, session } = await auth.signup(signupBody.parse(req.body));
    setSessionCookie(res, session.token, session.expiresAt, siteUrl);
    res.status(201).json(user);
  });

  router.post('/login', async (req, res) => {
    const credentials = loginBody.parse(req.body);
    const key = `${req.ip}|${credentials.handle}`;
    const retryAfter = loginLimiter.retryAfterSeconds(key);
    if (retryAfter > 0) {
      res.set('Retry-After', String(retryAfter));
      throw new AppError(429, 'too_many_attempts', 'Too many login attempts');
    }
    const { user, session } = await auth.login(credentials).catch((error: unknown) => {
      if (error instanceof UnauthorizedError) {
        loginLimiter.hit(key);
      }
      throw error;
    });
    loginLimiter.reset(key);
    setSessionCookie(res, session.token, session.expiresAt, siteUrl);
    res.json(user);
  });

  router.post('/logout', (req, res) => {
    const token = readSessionToken(req);
    if (token !== undefined) {
      auth.logout(token);
    }
    clearSessionCookie(res, siteUrl);
    res.status(204).end();
  });

  return router;
}
```

- [ ] **Step 6: Create** `src/server/api/me.routes.ts`:

```ts
import { Router } from 'express';
import type { SessionDto } from '../../shared/dto';
import { toMeDto } from '../services/mappers';
import { currentUser } from '../session/session.middleware';

export function createMeRouter(): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    const user = currentUser(res);
    const body: SessionDto = { user: user ? toMeDto(user) : null };
    res.json(body);
  });

  return router;
}
```

- [ ] **Step 7: Mount them in the API router.** In `src/server/api/router.ts`:
  - change the imports to add `express` (`import express, { Router } from 'express';`), `AuthService`, `LoginLimiter`, `createApiCacheHeaders`, `checkOrigin`, `createAuthRouter` and `createMeRouter`;
  - replace `ApiServices` and the function signature and add the middleware and mounts before `router.get('/health', ...)`:

```ts
export interface ApiServices {
  posts: PostsService;
  users: UsersService;
  auth: AuthService;
}

export interface ApiOptions {
  logger: Logger;
  siteUrl: string;
  loginLimiter: LoginLimiter;
}

export function createApiRouter(services: ApiServices, options: ApiOptions): Router {
  const router = Router();
  router.use(createApiCacheHeaders(options.siteUrl));
  router.use(checkOrigin);
  router.use(express.json({ limit: '10kb' }));
```

  - after the `/health` route add:

```ts
  router.use(
    '/auth',
    createAuthRouter({
      auth: services.auth,
      loginLimiter: options.loginLimiter,
      siteUrl: options.siteUrl,
    }),
  );
  router.use('/me', createMeRouter());
```

  - at the end, `router.use(createErrorHandler(logger))` becomes `router.use(createErrorHandler(options.logger))`.

- [ ] **Step 8: Wire the application.** Replace the body of `createApp` in `src/server/app.ts` (add the imports for `createSessionsRepository`, `createSessionsService`, `createAuthService`, `createSessionMiddleware` and `createLoginLimiter`):

```ts
export function createApp({ config, db, logger }: AppDeps): Express {
  const posts = createPostsRepository(db);
  const users = createUsersRepository(db);
  const sessions = createSessionsService({ sessions: createSessionsRepository(db) });

  const app = express();
  app.disable('x-powered-by');
  app.use(createSessionMiddleware(sessions));
  app.use(
    '/api',
    createApiRouter(
      {
        posts: createPostsService({ posts }),
        users: createUsersService({ users, posts }),
        auth: createAuthService({ users, sessions }),
      },
      { logger, siteUrl: config.SITE_URL, loginLimiter: createLoginLimiter() },
    ),
  );
  app.use(createSeoRouter({ siteUrl: config.SITE_URL, posts, users }));
  return app;
}
```

- [ ] **Step 9: Build the existing API test through `createApp`.** In `src/server/api/router.spec.ts`, replace the imports of the repositories, services and `createApiRouter` with `import { createApp } from '../app';` and `import { loadConfig } from '../config';`, type `app` as `ReturnType<typeof createApp>`, and replace the app setup in `beforeEach` with:

```ts
    handle = createTestDb();
    app = createApp({ config: loadConfig({}), db: handle.db, logger: createLogger('silent') });
```

- [ ] **Step 10: Run all server tests**

Run: `pnpm test:server`
Expected: PASS, including the new auth route tests and all phase 1 API tests.

- [ ] **Step 11: Typecheck and lint**

Run: `pnpm typecheck && pnpm lint`
Expected: no errors.

- [ ] **Step 12: Commit**

```bash
git add src/server/api src/server/app.ts src/server/testing/http.ts
git commit -m "feat: add sign-up, login, logout and me endpoints"
```

### Task 27: Seed passwords, README, ADRs 0006-0007

**Files:**
- Modify: `src/server/db/seed.ts`, `src/server/db/seed.run.ts`, `src/server/db/seed.spec.ts`, `README.md`, `docs/superpowers/HANDOFF.md`
- Create: `docs/adr/0006-opaque-sessions-in-sqlite.md`, `docs/adr/0007-in-memory-login-limiter.md`

- [ ] **Step 1: Write the failing seed test.** In `src/server/db/seed.spec.ts`, replace every `seed(handle.db)` with `seed(handle.db, 'seed-hash')` and add:

```ts
  it('gives every seeded user the provided password hash', () => {
    seed(handle.db, 'seed-hash');
    const hashes = handle.db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .all()
      .map((row) => row.passwordHash);

    expect(hashes).toEqual(Array(6).fill('seed-hash'));
  });
```

- [ ] **Step 2: Run it and see it fail**

Run: `pnpm test:server src/server/db/seed.spec.ts`
Expected: FAIL (`passwordHash` is `null`; typecheck of the extra argument fails too).

- [ ] **Step 3: Implement.** In `src/server/db/seed.ts`, add the constant after `SEED_POST_COUNT` and change `seed`:

```ts
export const SEED_PASSWORD = 'microblog123';
```

```ts
export function seed(db: Db, passwordHash: string): boolean {
```

and inside the transaction insert `SEED_USERS.map((user) => ({ ...user, passwordHash }))` instead of `SEED_USERS`.

Replace `src/server/db/seed.run.ts` with:

```ts
import { loadConfig } from '../config';
import { hashPassword } from '../password';
import { createDb } from './database';
import { SEED_PASSWORD, seed } from './seed';

const config = loadConfig();
const { db, close } = createDb(config.DATABASE_PATH, config.MIGRATIONS_DIR);

void hashPassword(SEED_PASSWORD).then((passwordHash) => {
  console.log(seed(db, passwordHash) ? 'Seed applied.' : 'Database already has data; nothing to do.');
  close();
});
```

- [ ] **Step 4: Run the tests and the seed**

Run: `pnpm test:server && rm -f data/microblog.db data/microblog.db-shm data/microblog.db-wal && pnpm db:seed`
Expected: tests PASS; `Seed applied.`

- [ ] **Step 5: Document accounts in the README.** In `README.md`, after the "How to run" code block and its paragraph about environment variables, add:

```markdown
### Accounts

The seeded users (`maria`, `joao`, `ana`, `pedro`, `lucia`, `caio`) log in with the development password `microblog123`. A database seeded before phase 2 has users without passwords: recreate it with `rm -f data/microblog.db* && pnpm db:seed`.
```

Then run `pnpm format` and check that `pnpm format:check` passes.

- [ ] **Step 6: Write ADR 0006** `docs/adr/0006-opaque-sessions-in-sqlite.md`:

```markdown
# ADR 0006: Opaque session tokens stored hashed in SQLite

Date: 2026-12-02 · Status: accepted

## Context

Phase 2 adds login. SSR must know the user on every request, and logout must really end the session.

## Decision

On login, the server generates 32 random bytes (base64url) and sends them in the `sid` cookie (`HttpOnly; SameSite=Lax; Path=/`, `Secure` when `SITE_URL` is HTTPS, `Expires` at the session's end). The `sessions` table stores only the SHA-256 of the token, the user and a fixed expiry of 30 days. An application-level middleware resolves the cookie into the current user once per request, for both the API and SSR. Passwords use `node:crypto` `scrypt` with a per-user salt, stored as `scrypt$N$r$p$salt$hash`.

Rejected: signed stateless cookies (logout cannot revoke them and they need a managed secret) and `express-session` (hides the mechanism this project studies and needs a SQLite store adapter).

## Consequences

- Logout and expiry are real: deleting the row ends the session.
- A leaked database does not expose live sessions.
- One indexed lookup per request that carries the cookie.
- No new dependency; changing the scrypt cost later needs no migration.
```

- [ ] **Step 7: Write ADR 0007** `docs/adr/0007-in-memory-login-limiter.md`:

```markdown
# ADR 0007: In-memory login limiter

Date: 2026-12-02 · Status: accepted

## Context

Failed logins must be throttled to slow down password guessing.

## Decision

A limiter in the process memory counts failures per client IP and handle: 5 failures within 15 minutes (counted from the first failure) block that key with 429 and `Retry-After` until the window ends. A successful login resets the key. It sits behind a small interface (`retryAfterSeconds`, `hit`, `reset`) in `src/server/api/login-limiter.ts`. The IP is Express's `req.ip`, without `trust proxy`.

## Consequences

- Soft state: a restart only resets counters, which never makes the system wrong.
- Correct only with a single instance. The app is already single-instance because of SQLite (ADR 0002). **Trigger to revisit:** running more than one instance requires a shared store (Redis) or limiting at the edge, behind the same interface.
- Behind a reverse proxy, `trust proxy` must be configured, or every client shares the proxy's IP.
- Expired keys are pruned lazily, so memory stays bounded under normal traffic.
```

- [ ] **Step 8: Update the handoff.** In `docs/superpowers/HANDOFF.md`, mark slice I as "In review (awaiting push and PR)" in the phase 2 table.

- [ ] **Step 9: Commit**

```bash
git add src/server/db/seed.ts src/server/db/seed.run.ts src/server/db/seed.spec.ts README.md docs/adr/0006-opaque-sessions-in-sqlite.md docs/adr/0007-in-memory-login-limiter.md docs/superpowers/HANDOFF.md
git commit -m "feat: give seeded users a development password"
```

### Slice I checkpoint

Run the full verification. Stop. Ask the user for authorization to `git push -u origin feat/auth-api` and open the PR. PR body: summary of tasks 21-27 and how to verify (`pnpm test:server`, plus `curl` login against `pnpm start:prod`). No co-authorship or AI-generation lines.

---

# Slice J: Posts and likes API (branch `feat/posts-likes-api`)

`git switch main && git pull && git switch -c feat/posts-likes-api`

### Task 28: Likes table and viewer-aware post queries

**Files:**
- Modify: `src/server/db/schema.ts`, `src/server/db/posts.repository.ts`, `src/server/db/users.repository.ts`, `src/shared/dto.ts`, `src/server/services/mappers.ts`, `src/server/services/posts.service.spec.ts`, `src/app/shared-ui/post-card.spec.ts`, `src/app/shared-ui/author-posts.spec.ts`, `src/app/features/post/post.resolver.spec.ts`
- Create: `drizzle/0002_add_post_likes.sql` (generated), `src/server/db/likes.repository.ts`

- [ ] **Step 1: Add the table.** In `src/server/db/schema.ts`, add `primaryKey` to the `drizzle-orm/sqlite-core` import and append:

```ts
export const likes = sqliteTable(
  'likes',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    postId: integer('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull().default(now),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.postId] }),
    index('likes_post_id_idx').on(table.postId),
  ],
);
```

- [ ] **Step 2: Generate the migration**

Run: `pnpm db:generate --name=add_post_likes`
Expected: `drizzle/0002_add_post_likes.sql` creating `likes` with the composite primary key, both `ON DELETE cascade` foreign keys and `likes_post_id_idx`. Do not edit it.

- [ ] **Step 3: Extend the DTOs.** In `src/shared/dto.ts`, add two fields to `PostDto` and the new types:

```ts
export interface PostDto {
  id: number;
  body: string;
  createdAt: string;
  author: AuthorDto;
  likeCount: number;
  likedByMe: boolean;
}
```

```ts
export interface LikeStateDto {
  likeCount: number;
  likedByMe: boolean;
}

export interface ProfileInput {
  displayName: string;
  bio: string;
}
```

- [ ] **Step 4: Make post queries viewer-aware.** Replace `src/server/db/posts.repository.ts` with:

```ts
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
    likeCount: sql<number>`(select count(*) from ${likes} where ${likes.postId} = ${posts.id})`.mapWith(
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
```

- [ ] **Step 5: Create** `src/server/db/likes.repository.ts`:

```ts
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
      return db.select({ total: count() }).from(likes).where(eq(likes.postId, postId)).get()?.total ?? 0;
    },
  };
}

export type LikesRepository = ReturnType<typeof createLikesRepository>;
```

- [ ] **Step 6: Add profile updates to the users repository.** In `src/server/db/users.repository.ts`, add:

```ts
    updateProfile(id: number, values: { displayName: string; bio: string }): UserRow | undefined {
      return db.update(users).set(values).where(eq(users.id, id)).returning().get();
    },
```

- [ ] **Step 7: Map the new fields.** In `src/server/services/mappers.ts`, `toPostDto` returns:

```ts
  return {
    id: row.id,
    body: row.body,
    createdAt: row.createdAt,
    author: { handle: row.authorHandle, displayName: row.authorDisplayName },
    likeCount: row.likeCount,
    likedByMe: row.likedByMe,
  };
```

- [ ] **Step 8: Update the existing expectations and fixtures.**
  - In `src/server/services/posts.service.spec.ts`, the `get` test's expected object gains `likeCount: 0, likedByMe: false,` after `author`.
  - In `src/app/shared-ui/post-card.spec.ts`, `src/app/shared-ui/author-posts.spec.ts` (`postWith`) and `src/app/features/post/post.resolver.spec.ts`, add `likeCount: 0, likedByMe: false,` after `author` in each `PostDto` literal.

- [ ] **Step 9: Run every test and the typecheck**

Run: `pnpm test:server && pnpm test --no-watch && pnpm typecheck`
Expected: PASS and no type errors.

- [ ] **Step 10: Commit**

```bash
git add src/server/db drizzle src/shared/dto.ts src/server/services/mappers.ts src/server/services/posts.service.spec.ts src/app/shared-ui/post-card.spec.ts src/app/shared-ui/author-posts.spec.ts src/app/features/post/post.resolver.spec.ts
git commit -m "feat: add likes table and viewer-aware post queries"
```

### Task 29: Post, like and profile services (TDD)

**Files:**
- Modify: `src/server/services/posts.service.ts`, `src/server/services/users.service.ts`, `src/server/services/posts.service.spec.ts`, `src/server/services/users.service.spec.ts`
- Create: `src/server/services/likes.service.ts`
- Test: `src/server/services/likes.service.spec.ts`

- [ ] **Step 1: Write the failing post tests.** In `src/server/services/posts.service.spec.ts`, add `likes` to the imports from `../db/schema`, `createLikesRepository` from `../db/likes.repository` and `ForbiddenError` from `../errors`; keep `maria` in a variable (`let mariaId: number;` set in `beforeEach` from `insertUser(...).id`), and add:

```ts
  describe('viewer', () => {
    it('counts likes and tells whether the viewer liked each post', () => {
      const joao = insertUser(handle.db, 'joao');
      const [newest] = service.list({ page: 1, limit: 1 }).items;
      createLikesRepository(handle.db).add(joao.id, newest.id);

      expect(service.list({ page: 1, limit: 1 }, joao.id).items[0]).toMatchObject({
        likeCount: 1,
        likedByMe: true,
      });
      expect(service.get(newest.id, mariaId)).toMatchObject({ likeCount: 1, likedByMe: false });
      expect(service.get(newest.id)).toMatchObject({ likeCount: 1, likedByMe: false });
    });
  });

  describe('create', () => {
    it('stores the post and returns it as the newest one', () => {
      const created = service.create(mariaId, 'brand new');

      expect(created).toMatchObject({
        body: 'brand new',
        author: { handle: 'maria' },
        likeCount: 0,
        likedByMe: false,
      });
      expect(service.list({ page: 1, limit: 1 }).items[0].id).toBe(created.id);
    });
  });

  describe('delete', () => {
    it('lets the author delete the post along with its likes', () => {
      const created = service.create(mariaId, 'to delete');
      createLikesRepository(handle.db).add(mariaId, created.id);
      service.delete(mariaId, created.id);

      expect(() => service.get(created.id)).toThrow(NotFoundError);
      expect(handle.db.select().from(likes).all()).toEqual([]);
    });

    it('forbids deleting a post by someone else', () => {
      const joao = insertUser(handle.db, 'joao');
      const created = service.create(mariaId, 'mine');

      expect(() => service.delete(joao.id, created.id)).toThrow(ForbiddenError);
    });

    it('throws NotFoundError for a nonexistent post', () => {
      expect(() => service.delete(mariaId, 999)).toThrow(NotFoundError);
    });
  });
```

- [ ] **Step 2: Run it and see it fail**

Run: `pnpm test:server src/server/services/posts.service.spec.ts`
Expected: FAIL (`create`/`delete` do not exist; `get` ignores the viewer).

- [ ] **Step 3: Implement.** Replace `src/server/services/posts.service.ts` with:

```ts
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
```

- [ ] **Step 4: Run it and see it pass**

Run: `pnpm test:server src/server/services/posts.service.spec.ts`
Expected: PASS.

- [ ] **Step 5: Write the failing likes test** `src/server/services/likes.service.spec.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DbHandle } from '../db/database';
import { createLikesRepository } from '../db/likes.repository';
import { createPostsRepository } from '../db/posts.repository';
import { NotFoundError } from '../errors';
import { insertPost, insertUser } from '../testing/fixtures';
import { createTestDb } from '../testing/test-db';
import { createLikesService } from './likes.service';

describe('LikesService', () => {
  let handle: DbHandle;
  let service: ReturnType<typeof createLikesService>;
  let mariaId: number;
  let joaoId: number;
  let postId: number;

  beforeEach(() => {
    handle = createTestDb();
    service = createLikesService({
      likes: createLikesRepository(handle.db),
      posts: createPostsRepository(handle.db),
    });
    mariaId = insertUser(handle.db, 'maria').id;
    joaoId = insertUser(handle.db, 'joao').id;
    postId = insertPost(handle.db, mariaId, 'hello', '2026-11-01T10:00:00.000Z').id;
  });

  afterEach(() => handle.close());

  it('likes a post and returns the new state', () => {
    expect(service.like(joaoId, postId)).toEqual({ likeCount: 1, likedByMe: true });
  });

  it('is idempotent when liking twice', () => {
    service.like(joaoId, postId);

    expect(service.like(joaoId, postId)).toEqual({ likeCount: 1, likedByMe: true });
  });

  it('counts likes from different users', () => {
    service.like(joaoId, postId);

    expect(service.like(mariaId, postId)).toEqual({ likeCount: 2, likedByMe: true });
  });

  it('unlikes, also idempotently', () => {
    service.like(joaoId, postId);

    expect(service.unlike(joaoId, postId)).toEqual({ likeCount: 0, likedByMe: false });
    expect(service.unlike(joaoId, postId)).toEqual({ likeCount: 0, likedByMe: false });
  });

  it('throws NotFoundError for a nonexistent post', () => {
    expect(() => service.like(joaoId, 999)).toThrow(NotFoundError);
    expect(() => service.unlike(joaoId, 999)).toThrow(NotFoundError);
  });
});
```

- [ ] **Step 6: Run it and see it fail**

Run: `pnpm test:server src/server/services/likes.service.spec.ts`
Expected: FAIL, cannot resolve `./likes.service`.

- [ ] **Step 7: Implement** `src/server/services/likes.service.ts`:

```ts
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
```

- [ ] **Step 8: Run it and see it pass**

Run: `pnpm test:server src/server/services/likes.service.spec.ts`
Expected: PASS (5 tests).

- [ ] **Step 9: Write the failing profile tests.** In `src/server/services/users.service.spec.ts` add (reuse the spec's existing setup; if it has no `maria` id variable, read it with `createUsersRepository(handle.db).findByHandle('maria')?.id ?? 0`; import `createLikesRepository`):

```ts
  describe('updateProfile', () => {
    it('updates the display name and bio and returns the new profile', () => {
      const mariaId = createUsersRepository(handle.db).findByHandle('maria')?.id ?? 0;

      expect(service.updateProfile(mariaId, { displayName: 'Maria S.', bio: 'Nova bio' })).toEqual({
        handle: 'maria',
        displayName: 'Maria S.',
        bio: 'Nova bio',
      });
      expect(service.getProfile('maria')).toMatchObject({ displayName: 'Maria S.', bio: 'Nova bio' });
    });

    it('throws NotFoundError for a nonexistent user', () => {
      expect(() => service.updateProfile(999, { displayName: 'X', bio: '' })).toThrow(NotFoundError);
    });
  });

  it('listPosts tells whether the viewer liked each post', () => {
    const mariaId = createUsersRepository(handle.db).findByHandle('maria')?.id ?? 0;
    const [post] = service.listPosts('maria', { page: 1, limit: 1 }).items;
    createLikesRepository(handle.db).add(mariaId, post.id);

    expect(service.listPosts('maria', { page: 1, limit: 1 }, mariaId).items[0].likedByMe).toBe(
      true,
    );
  });
```

- [ ] **Step 10: Run it and see it fail**

Run: `pnpm test:server src/server/services/users.service.spec.ts`
Expected: FAIL (`updateProfile` does not exist; `listPosts` ignores the viewer).

- [ ] **Step 11: Implement.** In `src/server/services/users.service.ts`:
  - import `MeDto` and `ProfileInput` from the DTOs and `toMeDto` from `./mappers`;
  - `listPosts` gains `viewerId?: number` as a third parameter and passes `viewerId` to `deps.posts.findPage({ userId: user.id, limit: request.limit, offset: offsetOf(request), viewerId })`;
  - add to the returned object:

```ts
    updateProfile(userId: number, input: ProfileInput): MeDto {
      const user = deps.users.updateProfile(userId, input);
      if (!user) {
        throw new NotFoundError('user_not_found', 'User not found');
      }
      return toMeDto(user);
    },
```

- [ ] **Step 12: Run all server tests**

Run: `pnpm test:server`
Expected: PASS.

- [ ] **Step 13: Commit**

```bash
git add src/server/services
git commit -m "feat: add post creation and deletion, likes and profile updates"
```

### Task 30: Post, like and profile routes (TDD)

**Files:**
- Modify: `src/server/api/schemas.ts`, `src/server/api/router.ts`, `src/server/api/me.routes.ts`, `src/server/app.ts`, `docs/superpowers/HANDOFF.md`
- Create: `src/server/api/posts.routes.ts`
- Test: `src/server/api/posts.routes.spec.ts`

- [ ] **Step 1: Add the schemas.** Append to `src/server/api/schemas.ts`:

```ts
export const postBody = z.object({
  body: z.string().trim().min(1).max(280),
});

export const profileBody = z.object({
  displayName: z.string().trim().min(1).max(50),
  bio: z.string().trim().max(160),
});
```

- [ ] **Step 2: Write the failing test** `src/server/api/posts.routes.spec.ts`:

```ts
import request from 'supertest';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { loadConfig } from '../config';
import type { DbHandle } from '../db/database';
import { createLogger } from '../logger';
import { hashPassword } from '../password';
import { insertPost, insertUser } from '../testing/fixtures';
import { SAME_ORIGIN, loggedInAgent } from '../testing/http';
import { createTestDb } from '../testing/test-db';

describe('posts, likes and profile API', () => {
  let passwordHash: string;
  let handle: DbHandle;
  let app: ReturnType<typeof createApp>;
  let joaoPostId: number;

  beforeAll(async () => {
    passwordHash = await hashPassword('correct-horse');
  });

  beforeEach(() => {
    handle = createTestDb();
    app = createApp({ config: loadConfig({}), db: handle.db, logger: createLogger('silent') });
    insertUser(handle.db, 'maria', 'Maria Souza', passwordHash);
    const joao = insertUser(handle.db, 'joao', 'João Lima', passwordHash);
    joaoPostId = insertPost(handle.db, joao.id, 'by joao', '2026-11-01T10:00:00.000Z').id;
  });

  afterEach(() => handle.close());

  const asMaria = () => loggedInAgent(app, 'maria', 'correct-horse');

  describe('POST /api/posts', () => {
    it('creates a trimmed post for the logged-in user', async () => {
      const agent = await asMaria();
      const res = await agent.post('/api/posts').set(SAME_ORIGIN).send({ body: '  olá  ' });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ body: 'olá', author: { handle: 'maria' }, likeCount: 0 });
    });

    it('requires a session', async () => {
      const res = await request(app).post('/api/posts').set(SAME_ORIGIN).send({ body: 'x' });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthenticated');
    });

    it.each(['', '   ', 'x'.repeat(281)])('rejects an invalid body with 400', async (body) => {
      const agent = await asMaria();

      expect((await agent.post('/api/posts').set(SAME_ORIGIN).send({ body })).status).toBe(400);
    });
  });

  describe('DELETE /api/posts/:id', () => {
    it("forbids deleting someone else's post", async () => {
      const agent = await asMaria();
      const res = await agent.delete(`/api/posts/${joaoPostId}`).set(SAME_ORIGIN);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('not_owner');
    });

    it('deletes your own post', async () => {
      const agent = await asMaria();
      const created = await agent.post('/api/posts').set(SAME_ORIGIN).send({ body: 'mine' });

      await agent.delete(`/api/posts/${created.body.id}`).set(SAME_ORIGIN).expect(204);
      await agent.get(`/api/posts/${created.body.id}`).expect(404);
    });
  });

  describe('likes', () => {
    it('likes and unlikes idempotently, and reads reflect the viewer', async () => {
      const agent = await asMaria();
      const url = `/api/posts/${joaoPostId}/like`;

      await agent.put(url).set(SAME_ORIGIN).expect(200);
      const again = await agent.put(url).set(SAME_ORIGIN);
      const mine = await agent.get(`/api/posts/${joaoPostId}`);
      const anonymous = await request(app).get(`/api/posts/${joaoPostId}`);
      const unliked = await agent.delete(url).set(SAME_ORIGIN);

      expect(again.body).toEqual({ likeCount: 1, likedByMe: true });
      expect(mine.body).toMatchObject({ likeCount: 1, likedByMe: true });
      expect(anonymous.body).toMatchObject({ likeCount: 1, likedByMe: false });
      expect(unliked.body).toEqual({ likeCount: 0, likedByMe: false });
    });

    it('fills likedByMe in the feed and the profile lists', async () => {
      const agent = await asMaria();
      await agent.put(`/api/posts/${joaoPostId}/like`).set(SAME_ORIGIN);

      expect((await agent.get('/api/posts')).body.items[0].likedByMe).toBe(true);
      expect((await agent.get('/api/users/joao/posts')).body.items[0].likedByMe).toBe(true);
    });

    it('requires a session and an existing post', async () => {
      const agent = await asMaria();

      await request(app).put(`/api/posts/${joaoPostId}/like`).set(SAME_ORIGIN).expect(401);
      await agent.put('/api/posts/999/like').set(SAME_ORIGIN).expect(404);
    });
  });

  describe('PATCH /api/me', () => {
    it('updates the profile of the logged-in user', async () => {
      const agent = await asMaria();
      const res = await agent
        .patch('/api/me')
        .set(SAME_ORIGIN)
        .send({ displayName: ' Maria S. ', bio: 'Nova bio' });

      expect(res.body).toEqual({ handle: 'maria', displayName: 'Maria S.', bio: 'Nova bio' });
      expect((await agent.get('/api/me')).body.user.displayName).toBe('Maria S.');
    });

    it('requires a session and validates the input', async () => {
      const agent = await asMaria();

      await request(app).patch('/api/me').set(SAME_ORIGIN).send({ displayName: 'X', bio: '' }).expect(401);
      await agent.patch('/api/me').set(SAME_ORIGIN).send({ displayName: '', bio: '' }).expect(400);
      await agent
        .patch('/api/me')
        .set(SAME_ORIGIN)
        .send({ displayName: 'X', bio: 'x'.repeat(161) })
        .expect(400);
    });
  });
});
```

- [ ] **Step 3: Run it and see it fail**

Run: `pnpm test:server src/server/api/posts.routes.spec.ts`
Expected: FAIL (404 on the write routes).

- [ ] **Step 4: Create** `src/server/api/posts.routes.ts`:

```ts
import { Router } from 'express';
import type { LikesService } from '../services/likes.service';
import type { PostsService } from '../services/posts.service';
import { currentUser, requireUser } from '../session/session.middleware';
import { idParams, pageQuery, postBody } from './schemas';

export function createPostsRouter(services: { posts: PostsService; likes: LikesService }): Router {
  const router = Router();

  router.get('/', (req, res) => {
    res.json(services.posts.list(pageQuery.parse(req.query), currentUser(res)?.id));
  });

  router.post('/', (req, res) => {
    const user = requireUser(res);
    const { body } = postBody.parse(req.body);
    res.status(201).json(services.posts.create(user.id, body));
  });

  router.get('/:id', (req, res) => {
    const { id } = idParams.parse(req.params);
    res.json(services.posts.get(id, currentUser(res)?.id));
  });

  router.delete('/:id', (req, res) => {
    const user = requireUser(res);
    const { id } = idParams.parse(req.params);
    services.posts.delete(user.id, id);
    res.status(204).end();
  });

  router.put('/:id/like', (req, res) => {
    const user = requireUser(res);
    const { id } = idParams.parse(req.params);
    res.json(services.likes.like(user.id, id));
  });

  router.delete('/:id/like', (req, res) => {
    const user = requireUser(res);
    const { id } = idParams.parse(req.params);
    res.json(services.likes.unlike(user.id, id));
  });

  return router;
}
```

- [ ] **Step 5: Add `PATCH /api/me`.** Replace `src/server/api/me.routes.ts` with:

```ts
import { Router } from 'express';
import type { SessionDto } from '../../shared/dto';
import { toMeDto } from '../services/mappers';
import type { UsersService } from '../services/users.service';
import { currentUser, requireUser } from '../session/session.middleware';
import { profileBody } from './schemas';

export function createMeRouter(users: UsersService): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    const user = currentUser(res);
    const body: SessionDto = { user: user ? toMeDto(user) : null };
    res.json(body);
  });

  router.patch('/', (req, res) => {
    const user = requireUser(res);
    res.json(users.updateProfile(user.id, profileBody.parse(req.body)));
  });

  return router;
}
```

- [ ] **Step 6: Recompose the API router.** In `src/server/api/router.ts`:
  - `ApiServices` gains `likes: LikesService`;
  - replace `router.use('/me', createMeRouter());` with `router.use('/me', createMeRouter(services.users));`;
  - delete the `router.get('/posts', ...)` and `router.get('/posts/:id', ...)` handlers and mount instead `router.use('/posts', createPostsRouter({ posts: services.posts, likes: services.likes }));`;
  - the `/users/:handle/posts` handler passes the viewer: `res.json(services.users.listPosts(handle, pageQuery.parse(req.query), currentUser(res)?.id));` (import `currentUser` from `../session/session.middleware`);
  - remove imports that are no longer used (`idParams`).

- [ ] **Step 7: Wire the likes service.** In `src/server/app.ts`, import `createLikesRepository` and `createLikesService`, and add to the services passed to `createApiRouter`:

```ts
        likes: createLikesService({ likes: createLikesRepository(db), posts }),
```

- [ ] **Step 8: Run every check**

Run: `pnpm test:server && pnpm typecheck && pnpm lint`
Expected: PASS and no errors.

- [ ] **Step 9: Update the handoff** (slice J "In review") **and commit**

```bash
git add src/server/api src/server/app.ts docs/superpowers/HANDOFF.md
git commit -m "feat: add post, like and profile endpoints"
```

### Slice J checkpoint

Run the full verification. Stop. Ask for authorization to push and open a PR for `feat/posts-likes-api`.

---

# Slice K: Session in the UI and safe SSR caching (branch `feat/ui-session`)

`git switch main && git pull && git switch -c feat/ui-session`

### Task 31: API client, session store, guards and form helpers (TDD)

**Files:**
- Modify: `src/app/core/api.service.ts`, `src/app/core/api.service.spec.ts`
- Create: `src/app/core/session.store.ts`, `src/app/core/session.guards.ts`, `src/app/core/safe-next.ts`, `src/app/core/error-message.ts`
- Test: `src/app/core/session.store.spec.ts`, `src/app/core/session.guards.spec.ts`, `src/app/core/safe-next.spec.ts`, `src/app/core/error-message.spec.ts`

- [ ] **Step 1: Write the failing client tests.** Append to `src/app/core/api.service.spec.ts`:

```ts
  it('reads the session outside the HTTP transfer cache', () => {
    api.me().subscribe();

    const req = http.expectOne('/api/me');
    expect(req.request.transferCache).toBe(false);
    req.flush({ user: null });
  });

  it('sends the auth, profile, post and like writes', () => {
    api.signup({ handle: 'novo', displayName: 'Novo', password: 'senha-segura' }).subscribe();
    api.login({ handle: 'maria', password: 'x' }).subscribe();
    api.logout().subscribe();
    api.updateProfile({ displayName: 'Maria', bio: '' }).subscribe();
    api.createPost('olá').subscribe();
    api.deletePost(3).subscribe();
    api.like(3).subscribe();
    api.unlike(3).subscribe();

    const expected = [
      ['POST', '/api/auth/signup'],
      ['POST', '/api/auth/login'],
      ['POST', '/api/auth/logout'],
      ['PATCH', '/api/me'],
      ['POST', '/api/posts'],
      ['DELETE', '/api/posts/3'],
      ['PUT', '/api/posts/3/like'],
      ['DELETE', '/api/posts/3/like'],
    ];
    for (const [method, url] of expected) {
      http.expectOne({ method, url }).flush({});
    }
  });
```

- [ ] **Step 2: Run it and see it fail**

Run: `pnpm test --no-watch --include src/app/core/api.service.spec.ts`
Expected: FAIL (methods do not exist).

- [ ] **Step 3: Implement.** In `src/app/core/api.service.ts`, extend the DTO import with `LikeStateDto, LoginInput, MeDto, ProfileInput, SessionDto, SignupInput` and add the methods:

```ts
  me() {
    return this.http.get<SessionDto>('/api/me', { transferCache: false });
  }

  signup(input: SignupInput) {
    return this.http.post<MeDto>('/api/auth/signup', input);
  }

  login(input: LoginInput) {
    return this.http.post<MeDto>('/api/auth/login', input);
  }

  logout() {
    return this.http.post<void>('/api/auth/logout', null);
  }

  updateProfile(input: ProfileInput) {
    return this.http.patch<MeDto>('/api/me', input);
  }

  createPost(body: string) {
    return this.http.post<PostDto>('/api/posts', { body });
  }

  deletePost(id: number) {
    return this.http.delete<void>(`/api/posts/${id}`);
  }

  like(id: number) {
    return this.http.put<LikeStateDto>(`/api/posts/${id}/like`, null);
  }

  unlike(id: number) {
    return this.http.delete<LikeStateDto>(`/api/posts/${id}/like`);
  }
```

- [ ] **Step 4: Run it and see it pass**

Run: `pnpm test --no-watch --include src/app/core/api.service.spec.ts`
Expected: PASS.

- [ ] **Step 5: Write the failing store test** `src/app/core/session.store.spec.ts`:

```ts
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID, REQUEST, TransferState, makeStateKey } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { MeDto } from '../../shared/dto';
import { SessionStore } from './session.store';

const maria: MeDto = { handle: 'maria', displayName: 'Maria Souza', bio: '' };
const SESSION_KEY = makeStateKey<MeDto | null>('session');

function setUp(platform: 'server' | 'browser', request: Request | null = null) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: PLATFORM_ID, useValue: platform },
      { provide: REQUEST, useValue: request },
    ],
  });
  return {
    store: TestBed.inject(SessionStore),
    http: TestBed.inject(HttpTestingController),
    state: TestBed.inject(TransferState),
  };
}

describe('SessionStore', () => {
  it('on the server, loads the user and hands it to the browser through TransferState', async () => {
    const { store, http, state } = setUp('server', new Request('http://localhost/feed'));
    const init = store.init();
    http.expectOne('/api/me').flush({ user: maria });
    await init;

    expect(store.user()).toEqual(maria);
    expect(state.get(SESSION_KEY, null)).toEqual(maria);
  });

  it('on the server, treats an API failure as anonymous', async () => {
    const { store, http } = setUp('server', new Request('http://localhost/feed'));
    const init = store.init();
    http.expectOne('/api/me').flush(null, { status: 500, statusText: 'Error' });
    await init;

    expect(store.user()).toBeNull();
  });

  it('while prerendering (no request), does not call the API', async () => {
    const { store, http, state } = setUp('server');
    await store.init();

    http.expectNone('/api/me');
    expect(state.hasKey(SESSION_KEY)).toBe(false);
  });

  it('in the browser, reuses the user rendered by the server without calling the API', async () => {
    const { store, http, state } = setUp('browser');
    state.set(SESSION_KEY, maria);
    await store.init();

    http.expectNone('/api/me');
    expect(store.user()).toEqual(maria);
  });

  it('in the browser on a prerendered page, fetches the user only after the app is stable', async () => {
    const { store, http } = setUp('browser');
    await store.init();
    expect(store.user()).toBeNull();

    const req = await vi.waitFor(() => http.expectOne('/api/me'));
    req.flush({ user: maria });

    await vi.waitFor(() => expect(store.user()).toEqual(maria));
  });

  it('set replaces the user', () => {
    const { store } = setUp('browser');
    store.set(maria);

    expect(store.user()).toEqual(maria);
  });
});
```

- [ ] **Step 6: Run it and see it fail**

Run: `pnpm test --no-watch --include src/app/core/session.store.spec.ts`
Expected: FAIL, cannot resolve `./session.store`.

- [ ] **Step 7: Implement** `src/app/core/session.store.ts`:

```ts
import { isPlatformServer } from '@angular/common';
import {
  ApplicationRef,
  Injectable,
  PLATFORM_ID,
  REQUEST,
  TransferState,
  inject,
  makeStateKey,
  signal,
} from '@angular/core';
import { catchError, firstValueFrom, map, of } from 'rxjs';
import type { MeDto } from '../../shared/dto';
import { ApiService } from './api.service';

const SESSION_KEY = makeStateKey<MeDto | null>('session');

@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly api = inject(ApiService);
  private readonly transferState = inject(TransferState);
  private readonly appRef = inject(ApplicationRef);
  private readonly isServer = isPlatformServer(inject(PLATFORM_ID));
  private readonly request = inject(REQUEST, { optional: true });
  private readonly current = signal<MeDto | null>(null);

  readonly user = this.current.asReadonly();

  init(): Promise<void> {
    if (this.isServer) {
      return this.request ? this.loadForServerRender() : Promise.resolve();
    }
    if (this.transferState.hasKey(SESSION_KEY)) {
      this.current.set(this.transferState.get(SESSION_KEY, null));
      return Promise.resolve();
    }
    // Prerendered HTML is anonymous; loading after hydration keeps the DOM matching it (ADR 0008).
    void this.appRef.whenStable().then(() => this.refresh());
    return Promise.resolve();
  }

  set(user: MeDto | null): void {
    this.current.set(user);
  }

  private async loadForServerRender(): Promise<void> {
    await this.refresh();
    this.transferState.set(SESSION_KEY, this.current());
  }

  private async refresh(): Promise<void> {
    const user = await firstValueFrom(
      this.api.me().pipe(
        map(({ user }) => user),
        catchError(() => of(null)),
      ),
    );
    this.current.set(user);
  }
}
```

- [ ] **Step 8: Run it and see it pass**

Run: `pnpm test --no-watch --include src/app/core/session.store.spec.ts`
Expected: PASS (6 tests).

- [ ] **Step 9: Write the failing helper tests.** `src/app/core/safe-next.spec.ts`:

```ts
import { safeNext } from './safe-next';

describe('safeNext', () => {
  it('keeps an internal path with its query', () => {
    expect(safeNext('/p/48?x=1')).toBe('/p/48?x=1');
  });

  it.each([undefined, null, '', 'https://evil.example', '//evil.example', '/\\evil.example', 'feed'])(
    'falls back to /feed for %s',
    (value) => {
      expect(safeNext(value)).toBe('/feed');
    },
  );
});
```

`src/app/core/error-message.spec.ts`:

```ts
import { HttpErrorResponse } from '@angular/common/http';
import { errorMessage } from './error-message';

const apiError = (status: number, code: string) =>
  new HttpErrorResponse({ status, error: { error: { code, message: 'x' } } });

describe('errorMessage', () => {
  it.each([
    ['invalid_credentials', 'Usuário ou senha inválidos.'],
    ['too_many_attempts', 'Muitas tentativas. Tente novamente em alguns minutos.'],
    ['handle_taken', 'Esse nome de usuário já está em uso.'],
    ['invalid_request', 'Confira os campos e tente novamente.'],
  ])('translates %s', (code, message) => {
    expect(errorMessage(apiError(400, code))).toBe(message);
  });

  it('falls back to a generic message', () => {
    expect(errorMessage(apiError(500, 'internal_error'))).toBe(
      'Não foi possível concluir. Tente novamente.',
    );
    expect(errorMessage(new Error('offline'))).toBe('Não foi possível concluir. Tente novamente.');
  });
});
```

`src/app/core/session.guards.spec.ts`:

```ts
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  Router,
  provideRouter,
  type ActivatedRouteSnapshot,
  type RouterStateSnapshot,
  type UrlTree,
} from '@angular/router';
import type { MeDto } from '../../shared/dto';
import { authGuard, guestGuard } from './session.guards';
import { SessionStore } from './session.store';

const maria: MeDto = { handle: 'maria', displayName: 'Maria', bio: '' };

function run(guard: typeof authGuard, user: MeDto | null, url = '/configuracoes') {
  TestBed.configureTestingModule({
    providers: [provideRouter([]), { provide: SessionStore, useValue: { user: signal(user) } }],
  });
  const result = TestBed.runInInjectionContext(() =>
    guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
  );
  return typeof result === 'boolean' ? result : TestBed.inject(Router).serializeUrl(result as UrlTree);
}

describe('session guards', () => {
  it('authGuard lets a logged-in user in', () => {
    expect(run(authGuard, maria)).toBe(true);
  });

  it('authGuard sends a visitor to the login page with the way back', () => {
    expect(run(authGuard, null)).toBe('/entrar?next=%2Fconfiguracoes');
  });

  it('guestGuard lets a visitor in', () => {
    expect(run(guestGuard, null, '/entrar')).toBe(true);
  });

  it('guestGuard sends a logged-in user to the feed', () => {
    expect(run(guestGuard, maria, '/entrar')).toBe('/feed');
  });
});
```

- [ ] **Step 10: Run them and see them fail**

Run: `pnpm test --no-watch --include 'src/app/core/{safe-next,error-message,session.guards}.spec.ts'`
Expected: FAIL, modules not found.

- [ ] **Step 11: Implement the helpers.** `src/app/core/safe-next.ts`:

```ts
const FALLBACK = '/feed';

export function safeNext(value: string | null | undefined): string {
  if (!value?.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return FALLBACK;
  }
  return value;
}
```

`src/app/core/error-message.ts`:

```ts
import { HttpErrorResponse } from '@angular/common/http';

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'Usuário ou senha inválidos.',
  too_many_attempts: 'Muitas tentativas. Tente novamente em alguns minutos.',
  handle_taken: 'Esse nome de usuário já está em uso.',
  invalid_request: 'Confira os campos e tente novamente.',
};

const GENERIC = 'Não foi possível concluir. Tente novamente.';

export function errorMessage(error: unknown): string {
  if (!(error instanceof HttpErrorResponse)) {
    return GENERIC;
  }
  const code = (error.error as { error?: { code?: string } } | null)?.error?.code;
  return (code && MESSAGES[code]) || GENERIC;
}
```

`src/app/core/session.guards.ts`:

```ts
import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { SessionStore } from './session.store';

export const authGuard: CanActivateFn = (_route, state) =>
  inject(SessionStore).user()
    ? true
    : inject(Router).createUrlTree(['/entrar'], { queryParams: { next: state.url } });

export const guestGuard: CanActivateFn = () =>
  inject(SessionStore).user() ? inject(Router).parseUrl('/feed') : true;
```

- [ ] **Step 12: Run all UI tests**

Run: `pnpm test --no-watch`
Expected: PASS.

- [ ] **Step 13: Commit**

```bash
git add src/app/core
git commit -m "feat: add session store, guards and form helpers to the UI"
```

### Task 32: Cookie forwarding, transfer cache and the SSR cache policy (TDD)

**Files:**
- Modify: `src/app/core/loopback-backend.ts`, `src/app/core/loopback-backend.spec.ts`, `src/app/app.config.ts`, `src/server.ts`
- Create: `src/server/session/session-cache-policy.ts`
- Test: `src/server/session/session-cache-policy.spec.ts`

- [ ] **Step 1: Write the failing backend test.** Replace `src/app/core/loopback-backend.spec.ts` with:

```ts
import { isSameOrigin, toLoopbackUrl } from './loopback-backend';

describe('loopback helpers', () => {
  it('sends a request to the loopback origin, keeping path and query', () => {
    expect(toLoopbackUrl('http://localhost:4400/api/posts?page=2', 'http://127.0.0.1:4000')).toBe(
      'http://127.0.0.1:4000/api/posts?page=2',
    );
  });

  it('recognizes same-origin requests, which are the only ones that get the cookie', () => {
    expect(isSameOrigin('http://localhost:4400/api/me', 'http://localhost:4400')).toBe(true);
    expect(isSameOrigin('https://example.com/api/me', 'http://localhost:4400')).toBe(false);
    expect(isSameOrigin('http://localhost:4401/api/me', 'http://localhost:4400')).toBe(false);
  });
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `pnpm test --no-watch --include src/app/core/loopback-backend.spec.ts`
Expected: FAIL (`isSameOrigin` does not exist; `toLoopbackUrl` has another signature).

- [ ] **Step 3: Implement.** Replace `src/app/core/loopback-backend.ts` with:

```ts
import { FetchBackend, HttpRequest } from '@angular/common/http';
import { Injectable, REQUEST, REQUEST_CONTEXT, inject } from '@angular/core';

export function isSameOrigin(url: string, origin: string): boolean {
  return new URL(url).origin === origin;
}

export function toLoopbackUrl(url: string, loopbackOrigin: string): string {
  const target = new URL(url);
  return new URL(target.pathname + target.search, loopbackOrigin).toString();
}

// Server-only. Same-origin calls carry the visitor's cookie so SSR sees their session (ADR 0008),
// and go to the loopback origin because the public one may be unreachable from inside (ADR 0003).
// Running last, after the transfer cache, keeps its keys and its cookie checks unaffected.
@Injectable()
export class LoopbackBackend extends FetchBackend {
  private readonly request = inject(REQUEST, { optional: true });
  private readonly loopbackOrigin = (
    inject(REQUEST_CONTEXT, { optional: true }) as { loopbackOrigin?: string } | null
  )?.loopbackOrigin;

  override handle(req: HttpRequest<unknown>) {
    if (!this.request || !isSameOrigin(req.url, new URL(this.request.url).origin)) {
      return super.handle(req);
    }
    const cookie = this.request.headers.get('cookie');
    return super.handle(
      req.clone({
        url: this.loopbackOrigin ? toLoopbackUrl(req.url, this.loopbackOrigin) : req.url,
        setHeaders: cookie ? { Cookie: cookie } : {},
      }),
    );
  }
}
```

- [ ] **Step 4: Run it and see it pass**

Run: `pnpm test --no-watch --include src/app/core/loopback-backend.spec.ts`
Expected: PASS.

- [ ] **Step 5: Load the session at startup and transfer private responses.** In `src/app/app.config.ts`:
  - import `inject` and `provideAppInitializer` from `@angular/core`, `withHttpTransferCacheOptions` from `@angular/platform-browser` and `SessionStore` from `./core/session.store`;
  - replace the hydration provider and its comment with:

```ts
    // Incremental hydration is already enabled by default in Angular 22. Logged-in API responses are
    // private, no-store, and so is the HTML that carries them, so transferring them is safe (ADR 0008).
    provideClientHydration(withHttpTransferCacheOptions({ includeNonCacheableRequests: true })),
    provideAppInitializer(() => inject(SessionStore).init()),
```

- [ ] **Step 6: Make sure the app spec still builds the app.** In `src/app/app.spec.ts`, add `provideHttpClient()` and `provideHttpClientTesting()` to the providers (imports from `@angular/common/http` and `@angular/common/http/testing`). Run: `pnpm test --no-watch`. Expected: PASS.

- [ ] **Step 7: Write the failing policy test** `src/server/session/session-cache-policy.spec.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { applySessionCachePolicy } from './session-cache-policy';

const page = (headers: Record<string, string>, status = 200) =>
  new Response(status === 302 ? null : '<html></html>', { status, headers });

describe('applySessionCachePolicy', () => {
  it('keeps the route header for a visitor without a session cookie and varies on Cookie', () => {
    const result = applySessionCachePolicy(page({ 'Cache-Control': 'public, max-age=60' }), false);

    expect(result.headers.get('Cache-Control')).toBe('public, max-age=60');
    expect(result.headers.get('Vary')).toBe('Cookie');
  });

  it('forces private, no-store when the request carries the session cookie', () => {
    const result = applySessionCachePolicy(page({ 'Cache-Control': 'public, max-age=60' }), true);

    expect(result.headers.get('Cache-Control')).toBe('private, no-store');
    expect(result.headers.get('Vary')).toBe('Cookie');
  });

  it('keeps status, body, Location and existing Vary values', async () => {
    const redirect = applySessionCachePolicy(
      page({ Location: '/entrar?next=%2Fconfiguracoes', Vary: 'X-Forwarded-Prefix' }, 302),
      true,
    );
    const ok = applySessionCachePolicy(page({}), false);

    expect(redirect.status).toBe(302);
    expect(redirect.headers.get('Location')).toBe('/entrar?next=%2Fconfiguracoes');
    expect(redirect.headers.get('Vary')).toBe('X-Forwarded-Prefix, Cookie');
    expect(await ok.text()).toBe('<html></html>');
  });
});
```

- [ ] **Step 8: Run it and see it fail**

Run: `pnpm test:server src/server/session/session-cache-policy.spec.ts`
Expected: FAIL, cannot resolve `./session-cache-policy`.

- [ ] **Step 9: Implement** `src/server/session/session-cache-policy.ts`:

```ts
export function applySessionCachePolicy(response: Response, hasSessionCookie: boolean): Response {
  const headers = new Headers(response.headers);
  headers.append('Vary', 'Cookie');
  if (hasSessionCookie) {
    headers.set('Cache-Control', 'private, no-store');
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
```

- [ ] **Step 10: Run it and see it pass**

Run: `pnpm test:server src/server/session/session-cache-policy.spec.ts`
Expected: PASS (3 tests).

- [ ] **Step 11: Apply it in the entrypoint.** In `src/server.ts`, import `applySessionCachePolicy`, `readSessionToken` and `clearStaleSessionCookie` from `./server/session/...`, and replace the Angular handler with:

```ts
app.use((req, res, next) => {
  angularApp
    .handle(req, { siteUrl: config.SITE_URL, loopbackOrigin })
    .then((response) => {
      if (!response) {
        next();
        return;
      }
      clearStaleSessionCookie(req, res, config.SITE_URL);
      const hasSessionCookie = readSessionToken(req) !== undefined;
      return writeResponseToNodeResponse(applySessionCachePolicy(response, hasSessionCookie), res);
    })
    .catch(next);
});
```

- [ ] **Step 12: Build and run the existing E2E**

Run: `pnpm build && pnpm test:e2e`
Expected: PASS. The phase 1 hydration test still sees no `/api` call (the session comes through `TransferState`, the feed through the transfer cache).

- [ ] **Step 13: Commit**

```bash
git add src/app/core/loopback-backend.ts src/app/core/loopback-backend.spec.ts src/app/app.config.ts src/app/app.spec.ts src/server/session/session-cache-policy.ts src/server/session/session-cache-policy.spec.ts src/server.ts
git commit -m "feat: render SSR with the visitor's session and never cache it publicly"
```

### Task 33: Header, login, sign-up and settings pages

**Files:**
- Create: `src/app/layout/site-header.ts`, `src/app/layout/site-header.spec.ts`, `src/app/features/auth/login.page.ts`, `src/app/features/auth/login.page.spec.ts`, `src/app/features/auth/signup.page.ts`, `src/app/features/settings/settings.page.ts`
- Modify: `src/app/app.ts`, `src/app/app.html`, `src/app/app.routes.ts`, `src/app/app.routes.server.ts`, `src/styles.css`

- [ ] **Step 1: Write the failing header test** `src/app/layout/site-header.spec.ts`:

```ts
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import type { MeDto } from '../../shared/dto';
import { ApiService } from '../core/api.service';
import { SessionStore } from '../core/session.store';
import { SiteHeader } from './site-header';

const maria: MeDto = { handle: 'maria', displayName: 'Maria', bio: '' };

async function render(user: MeDto | null) {
  const session = { user: signal(user), set: vi.fn() };
  const api = { logout: vi.fn(() => of(undefined)) };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: SessionStore, useValue: session },
      { provide: ApiService, useValue: api },
    ],
  });
  const fixture = TestBed.createComponent(SiteHeader);
  await fixture.whenStable();
  return { el: fixture.nativeElement as HTMLElement, session, api };
}

describe('SiteHeader', () => {
  it('offers login and sign-up to a visitor', async () => {
    const { el } = await render(null);

    expect(el.textContent).toContain('Entrar');
    expect(el.textContent).toContain('Criar conta');
    expect(el.textContent).not.toContain('Sair');
  });

  it('shows the handle and settings to a logged-in user', async () => {
    const { el } = await render(maria);

    expect(el.querySelector('a.me')?.getAttribute('href')).toBe('/u/maria');
    expect(el.textContent).toContain('@maria');
    expect(el.textContent).toContain('Configurações');
  });

  it('logs out, clears the session and reloads the feed', async () => {
    const { el, session, api } = await render(maria);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

    el.querySelector<HTMLButtonElement>('button.logout')?.click();

    expect(api.logout).toHaveBeenCalled();
    expect(session.set).toHaveBeenCalledWith(null);
    expect(navigate).toHaveBeenCalledWith('/feed', { onSameUrlNavigation: 'reload' });
  });
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `pnpm test --no-watch --include src/app/layout/site-header.spec.ts`
Expected: FAIL, cannot resolve `./site-header`.

- [ ] **Step 3: Implement** `src/app/layout/site-header.ts`:

```ts
import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { ApiService } from '../core/api.service';
import { SessionStore } from '../core/session.store';

@Component({
  selector: 'app-site-header',
  imports: [RouterLink, RouterLinkActive],
  template: `
    <header class="site-header">
      <a routerLink="/" class="brand">Microblog</a>
      <nav aria-label="Principal">
        <a routerLink="/feed" routerLinkActive="active">Feed</a>
        <a routerLink="/sobre" routerLinkActive="active">Sobre</a>
        @if (session.user(); as user) {
          <a class="me" [routerLink]="['/u', user.handle]">&#64;{{ user.handle }}</a>
          <a routerLink="/configuracoes" routerLinkActive="active">Configurações</a>
          <button type="button" class="link-button logout" (click)="logout()">Sair</button>
        } @else {
          <a routerLink="/entrar" routerLinkActive="active">Entrar</a>
          <a routerLink="/cadastro" routerLinkActive="active">Criar conta</a>
        }
      </nav>
    </header>
  `,
})
export class SiteHeader {
  protected readonly session = inject(SessionStore);
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  protected logout(): void {
    this.api.logout().subscribe(() => {
      this.session.set(null);
      void this.router.navigateByUrl('/feed', { onSameUrlNavigation: 'reload' });
    });
  }
}
```

- [ ] **Step 4: Use it in the shell.** Replace `src/app/app.html` with:

```html
<a class="skip-link" href="#main">Pular para o conteúdo</a>
<app-site-header />
<main id="main"><router-outlet /></main>
<footer class="site-footer">Projeto de estudo de SSR com Angular.</footer>
```

and in `src/app/app.ts` set `imports: [RouterOutlet, SiteHeader]` (import `SiteHeader` from `./layout/site-header`; drop `RouterLink` and `RouterLinkActive`).

- [ ] **Step 5: Run it and see it pass**

Run: `pnpm test --no-watch --include 'src/app/{layout/site-header,app}.spec.ts'`
Expected: PASS.

- [ ] **Step 6: Write the failing login page test** `src/app/features/auth/login.page.spec.ts`:

```ts
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import type { MeDto } from '../../../shared/dto';
import { ApiService } from '../../core/api.service';
import { SessionStore } from '../../core/session.store';
import { LoginPage } from './login.page';

const maria: MeDto = { handle: 'maria', displayName: 'Maria', bio: '' };

async function render(login: ApiService['login'], next?: string) {
  const session = { set: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: ApiService, useValue: { login } },
      { provide: SessionStore, useValue: session },
    ],
  });
  const fixture = TestBed.createComponent(LoginPage);
  if (next) fixture.componentRef.setInput('next', next);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const type = (selector: string, value: string) => {
    const input = el.querySelector<HTMLInputElement>(selector);
    if (!input) throw new Error(`missing ${selector}`);
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  type('#handle', 'maria');
  type('#password', 'correct-horse');
  return { fixture, el, session };
}

describe('LoginPage', () => {
  it('logs in, stores the user and goes to the safe next URL', async () => {
    const login = vi.fn(() => of(maria));
    const { fixture, el, session } = await render(login, '/p/48');
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(login).toHaveBeenCalledWith({ handle: 'maria', password: 'correct-horse' });
    expect(session.set).toHaveBeenCalledWith(maria);
    expect(navigate).toHaveBeenCalledWith('/p/48');
  });

  it('shows the API error in Portuguese', async () => {
    const error = new HttpErrorResponse({
      status: 401,
      error: { error: { code: 'invalid_credentials', message: 'x' } },
    });
    const { fixture, el } = await render(vi.fn(() => throwError(() => error)));

    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Usuário ou senha inválidos.');
  });
});
```

- [ ] **Step 7: Run it and see it fail**

Run: `pnpm test --no-watch --include src/app/features/auth/login.page.spec.ts`
Expected: FAIL, cannot resolve `./login.page`.

- [ ] **Step 8: Implement** `src/app/features/auth/login.page.ts`:

```ts
import { Component, inject, input, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { errorMessage } from '../../core/error-message';
import { safeNext } from '../../core/safe-next';
import { SeoService } from '../../core/seo.service';
import { SessionStore } from '../../core/session.store';

@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <h1>Entrar</h1>
    <form class="stacked-form" [formGroup]="form" (ngSubmit)="submit()">
      <label for="handle">Nome de usuário</label>
      <input id="handle" formControlName="handle" autocomplete="username" />
      <label for="password">Senha</label>
      <input id="password" type="password" formControlName="password" autocomplete="current-password" />
      @if (error()) {
        <p role="alert" class="form-error">{{ error() }}</p>
      }
      <button type="submit" class="button" [disabled]="form.invalid || pending()">Entrar</button>
    </form>
    <p>Ainda não tem conta? <a routerLink="/cadastro" [queryParams]="{ next: next() }">Criar conta</a></p>
  `,
})
export class LoginPage {
  readonly next = input<string>();

  private readonly api = inject(ApiService);
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  protected readonly form = inject(NonNullableFormBuilder).group({
    handle: ['', [Validators.required, Validators.maxLength(20)]],
    password: ['', [Validators.required, Validators.maxLength(128)]],
  });
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    inject(SeoService).set({
      title: 'Entrar',
      description: 'Entre na sua conta do microblog.',
      path: '/entrar',
    });
  }

  protected submit(): void {
    if (this.form.invalid) {
      return;
    }
    this.pending.set(true);
    this.error.set(null);
    this.api.login(this.form.getRawValue()).subscribe({
      next: (user) => {
        this.session.set(user);
        void this.router.navigateByUrl(safeNext(this.next()));
      },
      error: (error: unknown) => {
        this.error.set(errorMessage(error));
        this.pending.set(false);
      },
    });
  }
}
```

- [ ] **Step 9: Run it and see it pass**

Run: `pnpm test --no-watch --include src/app/features/auth/login.page.spec.ts`
Expected: PASS. If `SeoService` needs `SITE_URL` in the test, it falls back to `document.location.origin`, which exists in the test DOM.

- [ ] **Step 10: Create the sign-up page** `src/app/features/auth/signup.page.ts`:

```ts
import { Component, inject, input, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { errorMessage } from '../../core/error-message';
import { safeNext } from '../../core/safe-next';
import { SeoService } from '../../core/seo.service';
import { SessionStore } from '../../core/session.store';

@Component({
  selector: 'app-signup-page',
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <h1>Criar conta</h1>
    <form class="stacked-form" [formGroup]="form" (ngSubmit)="submit()">
      <label for="handle">Nome de usuário</label>
      <input id="handle" formControlName="handle" autocomplete="username" aria-describedby="handle-hint" />
      <small id="handle-hint">De 3 a 20 caracteres: letras minúsculas, números e _.</small>
      <label for="displayName">Nome de exibição</label>
      <input id="displayName" formControlName="displayName" autocomplete="name" />
      <label for="password">Senha</label>
      <input
        id="password"
        type="password"
        formControlName="password"
        autocomplete="new-password"
        aria-describedby="password-hint"
      />
      <small id="password-hint">De 8 a 128 caracteres.</small>
      @if (error()) {
        <p role="alert" class="form-error">{{ error() }}</p>
      }
      <button type="submit" class="button" [disabled]="form.invalid || pending()">Criar conta</button>
    </form>
    <p>Já tem conta? <a routerLink="/entrar" [queryParams]="{ next: next() }">Entrar</a></p>
  `,
})
export class SignupPage {
  readonly next = input<string>();

  private readonly api = inject(ApiService);
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  protected readonly form = inject(NonNullableFormBuilder).group({
    handle: ['', [Validators.required, Validators.pattern(/^[a-z0-9_]{3,20}$/)]],
    displayName: ['', [Validators.required, Validators.maxLength(50)]],
    password: ['', [Validators.required, Validators.minLength(8), Validators.maxLength(128)]],
  });
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    inject(SeoService).set({
      title: 'Criar conta',
      description: 'Crie sua conta no microblog.',
      path: '/cadastro',
    });
  }

  protected submit(): void {
    if (this.form.invalid) {
      return;
    }
    this.pending.set(true);
    this.error.set(null);
    this.api.signup(this.form.getRawValue()).subscribe({
      next: (user) => {
        this.session.set(user);
        void this.router.navigateByUrl(safeNext(this.next()));
      },
      error: (error: unknown) => {
        this.error.set(errorMessage(error));
        this.pending.set(false);
      },
    });
  }
}
```

- [ ] **Step 11: Create the settings page** `src/app/features/settings/settings.page.ts`:

```ts
import { Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { errorMessage } from '../../core/error-message';
import { SeoService } from '../../core/seo.service';
import { SessionStore } from '../../core/session.store';

@Component({
  selector: 'app-settings-page',
  imports: [ReactiveFormsModule],
  template: `
    <h1>Configurações</h1>
    <form class="stacked-form" [formGroup]="form" (ngSubmit)="submit()">
      <label for="displayName">Nome de exibição</label>
      <input id="displayName" formControlName="displayName" autocomplete="name" />
      <label for="bio">Bio</label>
      <textarea id="bio" formControlName="bio" rows="3" maxlength="160"></textarea>
      @if (error()) {
        <p role="alert" class="form-error">{{ error() }}</p>
      }
      @if (saved()) {
        <p role="status">Perfil atualizado.</p>
      }
      <button type="submit" class="button" [disabled]="form.invalid || pending()">Salvar</button>
    </form>
  `,
})
export class SettingsPage {
  private readonly api = inject(ApiService);
  private readonly session = inject(SessionStore);
  protected readonly form = inject(NonNullableFormBuilder).group({
    displayName: [
      this.session.user()?.displayName ?? '',
      [Validators.required, Validators.maxLength(50)],
    ],
    bio: [this.session.user()?.bio ?? '', [Validators.maxLength(160)]],
  });
  protected readonly pending = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    inject(SeoService).set({
      title: 'Configurações',
      description: 'Edite seu perfil.',
      noindex: true,
    });
  }

  protected submit(): void {
    if (this.form.invalid) {
      return;
    }
    this.pending.set(true);
    this.saved.set(false);
    this.error.set(null);
    this.api.updateProfile(this.form.getRawValue()).subscribe({
      next: (user) => {
        this.session.set(user);
        this.saved.set(true);
        this.pending.set(false);
      },
      error: (error: unknown) => {
        this.error.set(errorMessage(error));
        this.pending.set(false);
      },
    });
  }
}
```

- [ ] **Step 12: Register the routes.** In `src/app/app.routes.ts`, import `authGuard` and `guestGuard` from `./core/session.guards`, change the feed route's `runGuardsAndResolvers` to `'always'` (so a same-URL `reload` refetches it after logout or a new post), and add before the `erro` route:

```ts
  {
    path: 'entrar',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'cadastro',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/signup.page').then((m) => m.SignupPage),
  },
  {
    path: 'configuracoes',
    canActivate: [authGuard],
    loadComponent: () => import('./features/settings/settings.page').then((m) => m.SettingsPage),
  },
```

In `src/app/app.routes.server.ts`, add before the `erro` entry:

```ts
  { path: 'entrar', renderMode: RenderMode.Server, headers: { 'Cache-Control': 'no-store' } },
  { path: 'cadastro', renderMode: RenderMode.Server, headers: { 'Cache-Control': 'no-store' } },
  { path: 'configuracoes', renderMode: RenderMode.Server, headers: { 'Cache-Control': 'no-store' } },
```

- [ ] **Step 13: Style the forms.** Append to `src/styles.css`:

```css
.stacked-form {
  display: grid;
  gap: 0.5rem;
  max-width: 24rem;
}
.stacked-form input,
.stacked-form textarea,
.composer textarea {
  font: inherit;
  padding: 0.5rem;
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  background: var(--card);
  color: var(--fg);
}
.stacked-form small {
  color: var(--muted);
}
.stacked-form .button {
  justify-self: start;
  border: 0;
  font: inherit;
  cursor: pointer;
}
.button:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.form-error {
  color: #c62828;
}
.link-button {
  background: none;
  border: 0;
  padding: 0;
  font: inherit;
  color: var(--accent);
  cursor: pointer;
  text-decoration: underline;
}
```

- [ ] **Step 14: Run every check**

Run: `pnpm lint && pnpm typecheck && pnpm test --no-watch && pnpm build`
Expected: no errors. Then `pnpm start:prod`, open `http://localhost:4000/entrar`, log in as `maria` / `microblog123` and check the header shows `@maria`; reload `/feed` and check, in the browser's network tab, that the document response has `Cache-Control: private, no-store`.

- [ ] **Step 15: Commit**

```bash
git add src/app src/styles.css
git commit -m "feat: add header session state and login, sign-up and settings pages"
```

### Task 34: Session E2E, ADR 0008

**Files:**
- Create: `e2e/support.ts`, `e2e/session.e2e.ts`, `docs/adr/0008-ssr-caching-with-a-session.md`
- Modify: `playwright.config.ts`, `docs/superpowers/HANDOFF.md`

- [ ] **Step 1: Run mutating suites after the read-only one.** The phase 1 suite asserts seed positions (`(#48)` on the first page), so tests that create data must not run alongside it. In `playwright.config.ts`, remove the top-level `testMatch` and replace `projects` with:

```ts
  projects: [
    { name: 'read-only', testMatch: 'ssr.e2e.ts', use: { ...devices['Desktop Chrome'] } },
    {
      name: 'session',
      testMatch: ['session.e2e.ts', 'interactions.e2e.ts'],
      dependencies: ['read-only'],
      use: { ...devices['Desktop Chrome'] },
    },
  ],
```

- [ ] **Step 2: Add the E2E helpers** `e2e/support.ts`:

```ts
import { expect, type APIRequestContext } from '@playwright/test';

export const PASSWORD = 'senha-e2e-123';

export function uniqueHandle(): string {
  return `e2e_${Math.random().toString(36).slice(2, 12)}`;
}

export async function signUp(request: APIRequestContext, baseURL: string): Promise<string> {
  const handle = uniqueHandle();
  const res = await request.post('/api/auth/signup', {
    data: { handle, displayName: 'Pessoa E2E', password: PASSWORD },
    headers: { Origin: baseURL },
  });
  expect(res.status()).toBe(201);
  return handle;
}
```

- [ ] **Step 3: Write the session E2E** `e2e/session.e2e.ts`:

```ts
import { expect, test } from '@playwright/test';
import { PASSWORD, signUp, uniqueHandle } from './support';

test.describe('SSR with a session (raw HTML, without JavaScript)', () => {
  test('a logged-in page renders the user and is never publicly cached', async ({
    request,
    baseURL,
  }) => {
    const handle = await signUp(request, baseURL ?? '');
    const res = await request.get('/feed');
    const html = await res.text();

    expect(res.headers()['cache-control']).toBe('private, no-store');
    expect(res.headers()['vary']).toContain('Cookie');
    expect(html).toContain(`@${handle}`);
    expect(html).toContain('Sair');
  });

  test('an anonymous page keeps the public cache and has no user data', async ({ request }) => {
    const res = await request.get('/feed');
    const html = await res.text();

    expect(res.headers()['cache-control']).toBe('public, max-age=30, stale-while-revalidate=60');
    expect(res.headers()['vary']).toContain('Cookie');
    expect(html).toContain('Entrar');
    expect(html).not.toContain('Sair');
  });

  test('a stale session cookie is cleared, without caching the response', async ({ request }) => {
    const res = await request.get('/feed', { headers: { Cookie: 'sid=stale-token' } });

    expect(res.headers()['cache-control']).toBe('private, no-store');
    expect(res.headers()['set-cookie']).toMatch(/^sid=;.*Expires=Thu, 01 Jan 1970/);
  });

  test('settings without a session redirect to the login page with a real 302', async ({
    request,
  }) => {
    const res = await request.get('/configuracoes', { maxRedirects: 0 });

    expect(res.status()).toBe(302);
    expect(res.headers()['location']).toBe('/entrar?next=%2Fconfiguracoes');
  });

  test('the login page redirects a logged-in user to the feed', async ({ request, baseURL }) => {
    await signUp(request, baseURL ?? '');
    const res = await request.get('/entrar', { maxRedirects: 0 });

    expect(res.status()).toBe(302);
    expect(res.headers()['location']).toBe('/feed');
  });

  test('API writes from another origin are rejected', async ({ request }) => {
    const res = await request.post('/api/auth/login', {
      data: { handle: 'maria', password: 'microblog123' },
      headers: { Origin: 'https://evil.example' },
    });

    expect(res.status()).toBe(403);
  });
});

test.describe('browser', () => {
  test('signs up through the form, stays logged in after a reload and logs out', async ({
    page,
  }) => {
    const handle = uniqueHandle();
    await page.goto('/cadastro');
    await page.getByLabel('Nome de usuário').fill(handle);
    await page.getByLabel('Nome de exibição').fill('Pessoa E2E');
    await page.getByLabel('Senha').fill(PASSWORD);
    await page.getByRole('button', { name: 'Criar conta' }).click();

    await expect(page).toHaveURL(/\/feed$/);
    await expect(page.getByRole('link', { name: `@${handle}` })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('link', { name: `@${handle}` })).toBeVisible();

    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page.getByRole('link', { name: 'Entrar' })).toBeVisible();
  });

  test('a logged-in page hydrates from server data, without calling the API', async ({
    page,
    baseURL,
  }) => {
    await signUp(page.request, baseURL ?? '');
    const apiCalls: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/api/')) apiCalls.push(request.url());
    });

    await page.goto('/feed');
    await page.waitForLoadState('networkidle');

    expect(apiCalls).toEqual([]);
  });

  test('a prerendered page shows the user after hydration', async ({ page, baseURL }) => {
    const handle = await signUp(page.request, baseURL ?? '');
    await page.goto('/sobre');

    await expect(page.getByRole('link', { name: `@${handle}` })).toBeVisible();
  });
});
```

- [ ] **Step 4: Run the E2E**

Run: `pnpm test:e2e`
Expected: PASS in both projects (`read-only` first, then `session`). If "a logged-in page hydrates..." fails with a `/api/posts` call, check that Task 32 Step 5 enabled `includeNonCacheableRequests`.

- [ ] **Step 5: Write ADR 0008** `docs/adr/0008-ssr-caching-with-a-session.md`:

```markdown
# ADR 0008: SSR caching with a session

Date: 2026-12-02 · Status: accepted

## Context

From phase 2 on, the same URL renders different HTML for each user (header, composer, like state). A shared cache that stores one user's page could serve it to another. Phase 1 pages are public and cached by route.

## Decision

- **Decision by the cookie's presence.** `server.ts` adjusts every Angular response: it always appends `Vary: Cookie`, and when the request carries the `sid` cookie (valid or not) it sets `Cache-Control: private, no-store`. Without the cookie, the route's own header applies. The API does the same through a middleware. A stale cookie is cleared in that same `no-store` response.
- **The session travels with the request.** `LoopbackBackend` forwards the visitor's `Cookie` header to same-origin API calls during SSR, and only to them.
- **The session reaches the browser through `TransferState`.** `SessionStore` loads `/api/me` on the server and stores the user under a state key. In the browser, an existing key is used as is. A missing key means the page was prerendered (anonymous HTML), so the browser loads the session only after the app is stable, to keep hydration matching the HTML.
- **Private data in the transfer cache.** `withHttpTransferCacheOptions({ includeNonCacheableRequests: true })` lets the logged-in API responses (`private, no-store`) be transferred. This is safe because the HTML carrying them is itself `private, no-store`.

## Consequences

- Personalized HTML never reaches a shared cache, and anonymous traffic keeps the phase 1 caching.
- Any request with a session cookie, even to a prerendered page, skips caches entirely.
- On `/` and `/sobre`, a logged-in user sees the anonymous header until hydration ends.
- Supersedes the phase 2 note in ADR 0003 ("the server will need to forward the session cookie").
```

- [ ] **Step 6: Update the handoff** (slice K "In review") **and commit**

```bash
git add playwright.config.ts e2e/support.ts e2e/session.e2e.ts docs/adr/0008-ssr-caching-with-a-session.md docs/superpowers/HANDOFF.md
git commit -m "test: cover SSR with a session and its caching end to end"
```

### Slice K checkpoint

Run the full verification, including `pnpm test:e2e`. Stop. Ask for authorization to push and open a PR for `feat/ui-session`.

---

# Slice L: Composer, likes and deletion in the UI (branch `feat/ui-posts-likes`)

`git switch main && git pull && git switch -c feat/ui-posts-likes`

### Task 35: Like button with incremental hydration

**Files:**
- Create: `src/app/shared-ui/like-button.ts`, `src/app/shared-ui/like-button.spec.ts`
- Modify: `src/app/shared-ui/post-card.ts`, `src/app/shared-ui/post-card.spec.ts`, `src/styles.css`

- [ ] **Step 1: Write the failing test** `src/app/shared-ui/like-button.spec.ts`:

```ts
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Subject, of } from 'rxjs';
import type { LikeStateDto, MeDto } from '../../shared/dto';
import { ApiService } from '../core/api.service';
import { SessionStore } from '../core/session.store';
import { LikeButton } from './like-button';

const maria: MeDto = { handle: 'maria', displayName: 'Maria', bio: '' };

async function render(user: MeDto | null, api: Partial<ApiService>, likedByMe = false) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: SessionStore, useValue: { user: signal(user) } },
      { provide: ApiService, useValue: api },
    ],
  });
  const fixture = TestBed.createComponent(LikeButton);
  fixture.componentRef.setInput('postId', 7);
  fixture.componentRef.setInput('likeCount', 2);
  fixture.componentRef.setInput('likedByMe', likedByMe);
  await fixture.whenStable();
  const button = (fixture.nativeElement as HTMLElement).querySelector('button');
  if (!button) throw new Error('missing button');
  return { fixture, button };
}

describe('LikeButton', () => {
  it('shows the count and the pressed state', async () => {
    const { button } = await render(maria, {}, true);

    expect(button.textContent).toContain('2');
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });

  it('sends a visitor to the login page and back', async () => {
    const { button } = await render(null, {});
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    button.click();

    expect(navigate).toHaveBeenCalledWith(['/entrar'], { queryParams: { next: '/' } });
  });

  it('updates optimistically and then takes the server state', async () => {
    const response = new Subject<LikeStateDto>();
    const like = vi.fn(() => response);
    const { fixture, button } = await render(maria, { like });

    button.click();
    await fixture.whenStable();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.textContent).toContain('3');

    response.next({ likeCount: 5, likedByMe: true });
    response.complete();
    await fixture.whenStable();
    expect(like).toHaveBeenCalledWith(7);
    expect(button.textContent).toContain('5');
  });

  it('rolls back when the request fails', async () => {
    const response = new Subject<LikeStateDto>();
    const { fixture, button } = await render(maria, { unlike: () => response }, true);

    button.click();
    await fixture.whenStable();
    expect(button.getAttribute('aria-pressed')).toBe('false');

    response.error(new Error('offline'));
    await fixture.whenStable();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.textContent).toContain('2');
  });

  it('ignores clicks while a request is pending', async () => {
    const like = vi.fn(() => new Subject<LikeStateDto>());
    const { button } = await render(maria, { like, unlike: vi.fn(() => of()) });

    button.click();
    button.click();

    expect(like).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `pnpm test --no-watch --include src/app/shared-ui/like-button.spec.ts`
Expected: FAIL, cannot resolve `./like-button`.

- [ ] **Step 3: Implement** `src/app/shared-ui/like-button.ts`:

```ts
import { Component, inject, input, linkedSignal } from '@angular/core';
import { Router } from '@angular/router';
import { ApiService } from '../core/api.service';
import { SessionStore } from '../core/session.store';

@Component({
  selector: 'app-like-button',
  template: `
    <button
      type="button"
      class="like"
      [attr.aria-pressed]="liked()"
      [attr.aria-label]="'Curtir, ' + count() + ' curtidas'"
      (click)="toggle()"
    >
      <span aria-hidden="true">{{ liked() ? '♥' : '♡' }}</span> {{ count() }}
    </button>
  `,
})
export class LikeButton {
  readonly postId = input.required<number>();
  readonly likeCount = input.required<number>();
  readonly likedByMe = input.required<boolean>();

  private readonly api = inject(ApiService);
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  protected readonly liked = linkedSignal(() => this.likedByMe());
  protected readonly count = linkedSignal(() => this.likeCount());
  private pending = false;

  protected toggle(): void {
    if (!this.session.user()) {
      void this.router.navigate(['/entrar'], { queryParams: { next: this.router.url } });
      return;
    }
    if (this.pending) {
      return;
    }
    const before = { liked: this.liked(), count: this.count() };
    this.show(!before.liked, before.count + (before.liked ? -1 : 1));
    this.pending = true;
    const request = before.liked ? this.api.unlike(this.postId()) : this.api.like(this.postId());
    request.subscribe({
      next: (state) => this.show(state.likedByMe, state.likeCount),
      error: () => {
        this.show(before.liked, before.count);
        this.pending = false;
      },
      complete: () => {
        this.pending = false;
      },
    });
  }

  private show(liked: boolean, count: number): void {
    this.liked.set(liked);
    this.count.set(count);
  }
}
```

- [ ] **Step 4: Run it and see it pass**

Run: `pnpm test --no-watch --include src/app/shared-ui/like-button.spec.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: Put it in the card behind incremental hydration.** In `src/app/shared-ui/post-card.ts`, add `LikeButton` to `imports` and, after the `a.when` link inside `<article>`, add:

```html
      <footer class="post-actions">
        @defer (hydrate on interaction) {
          <app-like-button
            [postId]="post().id"
            [likeCount]="post().likeCount"
            [likedByMe]="post().likedByMe"
          />
        } @placeholder {
          <span class="like">{{ post().likedByMe ? '♥' : '♡' }} {{ post().likeCount }}</span>
        }
      </footer>
```

- [ ] **Step 6: Keep the card test independent of the button.** In `src/app/shared-ui/post-card.spec.ts`, import `DeferBlockBehavior` from `@angular/core/testing`, change the module setup to `TestBed.configureTestingModule({ providers: [provideRouter([])], deferBlockBehavior: DeferBlockBehavior.Manual });`, set `likeCount: 3` in the fixture, and add:

```ts
  it('shows the like count before the button hydrates', async () => {
    const el = await render();

    expect(el.querySelector('.post-actions')?.textContent).toContain('♡ 3');
  });
```

- [ ] **Step 7: Style the button.** Append to `src/styles.css`:

```css
.post-actions {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  margin-top: 0.5rem;
}
.like {
  background: none;
  border: 0;
  padding: 0;
  font: inherit;
  color: var(--muted);
  cursor: pointer;
}
.like[aria-pressed='true'] {
  color: #d81b60;
}
```

- [ ] **Step 8: Run the UI tests and lint**

Run: `pnpm test --no-watch && pnpm lint`
Expected: PASS and no errors.

- [ ] **Step 9: Commit**

```bash
git add src/app/shared-ui src/styles.css
git commit -m "feat: add like button hydrated on interaction"
```

### Task 36: Composer on the feed and deletion on the post page

**Files:**
- Create: `src/app/features/feed/composer.ts`, `src/app/features/feed/composer.spec.ts`, `src/app/features/post/delete-post-button.ts`, `src/app/features/post/delete-post-button.spec.ts`
- Modify: `src/app/features/feed/feed.page.ts`, `src/app/features/post/post.page.ts`, `src/styles.css`

- [ ] **Step 1: Write the failing composer test** `src/app/features/feed/composer.spec.ts`:

```ts
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import type { PostDto } from '../../../shared/dto';
import { ApiService } from '../../core/api.service';
import { Composer } from './composer';

const created: PostDto = {
  id: 99,
  body: 'olá',
  createdAt: '2026-12-02T12:00:00.000Z',
  author: { handle: 'maria', displayName: 'Maria' },
  likeCount: 0,
  likedByMe: false,
};

async function render(createPost = vi.fn(() => of(created))) {
  TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: { createPost } }] });
  const fixture = TestBed.createComponent(Composer);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const textarea = el.querySelector('textarea');
  const button = el.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (!textarea || !button) throw new Error('missing composer controls');
  const type = async (value: string) => {
    textarea.value = value;
    textarea.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  };
  return { fixture, el, button, type, createPost };
}

describe('Composer', () => {
  it('counts the remaining characters and enables publishing only with text', async () => {
    const { el, button, type } = await render();
    expect(el.querySelector('.counter')?.textContent?.trim()).toBe('280');
    expect(button.disabled).toBe(true);

    await type('   ');
    expect(button.disabled).toBe(true);

    await type('olá');
    expect(el.querySelector('.counter')?.textContent?.trim()).toBe('277');
    expect(button.disabled).toBe(false);
  });

  it('publishes, clears the field and emits the post', async () => {
    const { fixture, el, type, createPost } = await render();
    const posted = vi.fn();
    fixture.componentInstance.posted.subscribe(posted);

    await type('olá');
    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(createPost).toHaveBeenCalledWith('olá');
    expect(posted).toHaveBeenCalledWith(created);
    expect(el.querySelector('textarea')?.value).toBe('');
  });
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `pnpm test --no-watch --include src/app/features/feed/composer.spec.ts`
Expected: FAIL, cannot resolve `./composer`.

- [ ] **Step 3: Implement** `src/app/features/feed/composer.ts`:

```ts
import { Component, computed, inject, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import type { PostDto } from '../../../shared/dto';
import { ApiService } from '../../core/api.service';
import { errorMessage } from '../../core/error-message';

const MAX_LENGTH = 280;

@Component({
  selector: 'app-composer',
  imports: [ReactiveFormsModule],
  template: `
    <form class="composer" [formGroup]="form" (ngSubmit)="submit()">
      <label for="composer-body">Novo post</label>
      <textarea id="composer-body" formControlName="body" rows="3" [maxLength]="maxLength"></textarea>
      <div class="composer-footer">
        <span class="counter" aria-live="polite">{{ remaining() }}</span>
        <button type="submit" class="button" [disabled]="!canSubmit()">Publicar</button>
      </div>
      @if (error()) {
        <p role="alert" class="form-error">{{ error() }}</p>
      }
    </form>
  `,
})
export class Composer {
  readonly posted = output<PostDto>();

  private readonly api = inject(ApiService);
  protected readonly maxLength = MAX_LENGTH;
  protected readonly form = inject(NonNullableFormBuilder).group({ body: [''] });
  private readonly body = toSignal(this.form.controls.body.valueChanges, { initialValue: '' });
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly remaining = computed(() => MAX_LENGTH - this.body().length);
  protected readonly canSubmit = computed(
    () => this.body().trim().length > 0 && this.remaining() >= 0 && !this.pending(),
  );

  protected submit(): void {
    if (!this.canSubmit()) {
      return;
    }
    this.pending.set(true);
    this.error.set(null);
    this.api.createPost(this.body()).subscribe({
      next: (post) => {
        this.form.reset();
        this.pending.set(false);
        this.posted.emit(post);
      },
      error: (error: unknown) => {
        this.error.set(errorMessage(error));
        this.pending.set(false);
      },
    });
  }
}
```

- [ ] **Step 4: Run it and see it pass**

Run: `pnpm test --no-watch --include src/app/features/feed/composer.spec.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Show it on the feed.** In `src/app/features/feed/feed.page.ts`:
  - import `Router` from `@angular/router`, `SessionStore` from `../../core/session.store` and `Composer` from `./composer`; add `Composer` to `imports`;
  - in the template, after `<h1>Feed</h1>`:

```html
    @if (session.user()) {
      <app-composer (posted)="reload()" />
    }
```

  - in the class:

```ts
  protected readonly session = inject(SessionStore);
  private readonly router = inject(Router);

  protected reload(): void {
    void this.router.navigate(['/feed'], { onSameUrlNavigation: 'reload' });
  }
```

- [ ] **Step 6: Write the failing delete test** `src/app/features/post/delete-post-button.spec.ts`:

```ts
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { DeletePostButton } from './delete-post-button';

async function render(deletePost = vi.fn(() => of(undefined))) {
  TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: { deletePost } }] });
  const fixture = TestBed.createComponent(DeletePostButton);
  fixture.componentRef.setInput('postId', 7);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const click = async (name: string) => {
    const button = [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === name);
    if (!button) throw new Error(`missing ${name}`);
    button.click();
    await fixture.whenStable();
  };
  return { fixture, el, click, deletePost };
}

describe('DeletePostButton', () => {
  it('asks for confirmation before deleting', async () => {
    const { el, click, deletePost } = await render();

    await click('Excluir');

    expect(el.textContent).toContain('Excluir este post?');
    expect(deletePost).not.toHaveBeenCalled();
  });

  it('can be cancelled', async () => {
    const { el, click } = await render();

    await click('Excluir');
    await click('Cancelar');

    expect(el.textContent).not.toContain('Excluir este post?');
  });

  it('deletes after confirming and emits deleted', async () => {
    const { fixture, click, deletePost } = await render();
    const deleted = vi.fn();
    fixture.componentInstance.deleted.subscribe(deleted);

    await click('Excluir');
    await click('Confirmar');

    expect(deletePost).toHaveBeenCalledWith(7);
    expect(deleted).toHaveBeenCalled();
  });
});
```

- [ ] **Step 7: Run it and see it fail**

Run: `pnpm test --no-watch --include src/app/features/post/delete-post-button.spec.ts`
Expected: FAIL, cannot resolve `./delete-post-button`.

- [ ] **Step 8: Implement** `src/app/features/post/delete-post-button.ts`:

```ts
import { Component, inject, input, output, signal } from '@angular/core';
import { ApiService } from '../../core/api.service';
import { errorMessage } from '../../core/error-message';

@Component({
  selector: 'app-delete-post-button',
  template: `
    @if (confirming()) {
      <span>Excluir este post?</span>
      <button type="button" class="link-button danger" [disabled]="pending()" (click)="confirm()">
        Confirmar
      </button>
      <button type="button" class="link-button" (click)="confirming.set(false)">Cancelar</button>
    } @else {
      <button type="button" class="link-button" (click)="confirming.set(true)">Excluir</button>
    }
    @if (error()) {
      <p role="alert" class="form-error">{{ error() }}</p>
    }
  `,
})
export class DeletePostButton {
  readonly postId = input.required<number>();
  readonly deleted = output<void>();

  private readonly api = inject(ApiService);
  protected readonly confirming = signal(false);
  protected readonly pending = signal(false);
  protected readonly error = signal<string | null>(null);

  protected confirm(): void {
    this.pending.set(true);
    this.error.set(null);
    this.api.deletePost(this.postId()).subscribe({
      next: () => this.deleted.emit(),
      error: (error: unknown) => {
        this.error.set(errorMessage(error));
        this.pending.set(false);
      },
    });
  }
}
```

- [ ] **Step 9: Run it and see it pass**

Run: `pnpm test --no-watch --include src/app/features/post/delete-post-button.spec.ts`
Expected: PASS (3 tests).

- [ ] **Step 10: Offer deletion to the author on the post page.** In `src/app/features/post/post.page.ts`:
  - import `computed` from `@angular/core`, `Router` from `@angular/router`, `SessionStore` from `../../core/session.store` and `DeletePostButton` from `./delete-post-button`; add `DeletePostButton` to `imports`;
  - in the template, right after `<app-post-card [post]="current" />`:

```html
      @if (isOwner()) {
        <div class="owner-actions">
          <app-delete-post-button [postId]="current.id" (deleted)="onDeleted()" />
        </div>
      }
```

  - in the class:

```ts
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  protected readonly isOwner = computed(
    () => this.session.user()?.handle === this.post()?.author.handle,
  );

  protected onDeleted(): void {
    void this.router.navigateByUrl('/feed');
  }
```

- [ ] **Step 11: Style.** Append to `src/styles.css`:

```css
.composer {
  display: grid;
  gap: 0.5rem;
  margin-bottom: 1rem;
}
.composer-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.composer .counter {
  color: var(--muted);
  font-size: 0.875rem;
}
.composer .button {
  border: 0;
  font: inherit;
  cursor: pointer;
}
.owner-actions {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  margin: -0.25rem 0 1rem;
}
.danger {
  color: #c62828;
}
```

- [ ] **Step 12: Run every check**

Run: `pnpm lint && pnpm typecheck && pnpm test --no-watch && pnpm build`
Expected: no errors.

- [ ] **Step 13: Commit**

```bash
git add src/app/features src/styles.css
git commit -m "feat: add the feed composer and post deletion for the author"
```

### Task 37: Interaction E2E and closing phase 2

**Files:**
- Create: `e2e/interactions.e2e.ts`
- Modify: `README.md`, `docs/superpowers/specs/2026-12-02-fase-2-sessao-posts-curtidas-design.md`, `docs/superpowers/HANDOFF.md`

- [ ] **Step 1: Write the E2E** `e2e/interactions.e2e.ts`:

```ts
import { expect, test } from '@playwright/test';
import { signUp } from './support';

test('posts, likes (first click after load) and deletes a post', async ({ page, baseURL }) => {
  await signUp(page.request, baseURL ?? '');
  const body = `Post E2E ${Date.now()}`;

  await page.goto('/feed');
  await page.getByLabel('Novo post').fill(body);
  await page.getByRole('button', { name: 'Publicar' }).click();
  const card = page.locator('.post-card', { hasText: body });
  await expect(card).toBeVisible();

  await card.locator('a.when').click();
  await expect(page).toHaveURL(/\/p\/\d+$/);
  await page.reload();
  const like = page.locator('button.like');
  await like.click();
  await expect(like).toHaveAttribute('aria-pressed', 'true');
  await expect(like).toContainText('1');

  await page.reload();
  await expect(page.locator('button.like')).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Excluir' }).click();
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page).toHaveURL(/\/feed$/);
  await expect(page.getByText(body)).toHaveCount(0);
});

test('the server renders the like state of the logged-in viewer', async ({ request, baseURL }) => {
  await signUp(request, baseURL ?? '');
  const created = await request.post('/api/posts', {
    data: { body: 'curtido no servidor' },
    headers: { Origin: baseURL ?? '' },
  });
  const { id } = (await created.json()) as { id: number };
  await request.put(`/api/posts/${id}/like`, { headers: { Origin: baseURL ?? '' } });

  const html = await (await request.get(`/p/${id}`)).text();

  expect(html).toContain('aria-pressed="true"');
});

test('a visitor who clicks like is sent to the login page and back', async ({ page }) => {
  await page.goto('/p/48');
  await page.locator('button.like').first().click();

  await expect(page).toHaveURL(/\/entrar\?next=%2Fp%2F48$/);
});
```

- [ ] **Step 2: Run the E2E**

Run: `pnpm test:e2e`
Expected: PASS in both projects. The first-click check (`await like.click()` right after `reload`) confirms that `hydrate on interaction` replays the click that triggered hydration.

- [ ] **Step 3: Update the README.** In "What it demonstrates", add:

```markdown
- Accounts with an `httpOnly` session cookie: SSR renders the logged-in user, and personalized pages are `private, no-store` with `Vary: Cookie` (ADR 0008).
- Likes hydrated on interaction (`@defer (hydrate on interaction)`), with optimistic updates.
```

Run `pnpm format` and `pnpm format:check`.

- [ ] **Step 4: Close the spec and the handoff.** Set the phase 2 spec status to `implemented`. In `docs/superpowers/HANDOFF.md`, mark slice L "In review" and replace the "After phase 2" note with the next step: `superpowers:finishing-a-development-branch`, then brainstorming for phase 3 (follows and personalized feed) only if the user wants it.

- [ ] **Step 5: Commit**

```bash
git add e2e/interactions.e2e.ts README.md docs/superpowers/specs/2026-12-02-fase-2-sessao-posts-curtidas-design.md docs/superpowers/HANDOFF.md
git commit -m "test: cover posting, liking and deleting end to end"
```

### Slice L checkpoint

Run the full verification, including `pnpm test:e2e`. Stop. Ask for authorization to push and open a PR for `feat/ui-posts-likes`. After the merge, phase 2 is done.
