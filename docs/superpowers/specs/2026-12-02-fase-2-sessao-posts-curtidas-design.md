# Microblog SSR, phase 2: session, posts and likes

Date: 2026-12-02 · Status: implemented

Extends `2026-11-23-microblog-ssr-design.md`. Everything not stated here follows that spec.

## 1. Goal

Add accounts and writes to the microblog while keeping SSR correct and caching safe:

- sign up, log in and log out with an `httpOnly` cookie session;
- create and delete your own posts;
- like and unlike posts, with a count;
- edit your own profile (display name and bio);
- throttle failed logins.

The SSR concepts this phase exercises: rendering user state on the server, forwarding the session cookie through the loopback, per-request `Cache-Control` with `Vary: Cookie`, and incremental hydration triggered by interaction.

Out of scope (YAGNI): session listing or "log out everywhere", password reset, email, account deletion, follows (phase 3), forms that work without JavaScript.

## 2. Decisions

- **Session:** an opaque random token (32 bytes, base64url) in the `sid` cookie. The database stores only its SHA-256 hash, so a leaked database does not expose live sessions. Logout deletes the row, so revocation is real (ADR 0006).
- **Cookie attributes:** `HttpOnly; SameSite=Lax; Path=/; Expires=<session expiry>`, plus `Secure` when `SITE_URL` starts with `https`. No new environment variable.
- **Session lifetime:** fixed 30 days from login, not sliding.
- **Passwords:** `node:crypto` `scrypt` with a random 16-byte salt per user, compared with `timingSafeEqual`. Stored as `scrypt$N$r$p$salt$hash`, so the parameters can change later without a migration. No new native dependency.
- **Mutations:** JSON API called through `HttpClient`. Forms require JavaScript.
- **CSRF:** `SameSite=Lax` plus an `Origin` check. Every request to `/api` other than GET, HEAD or OPTIONS must carry an `Origin` whose host equals the request's `Host` header, otherwise 403 `bad_origin`. Comparing with the request's own host (instead of `SITE_URL`) keeps the dev server on another port working.
- **Login throttling:** in memory, keyed by client IP and handle: 5 attempts within 15 minutes (each counted before the password is verified) block that key until the window ends. A successful login resets the key. The IP is Express's `req.ip`, without `trust proxy`; running behind a reverse proxy requires configuring it, or every client shares the proxy's IP. The limiter sits behind a small interface (`retryAfterSeconds`, `hit`, `reset`). This is soft state: a restart only resets the counters. The app is already single-instance because of SQLite (ADR 0002). Moving to a shared store or the edge is required if it ever runs more than one instance (ADR 0007).
- **Page routes in pt-BR, API routes in English**, as in phase 1.

## 3. Data

Migrations are generated with descriptive names (for example `add_auth` and `add_post_likes`).

- `users` gains `password_hash` (text, nullable). `NULL` means the account cannot log in. The seed sets a known development password for the seeded users and documents it in the README.
- `sessions`: `id` (text, primary key, SHA-256 hex of the token), `user_id` (FK to `users`, `ON DELETE CASCADE`), `created_at`, `expires_at`; index on `user_id`. An expired session is treated as missing and deleted when it is looked up.
- `likes`: `user_id` and `post_id` (composite primary key, FKs with `ON DELETE CASCADE`), `created_at`. Deleting a post removes its likes.

Validation (Zod, at the API boundary):

| Field | Rule |
|---|---|
| `handle` | `^[a-z0-9_]{3,20}$` |
| `password` | 8 to 128 characters |
| `displayName` | 1 to 50 characters after trim |
| `bio` | up to 160 characters after trim |
| post `body` | 1 to 280 characters after trim |

## 4. API

New endpoints:

| Method | Route | Session | Success | Errors |
|---|---|---|---|---|
| POST | `/api/auth/signup` | no | 201, `MeDto`, sets cookie | 400, 409 `handle_taken` |
| POST | `/api/auth/login` | no | 200, `MeDto`, sets cookie | 400, 401 `invalid_credentials`, 429 `too_many_attempts` with `Retry-After` |
| POST | `/api/auth/logout` | no | 204, deletes the session, clears the cookie | none |
| GET | `/api/me` | no | 200, `{ user: MeDto \| null }` | none |
| PATCH | `/api/me` | yes | 200, `MeDto` | 400, 401 |
| POST | `/api/posts` | yes | 201, `PostDto` | 400, 401 |
| DELETE | `/api/posts/:id` | yes | 204 | 401, 403 `not_owner`, 404 |
| PUT | `/api/posts/:id/like` | yes | 200, `{ likeCount, likedByMe }` | 401, 404 |
| DELETE | `/api/posts/:id/like` | yes | 200, `{ likeCount, likedByMe }` | 401, 404 |

- `invalid_credentials` is the same for an unknown handle and a wrong password.
- Liking and unliking are idempotent.
- A protected endpoint without a valid session returns 401 `unauthenticated`.
- `MeDto` is `{ handle, displayName, bio }`.
- `PostDto` gains `likeCount` and `likedByMe`. `likedByMe` tells whether the current viewer liked the post and is always `false` without a session.
- The read endpoints from phase 1 stay the same, except that they now fill `likedByMe` for the viewer.

**API caching:** every `/api` response carries `Vary: Cookie`. A request that carries the `sid` cookie gets `Cache-Control: private, no-store`.

## 5. Server layers

- `api/`:
  - a `session` middleware, mounted at the application level so both the API and SSR see it, resolves the `sid` cookie into the current user (or none);
  - a `requireUser` guard;
  - the `Origin` check;
  - the login limiter;
  - the new routes.
- `services/`:
  - `auth` (signup, login, logout);
  - `sessions` (create, resolve, delete);
  - `likes`;
  - `posts` gains create and delete with the owner rule;
  - `users` gains profile updates;
  - `password` (hash and verify) as a pure module.
- `db/`: `sessions` and `likes` repositories. The posts queries take an optional `viewerId` to compute `likeCount` and `likedByMe`.

## 6. Pages and rendering

| Route | Mode | Cache-Control without `sid` | Notes |
|---|---|---|---|
| `/`, `/sobre` | Prerender | `public, max-age=3600` | Unchanged for visitors without `sid`; with `sid` they are served `private, no-store`. The header shows the user only after hydration |
| `/feed` | SSR | `public, max-age=30, stale-while-revalidate=60` | Composer at the top when logged in |
| `/u/:handle` | SSR | `public, max-age=60` | |
| `/p/:id` | SSR | `public, max-age=60` | Delete button for the owner |
| `/entrar` | SSR | `no-store` | Login form; `?next=` accepts only internal paths; a logged-in visitor is redirected to `/feed` |
| `/cadastro` | SSR | `no-store` | Sign-up form; logs the user in on success |
| `/configuracoes` | SSR | `no-store` | Edit profile; without a session, redirect to `/entrar?next=/configuracoes` |
| `/erro`, `**` | SSR | `no-store` | Unchanged |

**Cache policy for SSR HTML.** One function in `server.ts` adjusts Angular's `Response` before it is written:

- every SSR HTML response carries `Vary: Cookie`;
- if the request carries the `sid` cookie, valid or not, `Cache-Control` becomes `private, no-store`;
- an invalid or expired `sid` is cleared in that same response, which is already `no-store`;
- without `sid`, the route's own header applies, as in phase 1.

The decision uses the cookie's presence, which is what `Vary: Cookie` keys on. A personalized page or a `Set-Cookie` therefore never reaches a shared cache.

**Session state in Angular:**

- `SessionStore` in `core/` holds a `signal<MeDto | null>`, initialized by `provideAppInitializer`. On the server it loads `GET /api/me` and stores the user in `TransferState`. In the browser it reads that state without a request; when the state is missing (a prerendered page), it loads the user only after the app is stable, so hydration still matches the anonymous HTML.
- On the server, `LoopbackBackend` forwards the incoming `Cookie` header, and only for requests to the app's own origin. It runs after the transfer cache, so cache keys do not change.
- Logged-in API responses are `private, no-store`, which Angular's transfer cache skips by default. `withHttpTransferCacheOptions({ includeNonCacheableRequests: true })` transfers them; this is safe because the HTML that carries them is `private, no-store` too.
- Login, sign-up and logout update the store and navigate: to `next` or `/feed` after login, and to `/feed` after logout. Navigating reruns the resolvers, so `likedByMe` is refreshed.

**Components:**

- **Header:** anonymous visitors see "Entrar" and "Criar conta". Logged-in users see `@handle`, "Configurações" and "Sair".
- **Composer:** on `/feed`, with a 280-character counter. After publishing, the feed reloads its first page, so the new post appears at the top.
- **Like button** in `post-card`:
  - wrapped in `@defer (hydrate on interaction)`;
  - the server already renders the filled or empty heart and the count;
  - the update is optimistic and rolls back on error;
  - an anonymous click navigates to `/entrar?next=<current URL>`.
- **Delete post:** only on `/p/:id` and only for the owner, with an inline two-step confirmation ("Excluir" then "Confirmar") instead of `window.confirm`. Success navigates to `/feed`.

**Known trade-off:** `/` and `/sobre` stay prerendered and public. On those pages a logged-in user sees the anonymous header until hydration fetches `/api/me`, because prerendered HTML has no transfer cache entry for it.

## 7. Tests

- **Unit (Vitest):**
  - password hashing and verification;
  - the limiter, with a fake clock;
  - the `Origin` check;
  - the SSR cache policy function;
  - `SessionStore`;
  - the like button's optimistic update and rollback;
  - the composer counter.
- **Integration (Vitest + supertest, in-memory SQLite):**
  - sign-up, login and logout, including cookie attributes;
  - 401, 403, 409 and 429;
  - idempotent likes;
  - deleting a post cascades to its likes;
  - `likedByMe` differs per viewer;
  - API cache headers.
- **E2E (Playwright):**
  - the raw HTML of a logged-in page already contains the `@handle` and the like state, without running JS;
  - a request with `sid` gets `private, no-store` and `Vary: Cookie`; one without it gets the public header;
  - an anonymous response never contains user data;
  - `/configuracoes` without a session redirects;
  - the flow sign up → post → like → delete works.
- TDD in the service and API layers, as in phase 1.

## 8. Delivery slices

| Slice | Branch | Content |
|---|---|---|
| I | `feat/auth-api` | `users.password_hash` and `sessions` migrations, password module, sessions and auth services, signup/login/logout/me, session middleware, `Origin` check, limiter, API cache headers, seed passwords; ADRs 0006 and 0007 |
| J | `feat/posts-likes-api` | `likes` migration, create and delete post, like and unlike, `likeCount`/`likedByMe`, `PATCH /api/me` |
| K | `feat/ui-session` | `SessionStore`, cookie forwarding in the loopback, SSR cache policy, header, `/entrar`, `/cadastro`, `/configuracoes`, session and cache E2E; ADR 0008 |
| L | `feat/ui-posts-likes` | composer, like button with incremental hydration, delete post, flow E2E |

Each slice is one PR, merged only with CI green, and updates `HANDOFF.md`.

## 9. ADRs

- **0006:** opaque session tokens stored hashed in SQLite (instead of signed stateless cookies or `express-session`).
- **0007:** in-memory login limiter, and the trigger for moving it to a shared store.
- **0008:** SSR cache policy decided by the presence of the session cookie, with `Vary: Cookie`.

## 10. Verified while planning (Angular 22.3 source) and still covered by E2E

- A guard redirect during SSR returns a real `302` with a relative `Location`.
- The transfer cache skips `private`/`no-store`/`no-cache` responses and responses with `Set-Cookie`, unless `includeNonCacheableRequests` is set.
- `writeResponseToNodeResponse` only sets headers present in Angular's `Response`, so a `Set-Cookie` set earlier on the Express response survives.
- Confirmed by `e2e/interactions.e2e.ts`: `@defer (hydrate on interaction)` replays the first click on the like button.

## 11. Open risks

- A missing `Vary: Cookie` or a public header on a personalized response would leak one user's page to another. Covered by unit tests on the policy function and by E2E.
- Forwarding the cookie to a foreign origin would leak the session. `LoopbackBackend` forwards it only to the app's own origin; covered by a unit test.
