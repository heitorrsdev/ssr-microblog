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
