# AGENTS.md

Instructions for coding agents (Claude Code, Codex, Cursor) working in this repository.

## What this service does

It consumes `bet.settled` and `bet.rollback` events from RabbitMQ, turns winnings
into tournament points and serves `GET /leaderboard`: the top 100 and the position
of the player from the `X-Player-Id` header. Product decisions and their reasons
are in `DECISIONS.md` (Russian). Read it before you change behaviour.

## Commands

| Task | Command |
| --- | --- |
| Install | `pnpm install` (runs `prisma generate`) |
| Start everything | `docker compose up --build` |
| Dev server | `pnpm start:dev` (needs Postgres and RabbitMQ from compose) |
| Lint / format / types | `pnpm lint`, `pnpm format:check`, `pnpm typecheck` |
| Unit tests | `pnpm test` |
| Integration and e2e tests | `pnpm test:e2e` (Testcontainers, needs Docker) |
| New migration | `pnpm prisma migrate dev --name <name>` |
| Publish test events | `pnpm producer <scenario>` |

## Layout

- `src/config` - typed configuration, validated at startup.
- `src/scoring` - pure domain logic: currency conversion and points. No I/O.
- `src/ingestion` - RabbitMQ topology, consumer, retries and dead-lettering, event handlers.
- `src/leaderboard` - HTTP API for the leaderboard; `src/http` - rate limiting; `src/app.setup.ts` - Helmet and Swagger.
- `src/database` - Prisma service. `src/messaging` - the shared RabbitMQ connection.
- `src/observability` - health checks and Prometheus metrics. `src/common` - the injectable clock.
- `prisma/` - schema and migrations. `scripts/producer.ts` - test event producer. `scripts/rebuild-scores.sql` - rebuilds totals.
- `openspec/` - specs (`specs/`) and change proposals (`changes/`).

## How work is done here

1. Every feature starts as an OpenSpec change: `/opsx:propose` writes the proposal,
   design, spec deltas and tasks in `openspec/changes/<name>/`.
2. A human reviews and approves the change before any code is written.
3. `/opsx:apply` implements the tasks one by one. Tick each task when it is done.
4. When all checks pass, `/opsx:archive` merges the spec deltas into `openspec/specs/`.

If a task reveals a product question that the spec does not answer, stop and ask.
Do not guess. The answer goes into `DECISIONS.md`.

## Rules

- Money is `Decimal` (decimal.js or Postgres `numeric`). Never use JS `number` for amounts or rates.
- Event handling must stay idempotent by `betId` and must not depend on arrival order.
- Ack a message only after its transaction commits. A permanent error (invalid
  message) goes to the dead-letter queue at once; a transient one is retried.
- Never edit a migration that is already committed. Add a new one.
- Keep raw SQL in repositories, with parameters. Never build SQL from strings.
- No secrets in the repository. New settings go to the config schema and `.env.example`.
- Add a dependency only if a first-party Nest package or the standard library cannot do the job.
- ESM: relative imports end in `.js`. Tests use Vitest (`vi.fn()`).

## Definition of done

`pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm test:e2e` pass. New behaviour
has a test at the lowest level that can catch it: pure logic gets unit tests,
anything that touches the database or the broker gets an integration test.

## Commits

Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `ci:`, `build:`, `chore:`).
One logical change per commit. Commit only the files of that change.
