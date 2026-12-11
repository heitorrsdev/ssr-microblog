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
- Any request with a session cookie, even to a prerendered page, skips caches entirely. Prerendered routes (`/`, `/sobre`) are also served `private, no-store` to visitors carrying `sid`; this is deliberate.
- On `/` and `/sobre`, a logged-in user sees the anonymous header until hydration ends. The browser then refreshes the session; a refresh racing with a login or logout could briefly overwrite the newer state. The window is tiny and accepted.
- The transfer cache includes non-cacheable requests. This is safe only because the API personalizes a response solely when the `sid` cookie is present: the same `readSessionToken` check drives both the SSR and the API cache policies. A future endpoint that personalizes on anything else must not rely on the HTTP transfer cache.
- During SSR, any `/api/me` failure is treated as anonymous: the page renders as a visitor, and a guarded page redirects to login. Accepted trade-off.
- Supersedes the phase 2 note in ADR 0003 ("the server will need to forward the session cookie").
