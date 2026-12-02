# ADR 0007: In-memory login limiter

Date: 2026-12-02 · Status: accepted

## Context

Failed logins must be throttled to slow down password guessing.

## Decision

A limiter in the process memory counts login attempts per client IP and handle, before the password is verified so concurrent guesses cannot slip past: 5 attempts within 15 minutes (counted from the first attempt) block that key with 429 and `Retry-After` until the window ends. A successful login resets the key. It sits behind a small interface (`retryAfterSeconds`, `hit`, `reset`) in `src/server/api/login-limiter.ts`. The IP is Express's `req.ip`, without `trust proxy`.

## Consequences

- Soft state: a restart only resets counters, which never makes the system wrong.
- Correct only with a single instance. The app is already single-instance because of SQLite (ADR 0002). **Trigger to revisit:** running more than one instance requires a shared store (Redis) or limiting at the edge, behind the same interface.
- Behind a reverse proxy, `trust proxy` must be configured, or every client shares the proxy's IP.
- Expired keys are pruned lazily, so memory stays bounded under normal traffic.
