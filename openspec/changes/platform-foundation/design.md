## Context

Empty NestJS 12 (ESM) project on Fastify. Stack is fixed by the task:
NestJS, PostgreSQL, RabbitMQ. See proposal.md for scope.

## Goals / Non-Goals

**Goals:** a runtime that fails fast on bad config, is observable, and runs locally with one command.

**Non-Goals:** Kubernetes manifests, tracing backends, secrets management (described in DECISIONS D-25).

## Decisions

- **Config: `@nestjs/config` with a zod schema for env; a zod schema for `config/tournament.json`.**
  Amounts and rates stay strings in config and become `Decimal` in code (D-04).
  Alternative: everything in env vars. Rejected: a rate table in env is hard to read and review.
- **Prisma 7 with `@prisma/adapter-pg`, client generated into `src/generated/prisma`.**
  Prisma gives typed migrations; hot-path queries that need `ON CONFLICT`, `FOR UPDATE`
  and row comparisons use `$queryRaw` with parameters. Alternative: Drizzle/Kysely, closer to SQL.
  Prisma chosen for migrations tooling and team familiarity.
- **Schema.**
  - `bets`: PK `(tournament_id, bet_id)`, `player_id` (nullable for a rollback that arrives first, D-13),
    `status` (`SETTLED` | `ROLLED_BACK`), money columns as `numeric(38,8)`, `rate_to_usd`,
    `win_usd`, `points bigint`, `excluded_reason`, `settled_at`, `rolled_back_at`. Index `(tournament_id, player_id)`.
  - `player_scores`: PK `(tournament_id, player_id)`, `points bigint`, `reached_at`.
    Index `(tournament_id, points DESC, reached_at, player_id)` serves the top and the rank count (D-20).
- **Health: `@nestjs/terminus`.** Readiness pings Postgres (`SELECT 1`) and checks the broker connection.
- **Metrics: `prom-client`** with a private registry, exposed by a controller.
- **Logs: Nest `ConsoleLogger` in JSON mode.** First-party, no extra dependency.
- **Docker:** multi-stage build on `node:24-alpine`, production dependencies only in the final
  stage, `USER node`. Migrations run in a separate compose service from the build stage (D-27).
- **RabbitMQ user:** the `guest` user only works from localhost, so compose creates its own user.

## Risks / Trade-offs

- [Prisma 7 generated client is ESM and lives in `src/`] → generated on `postinstall` and in the Docker build; ignored by git.
- [One process runs API and consumer] → `CONSUMER_ENABLED=false` lets them scale apart (D-26).
