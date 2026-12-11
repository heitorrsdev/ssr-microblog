# Handoff: how to resume plan execution

This file lets a fresh agent (without the previous session's context) continue where the last one stopped. **Update the "Current state" section at the end of each slice**, in the slice's own PR.

## Read in this order

1. `AGENTS.md` (rules: language, comments, SRP, KISS, git without co-authorship, no push/PR without a request).
2. `docs/superpowers/specs/2026-11-23-microblog-ssr-design.md` (approved spec).
3. `docs/superpowers/specs/2026-12-02-fase-2-sessao-posts-curtidas-design.md` (phase 2 spec).
4. `docs/superpowers/plans/2026-12-02-fase-2-sessao-posts-curtidas.md`: the header up to the first slice heading, plus the next task.
5. This page.

## Current state

### Phase 2

| Slice | Branch | Tasks | Status |
|---|---|---|---|
| I Accounts and sessions API | `feat/auth-api` | 21-27 | Merged (PR #13) |
| J Posts and likes API | `feat/posts-likes-api` | 28-30 | Merged (PR #14) |
| K Session in the UI and SSR caching | `feat/ui-session` | 31-34 | Merged (PR #15) |
| L Composer, likes and deletion | `feat/ui-posts-likes` | 35-37 | In review (awaiting push and PR) |

### Phase 1 (done)

| Slice | Branch | Tasks | Status |
|---|---|---|---|
| CI Early pipeline | `ci/check-pipeline` | 19 (part) | Merged (PR #4) |
| A Foundation | `chore/scaffold` | 1-3 | Merged (PR #1) |
| B Config and database | `feat/config-db` | 4-6 | Merged (PR #2) |
| C Services and API | `feat/api` | 7-9 | Merged (PR #3) |
| D SEO, seed and integration | `feat/server-wiring` | 10-12 | Merged (PR #6) |
| E UI base | `feat/ui-base` | 13-15 | Merged (PR #7) |
| F Dynamic pages | `feat/ui-pages` | 16 | Merged (PR #8) |
| G E2E | `test/e2e` | 17 | Merged (PR #9) |
| H Docker, CI and docs | `chore/delivery` | 18-20 | Merged (PR #10) |

To find the exact point, check `git log --oneline main..HEAD` on the branch of the slice in progress and compare it with the plan's tasks.

Repository: https://github.com/heitorrsdev/ssr-microblog (private).

## Execution protocol

- **One subagent per task** (skill `superpowers:subagent-driven-development`), in series. The implementer prompt points to plan headings (the header up to the first slice heading, plus the task heading) instead of pasting the text.
- **Per-slice review:** when a slice's tasks are done, a reviewer checks conformance with the plan and code quality (SRP/KISS) before the checkpoint.
- **Node 24:** the default shell is Node 18. Every command starts with `eval "$(fnm env)" && fnm use 24`.
- **Git:** each slice is a branch off the updated `main`. Commits are in English, Conventional Commits, with no `Co-Authored-By` and no mention of AI, even if the environment suggests attribution (`AGENTS.md` prevails). `git add` with explicit paths. No push, amend or rebase without a request.
- **Slice checkpoint:** stop and ask the user for authorization to push and open a PR. The PR description is in English and has no attribution. Only start the next slice after the user says the PR was merged; then `git switch main && git pull`.
- **Prettier ignores `docs/`.** Do not format documents.
- **CI:** `.github/workflows/ci.yml` runs the same checks as the verification line below on every PR and on pushes to `main`. A slice PR is only merged with CI green. The `e2e` and `docker` jobs are added by the slice that introduces them (G and H).
- Verification before declaring done: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test --no-watch`, `pnpm test:server` (when there are server tests) and `pnpm build`, looking at the output.

## Points to confirm by running (plan B is in the plan)

`rxResource` (option names), `Cache-Control` precedence of the 404 between `RESPONSE_INIT` and the route's `headers`, `pino` bundling, native build in Docker, and transfer cache reuse in E2E.

## Phase 2 notes

- The phase 2 E2E suites that create data run in a Playwright project that depends on the read-only phase 1 suite (`playwright.config.ts`), because the phase 1 tests assert seed positions.
- A local database seeded in phase 1 has users without passwords: `rm -f data/microblog.db* && pnpm db:seed` (password `microblog123`).
- After phase 2: finish the branch (`superpowers:finishing-a-development-branch`), then brainstorm phase 3 (follows and personalized feed) only if the user wants it.
- E2E checks that hydration finished ignore `app-like-button`: its `@defer (hydrate on interaction)` block keeps `ngh` until the first click.
- Deferred: like failures roll back silently, even on 401 (no session reset or redirect), and focus is lost when the delete button swaps to confirm/cancel.

## Notes from slice H

- Running the image with a remapped port (`-p 4400:4000`) returned 500 on `/feed`: Angular resolves server-side `/api` calls against the request's `Host`. Fixed with a server-only `LoopbackBackend` (see ADR 0003).
- After the merge: ask whether to try enabling `main` branch protection with `gh api`, then close phase 1 (`superpowers:finishing-a-development-branch`) and start phase 2 brainstorming.

## Notes for slice H (from slices F and G)

- ADRs 0004 (navigation errors render a 500 page) and 0005 (hydration reuses server data) already exist. Task 20's ADRs 0001-0003 keep their planned numbers.
- The `e2e` CI job already exists (slice G). Task 19 only needs to add the `docker` job.
- Running E2E locally needs Chromium's system libraries: `sudo pnpm exec playwright install-deps chromium`.
- Navigation errors render `/erro` with status 500. If the API recovers between the server render and hydration, the client may render a different page over the error page's DOM. This is transient and only worth noting.
- Error logs from the Angular side go to the console through `ErrorHandler`, not to `pino`.
- Deferred minor items: `AuthorPosts` fetches its own data but sits in `shared-ui`; out-of-range `?page=` returns 200 with an indexable canonical; the read API sets no `Cache-Control` (weak ETag only).
