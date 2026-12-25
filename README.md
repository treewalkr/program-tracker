# Program Tracker

Training program tracker for personal trainers — build and adjust programs, generate the
next block with AI assistance, and log workouts against the assigned program.

## Stack

- `apps/web` — SvelteKit (Svelte 5) trainer UI
- `apps/api` — ElysiaJS on Bun
- `packages/shared` — zod schemas for nested JSON documents and AI output (shared by API and web)
- `packages/db` — Drizzle ORM schema + migrations (Postgres); the source for API row fields

## Quick start

```bash
bun install
bun run db:up          # postgres via docker compose
bun run db:migrate
bun run db:seed        # exercise library; safe to re-run
cp .env.example .env   # add ZAI_API_KEY
cp apps/web/.env.example apps/web/.env
bun run dev            # api :4000 + web :5173
```

Or run everything in Docker: `docker compose up -d`. Demo (mock) mode needs no sign-in.
API reference: `/openapi` (Scalar) while the API runs.

## Tests

```bash
bun run db:up             # postgres via docker compose
bun run test              # all workspaces
cd apps/api && bun test   # api suite only
bun run e2e               # member logging in a phone-size browser (once: bunx playwright install webkit)
```

DB-backed api tests (e2e) run against a dedicated `program_tracker_test` database on the
compose Postgres (`localhost:5433`), created, migrated and reseeded on every run. The live
database is never touched; tests refuse any database whose name does not end in `_test`.
Point at another one with `TEST_DATABASE_URL`.

## More

- [Sign-in](docs/auth.md) — Google login, trainers, sessions
- [Tests](docs/testing.md) — `bun run test`, test database
- [Feedback mode](docs/feedback.md) — in-app review tool, AI auto-reply, fix agent
- [Releases](docs/releases.md) — versioning and deploy
- [Plan](docs/PLAN.md), [architecture](docs/architecture.md), [domain model](docs/domain-model.md),
  [API](docs/api.md), [AI integration](docs/ai-integration.md),
  [notifications](docs/notifications.md), [roadmap](docs/roadmap.md)
